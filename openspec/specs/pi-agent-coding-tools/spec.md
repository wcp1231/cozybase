# Pi Agent Coding Tools

## Purpose

Define the coding tool suite exported by `packages/pi-agent`, providing file operations, shell execution, and search capabilities that conform to `pi-agent-core`'s `AgentTool` interface with pluggable I/O operations.

## Requirements

### Requirement: 工具工厂函数导出

`packages/pi-agent` SHALL 导出工具工厂函数，允许 session 层按需选择工具组合。

- SHALL 导出以下单工具工厂函数：`createReadTool(cwd, options?)`、`createBashTool(cwd, options?)`、`createEditTool(cwd, options?)`、`createWriteTool(cwd, options?)`、`createGrepTool(cwd, options?)`、`createFindTool(cwd, options?)`、`createLsTool(cwd, options?)`
- SHALL 导出便捷组合函数：`createCodingTools(cwd, options?)` 返回 `[read, bash, edit, write]`，`createReadOnlyTools(cwd, options?)` 返回 `[read, grep, find, ls]`
- 每个工厂函数 SHALL 接受 `cwd`（工作目录）作为必需参数
- 每个工厂函数返回的工具 SHALL 符合 `@mariozechner/pi-agent-core` 的 `AgentTool` 接口

#### Scenario: 创建全套 coding tools

- **WHEN** session 层调用 `createCodingTools('/workspace/app')`
- **THEN** SHALL 返回包含 read、bash、edit、write 四个工具的数组
- **AND** 每个工具的文件操作 SHALL 以 `/workspace/app` 为基准解析相对路径

#### Scenario: 创建单个工具

- **WHEN** session 层调用 `createReadTool('/workspace/app')`
- **THEN** SHALL 返回单个 read 工具实例
- **AND** 该工具 SHALL 可直接传入 `AgentSessionSpec.nativeTools`

### Requirement: Pluggable Operations 接口

每个工具 SHALL 提供 `*Operations` 接口，允许替换底层 I/O 实现。

- `createReadTool` SHALL 接受 `options.operations` 包含 `readFile`、`access` 方法
- `createBashTool` SHALL 接受 `options.operations` 包含 `exec` 方法
- `createEditTool` SHALL 接受 `options.operations` 包含 `readFile`、`writeFile`、`access` 方法
- `createWriteTool` SHALL 接受 `options.operations` 包含 `writeFile`、`mkdir` 方法
- `createGrepTool` SHALL 接受 `options.operations` 包含 `isDirectory`、`readFile` 方法
- `createFindTool` SHALL 接受 `options.operations` 包含 `exists`、`glob` 方法
- `createLsTool` SHALL 接受 `options.operations` 包含 `readdir` 方法
- 未提供 operations 时 SHALL 使用默认的本地文件系统实现

#### Scenario: 使用自定义 operations 创建工具

- **WHEN** session 层调用 `createReadTool(cwd, { operations: { readFile: customReadFn } })`
- **THEN** 工具执行时 SHALL 调用 `customReadFn` 而非默认的 `fs.readFile`

#### Scenario: 使用默认 operations

- **WHEN** session 层调用 `createReadTool(cwd)` 不传 operations
- **THEN** 工具 SHALL 使用 Node.js `fs` 模块执行文件操作

### Requirement: Read 工具行为

Read 工具 SHALL 读取文件内容并返回文本或图片。

- SHALL 接受参数：`path`（必需）、`offset`（可选，起始行号）、`limit`（可选，读取行数）
- 文本文件 SHALL 返回带行号的内容，默认截断上限为 500 行或 32KB
- 图片文件（jpg, png, gif, webp）SHALL 返回 base64 编码的 `ImageContent`
- 路径 SHALL 支持相对路径（相对于 cwd）和绝对路径
- 文件不存在时 SHALL 返回错误信息

#### Scenario: 读取文本文件

- **WHEN** 工具以 `{ path: "src/index.ts" }` 调用
- **THEN** SHALL 返回文件内容（带行号前缀）
- **AND** 超过 500 行时 SHALL 截断并附带截断提示

#### Scenario: 读取图片文件

- **WHEN** 工具以 `{ path: "logo.png" }` 调用
- **THEN** SHALL 返回 `ImageContent`（base64 编码）

### Requirement: Bash 工具行为

Bash 工具 SHALL 执行 shell 命令并返回输出。

- SHALL 接受参数：`command`（必需）、`timeout`（可选，毫秒）
- SHALL 使用系统 shell 执行命令（通过 `spawn` 而非 `exec`）
- SHALL 支持流式输出更新（通过 `onUpdate` 回调）
- 输出 SHALL 截断上限为 500 行或 32KB（保留尾部）
- 超时时 SHALL 终止进程并返回超时错误
- 命令执行 SHALL 在 cwd 目录下进行
- SHALL 支持通过 `AbortSignal` 中断执行

#### Scenario: 执行简单命令

- **WHEN** 工具以 `{ command: "ls -la" }` 调用
- **THEN** SHALL 返回命令的 stdout 输出
- **AND** 返回内容 SHALL 包含 exit code

#### Scenario: 命令超时

- **WHEN** 工具以 `{ command: "sleep 100", timeout: 5000 }` 调用
- **THEN** SHALL 在 5 秒后终止进程
- **AND** SHALL 返回超时错误信息

#### Scenario: 中断执行

- **WHEN** 工具正在执行长时间命令且 `AbortSignal` 触发
- **THEN** SHALL 终止进程树并返回中断信息

### Requirement: Edit 工具行为

Edit 工具 SHALL 对文件执行精确的查找替换操作。

- SHALL 接受参数：`path`（必需）、`oldText`（必需，要替换的文本）、`newText`（必需，替换后的文本）
- SHALL 执行精确字符串匹配查找 `oldText`
- 精确匹配失败时 SHALL 尝试模糊匹配（忽略空白差异）
- 匹配成功时 SHALL 替换并返回 unified diff
- 文件不存在或匹配失败时 SHALL 返回错误信息
- SHALL 自动创建文件的备份（操作可逆）

#### Scenario: 精确替换成功

- **WHEN** 工具以 `{ path: "src/app.ts", oldText: "const x = 1", newText: "const x = 2" }` 调用
- **AND** 文件中存在精确匹配的 `const x = 1`
- **THEN** SHALL 替换文本并返回 unified diff

#### Scenario: 模糊匹配回退

- **WHEN** 精确匹配失败但存在空白差异的近似匹配
- **THEN** SHALL 使用模糊匹配执行替换
- **AND** SHALL 在返回中标注使用了模糊匹配

### Requirement: Write 工具行为

Write 工具 SHALL 创建或覆写文件。

- SHALL 接受参数：`path`（必需）、`content`（必需）
- 父目录不存在时 SHALL 自动创建
- SHALL 覆写已有文件或创建新文件

#### Scenario: 创建新文件

- **WHEN** 工具以 `{ path: "src/new-file.ts", content: "export const x = 1;" }` 调用
- **AND** 该文件不存在
- **THEN** SHALL 创建文件（包括必要的父目录）并写入内容

#### Scenario: 覆写已有文件

- **WHEN** 工具以目标为已有文件调用
- **THEN** SHALL 用新内容完全替换文件内容

### Requirement: Grep 工具行为

Grep 工具 SHALL 搜索文件内容。

- SHALL 接受参数：`pattern`（必需，正则表达式）、`path`（可选，搜索目录）、`glob`（可选，文件过滤）、`ignoreCase`（可选）、`literal`（可选）、`context`（可选，上下文行数）、`limit`（可选，匹配上限，默认 100）
- SHALL 优先使用 `ripgrep`（rg）执行搜索
- SHALL 尊重 `.gitignore` 规则
- 结果 SHALL 包含文件路径、行号和匹配内容

#### Scenario: 搜索代码模式

- **WHEN** 工具以 `{ pattern: "function\\s+handle", path: "src/" }` 调用
- **THEN** SHALL 返回所有匹配行及其文件路径和行号
- **AND** 结果数量 SHALL 不超过 limit 值

### Requirement: Find 工具行为

Find 工具 SHALL 按模式查找文件。

- SHALL 接受参数：`pattern`（必需，glob 模式）、`path`（可选，搜索根目录）、`limit`（可选，默认 1000）
- SHALL 尊重 `.gitignore` 规则
- 结果 SHALL 返回匹配文件的相对路径列表

#### Scenario: 查找 TypeScript 文件

- **WHEN** 工具以 `{ pattern: "**/*.ts", path: "src/" }` 调用
- **THEN** SHALL 返回 `src/` 下所有 `.ts` 文件路径

### Requirement: Ls 工具行为

Ls 工具 SHALL 列出目录内容。

- SHALL 接受参数：`path`（可选，默认 cwd）
- SHALL 返回目录下的文件和子目录列表

#### Scenario: 列出目录

- **WHEN** 工具以 `{ path: "src/" }` 调用
- **THEN** SHALL 返回 `src/` 目录下的所有条目

### Requirement: 工具输出截断

所有工具的输出 SHALL 有截断保护，防止过大的输出消耗 context。

- 文本输出 SHALL 默认在 500 行或 32KB 处截断
- 截断时 SHALL 在输出末尾附加截断提示（包括原始总行数/大小）
- Bash 工具 SHALL 保留尾部输出（截断头部），其他工具 SHALL 保留头部输出

#### Scenario: 大文件读取截断

- **WHEN** read 工具读取超过 500 行的文件
- **THEN** SHALL 返回前 500 行并附加截断提示

#### Scenario: 长命令输出截断

- **WHEN** bash 工具执行的命令输出超过 32KB
- **THEN** SHALL 保留最后 32KB 的输出并附加截断提示
