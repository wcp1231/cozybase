# SQLite App Container Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Introduce a first-class single-file SQLite app container protocol in the daemon codebase, with virtual files, protected system catalog tables, and deterministic directory projection, without yet replacing the existing workspace/runtime model.

**Architecture:** Add a new `packages/daemon/src/core/app-container/` boundary that owns container schema, virtual-file persistence, manifest/catalog storage, and projection logic. Keep the first slice narrow: a container can be created, opened, populated with virtual files, and projected into a disposable working directory, but existing app execution stays unchanged. Expose the slice through a minimal CLI surface so the new model is testable end-to-end without forcing runtime migration in the same batch.

**Tech Stack:** Bun SQLite (`bun:sqlite`), existing daemon core patterns, Bun test, TypeScript, Node/Bun filesystem APIs

---

## Scope Split

The approved spec spans multiple independent subsystems. Do not try to implement all of them in one rollout.

This plan covers only **Phase 1: container protocol + projection MVP**.

Follow-on plans should be written separately for:

1. Runtime integration: start/run an app directly from a container file
2. Dependency management: declared/resolved/approved dependency pipeline and cache
3. Backup/recovery: safe backup, integrity validation, export, rebuild
4. Sync/publication policy: snapshot/export semantics and future merge model

This plan should leave the codebase in a state where those later plans have a stable base to build on.

## File Structure

### New source files

- Create: `packages/daemon/src/core/app-container/types.ts`
  Purpose: shared types for manifest, virtual files, container metadata, projection records, and reserved table naming rules.

- Create: `packages/daemon/src/core/app-container/schema.ts`
  Purpose: create and validate `_cb_*` system tables for a container database; own container schema version constant.

- Create: `packages/daemon/src/core/app-container/repository.ts`
  Purpose: typed CRUD layer for `_cb_manifest`, `_cb_virtual_files`, `_cb_projection_records`, and related catalog state.

- Create: `packages/daemon/src/core/app-container/projector.ts`
  Purpose: derive a filesystem projection from container state into a target directory using content hashes and tombstones.

- Create: `packages/daemon/src/core/app-container/service.ts`
  Purpose: high-level orchestration for `init/open/putFile/deleteFile/project`, wrapping schema + repository + projector.

### New test files

- Create: `packages/daemon/tests/core/app-container-schema.test.ts`
  Purpose: verify required `_cb_*` tables exist, schema version is recorded, and protected namespace rules are enforced.

- Create: `packages/daemon/tests/core/app-container-repository.test.ts`
  Purpose: verify virtual file CRUD, tombstones, manifest persistence, and content hash behavior.

- Create: `packages/daemon/tests/core/app-container-projector.test.ts`
  Purpose: verify deterministic projection, tombstone deletion, and reprojection when container content changes.

- Create: `packages/daemon/tests/core/app-container-service.test.ts`
  Purpose: verify the service can initialize a container, write source files, and project a working directory end-to-end.

- Create: `packages/daemon/tests/core/app-container-cli.test.ts`
  Purpose: verify minimal CLI commands for `init`, `put-file`, and `project`.

### Modified existing files

- Modify: `packages/daemon/src/cli.ts`
  Purpose: add a minimal `app-container` command namespace without disturbing current daemon/app runtime flows.

- Modify: `packages/daemon/src/core/app-context.ts`
  Purpose: only if needed to share SQLite setup helpers; do not couple existing stable/draft directory logic to the new container model in this phase.

- Modify: `packages/daemon/src/core/workspace.ts`
  Purpose: only if needed for reusable SQLite pragmas or helper extraction; do not convert workspace/app discovery in this phase.

## Task 1: Create the container schema boundary

**Files:**
- Create: `packages/daemon/src/core/app-container/types.ts`
- Create: `packages/daemon/src/core/app-container/schema.ts`
- Test: `packages/daemon/tests/core/app-container-schema.test.ts`

- [ ] **Step 1: Write the failing schema test**

Create `packages/daemon/tests/core/app-container-schema.test.ts` with tests that assert:

```ts
test('initializes required _cb_ system tables', () => {
  const db = new Database(':memory:');
  ensureAppContainerSchema(db);
  const tables = db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>;
  expect(tables.map((row) => row.name)).toEqual(expect.arrayContaining([
    '_cb_manifest',
    '_cb_virtual_files',
    '_cb_projection_records',
  ]));
});

test('records the container schema version', () => {
  const db = new Database(':memory:');
  ensureAppContainerSchema(db);
  const manifest = readContainerManifest(db);
  expect(manifest.containerSchemaVersion).toBe(1);
});
```

- [ ] **Step 2: Run the schema test to verify it fails**

Run: `bun test packages/daemon/tests/core/app-container-schema.test.ts`

Expected: FAIL because `ensureAppContainerSchema` and manifest readers do not exist yet.

- [ ] **Step 3: Implement minimal container types and schema helpers**

Create `packages/daemon/src/core/app-container/types.ts` with focused types such as:

```ts
export const APP_CONTAINER_SCHEMA_VERSION = 1;

export interface AppContainerManifest {
  appId: string;
  displayName: string;
  containerSchemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface VirtualFileRecord {
  path: string;
  kind: 'source' | 'style' | 'config' | 'asset' | 'doc';
  encoding: 'utf-8' | 'base64';
  content: Uint8Array | string;
  contentHash: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}
```

Create `packages/daemon/src/core/app-container/schema.ts` with:

- `ensureAppContainerSchema(db: Database): void`
- `readContainerManifest(db: Database): AppContainerManifest`
- DDL for `_cb_manifest`, `_cb_virtual_files`, `_cb_projection_records`

Keep the first schema narrow. Do not add dependency tables or backup metadata yet.

- [ ] **Step 4: Run the schema test to verify it passes**

Run: `bun test packages/daemon/tests/core/app-container-schema.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/core/app-container/types.ts \
        packages/daemon/src/core/app-container/schema.ts \
        packages/daemon/tests/core/app-container-schema.test.ts
git commit -m "feat: add sqlite app container schema"
```

## Task 2: Add virtual file and manifest persistence

**Files:**
- Modify: `packages/daemon/src/core/app-container/types.ts`
- Modify: `packages/daemon/src/core/app-container/schema.ts`
- Create: `packages/daemon/src/core/app-container/repository.ts`
- Test: `packages/daemon/tests/core/app-container-repository.test.ts`

- [ ] **Step 1: Write the failing repository test**

Create `packages/daemon/tests/core/app-container-repository.test.ts` with tests that assert:

```ts
test('stores and retrieves virtual files by path', () => {
  const repo = createTestRepository();
  repo.putVirtualFile({
    path: 'src/index.ts',
    kind: 'source',
    encoding: 'utf-8',
    content: 'export const hello = "world";',
  });

  const record = repo.getVirtualFile('src/index.ts');
  expect(record?.path).toBe('src/index.ts');
  expect(record?.deletedAt).toBeNull();
  expect(record?.contentHash).toBeTruthy();
});

test('soft deletes virtual files with a tombstone', () => {
  const repo = createTestRepository();
  repo.putVirtualFile({ path: 'src/index.ts', kind: 'source', encoding: 'utf-8', content: 'a' });
  repo.deleteVirtualFile('src/index.ts');

  const record = repo.getVirtualFile('src/index.ts');
  expect(record?.deletedAt).toBeTruthy();
});
```

- [ ] **Step 2: Run the repository test to verify it fails**

Run: `bun test packages/daemon/tests/core/app-container-repository.test.ts`

Expected: FAIL because repository APIs do not exist yet.

- [ ] **Step 3: Implement the minimal repository**

Create `packages/daemon/src/core/app-container/repository.ts` with a focused class:

```ts
export class AppContainerRepository {
  constructor(private readonly db: Database) {}

  getManifest(): AppContainerManifest { /* ... */ }
  updateManifest(patch: Partial<AppContainerManifest>): void { /* ... */ }
  putVirtualFile(input: PutVirtualFileInput): VirtualFileRecord { /* ... */ }
  getVirtualFile(path: string): VirtualFileRecord | null { /* ... */ }
  listVirtualFiles(options?: { includeDeleted?: boolean }): VirtualFileRecord[] { /* ... */ }
  deleteVirtualFile(path: string): void { /* ... */ }
}
```

Implementation requirements:

- compute `contentHash` from normalized bytes
- preserve `createdAt`
- update `updatedAt`
- set `deletedAt` instead of removing rows
- default list operations exclude tombstoned files unless explicitly asked

- [ ] **Step 4: Run the repository test to verify it passes**

Run: `bun test packages/daemon/tests/core/app-container-repository.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/core/app-container/types.ts \
        packages/daemon/src/core/app-container/schema.ts \
        packages/daemon/src/core/app-container/repository.ts \
        packages/daemon/tests/core/app-container-repository.test.ts
git commit -m "feat: add sqlite app container repository"
```

## Task 3: Add deterministic directory projection

**Files:**
- Create: `packages/daemon/src/core/app-container/projector.ts`
- Test: `packages/daemon/tests/core/app-container-projector.test.ts`

- [ ] **Step 1: Write the failing projector test**

Create `packages/daemon/tests/core/app-container-projector.test.ts` with tests that assert:

```ts
test('projects active virtual files into a target directory', async () => {
  const { service, outputDir } = createProjectorHarness();
  service.putVirtualFile({ path: 'src/index.ts', kind: 'source', encoding: 'utf-8', content: 'export const value = 1;' });
  service.putVirtualFile({ path: 'styles/app.css', kind: 'style', encoding: 'utf-8', content: 'body { color: red; }' });

  await service.projectTo(outputDir);

  expect(readFileSync(join(outputDir, 'src/index.ts'), 'utf-8')).toContain('value = 1');
  expect(readFileSync(join(outputDir, 'styles/app.css'), 'utf-8')).toContain('color: red');
});

test('removes files from projection when the container row is tombstoned', async () => {
  const { service, outputDir } = createProjectorHarness();
  service.putVirtualFile({ path: 'src/index.ts', kind: 'source', encoding: 'utf-8', content: 'v1' });
  await service.projectTo(outputDir);

  service.deleteVirtualFile('src/index.ts');
  await service.projectTo(outputDir);

  expect(existsSync(join(outputDir, 'src/index.ts'))).toBeFalse();
});
```

- [ ] **Step 2: Run the projector test to verify it fails**

Run: `bun test packages/daemon/tests/core/app-container-projector.test.ts`

Expected: FAIL because the projector does not exist.

- [ ] **Step 3: Implement the minimal projector**

Create `packages/daemon/src/core/app-container/projector.ts` with:

```ts
export class AppContainerProjector {
  constructor(private readonly repo: AppContainerRepository) {}

  async projectTo(outputDir: string): Promise<{ projectedPaths: string[]; fingerprint: string }> {
    // read live files
    // ensure parent directories exist
    // write current contents
    // remove files that are no longer live
    // return deterministic fingerprint
  }
}
```

Implementation rules:

- only project non-deleted files
- parent directories are created as needed
- projection fingerprint is derived from sorted `path + contentHash`
- file removals are driven by comparing current live paths with the last projection record

- [ ] **Step 4: Run the projector test to verify it passes**

Run: `bun test packages/daemon/tests/core/app-container-projector.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/core/app-container/projector.ts \
        packages/daemon/tests/core/app-container-projector.test.ts
git commit -m "feat: add sqlite app container projector"
```

## Task 4: Add a small container service API

**Files:**
- Create: `packages/daemon/src/core/app-container/service.ts`
- Modify: `packages/daemon/src/core/app-container/repository.ts`
- Modify: `packages/daemon/src/core/app-container/projector.ts`
- Test: `packages/daemon/tests/core/app-container-service.test.ts`

- [ ] **Step 1: Write the failing service test**

Create `packages/daemon/tests/core/app-container-service.test.ts` with an end-to-end test:

```ts
test('initializes a container file, writes virtual files, and projects them', async () => {
  const filePath = join(tempDir, 'todo-app.sqlite');
  const service = await createAppContainerService(filePath, {
    appId: 'todo-app',
    displayName: 'Todo App',
  });

  service.putVirtualFile({
    path: 'src/index.ts',
    kind: 'source',
    encoding: 'utf-8',
    content: 'export const title = "Todo";',
  });

  const result = await service.projectTo(join(tempDir, 'projection'));

  expect(result.fingerprint).toBeTruthy();
  expect(readFileSync(join(tempDir, 'projection/src/index.ts'), 'utf-8')).toContain('"Todo"');
});
```

- [ ] **Step 2: Run the service test to verify it fails**

Run: `bun test packages/daemon/tests/core/app-container-service.test.ts`

Expected: FAIL because the high-level service API does not exist.

- [ ] **Step 3: Implement the minimal service**

Create `packages/daemon/src/core/app-container/service.ts` with:

```ts
export async function createAppContainerService(
  filePath: string,
  manifest: { appId: string; displayName: string },
): Promise<AppContainerService> { /* ... */ }

export class AppContainerService {
  getManifest(): AppContainerManifest { /* ... */ }
  putVirtualFile(input: PutVirtualFileInput): VirtualFileRecord { /* ... */ }
  deleteVirtualFile(path: string): void { /* ... */ }
  listVirtualFiles(): VirtualFileRecord[] { /* ... */ }
  projectTo(outputDir: string): Promise<{ fingerprint: string; projectedPaths: string[] }> { /* ... */ }
  close(): void { /* ... */ }
}
```

Keep this independent from `Workspace` and `AppContext` in phase 1. Reuse current SQLite pragmas if that can be done with a small helper; otherwise duplicate the setup and defer extraction.

- [ ] **Step 4: Run the service test to verify it passes**

Run: `bun test packages/daemon/tests/core/app-container-service.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/core/app-container/service.ts \
        packages/daemon/src/core/app-container/repository.ts \
        packages/daemon/src/core/app-container/projector.ts \
        packages/daemon/tests/core/app-container-service.test.ts
git commit -m "feat: add sqlite app container service"
```

## Task 5: Add minimal CLI entry points for manual verification

**Files:**
- Modify: `packages/daemon/src/cli.ts`
- Create: `packages/daemon/tests/core/app-container-cli.test.ts`

- [ ] **Step 1: Write the failing CLI test**

Create `packages/daemon/tests/core/app-container-cli.test.ts` with focused command coverage:

```ts
test('app-container init creates a container file', async () => {
  const result = await runCli([
    'app-container',
    'init',
    '--file', filePath,
    '--app-id', 'todo-app',
    '--display-name', 'Todo App',
  ]);

  expect(result.exitCode).toBe(0);
  expect(existsSync(filePath)).toBeTrue();
});

test('app-container project writes a projection directory', async () => {
  // init container, write a source file through the CLI, project it
  // assert the projected file exists
});
```

- [ ] **Step 2: Run the CLI test to verify it fails**

Run: `bun test packages/daemon/tests/core/app-container-cli.test.ts`

Expected: FAIL because `app-container` commands are not wired into the CLI.

- [ ] **Step 3: Implement the minimal CLI commands**

Extend `packages/daemon/src/cli.ts` with:

- `cozybase app-container init --file <sqlite> --app-id <id> --display-name <name>`
- `cozybase app-container put-file --file <sqlite> --path <virtual-path> --kind <kind> --source <real-file>`
- `cozybase app-container project --file <sqlite> --out <directory>`

Implementation constraints:

- parse only the options required for this phase
- keep command handlers thin; delegate to `service.ts`
- print deterministic success messages to make CLI tests stable

- [ ] **Step 4: Run the CLI test to verify it passes**

Run: `bun test packages/daemon/tests/core/app-container-cli.test.ts`

Expected: PASS

- [ ] **Step 5: Run the whole phase-1 verification set**

Run:

```bash
bun test packages/daemon/tests/core/app-container-schema.test.ts \
         packages/daemon/tests/core/app-container-repository.test.ts \
         packages/daemon/tests/core/app-container-projector.test.ts \
         packages/daemon/tests/core/app-container-service.test.ts \
         packages/daemon/tests/core/app-container-cli.test.ts
bunx tsc -p packages/daemon/tsconfig.json --noEmit
```

Expected:

- all tests PASS
- TypeScript exits 0

- [ ] **Step 6: Commit**

```bash
git add packages/daemon/src/cli.ts \
        packages/daemon/tests/core/app-container-cli.test.ts
git commit -m "feat: add sqlite app container cli"
```

## Task 6: Document handoff boundaries for Phase 2+

**Files:**
- Modify: `docs/superpowers/specs/2026-03-26-sqlite-app-container-design.md`
- Test: none

- [ ] **Step 1: Add a short implementation-status note to the spec**

Append a short note describing what Phase 1 delivers:

- container schema
- virtual file persistence
- projection service
- minimal CLI

And what remains explicitly out of scope:

- app runtime execution from a `.sqlite` file
- dependency resolution and approval tables
- backup/restore/export commands

- [ ] **Step 2: Review the spec for consistency**

Read: `docs/superpowers/specs/2026-03-26-sqlite-app-container-design.md`

Expected: terminology still matches the implementation slice.

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/specs/2026-03-26-sqlite-app-container-design.md
git commit -m "docs: note sqlite app container phase one scope"
```

## Final Verification

- [ ] Run:

```bash
bun test packages/daemon/tests/core/app-container-*.test.ts
bunx tsc -p packages/daemon/tsconfig.json --noEmit
```

Expected:

- green tests
- no TypeScript errors

- [ ] Confirm no existing app runtime tests regressed by running at least:

```bash
bun test packages/daemon/tests/core/app-context.test.ts \
         packages/daemon/tests/core/workspace.test.ts \
         packages/daemon/tests/modules/apps-api.test.ts
```

Expected:

- existing stable/draft directory-based behavior still passes

## Notes for the Next Plan

Do not start runtime replacement in this plan.

The next implementation plan should focus on:

- loading a single-file app container into runtime
- projecting a runnable execution snapshot
- mapping runtime errors back to virtual file paths
- keeping existing stable/draft app execution untouched until the container runtime path is proven
