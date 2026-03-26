## Context

Cozybase 的 AI agent 系统采用 provider 抽象层，当前有三个 provider：`claude`（Claude Code SDK）、`codex`（OpenAI Codex SDK）、`pi-agent-core`（pi-agent-core Agent 薄包装）。前两者是外部进程/SDK 驱动的成熟 coding agent，具备完整的文件操作、上下文管理等能力。`pi-agent-core` 仅做事件映射，无任何 coding 能力。

参考实现 `pi-mono/packages/coding-agent` 包含完整的 coding agent（~2800 行 AgentSession + 7 个工具 + compaction + retry），但其中包含大量不需要的功能（TUI、session branching、themes、extension system、settings management）。需要从中提取核心能力，构建适配 cozybase provider 接口的精简版本。

### 约束

- 底层必须基于 `@mariozechner/pi-agent-core`（当前已是 `^0.13.0` 依赖）
- 必须符合 cozybase 的 `AgentRuntimeProvider` + `AgentProvider` 双接口
- 工具 opt-in 由 session spec 控制，provider 不强制绑定任何工具
- System prompt 由 session spec 提供，provider 透传

## Goals / Non-Goals

**Goals:**

- 提供功能完整的 coding agent provider，能替代 codex 用于所有会话类型（Builder、Operator、CozyBase）
- 移植 7 个经过验证的 coding tools（read, bash, edit, write, grep, find, ls）
- 实现 auto-compaction 防止 context overflow 导致会话中断
- 实现 auto-retry 应对 LLM API 的瞬时故障
- 保持与 cozybase 现有 agent 事件系统、session 持久化、history projection 的完全兼容

**Non-Goals:**

- 不实现 TUI/Interactive Mode（cozybase 有自己的 UI chat panel）
- 不实现 session branching/tree navigation（cozybase 使用线性会话）
- 不实现 themes 系统
- 不实现 extension system（cozybase 有自己的扩展机制）
- 不实现 settings management（复用 cozybase 的 workspace settings）
- 不实现 skill/prompt template 系统
- 不在 provider 内部处理 MCP 协议（MCP 桥接由 session 层负责）

## Decisions

### Decision 1: 独立包 `packages/pi-agent/`

**选择**: 创建独立包而非在 `ai-runtime` 中添加子目录。

**理由**: 新 provider 包含 7 个工具实现 + compaction + retry + 消息管道，代码量约 2500 行。现有 provider（claude-code.ts、codex.ts、pi-agent-core.ts）各自仅 200-400 行，全部是单文件。将大量工具实现代码放入 `ai-runtime` 会污染该包的职责边界。独立包可以：
- 独立管理工具的单元测试
- 清晰的依赖边界（仅依赖 `pi-agent-core` 和 `pi-ai`）
- `ai-runtime` 只需 re-export provider class

**备选方案**: 在 `ai-runtime/src/providers/pi-agent/` 下创建子目录。优点是不增加包数量，缺点是 ai-runtime 膨胀且职责混杂。

### Decision 2: 双接口实现策略

**选择**: 原生实现 `AgentRuntimeProvider`（subscription-based），通过 `PiAgentQuery` adapter 提供 `AgentProvider`（async-iterable）。

**理由**: `pi-agent-core` 的 `Agent` 类天然是事件驱动的（`subscribe(listener)`），与 `AgentRuntimeProvider` 的 subscription 模型完美匹配。`AgentProvider` 的 async-iterable 模型需要额外适配。

```
AgentRuntimeProvider (原生)              AgentProvider (适配)
  createSession(spec)                      createQuery(config)
    → PiAgentRuntimeSession                  → PiAgentQuery
        subscribes to Agent events               wraps session into AsyncIterable
```

`PiAgentQuery` 实现思路：内部创建一个临时 `PiAgentRuntimeSession`，订阅其事件，通过 `AsyncGenerator` yield 给消费者。query 结束时自动 close session。

**备选方案**: 用 `QueryBackedRuntimeSession` 反向适配（先实现 AgentProvider，再适配为 RuntimeSession）。缺点是 Agent 的事件模型需要先转成 async-iterable 再转回 subscription，多一层不必要的转换。

### Decision 3: 工具 Opt-in + 工厂函数导出

**选择**: Provider 不内置任何默认工具。工具通过工厂函数导出，由 session 层选择组合后通过 `spec.nativeTools` 传入。

```typescript
// packages/pi-agent/src/tools/index.ts 导出
export function createCodingTools(cwd: string, options?): AgentTool[]
export function createReadOnlyTools(cwd: string, options?): AgentTool[]
export function createReadTool(cwd: string, options?): AgentTool
export function createBashTool(cwd: string, options?): AgentTool
// ... 每个工具单独可选
```

**理由**: 不同会话类型需要不同工具集——Builder 需要全套 coding tools + cozybase MCP 工具，Operator 可能只需要 read-only tools + 业务工具。Opt-in 模式让 session 层拥有完全控制权。

**备选方案**: Provider 内置默认 coding tools，可通过配置关闭。缺点是默认行为耦合，且与现有 codex/claude-code 的工具配置模式不一致。

### Decision 4: 工具移植保留 Pluggable Operations 模式

**选择**: 每个工具保留 `*Operations` 接口，默认实现使用本地文件系统。

```typescript
interface EditOperations {
  readFile: (path: string) => Promise<Buffer>;
  writeFile: (path: string, content: string) => Promise<void>;
  access: (path: string) => Promise<void>;
}

function createEditTool(cwd: string, options?: { operations?: Partial<EditOperations> }): AgentTool
```

**理由**: 这是 coding-agent 中经过验证的模式。虽然 cozybase 当前只需本地执行，但保留接口不增加复杂度（默认参数即可），且为未来远程执行（SSH/container sandbox）预留扩展点。

### Decision 5: Auto-compaction 简化实现

**选择**: 移植 coding-agent 的 compaction 核心逻辑，去除 branch summary、extension hooks。

触发条件：
1. **Reactive**: LLM 返回 context overflow error → 立即压缩 + 重试
2. **Proactive**: token 使用量超过 `contextWindow - reserveTokens` 阈值 → 下次 prompt 前压缩

压缩流程：
1. 保留最近 N tokens 的消息（`keepRecentTokens`，默认 20000）
2. 将老消息发送给 LLM 生成摘要
3. 用 `CompactionSummaryMessage` 替换老消息
4. 调用 `agent.replaceMessages()` 更新上下文

**理由**: coding-agent 的 compaction 经过生产验证，核心算法可靠。去除分支摘要（因为不支持 branching）和 extension hooks（cozybase 有自己的扩展机制）后，逻辑大幅简化。

### Decision 6: Auto-retry 指数退避

**选择**: 移植 coding-agent 的 retry 逻辑。

可重试错误匹配（正则）：
```
/overloaded|rate.?limit|too many requests|429|500|502|503|504|
service.?unavailable|server error|internal error|connection.?error|
connection.?refused|fetch failed|reset before headers/i
```

退避策略：`baseDelayMs * 2^(attempt-1)`，默认 2s → 4s → 8s，最多 3 次。Context overflow 不属于可重试错误（由 compaction 处理）。

### Decision 7: 事件映射与 History Projection

**选择**: 复用现有 `pi-agent-core` provider 的事件映射逻辑（`agent_start` → `conversation.run.started` 等），补充 thinking events 支持。

History projection 保持与现有 `pi-agent-core` 兼容的消息格式，使得 `RuntimeSessionStore` 和 `history-projection.ts` 中的 `projectPiAgentCoreHistory()` 可以直接复用。

Snapshot 格式：`{ messages: AgentMessage[], compactionState?: {...} }`，与现有 pi-agent-core snapshot 向前兼容。

### Decision 8: Provider 注册与配置集成

**选择**: 新 provider kind 为 `pi-agent`，与 `pi-agent-core` 共存。

```typescript
// bootstrap.ts
providerRegistry.register(new PiAgentCoreProvider());  // deprecated, 保留兼容
providerRegistry.register(new PiAgentProvider());       // 新 provider
```

配置集成：
- `agent-config.ts`: `VALID_AGENT_PROVIDERS` 添加 `'pi-agent'`
- `operator-agent-config.ts`: `VALID_OPERATOR_AGENT_PROVIDERS` 添加 `'pi-agent'`
- 默认 provider 暂不变更（Builder 默认 `claude`，Operator 默认 `pi-agent-core`），待验证稳定后再切换

## Risks / Trade-offs

**[工具行为差异]** → 移植工具时可能因环境差异（如 `ripgrep`/`fd` 二进制是否存在）导致行为不一致。**缓解**: 工具内做优雅降级（如 grep 工具在无 rg 时回退到 Node.js 实现），并在 `isAvailable()` 中检查依赖。

**[Compaction 质量]** → 自动摘要依赖 LLM 质量，可能丢失关键上下文。**缓解**: 保留足够的 `keepRecentTokens`（默认 20000），且摘要失败时不阻塞会话（降级为截断老消息）。

**[双 pi-agent provider 共存]** → `pi-agent-core` 和 `pi-agent` 同时存在可能导致用户混淆。**缓解**: `pi-agent-core` 标记 deprecated，文档引导迁移，配置 UI 中隐藏旧选项。

**[Snapshot 兼容性]** → 新 provider 的 snapshot 格式如果与旧的不兼容，已有持久化 session 无法恢复。**缓解**: snapshot 使用不同的 `providerKind` 标识（`pi-agent` vs `pi-agent-core`），restore 时按 kind 分派，互不影响。

**[MCP 工具暂无原生支持]** → Provider 本身不处理 MCP 协议，依赖 session 层将 MCP tools 桥接为 native tools。如果 session 层未实现桥接，则 MCP 工具不可用。**缓解**: 这是有意的设计选择，Builder session 可先用 native 版本的 cozybase tools（参考 Operator 的 `createOperatorTools` 模式），MCP 桥接作为后续增强。
