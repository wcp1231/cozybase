# Single SQLite App Container Design

Date: 2026-03-26
Status: Draft for review

## Summary

This document proposes a more aggressive app model for CozyBase: a single SQLite file is the app.

That SQLite file is the authoritative container for:

- app source code
- UI source and styles
- app configuration and metadata
- system-readable catalog data
- business data

Directories and files remain useful, but only as projected views derived from the SQLite container. The container is the source of truth.

The recommended direction is:

- one SQLite file represents one app instance
- an empty-data app instance is also the template form of that app
- source-like content is stored as virtual files
- platform-readable metadata is stored in internal system tables
- business data lives in regular app tables
- development and execution use projection-based runtimes first
- dependency resolution and execution environment remain host-managed

## Goals

- Define a portable, single-file app container format
- Make app backup, sync, copy, migration, and sharing simple
- Preserve a file-oriented editing model for humans and AI agents
- Allow a single SQLite file to hold both app definition and app data
- Keep room to evolve from projection-based execution toward more direct database-native execution later

## Non-Goals

- Do not redesign current CozyBase implementation details in this document
- Do not require direct execution from SQLite in the first version
- Do not optimize for high-concurrency multi-tenant hosting first
- Do not solve multi-master merge or offline conflict resolution in the first version
- Do not package an entire operating system or language runtime into the SQLite file

## Core Position

The app should be treated as a container format, not just as a database with some extra tables.

This changes the primary abstraction:

- today: an app is a directory tree plus a database plus platform metadata
- proposed: an app is a SQLite container that may project itself into a directory tree when needed

Under this model:

- SQLite is the only source of truth
- projected files are derived artifacts
- build output is cache
- runtime state is either business data or rebuildable execution metadata

## App Identity Model

The system should use a single object model: one SQLite file is one app instance.

There is no separate template format. A template is simply an app instance with no meaningful business data yet. Template-like behavior can be expressed through metadata rather than a separate artifact type.

This keeps the model clean:

- app container
- app lifecycle state
- optional seed data
- optional snapshot origin metadata

Instead of:

- template format
- instance format
- export format
- snapshot format

## Internal Layout

The SQLite container should be logically divided into four layers.

### 1. Virtual Files

Human- and AI-edited assets should be stored as virtual files.

Examples:

- `src/**/*.ts`
- `ui/**/*.tsx`
- `styles/**/*.css`
- `app.json`
- `package.json`
- seed files
- docs and prompts

Suggested table shape:

```sql
CREATE TABLE _cb_virtual_files (
  path TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  encoding TEXT NOT NULL DEFAULT 'utf-8',
  content BLOB NOT NULL,
  content_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
```

Notes:

- `kind` distinguishes source, style, asset, config, docs, generated, and similar classes
- soft-delete or tombstone semantics are preferred over hard delete
- content hashes are required for projection, caching, validation, and sync decisions

### 2. System Catalog

System-readable metadata should live in protected internal tables, using a reserved namespace such as `_cb_*`.

Examples:

- manifest
- container schema version
- routes index
- function index
- dependency declarations
- resolved dependency graph
- permission declarations
- migration records
- projection records
- integrity and signature metadata

This layer is what allows the host platform to understand the app without reparsing arbitrary source files on every operation.

### 3. Business Data

Business data lives in ordinary app tables in the same SQLite file.

This is what makes the container a full app instance rather than a source bundle.

Examples:

- user tables
- feature state
- domain records
- app-owned runtime data

This layer must be strongly isolated from system tables by naming rules, catalog registration, and host enforcement.

### 4. Runtime Cache

Derived artifacts may be stored inside the same SQLite file, but they must be explicitly rebuildable.

Examples:

- projection fingerprints
- dependency graph hashes
- build cache metadata
- indexing cache
- compile cache

This layer is optional and must never become the only source of truth.

## Isolation Rules

The container should use a shared database with strict logical isolation.

Recommended rules:

- all host-owned tables use a reserved prefix such as `_cb_`
- app code cannot create or alter `_cb_*` tables directly
- business DDL is validated by the host
- system tables are versioned separately from business schema

This achieves the intended model:

- one SQLite file
- one logical app
- strong separation between platform state and business state

Without introducing multiple attached databases in the first version.

## Execution Model

The recommended first execution model is projection-based.

Flow:

1. Read authoritative content from SQLite
2. Build an execution snapshot from virtual files plus system catalog
3. Resolve dependencies using host-managed policy
4. Project required content to a temporary or working directory
5. Run from the projected directory
6. Map errors and file references back to virtual file paths

This supports both:

- development projection
- runtime projection

The key rule is that projected directories are disposable. If the SQLite content changes, the projection is invalidated and regenerated.

This avoids dual-truth problems.

## Why Projection First

Direct database-native execution is possible in theory, but it is not the right first step.

Projection-first is recommended because it:

- fits current JS/TS tooling better
- preserves AI and human editing workflows
- keeps debugging more practical
- avoids immediate reinvention of module loading, bundling, and resource resolution

Direct execution from SQLite may be explored later, but should not define the first container protocol.

## Dependency Model

Dependencies are the hardest part of this direction.

The recommended model is host-managed dependencies with dual representation.

### Editable Representation

Users and AI agents edit familiar dependency declarations through virtual files such as:

- `package.json`
- future app manifest files

### System Representation

The host stores normalized dependency state in catalog tables.

Suggested layers:

- declared dependencies
- resolved dependencies
- approved dependencies

This supports:

- familiar editing
- deterministic execution
- policy enforcement
- dependency caching

### Recommended Policy

Support a mixed model:

- the platform provides built-in capabilities by default
- apps may declare additional dependencies when needed
- the host resolves, validates, approves, caches, and installs them

The execution environment should trust resolved and approved dependency state, not raw user declarations.

### Dependency Risks

This area introduces real platform challenges:

- supply-chain risk
- license risk
- reproducibility
- cache invalidation
- cold-start costs
- offline portability limits

The design should assume that dependency control is a first-class subsystem, not an implementation detail.

## Concurrency Model

Using a single SQLite file for both app definition and app data is feasible, but not free.

The strongest fit is:

- local-first execution
- single-machine operation
- single app instance
- single-tenant hosting

This model is weaker for:

- many concurrent writers
- multiple independent mutation sources
- multi-tenant shared write-heavy hosting

Recommended operational stance:

- business writes are frequent, short, and prioritized
- app-definition writes are less frequent and more controlled
- expensive operations such as projection, rebuild, indexing, and schema evolution run through managed orchestration
- WAL mode should be assumed

## Atomic App Evolution

One of the biggest advantages of this design is that code, schema, and catalog updates can be committed atomically.

That means a single transaction can represent:

- source changes
- route updates
- schema changes
- migration records
- manifest updates

This is materially stronger than many directory-plus-database models.

However, the host should distinguish:

- ordinary business writes
- app evolution writes

Otherwise the platform loses semantic clarity about what kind of mutation just happened.

## Backup, Portability, and Recovery

This design is exceptionally strong for:

- whole-app backup
- cloning
- migration between machines
- snapshot sharing
- AI-driven version capture

But the platform must not treat “copy the file” as a full backup strategy during live operation.

Recommended requirements:

- use SQLite-safe backup or snapshot mechanisms
- validate container integrity before restore
- record container format version
- verify virtual file hashes
- support export of virtual files and business data for recovery
- support rebuilding projections from the container alone

The recovery path should be explicit from day one:

- export source-like content
- export schema and data
- rebuild the container
- rebuild projections and caches

## Sync and Merge Limits

Single-file distribution is easy.

Single-file merge is not.

This architecture should be treated as very strong for:

- copy
- backup
- publish
- deploy
- restore

And weak for:

- multi-master merge
- offline concurrent edits on multiple replicas
- fine-grained operational conflict resolution

If future requirements include collaborative merge, the platform will likely need either:

- container-level change logs
- higher-level operation journals
- or explicit single-writer rules

This should be documented as a deliberate trade-off, not hidden.

## Feasibility Assessment

### Technically Feasible

Yes.

This direction is technically feasible and can be made production-grade if the container protocol is designed deliberately.

### Best-Fit Use Cases

- local and desktop app execution
- single-app local development
- AI-driven app generation and iterative editing
- portable app backup and sharing
- single-tenant hosted app execution

### Hardest Areas

- dependency governance and reproducibility
- projection and debug mapping quality
- safe app evolution under concurrent business activity
- sync semantics beyond single-writer distribution
- long-term container schema evolution

## Recommended Path

The recommended path is:

### Phase 1. Define the container protocol

Specify:

- required `_cb_*` tables
- versioning rules
- virtual file semantics
- dependency state model
- projection fingerprinting
- isolation rules

### Phase 2. Build projection-based development and runtime

Support:

- project from SQLite into a working directory
- rebuild projection deterministically
- run from projection
- map errors back to virtual file paths

### Phase 3. Add host-managed dependency resolution

Support:

- declaration
- approval
- resolution
- caching
- lock-state persistence

### Phase 4. Add container-safe backup and recovery tools

Support:

- full backup
- restore
- export source and data
- integrity checking

### Phase 5. Evaluate deeper runtime integration

Only after projection-based execution is stable, evaluate:

- partial direct execution from SQLite
- reduced projection surface
- more native module/resource resolution

## Final Recommendation

Proceed with this direction as a new app container model.

The recommended implementation philosophy is:

- SQLite is the only source of truth
- source-like content is stored as virtual files
- system-readable state lives in protected catalog tables
- business data lives in normal app tables
- development and execution begin with projection-based workflows
- dependencies are host-managed and policy-controlled

This is aggressive enough to be strategically differentiated, but still realistic enough to build.

## Open Questions

- Which source types must be first-class virtual files in v1
- Which binary assets belong inside the container versus outside it
- How much dependency freedom should untrusted apps receive
- Whether business data snapshots need explicit export policy controls
- Whether future sync should be snapshot-only or log-based
