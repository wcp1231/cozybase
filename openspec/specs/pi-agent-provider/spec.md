# Pi Agent Provider

## Purpose

Define the `PiAgentProvider` runtime provider that wraps `pi-agent-core` Agent into the cozybase agent runtime system, providing session management, event mapping, auto-compaction, auto-retry, and snapshot/restore capabilities.

## Requirements

### Requirement: Provider 注册与基本信息

`PiAgentProvider` SHALL 以 kind `pi-agent` 注册到 `AgentProviderRegistry`。

- `kind` SHALL 为 `'pi-agent'`
- `capabilities.toolModes` SHALL 包含 `['native', 'none']`
- `capabilities.supportsResume` SHALL 为 `true`
- `capabilities.supportsWorkingDirectory` SHALL 为 `true`
- `capabilities.supportsContextTransform` SHALL 为 `true`
- `capabilities.supportsHistoryProjection` SHALL 为 `true`
- `isAvailable()` SHALL 始终返回 `true`（无外部进程依赖）

#### Scenario: Provider 注册

- **WHEN** daemon 启动并执行 `providerRegistry.register(new PiAgentProvider())`
- **THEN** `providerRegistry.require('pi-agent')` SHALL 返回该 provider 实例

### Requirement: 双接口实现

`PiAgentProvider` SHALL 同时实现 `AgentRuntimeProvider` 和 `AgentProvider` 接口。

- `createSession(spec: AgentSessionSpec)` SHALL 返回 `PiAgentRuntimeSession` 实例
- `createQuery(config: AgentQueryConfig)` SHALL 返回 `PiAgentQuery` 实例（`AsyncIterable<AgentEvent>`）
- 两个接口 SHALL 使用相同的底层 Agent 逻辑，行为一致

#### Scenario: 作为 Builder provider 使用

- **WHEN** Builder session 调用 `provider.createQuery(config)` 并通过 `QueryBackedRuntimeSession` 适配
- **THEN** SHALL 正常工作，产出 `AgentEvent` 流

#### Scenario: 作为 Operator provider 使用

- **WHEN** Operator session 调用 `provider.createSession(spec)`
- **THEN** SHALL 返回可用的 `AgentRuntimeSession` 实例

### Requirement: Session 创建与 Agent 初始化

`PiAgentRuntimeSession` SHALL 基于 `AgentSessionSpec` 创建和配置底层 `Agent` 实例。

- SHALL 使用 `spec.systemPrompt` 设置 Agent 的 system prompt（直接透传，不做增强）
- SHALL 使用 `spec.model` 设置 Agent 的 model
- SHALL 使用 `spec.cwd` 设置工具的工作目录
- SHALL 将 `spec.nativeTools` 中的工具设置到 Agent（当 `spec.toolMode` 为 `'native'` 时）
- `spec.toolMode` 为 `'none'` 时 SHALL 不设置任何工具
- SHALL 通过 `spec.providerOptions.getApiKey` 获取 API key

#### Scenario: 使用 native tools 创建 session

- **WHEN** `createSession({ toolMode: 'native', nativeTools: [...], systemPrompt: '...', model: '...' })` 被调用
- **THEN** SHALL 创建 Agent 实例，配置提供的 system prompt、model 和 tools

#### Scenario: 无工具模式

- **WHEN** `createSession({ toolMode: 'none' })` 被调用
- **THEN** Agent SHALL 不携带任何工具，仅进行对话

### Requirement: 事件映射

Session SHALL 将 `pi-agent-core` 的 `AgentEvent` 映射为 cozybase 的 `AgentEvent`。

- `agent_start` SHALL 映射为 `conversation.run.started`
- `agent_end` SHALL 映射为 `conversation.run.completed`
- `message_start` SHALL 映射为 `conversation.message.started`（role 根据消息内容区分 `'assistant'` 或 `'thinking'`）
- `message_update` 的文本增量 SHALL 映射为 `conversation.message.delta`
- `message_end` SHALL 映射为 `conversation.message.completed`
- `tool_execution_start` SHALL 映射为 `conversation.tool.started`（包含 `toolName` 和 `input`）
- `tool_execution_end` SHALL 映射为 `conversation.tool.completed`（包含 `summary`）
- Agent 错误 SHALL 映射为 `conversation.error`

#### Scenario: 完整的事件流

- **WHEN** 用户发送 prompt 且 Agent 调用一个工具后返回文本
- **THEN** 事件流 SHALL 依次为：`run.started` → `message.started` → `message.delta`(s) → `tool.started` → `tool.completed` → `message.started` → `message.delta`(s) → `message.completed` → `run.completed`

#### Scenario: Thinking 消息事件

- **WHEN** Agent 返回包含 thinking 内容的消息
- **THEN** SHALL 发出 `conversation.message.started` 和 `conversation.message.delta`，role 为 `'thinking'`

### Requirement: Prompt 与 Interrupt

Session SHALL 支持发送 prompt 和中断正在执行的 agent。

- `prompt(text)` SHALL 将用户文本构建为 `UserMessage` 并调用 `agent.prompt()`
- 多次并发调用 `prompt()` SHALL 抛出错误（同一时间只能有一个活跃 prompt）
- `interrupt()` SHALL 调用 `agent.abort()` 终止当前执行
- `close()` SHALL 释放 Agent 和所有资源

#### Scenario: 正常 prompt

- **WHEN** session 调用 `prompt("修复这个 bug")`
- **THEN** SHALL 触发 Agent 执行并通过订阅者发出事件流

#### Scenario: 中断执行

- **WHEN** session 正在处理 prompt 时调用 `interrupt()`
- **THEN** Agent SHALL 在当前工具执行完成后停止
- **AND** SHALL 发出 `conversation.run.completed` 事件

### Requirement: Auto-Compaction

Session SHALL 在上下文接近溢出时自动压缩历史消息。

- **Reactive 触发**: 当 LLM 返回 context overflow 错误时，SHALL 立即执行压缩并重试
- **Proactive 触发**: 当 token 使用量超过 `contextWindow - reserveTokens`（默认 16384）时，SHALL 在下次 prompt 前执行压缩
- 压缩流程 SHALL 保留最近 `keepRecentTokens`（默认 20000）tokens 的消息
- 被压缩的消息 SHALL 通过 LLM 生成摘要，替换为 `CompactionSummaryMessage`
- 压缩后 SHALL 调用 `agent.replaceMessages()` 更新 Agent 上下文
- Context overflow 触发的压缩 SHALL 在完成后自动调用 `agent.continue()` 重试
- 压缩失败时 SHALL 降级为截断老消息（不生成摘要），不阻塞会话

#### Scenario: Context overflow 自动恢复

- **WHEN** LLM 返回 context overflow 错误
- **THEN** session SHALL 自动执行压缩
- **AND** 压缩完成后 SHALL 自动重试被中断的 LLM 调用
- **AND** 重试 SHALL 最多执行一次（防止无限循环）

#### Scenario: Proactive 压缩

- **WHEN** prompt 执行完成后 token 使用量超过阈值
- **THEN** 下次 `prompt()` 调用前 SHALL 先执行压缩
- **AND** 压缩完成后再发送新的 prompt

#### Scenario: 压缩失败降级

- **WHEN** 压缩过程中 LLM 摘要调用失败
- **THEN** SHALL 截断最老的消息（不生成摘要）
- **AND** 会话 SHALL 继续可用

### Requirement: Auto-Retry

Session SHALL 对可恢复的 LLM 错误自动重试。

- 可重试错误 SHALL 包括：HTTP 429、500、502、503、504、overloaded、rate limit、connection error、fetch failed
- Context overflow 错误 SHALL NOT 被视为可重试错误（由 compaction 处理）
- 重试策略 SHALL 使用指数退避：`baseDelayMs * 2^(attempt-1)`，默认 baseDelayMs=2000
- 最大重试次数 SHALL 默认为 3 次
- 每次重试 SHALL 移除错误消息后调用 `agent.continue()`
- 重试期间 SHALL 可通过 `interrupt()` 取消

#### Scenario: Rate limit 自动重试

- **WHEN** LLM 返回 HTTP 429 错误
- **THEN** session SHALL 等待 2 秒后自动重试
- **AND** 若再次失败 SHALL 等待 4 秒后重试
- **AND** 第三次失败后 SHALL 放弃重试并发出 `conversation.error` 事件

#### Scenario: 重试期间中断

- **WHEN** session 正在等待重试延迟时调用 `interrupt()`
- **THEN** SHALL 取消等待并立即停止

### Requirement: Snapshot 与 Restore

Session SHALL 支持状态快照导出和恢复，用于 session 持久化。

- `exportSnapshot()` SHALL 返回 `ProviderSessionSnapshot`，包含 `providerKind: 'pi-agent'`
- Snapshot state SHALL 包含 Agent 的 `messages` 数组和 compaction 状态
- `restoreSnapshot(snapshot)` SHALL 恢复 Agent 的消息状态和 compaction 状态
- Restore 时 SHALL 验证 `snapshot.providerKind === 'pi-agent'`，不匹配时抛出错误
- Snapshot 格式 SHALL 与 `pi-agent-core` 的 snapshot 独立（不同的 providerKind）

#### Scenario: 导出和恢复 session

- **WHEN** session 经过多轮对话后调用 `exportSnapshot()`
- **AND** 创建新 session 后调用 `restoreSnapshot(snapshot)`
- **THEN** 新 session SHALL 包含之前的完整对话历史
- **AND** 可继续接收新的 prompt

### Requirement: History Projection

Session SHALL 支持将内部消息格式投影为 `StoredMessage[]`。

- `getHistory()` SHALL 返回 `StoredMessage[]` 格式的消息历史
- User 消息 SHALL 映射为 `{ role: 'user', content: text }`
- Assistant 消息 SHALL 映射为 `{ role: 'assistant', content: text }`
- Tool result 消息 SHALL 映射为 `{ role: 'tool', toolName, status: 'done', summary }`
- CompactionSummary 消息 SHALL 不出现在 history 中（内部状态）

#### Scenario: 多轮对话的 history projection

- **WHEN** session 经过 user → assistant → tool → assistant 的对话后调用 `getHistory()`
- **THEN** SHALL 返回 4 条 `StoredMessage`，role 分别为 `user`、`assistant`、`tool`、`assistant`

### Requirement: 消息类型与 convertToLlm 管道

Session SHALL 支持自定义消息类型并通过 `convertToLlm()` 转换为 LLM 可理解的格式。

- SHALL 支持 `BashExecutionMessage`（role: `bashExecution`）——bash 执行结果的结构化消息
- SHALL 支持 `CompactionSummaryMessage`（role: `compactionSummary`）——压缩摘要消息
- `convertToLlm()` SHALL 将 `BashExecutionMessage` 转换为 user role 的文本消息
- `convertToLlm()` SHALL 将 `CompactionSummaryMessage` 转换为带特定前缀/后缀的 user role 消息
- 标准消息（user、assistant、toolResult）SHALL 直接透传

#### Scenario: BashExecution 消息转换

- **WHEN** Agent 上下文包含 `BashExecutionMessage`
- **THEN** `convertToLlm()` SHALL 将其转为 `{ role: "user", content: [{ type: "text", text: "..." }] }` 格式
- **AND** 文本内容 SHALL 包含命令、输出和 exit code

### Requirement: Agent Config 集成

`pi-agent` SHALL 作为有效的 agent provider 选项添加到 Builder 和 Operator 配置中。

- `agent-config.ts` 的 `VALID_AGENT_PROVIDERS` SHALL 包含 `'pi-agent'`
- `operator-agent-config.ts` 的 `VALID_OPERATOR_AGENT_PROVIDERS` SHALL 包含 `'pi-agent'`
- `pi-agent` 使用时 SHALL 复用 `pi-agent-core` 的 model provider 和 API key 解析逻辑（通过 `pi-ai`）
- 默认 provider 暂不变更（Builder 默认 `claude`，Operator 默认 `pi-agent-core`）

#### Scenario: 选择 pi-agent 作为 Builder provider

- **WHEN** 用户配置 `agent.provider = 'pi-agent'`
- **THEN** daemon SHALL 使用 `PiAgentProvider` 创建 Builder session
- **AND** session SHALL 支持 `createQuery()` 和 `createSession()` 两种接口

#### Scenario: 选择 pi-agent 作为 Operator provider

- **WHEN** 用户配置 `operator.agent_provider = 'pi-agent'`
- **THEN** daemon SHALL 使用 `PiAgentProvider` 创建 Operator session
