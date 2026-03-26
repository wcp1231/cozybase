## 1. 包初始化

- [x] 1.1 创建 `packages/pi-agent/` 目录结构，初始化 `package.json`（依赖 `@mariozechner/pi-agent-core`、`@mariozechner/pi-ai`），配置 `tsconfig.json`
- [x] 1.2 创建 `src/index.ts` 入口文件，预留公开 API 导出

## 2. 工具基础设施

- [x] 2.1 实现 `src/tools/path-utils.ts`：路径解析工具（相对路径 → 绝对路径，基于 cwd）
- [x] 2.2 实现 `src/tools/truncate.ts`：输出截断工具（行数/字节数上限，头部截断和尾部截断两种模式）

## 3. Coding Tools 移植

- [x] 3.1 实现 `src/tools/read.ts`：read 工具（文本文件带行号、图片 base64、offset/limit、pluggable ReadOperations）
- [x] 3.2 实现 `src/tools/bash.ts`：bash 工具（spawn 执行、流式输出、超时、abort、pluggable BashOperations）
- [x] 3.3 实现 `src/tools/edit.ts`：edit 工具（精确查找替换、模糊匹配回退、unified diff 输出、pluggable EditOperations）
- [x] 3.4 实现 `src/tools/write.ts`：write 工具（文件创建/覆写、自动创建父目录、pluggable WriteOperations）
- [x] 3.5 实现 `src/tools/grep.ts`：grep 工具（ripgrep 包装、gitignore、结果限制、pluggable GrepOperations）
- [x] 3.6 实现 `src/tools/find.ts`：find 工具（glob 模式查找、gitignore、pluggable FindOperations）
- [x] 3.7 实现 `src/tools/ls.ts`：ls 工具（目录列表、pluggable LsOperations）
- [x] 3.8 实现 `src/tools/index.ts`：工具注册表和工厂函数导出（`createCodingTools`、`createReadOnlyTools`、各单工具工厂）

## 4. 消息系统

- [x] 4.1 实现 `src/messages.ts`：自定义消息类型声明（BashExecutionMessage、CompactionSummaryMessage）和 `convertToLlm()` 转换管道

## 5. Auto-Compaction

- [x] 5.1 实现 `src/compaction.ts`：上下文压缩逻辑（消息分割、LLM 摘要调用、CompactionSummary 生成、失败降级为截断）

## 6. Auto-Retry

- [x] 6.1 实现 `src/auto-retry.ts`：可重试错误检测（正则匹配）、指数退避延迟计算、可中断等待

## 7. Provider 核心

- [x] 7.1 实现 `src/session.ts`：`PiAgentRuntimeSession`——Agent 创建与配置、事件订阅与映射（pi-agent-core AgentEvent → cozybase AgentEvent）、prompt/interrupt/close 生命周期
- [x] 7.2 在 `src/session.ts` 中集成 auto-compaction（reactive + proactive 触发、overflow 恢复重试）
- [x] 7.3 在 `src/session.ts` 中集成 auto-retry（错误检测、退避等待、agent.continue() 重试）
- [x] 7.4 在 `src/session.ts` 中实现 snapshot 导出/恢复（exportSnapshot、restoreSnapshot、providerKind 校验）
- [x] 7.5 在 `src/session.ts` 中实现 history projection（getHistory → StoredMessage[] 转换）
- [x] 7.6 实现 `src/query.ts`：`PiAgentQuery`——将 session 的 subscription 模型适配为 `AsyncIterable<AgentEvent>`
- [x] 7.7 实现 `src/provider.ts`：`PiAgentProvider`——双接口（`AgentRuntimeProvider.createSession()` + `AgentProvider.createQuery()`），capabilities 声明，isAvailable/dispose

## 8. 集成

- [x] 8.1 在 `packages/ai-runtime/src/index.ts` 中导出 `PiAgentProvider`，在 `packages/ai-runtime/package.json` 中添加 `@cozybase/pi-agent` 依赖
- [x] 8.2 修改 `packages/daemon/src/ai/bootstrap.ts`：注册 `PiAgentProvider`，为 `pi-agent` builder 配置添加 provider options factory
- [x] 8.3 修改 `packages/daemon/src/modules/settings/agent-config.ts`：`VALID_AGENT_PROVIDERS` 添加 `'pi-agent'`，`VALID_MODELS` 添加对应模型列表
- [x] 8.4 修改 `packages/daemon/src/modules/settings/operator-agent-config.ts`：`VALID_OPERATOR_AGENT_PROVIDERS` 添加 `'pi-agent'`，复用 pi-agent-core 的 model provider/API key 解析逻辑
- [x] 8.5 修改 `packages/daemon/src/ai/operator/runtime-config.ts`：为 `pi-agent` 添加 runtime 解析逻辑（toolMode、model 构建）
- [x] 8.6 在 `packages/ai-runtime/src/providers/pi-agent-core.ts` 添加 `@deprecated` 注释
- [x] 8.7 更新 `packages/ai-runtime/src/history-projection.ts`：为 `pi-agent` snapshot 添加 history projection 支持

## 9. 验证

- [x] 9.1 端到端验证：配置 `agent.provider = 'pi-agent'`，通过 UI chat panel 发送 prompt，确认工具调用、事件流、消息渲染正常
- [ ] 9.2 验证 auto-compaction：长对话触发压缩后会话继续正常工作
- [x] 9.3 验证 session 持久化：刷新页面后 session 恢复，历史消息正确显示
