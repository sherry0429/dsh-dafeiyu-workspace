# 测试报告：云·大肥鱼工作区（dsh-dafeiyu-workspace）2.3.1

## 1. 概述

本次为 `workspace-calendar/` 插件编写并执行了自动化测试，覆盖插件的宿主端（HTTP API、状态持久化、Git 仓库/分支/worktree 管理、GitHub/GitLab 集成、大肥鱼日历 TODO）与客户端（模块加载、状态存储、请求封装、插槽注册、8 种语言词典、样式与清单）。

- 测试日期：2026-12-25
- 测试对象：`workspace-calendar`（npm 包 `dsh-dafeiyu-workspace`，版本 `2.3.1`）
- 测试方式：自动化测试（Node.js 内置测试运行器），离线、可重复执行
- 测试命令：在 `workspace-calendar/` 下执行 `npm test`
- 输出结果：**70 个测试用例，70 通过，0 失败，0 跳过**（总耗时约 208.9 秒）

## 2. 测试环境

| 项目 | 版本 / 说明 |
| --- | --- |
| 操作系统 | Windows（x64） |
| Node.js | v22.16.0 |
| Git | 2.52.0.windows.1 |
| DSH | Desktop profile（插件运行于 DSH 2.x 宿主接口模型） |
| 测试运行器 | `node --test`（Node 内置测试框架） |
| 外部依赖 | 无网络依赖：GitHub / GitLab REST 由内置 Mock 模拟；Git 操作使用真实临时仓库与真实 `git` 进程 |

## 3. 测试策略与实现

测试采用“真实核心 + 受控外部服务”的方式：

1. **宿主运行环境**：`test/helpers/harness.mjs` 构造一个最小 DSH 宿主（workspace registry、session 持久化、凭据库、configEditor、事件总线、HTTP 路由表），让插件通过真实的 `apply(ctx, config)` 入口启动，并通过已注册的真实 HTTP 路由处理请求。状态文件写入临时目录，不触碰用户真实工作区。
2. **Git 行为**：创建真实临时 Git 仓库、真实 worktree、真实 bare 远程仓库，执行真实的 `init / add / commit / branch / worktree / push` 等操作，验证仓库初始化、文档与 `.dsh-cloud.json` 标记、分支与 worktree 生命周期、清理与推送。
3. **GitHub / GitLab API**：`test/helpers/github.mjs` 实现内存 GitHub REST 服务（用户、组织、仓库创建/删除/搜索、Contents API、Pull Request），并模拟 GitLab Merge Request 接口，用于验证仓库创建、复用、标记识别、恢复与冲突处理。
4. **客户端**：`test/helpers/client-loader.mjs` 在 Node 中以 `window.__ModuleLoader__` 模拟 DSH 浏览器模块加载器，真实执行全部 `client*.js` 工厂函数，并以轻量 React 桩验证模块导出、状态存储、请求错误格式化、插槽注册、词典与样式。

测试文件均不依赖网络，也不修改仓库外的用户数据。

## 4. 测试结果汇总

| 测试文件 | 用例数 | 通过 | 失败 | 覆盖范围 |
| --- | ---: | ---: | ---: | --- |
| `test/client.test.mjs` | 8 | 8 | 0 | 客户端模块加载、Store、请求封装、插槽注册、词典、样式、locale/package 清单 |
| `test/host-config.test.mjs` | 11 | 11 | 0 | 配置默认值、配置读写/导入/导出、凭据迁移、健康检查、诊断、工作根目录 |
| `test/host-github.test.mjs` | 8 | 8 | 0 | GitHub 仓库列表/搜索、标记识别、创建/复用/删除、组织仓库、GitLab 审查刷新、审查重试 |
| `test/host-task.test.mjs` | 16 | 16 | 0 | 任务初始化、worktree、分支分配、完成/提交、删除/清理、同步、后台任务、聊天编辑/清空、准备门禁 |
| `test/host-todo.test.mjs` | 13 | 13 | 0 | TODO CRUD/校验/归档/导出导入、工作区关联、转换、本地模式、云端同步与冲突解决 |
| `test/host-workspace.test.mjs` | 14 | 14 | 0 | 目录检查、云工作区提升/降级/关联、文档与标记、确保仓库、归档恢复、Git map、打开 VS Code |
| **合计** | **70** | **70** | **0** | — |

原始执行摘要（节选）：

```text
# tests 70
# pass 70
# fail 0
# cancelled 0
# skipped 0
# duration_ms 208888.1461
```

## 5. 功能覆盖矩阵

### 5.1 宿主端 API 路由

以下 HTTP 路由均已被测试调用并校验响应（包括正常路径与主要错误路径）：

| 功能组 | 路由 |
| --- | --- |
| 诊断与状态 | `health`、`state`、`debug`、`client-error`、`preview`、`work-root-info`、`open-work-root` |
| 配置 | `config`（GET/POST）、`config/export`、`config/import` |
| 目录与工作区 | `inspect`、`prepare`、`promote`、`demote`、`link`、`ensure`、`enable-task-branches`、`archive`、`restore`、`open`、`open-directory`、`sync` |
| 任务与分支 | `branch`、`complete-task`、`task-delete`、`cleanup`、`session-delete`、`background-cancel`、`prepare-retry`、`edit-message`、`edit-message-preview`、`clear-chat` |
| 审查 | `refresh-review`、`retry-review` |
| 日历 TODO | `todo-save`、`todo-move`、`todo-delete`、`todo-archive`、`todo-restore`、`todo-convert`、`todo-sync`、`todo-resolve-conflict`、`todo-export`、`todo-import` |
| 仓库与地图 | `gitmap`、`repos`、`search` |

### 5.2 具体行为验证

| 模块 | 已验证行为 |
| --- | --- |
| 配置与凭据 | 默认值安全（`githubPrivate=true`、`autoPush=true`、`prepareGate=true`、`localCalendar=true` 等）；配置校验；导入/导出不泄漏 token；明文 token 自动迁移到凭据库；清除 token |
| 云工作区 | 新建/提升云工作区时初始化 Git 仓库、生成 `README.md`/`AGENTS.md`/`.dsh-cloud.json` 并提交；保留已有 origin 不改指；关联已有 GitHub 仓库；组织仓库创建；降级移除云端标记、origin 与云端章节；插件创建的仓库在降级时可删除 |
| 文档与标记 | 标记字段（`plugin`、`kind`、`version`、`workspaceId`、`workspaceTitle`、`origin`、`workspaceKey`、`settings`）；AGENTS.md 标记与推送提示；README 不覆盖用户自定义内容 |
| Git 与 worktree | 真实仓库/worktree 创建；分支命名；`complete-task` 预检、脏工作区确认、提交、worktree 移除；重新分配分支并切换会话工作目录；迭代 worktree 处理 |
| 任务清理 | 未归档/脏/未合并分支的阻断与 `force` 确认；后台删除任务；会话文件删除；本地/远程分支清理；归档工作区批量清理（dry-run 与实际执行）；幂等删除 |
| 同步与推送 | 使用真实 bare 远程验证 `sync` 推送全部分支并更新任务状态；无远程/缺 token 的行为 |
| 后台任务 | 任务列表、准备任务取消、清理任务取消、未知任务报错 |
| 大肥鱼日历 TODO | 名称/描述/日期校验（含真实日历日、闰年）；创建/更新/修订冲突；移动；归档/恢复/墓碑删除；导出/导入（排序、去重、时间戳冲突、数量限制、部分非法项跳过）；工作区关联按 ID/稳定键解析；转为普通/云工作区；转换幂等；本地模式禁用云同步 |
| 云端 TODO 同步 | 自动创建私有日历仓库与 `.dsh-calendar.json`；推送/采纳/冲突检测；`overwrite`/`discard`/`copy` 三种冲突解决；冲突不会静默覆盖 |
| GitHub / GitLab | 仓库列表与搜索；`.dsh-cloud.json` 与 AGENTS.md 标记识别；孤儿仓库；组织归属；无 token/owner 查询失败的错误转告；GitLab MR 刷新；审查重试的空 diff 与状态校验 |
| 聊天与准备门禁 | `session/created` 后延迟初始化任务；`prepare-retry` 创建并进入 worktree；准备门禁在未就绪时阻断、就绪时校验工作目录；`clear-chat` 替换会话；`edit-message` 预览、fork、重发与旧会话清理 |
| 客户端 | 9 个 chunk 全部通过模块加载器注册且依赖关系正确；Store 订阅/更新；请求错误格式化（网络错误、HTTP 错误、服务端错误码）；所有侧边栏/主区/插件配置/会话头部/覆盖层/聊天用户操作插槽注册；8 种语言 543 个键完全对齐；样式注入与销毁；package/cordis/locale 清单 |

## 6. 未覆盖或受限部分

1. **真实浏览器 DOM 渲染**：客户端测试用轻量 React 桩验证模块工厂、导出、插槽注册与状态逻辑，不进行真实 React 渲染与视觉回归；真实页面交互（拖拽 TODO、弹窗动画、布局）仍需在 DSH Web GUI 中人工验证。
2. **真实 GitHub / GitLab 网络**：使用内存 Mock 验证 API 协议与业务逻辑，未在测试中访问真实远端（避免网络与账号依赖）。真实 token 权限、限流、SSH 凭据等由现有 DSH 插件运行环境负责。
3. **VS Code 实际窗口**：测试使用临时 `fake-code.cmd`/`fake-code.sh` 作为启动器，验证启动命令解析与调用路径，不依赖本机安装的 VS Code。
4. **多设备并发同步**：云端 TODO 冲突算法以 Mock 远端文件模拟，不涉及两台真实设备同时在线。
5. **轮询时序**：`tick` 相关用例依赖 4 秒轮询周期，单个用例耗时较长（最坏约十余秒），但断言稳定。

## 7. 测试中发现的问题与观察

测试全部通过，但验证过程中记录了以下低风险问题（均未造成数据丢失，可在后续版本优化）：

1. **生成 README 的空白行在首次 ensure 时才被规范化**  
   `promote` 生成的新 README 在 `## Branch goal` 后含多余空行；下一次调用 `ensure` 时，`ensureWorkspaceDocs` 的通用空白清理会额外产生一次 “Update cloud workspace metadata” 提交，之后才稳定为幂等。影响：多一次无意义提交。建议在首次生成 README 时直接使用规范化后的空行。
2. **分支分配后 `worktreePath` 的状态文件持久化存在延迟窗口**  
   `assignBranch` 先在 `withState` 中把 `worktreePath` 置空并持久化；随后 `ensureWorktree` 直接在内存任务对象上写入新路径，导致紧随其后的 `withState` 因前后快照相同而跳过保存。接口返回与 `state` 接口能立即看到新路径，但原始 `state.v3.json` 可能在下一次状态变更前仍为旧值。测试通过 `state` 接口断言该行为；即使进程此时崩溃，后续准备流程也可依据分支/worktree 归属恢复，风险较低。建议由 `ensureWorktree` 统一经由 `withState` 写入并持久化。
3. **部分参数缺失错误返回 HTTP 500 而非 400**  
   例如 `background-cancel` 缺少 `taskId`、`session-delete` 缺少 `sessionId`、`open` 缺少 `sessionId/workspaceId` 等直接抛出普通 `Error`，被统一映射为 500 `workspace-calendar/error`，而其他参数错误使用结构化 400 错误码。功能上不阻塞，建议统一为 400 + 稳定错误码，便于客户端提示与监控。

## 8. 复现方式

```bash
cd workspace-calendar
npm test
```

测试会在系统临时目录下创建隔离的 `DSH_HOME`、Git 仓库、worktree 与会话文件，结束后自动清理。无需配置 GitHub/GitLab Token，也不需要预先启动 DSH。
