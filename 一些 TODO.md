# 一些 TODO

一个 sqlite 一个 app，数据、代码、样式全在 sqlite 里


2. 多语言支持，允许用户选择界面语言，APP 也可以根据用户的语言环境来显示不同的内容

3. 支持自定义端口

3. 创建和修改 APP 的时候支持自定义图片素材
需要考虑交互模式，就算在 draft 页面内也提供编辑模式？


10. 把用户管理 等功能也作为一个 APP 来实现，用户管理 APP 可以调用鉴权接口来实现用户的增删改查等功能。
依赖 capability-registration



50. 支持抓取 X 小红书之类的平台？或者说通过 AI 抓取后存储到平台里

60. 增加 workflow？或者用多个页面来处理和查看 workflow 不同阶段的数据
比如抓取数据并汇总处理的功能，可以不同页面展示不同阶段的结果，方便用户查看和定位问题


100. 支持 programmatic function calling，允许 Agent 直接调用函数来调用多个定义好的 functions


2. create_app 里会有 functions/hello.ts 模版文件，可能可以考虑去掉。


4. execute_sql 这个工具是否需要支持执行多条 sql ？
5. 添加 rename_app 的工具，允许 AI Agent 重命名 APP。导致现在 Agent 通过 delete_app 来重命名。delete_app 这个工具的使用也得规范一下。

8. 添加 set_env 这个工具，允许 AI Agent 设置 APP 的一些配置，比如第三方 API 的 key 等等。
允许在代码中使用 env 变量获取配置
可以在 console 页面配置

9. UI 样式更好看？
JSON-to-UI 是否支持级联选项？比如 第一个 Select 选了 B 才会出现 第二个 Select field？

10. 为什么需要 /ui 接口，为什么不是 daemon 内部获取 JSON-to-UI 数据后处理？
现在通过 /api/v1/apps/baby-allergy 获取 app 数据是会包含 files 列表，可以优化。

11. 提供一些 questions tools，允许向用户提问

14. 支持 Chart 图表组件，允许用户通过图表来更直观地展示数据。


15. Console 页面数据库功能优化
现在进行 Console 页面内数据库功能的优化，现在数据库表格只有查询功能，无法进行增删改等操作，现在添加支持。
改动如下：
1. 在数据库表格的每一行添加编辑和删除按钮，允许用户直接在表格内编辑和删除数据。
2. 添加一个「新增数据」按钮，允许用户通过弹窗的形式添加新的数据记录。
3. 在编辑和新增数据的弹窗中，提供一个表单，允许用户输入数据的各个字段，并且在提交时进行数据验证，确保输入的数据格式正确。
4. 在删除数据时，添加一个确认弹窗，避免用户误操作导致数据丢失。
5. 在表格的顶部添加一个搜索框，允许用户通过关键词搜索数据记录，方便用户快速找到需要的数据。
6. 在表格的顶部添加一个分页功能，允许用户设置每页显示的数据条数，并且可以通过分页按钮来切换页面，方便用户浏览大量数据记录。
8. 在表格的顶部添加一个批量操作功能，允许用户选择多条数据记录进行批量删除或批量编辑，提升用户的操作效率。
9. 在表格的顶部添加一个排序功能，允许用户通过点击表头来对数据记录进行升序或降序排序，方便用户按照特定的字段来查看数据。
10. 在表格的顶部添加一个过滤功能，允许用户通过选择特定的条件来过滤数据记录，方便用户快速找到符合条件的数据。


17. 需要优化 API 接口设计



与其做一个 workflow 不如像 skills creator 那样，让 agent 自己回顾历史，总结出一个执行脚本从而复用。




现在 agent providers 里的 pi-agent-core 实现太简单了，完全无法使用，需要重新实现一个 pi-agent provider 能作为 coding agent 来使用。
这个 coding agent 可以参考 `/Users/wenchunpeng/Hack/nodejs/pi-mono/packages/coding-agent` 来实现，但有些功能需要调整和优化，比如：
1. 不需要 Interactive Mode，因为只会在 cozybase 内通过代码来使用，不需要 TUI、web 等交互模式。
2. 不需要 Session Branching 功能
3. 不需要 Themes

总的来说就是一个内部实现的可以替代 codex agent 的 coding agent，使用的时候通过 cozybase 的 UI chat panel 来使用，但要有基本的 coding agent 能力。
帮我分析一下那个代码库，看看应该如何参考和设计这个 coding agent，并给出实现提案。


Q1: Should built-in coding tools always be available, or configurable?
Built-in tools are opt-in; the session spec decides which tools to include

Q2: How to handle the cozybase MCP server integration?
C: Accept both native tools AND MCP configs, merging them

Q3: System prompt strategy?
A: Accept the system prompt as-is from the session spec

Q4: Should it be pi-agent or pi-coding-agent as the provider kind?
pi-agent — shorter, positions it as THE pi-agent provider

1. Separate package (packages/pi-agent/)

2. The tool integration strategy (built-in + MCP supplementary)

3. Provider kind naming (pi-agent)

4. 后续用中文和我沟通


3. 明确 seeds 的作用用于测试，如果需要添加初始数据应该通过 migrations 来添加，而不是 seeds。
去掉 seeds 目录










这是一个专门操作小红书网站的 Chrome 插件，通过某种方式监听到 server 到指令并进行小红书网站的操作，比如跳转到某个页面，输入关键词进行搜索，或者抓取某个页面的数据等功能。
帮我逆向分析一下是怎么实现的，并且给出一个实现提案。





DEMO


我想创建一个记录婴儿过敏源的记录工具，列出常见的过敏源，允许用户点击过敏源记录婴儿是否对其过敏，过敏程度，过敏反应等信息。



我想创建一个简单的家庭物资管理工具，允许用户记录家庭物资的名称、数量、购买日期、过期日期等信息，并且可以设置提醒功能，当物资快过期或者数量不足时提醒用户。



比如现在有记账 APP 和物资管理 APP，那么可以支持输入一个购买记录后，同时更新记账 APP 的数据和物资管理 APP 的数据
或者说有日程 APP 和 记账 APP，那么可以支持输入一个日程记录（机票、酒店等）后，同时更新日程 APP 的数据和记账 APP 的数据







从项目的 README 可以看出这是一个 OpenClaw 的多 Agent 协作框架，描述和设计多 Agent 之间协作的机制和流程。
我希望你帮我分析一下这个项目所设计的多 Agent 之间的流程和机制，注意：流程 和 机制 分别进行分析。

因为在我的理解里，流程是灵活的，可以根据每个人的需求和实际场景进行调整和优化；而机制则是相对固定的，可以直接参考和使用的。
我希望对机制分析的结果可以作为基石；对流程分析的结果可以作为参考，以此来设计满足我需求和场景的多 Agent 协作流程。



目前我尝试使用 Slack 并且每个 agent 一个 Bot，然后考虑使用 A2A 权限矩阵来控制 agent 之间沟通的权限。
我目前比较好奇的是： Closeout 模板、Ops 审计、知识沉淀 这几方面，这似乎是协作流程的重要组成。
比如我现在不清楚这个 知识沉淀是如何实现和工作的，沉淀的结果如何在后续被使用。






抓取小红书个人页的信息，包括个人简介和个人笔记列表。需要参数 {{user_id}} 来指定要抓取的用户。


等待页面加载




codex resume 019d27e7-6f96-7ee2-9266-642359d6982d
