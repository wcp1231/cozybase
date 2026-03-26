## Why

当前 cozybase 的 `pi-agent-core` provider 仅是 `@mariozechner/pi-agent-core` Agent 类的薄包装，缺少核心 coding agent 能力——无内置文件操作工具、无上下文自动压缩、无错误自动重试、不支持 Builder/CozyBase 会话类型。需要实现一个功能完整的 `pi-agent` provider，作为可替代 codex 的内置 coding agent。

## What Changes

- 新增独立包 `packages/pi-agent/`，实现完整的 coding agent provider
- 新增 7 个内置 coding tools（read, bash, edit, write, grep, find, ls），从 `pi-mono/packages/coding-agent` 移植并适配
- 实现双接口（`AgentRuntimeProvider` + `AgentProvider`），支持 Builder、Operator、CozyBase 全部会话类型
- 实现上下文自动压缩（auto-compaction），防止 context overflow
- 实现错误自动重试（auto-retry），处理 429/5xx/overloaded 等可恢复错误
- 实现自定义消息类型（BashExecution, CompactionSummary 等）及 `convertToLlm()` 转换管道
- Provider 同时接受 native tools 和 MCP configs，工具由 session spec opt-in 选择
- System prompt 直接接受 session spec 提供，provider 不做额外增强
- 在 `packages/ai-runtime` 注册新 provider（kind: `pi-agent`）
- 在 agent-config 和 operator-agent-config 中添加 `pi-agent` 为有效 provider 选项
- 保留旧 `pi-agent-core` provider 并标记 deprecated

## Capabilities

### New Capabilities

- `pi-agent-coding-tools`: 7 个内置 coding tools 的定义、接口、pluggable operations 模式及行为规范
- `pi-agent-provider`: pi-agent provider 的双接口实现、事件映射、session 生命周期、auto-compaction、auto-retry、snapshot/restore

### Modified Capabilities

- `operator-llm-settings`: 添加 `pi-agent` 作为有效的 `operator.agent_provider` 选项，与现有 `pi-agent-core`、`codex`、`claude-code` 并列

## Impact

- **新增包**: `packages/pi-agent/`（依赖 `@mariozechner/pi-agent-core`、`@mariozechner/pi-ai`）
- **修改包**: `packages/ai-runtime/`（注册新 provider、导出类型）、`packages/daemon/`（bootstrap 注册、agent-config 添加选项）
- **外部依赖**: 无新增外部依赖，复用现有 `pi-agent-core` 和 `pi-ai`
- **向后兼容**: 旧 `pi-agent-core` provider 保留不删除，现有配置继续工作
