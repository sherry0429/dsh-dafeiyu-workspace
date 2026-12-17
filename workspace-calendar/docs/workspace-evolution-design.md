# 工作区、任务与日历 TODO 重构详细设计

> 配套 HTML 设计稿：[workspace-evolution-design.html](./workspace-evolution-design.html)
>
> 状态：设计基线 · v1.1 · 2026-12-17（根据评审反馈修订）
>
> 范围：`dsh-dafeiyu-workspace` 插件，以及其在 DeepSeek Harness 中呈现的工作区列表、任务、聊天入口和日历
>
> 当前版本：`1.4.5`
>
> **BREAKING CHANGES：** 本设计不与 1.x 的数据模型兼容；旧状态、旧任务、旧 worktree 归属和旧归档记录一律视为不存在。新插件不读取、不转换、不导入，亦不自动删除旧文件。升级方法见 [第 10 节](#10-breaking-changes-与用户升级指南)。

## 目录

1. [设计摘要](#1-设计摘要)
2. [已确认的决策与目标](#2-已确认的决策与目标)
3. [领域模型与持久化](#3-领域模型与持久化)
4. [任务、分支与归档状态机](#4-任务分支与归档状态机)
5. [关键流程](#5-关键流程)
6. [界面与交互设计](#6-界面与交互设计)
7. [Host 逻辑接口与并发控制](#7-host-逻辑接口与并发控制)
8. [云日历 TODO 与跨设备同步](#8-云日历-todo-与跨设备同步)
9. [自动创建审查请求](#9-自动创建审查请求)
10. [Breaking Changes 与用户升级指南](#10-breaking-changes-与用户升级指南)
11. [安全、失败处理与降级](#11-安全失败处理与降级)
12. [验收标准与测试计划](#12-验收标准与测试计划)
13. [实施切片与代码影响](#13-实施切片与代码影响)

---

## 1. 设计摘要

这次改动不是在现有实现上继续叠加六个按钮，而是把对象关系统一为下面这条链：

```mermaid
flowchart LR
  T[日历 TODO] -->|转为工作区| W[工作区<br/>普通 / 大肥鱼]
  W --> K[任务<br/>一条分支 + 一段会话]
  K -->|显式完成| R[审查请求 PR/MR]
  R -->|用户接受并合并| M[已合并]
  M -->|归档任务| A[清理分支与临时目录]
  A -->|全部处理完| WA[归档工作区<br/>只保留主分支]
```

四个核心对象：

| 对象 | 含义 | 是否对应一个代码目录 | 是否对应 Git 分支 |
| --- | --- | --- | --- |
| 日历 TODO | 某一天要做的待办，尚未进入开发 | 否 | 否 |
| 工作区 | 一个项目的稳定代码根目录 | 是，每个工作区只有一份用户可见目录 | 通常当前检出主分支 |
| 任务 | 工作区内的一次工作 | 否；运行期间有后台临时 worktree | 是，一条分支 |
| 审查请求 | 任务分支请求合入默认分支的 PR/MR | 否 | 否，引用两条分支 |

三条已确认的设计决策：

1. **采用后台临时 worktree、用户只看到一份工作区目录。**
2. **“完成任务”是显式动作。** 模型结束一次回复不等于任务完成。
3. **编辑消息只回退对话，不回退文件，也不回退 Git 提交。**

本文其余默认方案：

- 任务与分支按一对一建模；一个分支不再同时挂在多个新任务上。
- 普通工作区与云托管解耦：普通工作区在需要时也可以启用任务分支；通过日历 TODO 转化得到的普通工作区默认启用。
- “归档”是合并后的清理动作，不等同于仅隐藏列表。另保留非破坏性的“隐藏”。
- 日历 TODO 跨工作区存在，因此使用独立的私有云日历仓库，不放进某一个工作区的仓库。
- 自动创建审查请求只属于大肥鱼工作区；默认关闭；只创建 PR/MR，不自动合并。
- 这是主版本级的 breaking change：旧数据不迁移，不保留兼容读取；用户按升级指南重新建立新模型下的工作区。

---

## 2. 已确认的决策与目标

### 2.1 必须解决的问题

| 编号 | 用户问题 | 本设计的落点 |
| --- | --- | --- |
| 1 | 大肥鱼工作区和普通工作区难区分 | 用托管状态驱动的图标与颜色标识；不增加文字徽标，不挤压工作区名称 |
| 2 | `…` 菜单缺少打开目录 | 增加“打开工作区所在目录”，由 Host 解析固定路径 |
| 3 | 工作区与 worktree 分离，列表膨胀 | 工作区只保留一份规范目录；worktree 变为后台临时执行目录 |
| 4 | 聊天不能编辑、不能清空 | 编辑用户消息并物理替换会话；右上角增加清空聊天并物理删除旧会话 |
| 5 | 日历弱，不能创建 TODO，也不能云端同步 | 独立 TODO 实体、双击创建、转化、独立云同步 |
| 6 | 大肥鱼缺自动审查请求开关 | 工作区级开关、完成时幂等创建 PR/MR、不自动合并 |

### 2.2 目标

- 用户看到的顶层列表只包含真正的“工作区”，不再包含任务 worktree。
- 任务启动时不影响规范工作目录；多个任务可以并发运行且互不覆盖文件。
- 一份物理目录与多个并发任务的矛盾，通过“规范目录 + 临时执行 worktree”解决，而不是隐藏冲突。
- 用户编辑或清空对话不会产生分支、切换分支、修改文件或生成新的任务卡。
- 日历 TODO 即使没有工作区、没有打开任何项目，也可以在换设备后同步。
- 任务完成、审查、合并、归档的状态可追踪；危险动作先预览再执行。
- 旧版本数据按不存在处理：不设计迁移器，不保留兼容读取；在说明中明确 breaking change 并提供人工升级步骤。

### 2.3 非目标

- 不做自动接受或自动合并 PR/MR。
- 不把聊天回退变成代码回退、工作树快照或 Git reset。
- 不要求“同一物理目录里同时运行多个写文件任务”；该限制无法由普通 Git 工作目录规避。
- 不删除用户自己创建、插件没有记录的 Git 分支。
- 本期不做跨用户的日历共享或团队审批流。
- 不做旧版本的数据迁移、兼容适配或回滚兼容。
- 不在本轮实施代码；本文与 HTML 稿是后续实施的约束。

### 2.4 术语

| 术语 | 定义 |
| --- | --- |
| 规范工作目录（canonical checkout） | 工作区记录的 `rootPath`。用户的工作区、VS Code 的默认打开目录、文件管理器打开的目录都是它 |
| 运行 worktree（runtime worktree） | 插件在后台为正在运行的任务创建的临时 Git worktree。不进入工作区列表，不是 DSH 工作区 |
| 任务分支 | 每个任务拥有的 Git 分支；`task/<slug>-<short-id>` |
| 默认分支 | 工作区仓库作为合并目标的默认分支，通常是 `main`，不能写死为 `main` |
| 会话替换 | 编辑或清空时用新会话替换任务当前会话；替换成功后旧会话从持久化存储中物理删除，不保留历史版本 |
| 审查请求 | GitHub Pull Request 或 GitLab Merge Request 的统一称呼 |
| 归档 | 合并后删除插件拥有的任务分支、worktree 并隐藏任务；不可恢复分支 |
| 隐藏 | 仅从活动列表隐藏；保留分支、worktree 与会话，可恢复 |

---

## 3. 领域模型与持久化

### 3.1 总体关系

```mermaid
erDiagram
  WORKSPACE ||--o{ TASK : contains
  TASK ||--|| SESSION : "currently bound"
  TASK ||--o| REVIEW_REQUEST : has
  CALENDAR_TODO }o--o| WORKSPACE : "converts to"

  WORKSPACE {
    string workspaceKey
    string rootPath
    string kind
    string lifecycle
  }
  TASK {
    string taskId
    string branchName
    string state
    string currentSessionId
  }
  SESSION {
    string sessionId
  }
  REVIEW_REQUEST {
    string provider
    string url
    string state
  }
  CALENDAR_TODO {
    string id
    string date
    string state
    number revision
  }
```

### 3.2 工作区记录

```ts
type WorkspaceKind = 'regular' | 'managed' // managed = 大肥鱼工作区

interface WorkspaceRecord {
  workspaceKey: string        // 插件生成的稳定 UUID；云端工作区以同步的仓库元数据为准
  dshWorkspaceId: string      // 当前设备上的 DSH workspace id，不用于跨设备引用
  title: string
  rootPath: string            // 唯一的规范工作目录，永不为运行 worktree
  kind: WorkspaceKind
  taskBranches: boolean       // 是否启用插件任务分支能力
  visibility: 'visible' | 'hidden'
  lifecycle: 'active' | 'archiving' | 'archived'
  baseBranch: string | null   // 创建/启用时检测的默认分支
  autoReviewEnabled: boolean  // 仅 managed 有意义；以仓库元数据为准
  createdAt: string
  archivedAt: string | null
}
```

约定：

- `rootPath` 是整个设计中唯一对用户可见的工作区目录。
- `dshWorkspaceId` 只在本机使用。跨设备引用大肥鱼工作区时使用仓库元数据和 `workspaceKey`，不能把本机 ID 写进云日历。
- 普通工作区的 `taskBranches` 默认关闭，避免无意改写原生工作区。用户在菜单中显式启用，或通过 TODO 转化时确认启用。启用要求目录是 Git 仓库；不是时先询问是否初始化，不能直接初始化。
- `visibility` 与 `lifecycle` 分开：`hidden` 不影响 Git，`archived` 是清理后的终态。不能用一个 `archivedAt` 同时表达二者。
- `taskBranches` 只控制是否可使用分支任务；大肥鱼身份由 `kind === 'managed'` 决定，自动审查开关只在 `managed` 下可用。

### 3.3 任务记录

任务 ID 不能继续使用 session id。编辑消息会换一个新会话，清空聊天也会换一个新会话；如果任务以 session id 为主键，一次对话操作就会产生重复任务。

```ts
interface TaskRecord {
  taskId: string
  workspaceKey: string
  title: string
  branchName: string
  baseBranch: string
  branchCreatedByPlugin: boolean
  state: 'active' | 'completed' | 'archiving' | 'archived'
  currentSessionId: string
  review?: ReviewRequestRecord | null
  merge?: {
    state: 'unmerged' | 'merged' | 'unknown'
    detectedBy?: 'provider' | 'ancestry'
    at?: string
  }
  completedAt?: string | null
  archivedAt?: string | null
  cleanup?: {
    state: 'idle' | 'pending' | 'done'
    pendingSteps: Array<'worktree' | 'local-branch' | 'remote-branch'>
    lastError?: string
    retryAt?: string
  }
}
```

顶层的 `sessionCleanupQueue` 只保存“尚待物理删除”的会话 id、所属任务、原因和重试信息，是短期运维队列，不是用户可见的历史：

```ts
interface SessionCleanupEntry {
  sessionId: string
  taskId: string
  reason: 'edit' | 'clear'
  attempts: number
  lastError?: string
}
```

约定：

- `taskId` 由插件生成。会话可替换，任务不换。
- 新规则下 `branchName` 在同一个工作区内唯一；多个任务不能共享同一分支。
- `currentSessionId` 是任务当前唯一的有效会话。编辑/清空成功后，旧会话不进入任何“历史”字段，也不出现在任务列表或聊天历史入口；它会被物理删除。删除失败时只在 `sessionCleanupQueue` 留 id 重试，不保留其消息内容，也不把旧会话当成可切换版本。
- 任务是否正在运行不落盘为权威字段，实时读取 DSH 会话状态（`running`、待处理审批/问题等）。界面不能把“session 存在”当成“任务正在运行”。
- 运行 worktree 路径不写进任务主记录。它由 `workspaceKey + taskId` 派生，是可回收缓存，不是任务身份。

### 3.4 审查请求记录

```ts
interface ReviewRequestRecord {
  provider: 'github' | 'gitlab'
  repository: string          // owner/repo 或 group/project
  number: number              // PR number / MR iid
  url: string
  state: 'open' | 'merged' | 'closed' | 'unknown'
  headBranch: string
  baseBranch: string
  headSha?: string
  lastSyncedAt: string
  lastError?: string | null
}
```

请求的提供方返回状态是合并判断的第一来源。没有 PR/MR 时，使用本地 `merge-base --is-ancestor` 的祖先关系作为后备。squash merge 后祖先关系可能不成立，不能据此否定 GitHub/GitLab 已返回的 `merged`。

### 3.5 日历 TODO 记录

TODO 完全独立于工作区。它在云端同步，因此不应携带本机路径或本机 workspace id 作为身份。

```ts
interface CalendarTodo {
  id: string
  schemaVersion: 1
  title: string                  // 1–120 字符
  description: string            // 0–4000 字符，允许为空
  date: string                   // 本地日历日：YYYY-MM-DD；没有结束时间
  createdAt: string              // UTC 审计时间，不用于日历定位
  updatedAt: string
  revision: number               // 从 1 开始，每次有效修改 +1
  state: 'open' | 'converted'
  convertedTo?: {
    kind: 'regular' | 'managed'
    workspaceKey: string
    remote?: { provider: 'github' | 'gitlab' | 'other'; repository: string; url: string }
  }
  deletedAt: string | null       // 墓碑；不从同步历史里物理消失
}
```

- `date` 是纯日期，不使用 UTC 时间戳。切换时区后日期不能偏移。
- 没有 `endDate`、`dueTime` 或结束时间字段。日历格子的位置只由 `date` 决定。
- “创建时间就是对应日期”在本设计中表达为：TODO 的日程日期就是双击的日期；`createdAt` 是技术审计字段，不在界面装作截止日期。
- 已转化的 TODO 保留为只读历史，默认不占活动 TODO 的视觉层；可展开查看并跳到工作区（如果本机存在该工作区）。

### 3.6 持久化位置

| 数据 | 位置 | 说明 |
| --- | --- | --- |
| 插件状态 | `$DSH_HOME/workspace-calendar/state.v3.json` | 新文件，顶层 `version: 3`；工作区、任务、会话清理队列、分支清理队列。旧 `state.json` 完全不读取 |
| 日历本地工作副本 | `$DSH_HOME/workspace-calendar/calendar/` | 独立于任何工作区；TODO 文件、outbox、同步元数据 |
| 云日历仓库 | 插件配置的 GitHub 私有仓库，例如 `dsh-dafeiyu-calendar` | 每个 TODO 一个文件；不写入代码编辑器的工作区 |
| 大肥鱼仓库元数据 | 默认分支上的 `.dsh-cloud.json` | 扩展出 `workspaceKey`、`settings.autoReviewEnabled`，是开关的跨设备事实源 |
| 运行 worktree | `workRoot` 下的独立执行目录 | 派生缓存，不注册为 DSH workspace，不写入云日历 |

新模型不读取旧 `state.json`，也没有迁移/兼容读取分支。`state.v3.json` 从空状态开始；旧文件留在原处，不在启动时解析、改名或删除。

### 3.7 `.dsh-cloud.json` 元数据 v2

这是新的元数据格式（`version: 2`），不把旧的 v1 文件当作兼容输入：

```json
{
  "plugin": "dsh-dafeiyu-workspace",
  "kind": "dsh-cloud-workspace",
  "version": 2,
  "workspaceKey": "跨设备稳定 UUID",
  "workspaceTitle": "示例项目",
  "origin": "created",
  "createdAt": "2026-12-16T00:00:00.000Z",
  "settings": {
    "autoReviewEnabled": false
  }
}
```

`settings.autoReviewEnabled` 是开关的权威值。客户端显示时不能只信本机缓存。

更新设置不能写入当前恰好检出的任务分支：

1. 在临时 metadata worktree 上检出默认分支（或让插件用等价的 Git plumbing）。
2. 只改 `.dsh-cloud.json`，生成一个小的元数据提交。
3. 以快进方式更新并推送默认分支。
4. 如果会覆盖工作区里的未提交改动，停止并提示，不自动 stash、不 force。

---

## 4. 任务、分支与归档状态机

### 4.1 对象生命周期

工作区生命周期：

```mermaid
stateDiagram-v2
  [*] --> active
  active --> archiving: 归档工作区（预检全部通过）
  archiving --> archived: 清理完成
  archiving --> archiving: 部分步骤失败，后台重试
  archived --> [*]
```

任务生命周期：

```mermaid
stateDiagram-v2
  [*] --> active
  active --> completed: 显式“完成任务”
  completed --> active: 重新发送消息 / 编辑后重发
  completed --> archiving: 已合并且工作区干净
  archiving --> archived: 清理完成
  archiving --> archiving: 部分步骤失败，后台重试
  archived --> [*]
```

说明：

- `completed` 只表示用户显式收尾，任务可以继续编辑或重新打开；它不代表分支已经合并。
- 有未合并分支时不能进入 `archiving`；界面可以引导用户去合并，或者进行单独的“放弃更改并归档”二次确认。该确认永远不等同于普通归档。
- `merged` 是任务上的事实或 `review.state`，不另立一个不可撤销的任务阶段。用户合并后仍由用户选择何时归档。
- 进入 `archived` 后任务只读；不允许再编辑对话或让 agent 继续修改该分支。需要继续工作就在工作区里新建任务。

### 4.2 不变量

以下不变量由 Host 校验，客户端不能自行推断：

1. **一个规范工作目录只属于一个工作区。** 任务的运行 worktree 不能被注册为新的 DSH workspace。
2. **一个本地分支同一时刻最多被一个 worktree 检出。** 调用 `git switch` / `git worktree add` 前都重新检查，不依赖缓存。
3. **新任务与分支一对一。** 新建任务不能复用另一个未归档任务的分支。
4. **运行 worktree 只属于活动任务。** 它不进入工作区列表、GIT map 的顶层工作区项，也不写入云日历。
5. **只有在状态为 completed 且没有运行中的 turn、没有待审阅请求处于活跃修改中时，才能归档任务。**
6. **只有已合并（provider 返回 merged，或本地祖先检查通过）或用户明确确认放弃的分支，才允许删除。**
7. **不强制切换、不覆盖未提交改动。** 任何 dirty 状态先返回文件清单和可选动作。
8. **对话操作不修改 Git。** 编辑消息、清空聊天不调用 switch/commit/reset/stash，不删文件。
9. **打开目录只接受 workspace id。** Host 自己解析 `rootPath`，不接收客户端传来的绝对路径。
10. **破坏性动作先预检。** 预检与执行之间用 revision/token 串行化；预检结果过期要重新确认。
11. **云端同步不静默覆盖冲突。** 同一 TODO 的 revision 不匹配时转为显式冲突。
12. **只删插件记录并确认归属的分支。** 用户自建、插件未记录的分支不能因为“归档工作区”被删掉。

### 4.3 规范目录与运行 worktree 的所有权

规范目录是稳定路径。一个任务的运行 worktree 则位于由插件管理的缓存目录中：

```text
<workRoot>/runtime/<workspaceKey>/<taskId>/
```

具体路径不是持久身份；清理后可重建。该目录不写入 workspace registry，不出现在列表里。

一个分支的检出权只有一个：

| 分支当前状态 | 打开任务并切到 VS Code | 继续执行该任务 |
| --- | --- | --- |
| 被运行 worktree 检出 | 不能切入规范目录；可打开该运行目录，或等任务结束后再切 | 已在该目录 |
| 未被任何 worktree 检出，规范目录干净 | 把规范目录 `git switch` 到任务分支再打开 | 先释放规范目录对该分支的占用 |
| 被规范目录检出 | 直接打开当前规范目录 | 若规范目录干净，先切回默认分支或用户选择的基线，再建运行 worktree；否则提示 dirty |
| 被别的 worktree 占用（不是本任务的） | 返回 `branch_occupied`，给出占用路径，不硬切 | 同上 |

关键规则：

- 用户点“打开工作区”只打开当前规范目录，不换分支。
- 用户点“在 VS Code 打开任务”才尝试切到任务分支；若分支空闲、目录干净，切换成功后打开规范目录。
- 恢复一个 `completed` 任务执行时，如果规范目录正在检出任务分支，必须先安全释放这个占用（干净时切回默认分支，脏时提示）。否则无法再为该任务建立运行 worktree。
- 已完成并释放 worktree 的任务，用户可以从规范目录切换到任务分支审阅；当用户再次发送消息时，插件会重新争取分支所有权并创建运行 worktree。

### 4.4 归档任务

前置条件：

- `state === 'completed'`，运行中的会话已经停止；
- 没有待提交或未跟踪且未忽略的改动；
- `review.state === 'merged'`，或本地默认分支已包含该分支（`merge-base --is-ancestor`）；
- 该分支没有其他任务共享（新模型一条分支只属于一个任务）；
- 没有活跃工作区操作占用该任务。

执行步骤（在按 workspace 串行化的队列中）：

1. 重新读取当前分支、worktree、dirty、merged 状态。
2. 设置 `state = 'archiving'`，写入 `cleanup.pendingSteps`。
3. 删除运行 worktree（若存在且不再被会话或 VS Code 使用）。不删除规范工作区。
4. 删除本地任务分支（不强制 `-D`，除非用户执行了放弃确认并有记录）。
5. 仅在 provider 返回 merged 或已确认合并时，才删除远端任务分支；远端清理使用插件 token，不禁用已有保护。
6. 若远端分支已被 GitHub/GitLab 自动删除，视为成功跳过，不报错。
7. 所有步骤完成后写入 `state = 'archived'`、`archivedAt`。任务的当前会话随任务只读归档并保留可查看，不默认 `session-delete`；编辑或清空时已经物理删除的旧会话不在归档范围内。
8. 部分步骤失败时保留 `archiving`，记录 `lastError`，后台重试；不能把页面显示为“已归档”而实际未清理完。

“隐藏”是另一条路：只设置 `visibility = hidden`，不改分支与 worktree，可恢复。界面上的“隐藏”和“归档”必须用不同图标和文案，不能只放在同一个省略号菜单里让人误点。

### 4.5 归档整个工作区

仅当该工作区没有未处理的插件任务时才能归档：

- 所有插件任务都必须已 `archived`，而不是只有 `completed`；
- 没有运行中的 agent、审批或待处理清理；
- 规范目录不是 dirty；
- 默认分支必须可解析，并且没有被其他工作树占用。

归档执行：

- 删除所有属于该工作区、仍存在的插件任务 worktree 与分支；已经归档的任务无需重复。
- 不删除默认分支；不删除云端仓库；不删除没有插件归属记录的本地分支。
- 设置 `lifecycle = 'archived'`、`archivedAt`，并隐藏活动列表。
- 保留已归档任务的当前会话与评审链接，不能因为“清空任务”而物理删除当前聊天。
- 若默认分支之外还有非插件分支，对话框明确列出“未删除：N 个由用户创建的分支”。用户要求的“只保留主分支”指本插件管理的任务分支全部清除，不授权删除用户自己的未知分支。

---

## 5. 关键流程

### 5.1 创建任务与取得运行 worktree

1. 在工作区内新建任务，Host 生成稳定 `taskId` 和唯一分支名 `task/<slug>-<short-id>`；`baseBranch` 是当前工作区检测到的默认分支。
2. 不立即创建可见工作区。Host 检查规范目录和分支占用。
3. 为任务创建运行 worktree 到插件 managed 目录；在 DSH 的首次模型 turn 前，把该会话的工作目录切到运行 worktree。
4. 任务运行只读写运行 worktree。规范目录仍可停留在默认分支，用户可正常打开自己的主目录。
5. 任务完成后由 [4.4](#44-归档任务) 清理；如果需要保留审阅分支，先释放 worktree，之后规范目录可以安全切到该分支。

并发：

- 同一工作区的任务各自有独立 worktree，因此可并发执行。
- 写任务创建一个新提交前，不自动 rebase 到最新默认分支；合入前冲突由用户或后续任务解决，不能强制覆盖。
- 同一工作区的操作（切分支、完成、归档、切换开关、同步）串行执行。

### 5.2 完成任务与自动创建审查请求

```mermaid
sequenceDiagram
  actor U as 用户
  participant C as 客户端
  participant H as Host 服务
  participant G as Git
  participant P as GitHub/GitLab

  U->>C: 点击“完成任务”
  C->>H: completeTask 预检
  H->>G: 检查 session、dirty、diff、baseline、分支归属
  alt 存在未提交修改
    H-->>C: dirty 清单 + commitPlanToken
    U->>C: 确认“提交这些改动并完成”
    C->>H: completeTask(token)
  end
  H->>G: commit 到任务分支（仅非 ignored）
  H->>G: release runtime worktree（干净后）
  alt autoReviewEnabled 且有相对基线差异
    H->>G: push 任务分支（使用插件凭据）
    H->>P: 查询同 head/base 的打开请求；没有则创建，有则复用
    P-->>H: number / url / state
    H->>H: 保存 review 记录，不自动合并
  end
  H-->>C: completed + review 状态
```

定义的“修改了文件”：

- 以任务分支相对共同祖先（merge-base）的树差异为准；不是看本地工作树是否脏，也不是拿当前默认分支最新 tip 做无意义 diff。
- 运行 worktree 里有未提交且非 ignored 的修改：先进入提交确认，不以“自动开关”为由静默 `git add -A`。
- 没有差异：不创建空审查请求，仍可进入 completed。
- 只有空白改动或忽略项：不创建请求。

完成操作的具体规则：

1. **仅显式动作触发。** 用户点击“完成任务”才进入流程；模型只是结束回复、上下文压缩、关闭面板都不触发。
2. 运行中的会话先要求停止；有审批/问题时不能完成。
3. 完成前做 diff 并产生确认（在存在未提交改动时）。确认内容包括文件列表、是否新建提交、是否创建审查请求。
4. commit 到任务分支后，移除运行 worktree；若 commit/push 失败，任务保持 `active` 并保留运行 worktree，不丢修改。
5. `autoReviewEnabled` 关闭：不建 PR/MR，只完成任务。
6. `autoReviewEnabled` 打开且存在改动：
   - 先看 `<provider>` 是否可用于该远端；不可用时要阻止/提示，不能显示“已开启”却什么也没发生。
   - 推任务分支，按 `(provider, repository, headBranch, baseBranch)` 查找打开的请求；有则复用，没了才新建。已关闭但未合并的请求不自动重复新建，要由用户显式“重新创建审查请求”。
   - 记录 URL、provider、状态，任务卡显示“审查中”。不自动 accept、不自动 merge。
7. 请求创建失败：提交和推送已完成的部分不回滚；任务 `completed`，`review.lastError` 保留，界面明确显示“审查请求尚未创建，可重试”，不能把它当成已存在。
8. 用户随后重新打开任务并继续修改，任务从 completed 回到 active；再次完成时复用同一打开中的请求，追加提交即可。

### 5.3 从任务打开 VS Code 并切换分支

Host 接口先返回预检，再由用户确认一个动作：

1. 如果任务有仍在使用的运行 worktree，返回 `branch_occupied`，并提供“打开运行目录”和“等任务完成后切换”两种选择；不能强制切规范目录。
2. 如果规范目录在任务分支上，直接打开规范目录。
3. 如果规范目录在其他分支：
   - 记录当前分支与 HEAD；确认没有未提交修改、未跟踪且非 ignored 的文件、进行中的 merge/rebase/cherry-pick。
   - 确认目标分支本地存在；没有则 fetch 对应远端分支后创建本地跟踪分支。
   - 运行不带 force 的 `git switch <taskBranch>`；失败则保持原分支并显示 Git 错误。
   - 切换成功后打开规范目录。
4. 如果规范目录 dirty：打开一个“不能切换”对话框，列出 dirty 文件，提供“在 VS Code 打开当前分支”“稍后手动处理”；不自动 stash 或提交。
5. 如果当前目录处于 merge/rebase/cherry-pick 等中间状态，同样阻止切换。
6. 只改变规范目录的当前分支，不创建新工作区、不切换任何任务的 branch 映射、不自动提交、不改任务状态。

### 5.4 编辑用户消息并重发

编辑的是**已发送的用户消息**，不是排队中的输入框（排队消息沿用 DSH 自带队列编辑）。入口只在用户消息上，不在助手消息或系统事件上。

前置条件：

- 任务不是 `archived`；
- 该消息属于任务当前唯一的 `currentSessionId`；
- 会话处于空闲状态，没有正在生成的 turn，也没有待处理的审批/问题；否则先提示停止/处理；
- 能找到“目标用户消息之前”的稳定事件边界（上一轮完整结束后的最后一个事件）。不能截在工具调用中间、assistant 流式输出中间或审批等待中；
- 消息是普通用户文本（不是命令、系统卡片、仅工具审批）。

流程：

1. 客户端按消息序号提交，不按文本搜索，因为内容可能重复。
2. Host 调 DSH `sessionController.fork({ sessionId, atSeq })`，`atSeq` 为上一轮的安全边界。这个调用只读取并复制前缀，不修改原会话。
3. 读取 fork 子会话 id；用 `sessionController.prompt` 把编辑后的内容发给子会话。新内容默认使用 queue 模式；如果用户要求立即替换正在排队的输入，再显式使用 steer。
4. prompt 得到 DSH 接收确认后，Host 才原子把任务的 `currentSessionId` 指向新会话，并从任务当前引用中移除旧会话。
5. **随后直接物理删除旧会话。** 通过 DSH 支持的会话删除能力删除旧会话的持久化日志、记录与索引，不归档、不保留可切换的历史。新会话仍引用前缀中的消息和附件：共享附件由 DSH 的引用/归属语义保留，不能手工连附件一起删。
6. 若旧会话删除失败：任务已经使用新会话；旧会话立即从所有界面和任务列表隐藏，写入 `sessionCleanupQueue`，后台重试并在界面显示“旧会话正在删除/清理失败”。在真正删除成功之前不得把整个编辑操作报告为完全成功，也不得提供历史入口；不保留旧消息内容作为“版本”。
7. 若 fork 成功但 prompt 被拒绝/失败：旧任务状态不变，不切换当前会话；刚创建的子会话立即物理删除。删除子会话失败时同样进入清理队列，界面显示没有发生重发并允许重试。
8. 相同的编辑重试需要幂等键，避免双击产生两个子会话。

消息与文件的关系：

- 新会话只看到编辑前的对话前缀和编辑后的消息。原消息之后的消息不进入新会话，并随旧会话一起被物理删除，即“作废且不保留”。
- 文件不会受到影响：`git status`、当前分支、未提交修改、已提交内容都不变。
- 如果被作废的区间里存在写文件的工具调用，或当前工作树有变化，Host 通过 DSH 的 workspace changes/事件信息列出涉及的路径，编辑确认框里显示“以下文件不会回退”。
- 不提供“编辑消息同时还原代码”。如果用户需要代码回滚，应使用 Git 操作或另开任务。
- 没有“旧版本”“历史版本”或“对话历史”入口；编辑完成后不能找回被替换的旧用户文本、后续消息或旧会话。若需要保留文本，必须在编辑前自行导出。

新增对话后的任务状态：

- 在 `active` 任务里编辑后重发，任务保持 `active`。
- 在 `completed` 且尚未合并的任务里编辑并重发，任务回到 `active`；如已有打开的 PR/MR，后续提交仍更新该请求。
- 任务已 `merged` 或 `archived` 时编辑和清空均只读，不提供入口；继续工作应新建任务。
- 编辑不会更改任务分支、base、review 关联，也不会触发新建任务。

### 5.5 清空聊天

“清空聊天”只重置对话上下文，不重建任务、分支或文件。

流程：

1. 点击聊天右上角的“清空聊天…”，确认说明写明“将永久删除当前对话记录，无法恢复”。确认后若当前正在运行，先按用户选择停止（或让用户取消）。
2. 为同一个 `taskId` 创建一个新的空会话：使用当前任务的工作目录/预设，不复制旧对话消息，不创建新的任务分支。
3. 如果任务处于 `completed` 且没有运行 worktree，不因“清空”本身强制创建新 worktree；新会话的第一条消息仍走首次 turn 的门控，需要真正运行 agent 时再取得运行 worktree。
4. 新会话创建成功后，把 `currentSessionId` 指向新会话，并立即物理删除旧会话的持久化日志、记录与索引；旧会话不归档、不进入历史列表。
5. 旧会话删除失败时，新空会话仍为当前会话；旧会话从所有列表隐藏并进入 `sessionCleanupQueue` 后台重试。界面显示“旧会话尚未删除”，直到物理删除成功。
6. 取消或新会话创建失败时，当前会话保持不变；若只是新会话创建成功而旧会话后续删除失败，不回滚新会话。

边界：

- 清空不是取消任务运行，不会自动切分支、commit、删除 worktree、改 MR/PR。
- 清空不会删除已经写出的文件或 Git 提交；界面要直白写出这一点。
- 清空后，旧会话里的消息已经物理删除，不能在空上下文中“重新引用旧会话”；继续发新消息即可在空上下文中工作。

### 5.6 日历 TODO 到工作区

```mermaid
sequenceDiagram
  actor U as 用户
  participant C as 客户端
  participant H as Host
  participant CAL as 云日历
  participant WS as 工作区服务

  U->>C: 双击日期 → 填写名称/描述
  C->>H: createTodo
  H->>CAL: 写 items/{id}.json（revision=1）
  CAL-->>H: 推送成功或进入 outbox
  U->>C: 以后选择“转为普通/大肥鱼工作区”
  C->>H: convertTodo(id, kind)
  H->>WS: 调用现有创建/关联流程（带幂等键）
  alt 创建成功
    WS-->>H: workspaceKey + 路径/远端
    H->>CAL: state=converted, convertedTo=... (revision+1)
    CAL-->>H: 同步成功/待同步
    H-->>C: 打开该工作区
  else 创建失败或取消
    WS-->>H: error
    H-->>C: TODO 保持 open，不写 converted
  end
```

规则：

- TODO 本身不创建目录、不初始化 Git、不创建会话或分支。
- 转化请求成功后，调用现有“创建工作区”的两种流程：
  - 普通工作区：选目录并注册；任务分支能力在转化时启用。若目录不是 Git 仓库，只在用户确认后初始化。
  - 大肥鱼工作区：走现有的云仓库创建/关联、克隆/接管流程，不重写已有远程。
- 只有工作区真正创建成功后才把 TODO 改为 `converted`；`convertedTo` 写入 `workspaceKey`、类型、远端身份（若存在）和原 TODO 日期，供另一个设备识别。
- 若成功创建后写 TODO 失败，使用幂等键重试；在错误处理时按 `sourceTodoId`/`conversionId` 找到已创建的工作区，不能重复创建第二个。
- 删除 TODO：写入 `deletedAt` 墓碑并隐藏活动条目；如果已转化，只删日历记录，不删工作区、分支或会话。删除已转化项要显示这句话。
- 转化中的 TODO 禁止再次转化；取消或失败后恢复为 `open`，并保留原内容。

---

## 6. 界面与交互设计

完整视觉稿和可点击示意见 [HTML 设计稿](./workspace-evolution-design.html)。本章记录实现必须遵守的界面规则。

### 6.1 工作区列表

顶层工作区行：

```text
[鱼图标] 产品站        3 个任务   [ … ]
[文件夹] 随手笔记                  [ … ]
```

- 大肥鱼：只把名称左侧的文件夹图标替换成鱼形 SVG 图标，并使用主题强调色边缘/图标色。**不显示“云”“大肥鱼”“云·大肥鱼”等文字徽标**，避免长名称被挤压或难读。
- 普通：名称左侧是中性文件夹图标，无鱼的标记，也没有类型徽标。
- 无可见文字的类型提示可以放在 `<svg role="img" aria-label="...">` 或 `title` 中，服务于读屏和悬停提示；它们不占布局，不改变视觉密度。
- 识别依据是 `kind === 'managed'` / 托管记录，不是名称前缀、颜色、研发中硬编码的路径。
- 识别首先靠图标形状（鱼与文件夹不同），颜色只是第二层提示。在浅色、深色和高对比主题中，图标和强调色边缘都要可辨；不能只靠绿/灰区分。
- 任务缩进在工作区下方，属于工作区的子项，展示分支名、状态和审阅入口。任务不是另一个顶层工作区。
- 工作区菜单保留现有动作，在合适的分组加入“打开工作区所在目录”：
  - 点击后由 Host 使用 `rootPath` 调系统文件管理器。
  - 目录不存在、无权限、未挂载或已归档时，菜单项禁用/返回明确原因。
  - 入口不依赖 VS Code、Git 操作或当前分支。

### 6.2 对话区

**位置**

- 聊天头部右上角增加“清空聊天…”（文本按钮或菜单项，带省略号表示有确认）。
- 用户消息气泡旁出现“编辑”图标按钮；移动端通过消息长按/更多菜单提供同一入口。
- 助手消息、系统事件、工具消息没有“编辑”。

**编辑交互**

1. 点击“编辑”后，原消息进入 textarea，保留原文并定位光标，不把消息变成新的聊天消息。
2. 操作区显示“取消”“重发并从这里开始新对话”。
3. 如果开启编辑会导致后续消息作废，必须提示：“这条消息之后的消息将被永久删除，不会进入新会话，也不会保留在历史中。”并在有文件影响时追加文件清单。
4. 提交期间按钮锁定；成功后在会话中显示新对话，并可能滚动到最新用户消息；失败时原消息、编辑框内容都保留，方便重试。
5. 新会话不显示“旧版本”“历史版本”等入口；它继续绑定同一个 task 和分支，不能被当成新的 Git 任务。

**清空交互**

- 确认对话框正文必须包含：“将永久删除当前对话记录，并开启一个空白对话；无法恢复。不会切换 Git 分支，不会修改或删除文件。”
- 当前运行中被停止是显式的用户选择；不要用清空按钮暗中取消正在生成的内容。
- 清空成功后显示空白聊天；旧会话物理删除，界面上不提供找回或历史查看入口。旧会话删除尚在重试时显示清理状态，而不是把它当成历史。

### 6.3 日历 TODO

**月历上的层次**

- 工作区事件沿用实心时间条或紧凑卡片。
- 大肥鱼工作区带鱼形标识。
- TODO 单独一层：暖色、虚线边框、清单图标与“TODO”文字标签；不大面积使用工作区的颜色，不显示结束时间，不显示成 Git 分支。
- 同一天同时有 TODO 和工作区时，TODO 在独立的“待办”小区域，不插入工作区条内部。

**创建/编辑**

- 空白日期格双击打开“新建 TODO”模态框，日期由该格预填且只读，字段为名称和描述。
- 名称必填、描述可选；保存按钮在保存中禁用，双击不会产生两条 TODO。
- 单击日期仍进入当天详情；双击只在空白区域触发，不能拦截 TODO 条目或菜单自身的点击。
- 触屏和键盘用户：日期格的 `+` 入口与日期详情中的“添加 TODO”按钮提供同样的创建路径。双击不是唯一入口。
- 创建后立刻在当天显示；若云端暂不可达，仍显示并标记“待同步”。
- 打开详情可编辑、删除；删除有确认，删除后其他设备通过墓碑同步。
- TODO 可“转为普通工作区…”或“转为大肥鱼工作区…”，转换成功后该 TODO 从活动待办层消失并成为只读历史；失败时保持原样并提示原因。

### 6.4 自动审查开关与任务卡

**工作区设置**

```text
自动创建审查请求（PR/MR）
任务完成后自动创建或更新审查请求。
不会自动合并；没有代码改动时不会创建。
[开关]
```

- 只在大肥鱼工作区显示；普通工作区不显示。
- 开关关闭为默认值。开启时写入仓库元数据，不能只改本机缓存。
- 如果远端不是受支持的 GitHub/GitLab，或者凭据缺失，开关应禁用并说明原因；已开启但凭据失效时，执行阶段要阻止或明确失败，不能伪成功。
- 本次设置保存后，状态提示“已保存到仓库”，失败时回滚 UI 开关。

**任务卡**

- completed 且有 opened 请求：显示“审查中 #123”与外部打开链接。
- 已合并：显示“已合并 #123”并开放“归档任务…”入口。
- 尚未合并：显示“未合并”，归档入口禁用，并说明原因。
- 请求创建失败：显示“审查请求创建失败”与“重试”。不要显示不存在请求的链接。
- 完成按钮必须走确认或预检；不是一旦模型停止就自动触发。

### 6.5 归档、隐藏和确认文案

| 动作 | 触发条件 | 影响 | 可逆性 |
| --- | --- | --- | --- |
| 隐藏 | 任意可见工作区/任务 | 仅从活动列表隐藏 | 可恢复，不改 Git |
| 归档任务 | completed + 已合并 + 干净 | 删除运行 worktree、任务分支；当前会话随任务只读归档 | 分支删除不可逆 |
| 放弃并归档任务 | 未合并/dirty 且用户二次确认 | 强制清理，可能丢改动 | 不可逆，必须显式列出将丢什么 |
| 归档工作区 | 所有插件任务已归档 + 干净 | 删除剩余插件任务分支/worktree；仅保留默认分支 | 不可逆，云端仓库保留 |

确认框列出：

- 任务名、分支名、base 分支；
- 将被删除的 worktree（仅路径 basename 即可，避免太长）；
- 将被删除的本地/远端分支；
- 不删除的对象（默认分支、云端仓库、用户分支、任务当前会话与已有评审链接）；
- 用户在未合并情况下选择了什么风险。

### 6.6 状态、空态与可访问性

- 所有图标按钮有 `aria-label` 和可见提示；状态不只通过颜色表达。
- 菜单支持键盘、Esc 关闭并把焦点还给触发器；模态框有焦点陷阱。
- 日历网格支持左右/上下移动日期、Enter 打开详情、Shift+Enter 或专用按钮添加 TODO。
- 空状态要解释下一步：例如“这一天还没有 TODO。双击空白区域，或按 + 创建”。
- 同步状态分别显示：已同步、同步中、仅本地、待同步（N）、有冲突（N）。不要用一个旋转图标覆盖全部状态。
- 所有新文案进入 `workspace-calendar/locale/*.json` 的现有语言文件；以中文为基准，英文和其余语言保持键齐全。

---

## 7. Host 逻辑接口与并发控制

### 7.1 逻辑操作

所有 Git、文件系统与云端写入都在 Host 完成；客户端只展示预检和结果。新模型中的修改操作统一使用 POST/JSON，不承诺兼容旧版 GET action；响应均为有字段的结构化结果。

| 操作 | 主要输入 | 成功结果 | 主要失败码 |
| --- | --- | --- | --- |
| `openWorkspaceDirectory` | `workspaceId` | `{ opened: true }` | `workspace_missing`, `path_missing`, `open_failed` |
| `setAutoReview` | `workspaceId`, `enabled`, `expectedRevision` | 新设置和元数据提交 | `not_managed`, `provider_unavailable`, `metadata_dirty` |
| `previewCompleteTask` | `taskId` | 预检、diff 摘要、commitPlanToken（如有脏改动） | `active_turn`, `not_git_task` |
| `completeTask` | `taskId`, `commitPlanToken?`, `requestId` | completed、review（或有原因的失败） | `active_turn`, `stale_preflight`, `commit_failed`, `review_failed` |
| `previewArchiveTask` | `taskId` | 删除清单与 blob 级 token | `not_completed`, `unmerged`, `dirty` |
| `archiveTask` | `taskId`, `previewToken`, `discardUnmerged?`, `requestId` | archiving/completed 清理结果 | `stale_preflight`, `unmerged`, `cleanup_failed` |
| `archiveWorkspace` | `workspaceId`, `previewToken`, `requestId` | 清理结果 | `tasks_unfinished`, `dirty`, `cleanup_failed` |
| `openTaskInVscode` | `taskId` | 已切分支并打开，或预检结果 | `branch_occupied`, `dirty_worktree`, `branch_missing` |
| `editMessageAndResend` | `taskId`, `messageSeq`, `content`, `requestId` | 新 session id；旧会话物理删除结果 | `not_editable`, `active_turn`, `unsafe_cut`, `fork_failed`, `prompt_rejected`, `session_delete_failed` |
| `clearChat` | `taskId`, `requestId` | 新空白 session id；旧会话物理删除结果 | `archived_task`, `create_failed`, `session_delete_failed` |
| `listTodos` / `saveTodo` / `deleteTodo` | TODO 字段、revision | 新 revision、同步状态 | `validation_failed`, `sync_conflict` |
| `convertTodo` | `todoId`, `kind`, `requestId` | workspaceKey 与关联 | `todo_not_open`, `workspace_create_failed`, `conversion_failed` |
| `syncCalendar` | 可选 `force` | 同步摘要与冲突列表 | `auth_missing`, `remote_unavailable`, `sync_conflict` |

实现提示：

- 预检返回的 token 绑定 `taskId`/workspace revision 和关键状态；执行时重新读取 Git，过期就要求重新确认。
- 全部写操作接收 `requestId`，同一 id 的重放返回先前结果（至少用于完成、转化、编辑、清空、归档等会产生外部副作用的操作）。
- 不把原始文件路径放进写操作的请求体；`openWorkspaceDirectory` 只看 ID。系统文件管理器命令由 Host 构造。
- 现有 `withWorkspaceChain(workspaceId, operation)` 继续作为 workspace 内的串行化入口；跨工作区的云日历同步有自己的队列。

### 7.2 预检返回示例

```json
{
  "taskId": "task_7b6b...",
  "state": "completed",
  "branch": "task/fix-login-7b6b",
  "baseBranch": "main",
  "diff": { "files": 3, "insertions": 42, "deletions": 9 },
  "dirty": false,
  "review": {
    "provider": "github",
    "number": 128,
    "url": "https://github.com/acme/site/pull/128",
    "state": "open"
  }
}
```

### 7.3 并发和幂等

1. `completeTask` 在 workspace 锁内完成 commit、push、review 请求和状态写入；并发点击第二次时读到 `completed`，返回相同结果而不是再建 PR。
2. `editMessageAndResend` 先锁 task；另一个编辑/清空在同一时刻只能有一个成功。
3. 完成期间用户尝试编辑或归档：请求要么等待锁，要么返回 `busy`，不得在提交提交一半时插入。
4. `archiveTask` 和 `archiveWorkspace` 如遇后台 allow 的清理失败，走与现有任务删除类似的 backoff/retry；最终状态可证据化。
5. 所有以 `revision` 为基础的状态更新用 compare-and-set，避免已完成预检的旧对话框误删刚合并的分支。

### 7.4 降级矩阵

| 故障 | 必须的界面行为 | 数据要求 |
| --- | --- | --- |
| 没有 GitHub 凭据 | 云日历可仅本地，但标明；自动审查无法开启 | 本地 TODO 不丢，待同步队列保留 |
| 自动审查远端不是 GitHub/GitLab | 开关禁用并写原因 | 不生成假的 URL/状态 |
| 完成时 push 成功、创建请求失败 | 显示“已提交，请求未创建，可重试” | 保存已提交的 headSha，不误报 review |
| GitHub 返回 409/冲突 | 显示冲突，保留分支 | 不自动强推，不改 base |
| 规范目录 dirty 时切分支 | 显示 dirty 清单，分支不变 | 不 stash、不 reset |
| 归档时远端删除失败 | 显示 archiving/重试 | 本地不假装清理完成 |
| 日历同步冲突 | 保留双方，冲突可处理 | 不用后写覆盖先写 |
| 编辑/清空后旧会话删除失败 | 新会话继续使用；旧会话从界面隐藏并显示“旧会话正在删除/清理失败” | 只在 `sessionCleanupQueue` 保留 id 重试，不保留旧消息内容、不提供历史入口 |

---

## 8. 云日历 TODO 与跨设备同步

### 8.1 为什么是独立仓库

TODO 可以在没有任何工作区时创建，也会跨多个工作区出现。把它放进某一个项目的 Git 仓库会导致：

- 没有项目时不能记录待办；
- 一个 TODO 被多个工作区共享时归属不明；
- 工作区归档或删除会连带丢 TODO；
- 每个项目都需要为日历单独 fetch/push。

因此使用插件自己管理的私有 Git 仓库，作为独立的数据源。默认名称可配置为 `dsh-dafeiyu-calendar`，保存在插件配置 `calendarRepo` 中；未配置时首次启用云端提示创建或选择已有仓库。

仓库结构：

```text
.dsh-calendar.json             { "schemaVersion": 1, "calendarId": "..." }
todos/<uuid>.json              每个 TODO 一个文件（删除后留下墓碑）
```

```json
{
  "id": "a7e3…",
  "schemaVersion": 1,
  "title": "整理发布清单",
  "description": "列出本周要发的版本与回滚步骤",
  "date": "2026-12-18",
  "createdAt": "2026-12-16T15:20:00.000Z",
  "updatedAt": "2026-12-16T15:20:00.000Z",
  "revision": 1,
  "state": "open",
  "deletedAt": null
}
```

### 8.2 同步协议

- 本地写操作先写本地工作副本和 outbox，界面立即反映；因此离线也可以创建/编辑。
- 同步时先 fetch 远程目标分支（不能为同步做强制推送），把远程变化快进到本地，再把 outbox 的每条操作按 `baseRevision` 重放。
- 同一 TODO 文件、同一修订被不同设备并发修改时，revision 不等于当前远程值：不发生覆盖，界面显示冲突，保留服务器版本和本地意图供用户选择“覆盖/另存副本/放弃”。
- 修改不同 TODO 文件的设备并发操作可以在文件层合并且保留双方。
- 删除使用 `deletedAt` 墓碑并递增 revision；另一台设备不会因为“文件不在”就把删除误当成新建。冲突的删除与编辑必须由用户决定。
- 推送使用插件已有的凭据方式（HTTP extra header，不写进仓库 URL 或系统凭据文件）。日历仓库不放到用户工作区目录下。
- 触发时机：插件启动、打开日历面板、每次本地写后、用户点击“立即同步”、重连后。v1 不需要后台 WebSocket；获取到远程更新后在下一次同步自然可见。
- 冲突和失败不阻止本地继续创建工作区；但界面必须显示“待同步/有冲突”，不能假装已同步。
- 云日历仓库默认私有；README 不写用户待办正文，只说明用途。日历写入不依赖任何大肥鱼项目是否打开。

### 8.3 换电脑流程

1. 新电脑安装插件、配置同一 GitHub 账号凭据并关联已有日历仓库（或自动发现已配置的仓库）。
2. 首次启动 fetch 云日历；TODO 按稳定 `id` 出现在相同日期。
3. 已转为大肥鱼的 TODO 通过 `convertedTo.remote` 找到远程仓库；如果该工作区还没在本机打开，显示“已转化，尚未在此设备打开”，不伪造本地入口。
4. 已转为普通工作区的 TODO 只保存本机路径（可选），另一台设备只能看到“已转化（另一台电脑上的本地工作区）”；本地工作区不会随云日历复制。
5. 已删除的 TODO 通过墓碑消失；todo 日期保持纯日期，不因时区变化移动。

### 8.4 校验和失败

- 保存校验：名称非空且 ≤120 字符，描述 ≤4000，`date` 必须是有效的 `YYYY-MM-DD`。
- `id` 由客户端生成 UUID，不按名称或日期生成，因此重名不冲突。
- 日历仓库失效/令牌过期：保留本地副本与 outbox，增大重试间隔；用户可继续本地使用并看到明确状态。
- 不同 schemaVersion 的远端数据：先拒绝写入并提示升级插件，不能猜测。
- 用户要求“立即同步”时若遇到冲突，只处理不同步失败，不自动选择“覆盖”。

---

## 9. 自动创建审查请求

### 9.1 适用对象

- 仅 `kind === 'managed'` 的大肥鱼工作区显示该开关。
- 工作区需要有默认分支和受支持的远端：
  - GitHub：Pull Request（REST API，现有 GitHub token 可复用；owner/repo 从 remote 解析）。
  - GitLab：Merge Request（REST v4，需要新的 GitLab token/配置）。
  - 其他远端：开关禁用，文案解释“当前远端不支持自动创建审查请求”。
- GitLab 需要新增独立的 `gitlabToken`（DSH 凭据库）和可选的 GitLab 主机配置；不能把 GitHub token 当作 GitLab 凭据。GitLab 适配器未交付前，对应工作区的开关禁用并写明原因。
- 普通工作区没有这个开关。它仍然可以通过任务完成 + 手动 merge + archive 使用同一分支生命周期。

### 9.2 提供方接口

统一使用 `ReviewProvider` 逻辑接口，至少包含：

```ts
interface ReviewProvider {
  available(workspace): Promise<{ ok: boolean; reason?: string }>
  findOpen(input: { headBranch: string; baseBranch: string }): Promise<ReviewRequestRecord | null>
  create(input: { title: string; body: string; headBranch: string; baseBranch: string; headSha: string }): Promise<ReviewRequestRecord>
  refresh(review: ReviewRequestRecord): Promise<ReviewRequestRecord>
}
```

- GitHub 从 PR 的 `state`、`merged`、`mergeable` 映射；GitLab 对应 MR 的 `state`、`merged_at`、`detailed_merge_status`。
- 创建前检查 head != base、工作区有远端、默认分支存在、凭据有效。
- PR/MR 正文自动生成简短内容：任务名、变更摘要（若已有）、分支、是否由自动开关创建。不要放 token、路径、用户秘密。
- 评审由用户点击链接去 GitHub/GitLab 或 IDE 完成；插件不执行 merge、不调用 accept。

### 9.3 状态刷新

- `previewCompleteTask` 前刷新一次 provider 状态；
- 打开任务卡、归档预检、用户手动“刷新审查状态”时刷新；
- 已合并时写入 `review.state = merged` 和 `merge.state = merged`；closed 未合并时保留 open 以外的状态并禁自动重建；
- 如果网络不可用，`state` 保留上次已知值并标“未知/离线”，不得把未知当未合并或已合并。

### 9.4 开关保存与失败恢复

- 开关状态以 `.dsh-cloud.json` 的默认分支版本为准。界面开关先做一次本地乐观显示，保存失败则退回。
- 设置与同步路径中的元数据提交独立于任务分支；如果元数据提交会冲突或工作区 dirty，提示用户，不强行合并、不暂存。
- 设置写入成功后，另一台设备同步默认分支即可看到同一配置。
- 开启后第一次完成失败在 provider 的，`review.lastError` 保留；自动重试有上限和退避，不每轮重试无限刷请求。

### 9.5 “每次”与幂等边界

- 同一任务的同一“完成”重复触发不会重复创建；查询现有 open 请求并复用它。
- 若用户再次打开已完成任务并产生新提交，再次完成时更新原请求所在分支（push 已经会使 provider 自动刷新）。
- 若请求已被用户关闭且未合并，自动流程不新建；用户明确点击“重新创建审查请求”才新建。
- 合并后任务不允许再次打开；新改动应新建任务，避免在一个已被 merge 的分支上继续偷偷追加。

---

## 10. Breaking Changes 与用户升级指南

> **这是 breaking change。** 新模型不读取、不转换、不导入旧版本插件的 `state.json`、任务、归档/隐藏记录、worktree 归属或旧日历记录。旧数据对新版本视为不存在；不设计迁移器，也没有兼容读取分支。实现时按主版本发布（建议 `2.0.0`），在 README、安装/更新提示和升级文档中显著标注。

### 10.1 不兼容范围

| 旧版本对象 | 新版本的处理 |
| --- | --- |
| `$DSH_HOME/workspace-calendar/state.json`（version 2） | 完全不读取；新状态写入独立的 `state.v3.json`。旧文件留在原处，不改名、不解析、不删除 |
| 旧 `workspaces[].tasks[sessionId]`、旧归档/隐藏记录 | 视为不存在；不导入成新 `WorkspaceRecord` / `TaskRecord`，也没有 `legacy` 字段或兼容层 |
| 旧插件创建的任务 worktree 及其 workspace 注册 | 新插件不认领、不接管、不自动清理；见 10.2 由用户判断哪些还需要保留 |
| 旧 `.dsh-cloud.json` v1 | 不当作迁移输入；用户重新创建/关联后，只写新的 v2 元数据（`workspaceKey`、`settings`） |
| 旧日历视图 | 不导入；从新 `CalendarTodo` 和新的云日历仓库开始 |
| 旧任务会话 | 不自动挂到新任务上；它们仍是 DSH 自己管理的会话，用户需要时应在升级前保存或导出 |

关键点：**不做自动迁移，也不把“当作不存在”理解为自动删除。** 新插件的启动路径不会打开旧 `state.json` 或解释其中的字段。旧仓库、文件、分支和会话留在原处，由用户按升级指南决定是否保留或清理。

### 10.2 用户升级步骤

升级前建议先留一份人工备份与信息清单；新版本不会自动使用它们，但需要手动迁移或回退时会有用：

1. **记录在意的内容**：工作区根目录、未合并的分支、旧任务中仍需的文件改动、重要聊天。可备份 `$DSH_HOME/workspace-calendar/state.json` 和旧 worktree 目录；如果不需要，可跳过。
2. **安装新主版本（2.x）**。第一次启动创建空的 `state.v3.json`；旧 `state.json` 被忽略，插件不提供“迁移旧数据”按钮或导入向导。升级前先阅读 README 的 breaking change 说明。
3. **重新添加工作区**：
   - 普通工作区：用“添加工作区”选择原来的项目目录。目录和文件不会因升级改变；需要使用任务分支时，显式启用 task branches。
   - 大肥鱼工作区：通过 GIT 地图“找回为工作区/关联已有仓库”，或创建流程选择已有远程并指定原来的目录。不会重建或改指远程；新模型写入新的 `.dsh-cloud.json` v2，自动审查默认关闭。
4. **处理旧任务分支和 worktree**：
   - 先用 `git worktree list`、`git status` 检查旧目录；把要保留的提交合并、cherry-pick 或导出补丁到默认分支。确认没有未提交修改、没有需要保留的内容后，才用 `git worktree remove <path>` 清理。
   - 新插件不把旧任务导入成新任务；需要继续的工作先回到默认分支，再在工作区里新建任务。
   - 若 DSH 自己的工作区注册表仍列出旧 worktree 目录，在 DSH 的工作区管理里移除这些多余的工作区项；这一步不删除目录本身。
5. **旧会话**：新插件不会自动把旧会话挂到新任务上。需要的话在升级或删除前查看/导出。新模型的“编辑消息/清空聊天”只会物理删除它自己创建的任务会话。
6. **日历**：新 TODO 从零开始；在设置中启用云日历即可开始同步。旧版本由工作区派生出的日历时间线不会导入。
7. **降级**：不支持无缝回退。若需回到旧版本，先恢复之前备份的环境；新版写出的 `state.v3.json` 和 `.dsh-cloud.json` v2 不保证旧版本能理解。

### 10.3 发布与文案

- 版本号必须反映 breaking：建议 `2.0.0`，不能用 patch/minor 伪装成兼容升级。
- `README.md`、`DETAIL.md` 顶部增加“升级前必读 / Breaking Changes”；链接到本节和 HTML 稿的升级区块。
- 不在代码中检测旧 `state.json`，也不根据旧文件是否存在弹出迁移提示；升级说明由 README、DETAIL、发布说明和本设计稿承载，避免暗示存在自动迁移。
- 更新生成的 `AGENTS.md` / `README` 模板：写成“工作区一份规范目录；运行中的任务有插件管理的隔离目录”；新模板不覆盖旧工作区里已经生成的文件，这在 Breaking 说明中注明即可。
- 新增文案进入 `zh`、`en`、`ja`、`es`、`fr`、`de`、`ru`、`pt`。不提供迁移入口、迁移预览或兼容回滚 UI。

---

## 11. 安全、失败处理与降级

### 11.1 安全

- 打开目录只接受 workspace id；不使用 `shell: true` 拼接命令，系统文件管理器参数作为独立参数传递。
- `todo.convert` 传入的是 TODO id 与类型，最终创建路径来自现有用户选择对话框，不信任前端传来的绝对路径。
- GitHub/GitLab token 仅存在于 DSH credential store；不写进仓库、日志、日历 JSON、PR 正文。
- 任何 push 都不使用 `--force` 或 `--force-with-lease`；自动审查只增加提交，不改写历史。
- 归档前不强制删除 dirty worktree；不使用 `git clean` 或 `reset --hard` 作为完成/切换的捷径。
- 用户自己的未知分支永远不删；只删插件可证明归属的 `branchCreatedByPlugin` 且任务状态已合并且已归档的分支。
- 文件列表展示时对路径做相对显示并转义；错误中的 git 输出截断，不暴露 token。

### 11.2 原子性与失败恢复

| 步骤 | 失败后的处理 |
| --- | --- |
| 创建工作区（TODO 转化） | 不把 TODO 标为 converted；重复请求用 conversionId 找回已有结果 |
| commit/push | 任务保持 active，worktree 保留，所有改动仍在 |
| 创建 PR/MR | 保留 completed 和提交，review 记录标 failed/待重试，不声称有 request |
| 删除 worktree | 若因占用失败，任务保留 archiving + cleanup retry，不删 branch |
| 删除 branch | 如果删除失败，保留 archiving，不能把任务显示为 archived |
| 编辑 fork/prompt 失败 | 旧任务和旧会话不变；新子会话立即物理删除，删除失败进入 `sessionCleanupQueue`，用户可重试编辑 |
| 编辑成功但旧会话删除失败 | 任务使用新会话；旧会话隐藏并进入清理队列重试，不提供历史入口，不保留旧消息内容 |
| 清空聊天 | 新空会话创建成功后才切 current；旧会话物理删除，删除失败进入清理队列；新会话创建失败时保留旧会话 |
| 云日历保存 | 本地成功、待同步；冲突时保留双方；不自动覆盖 |

### 11.3 可观测性

- 每个状态转换记录 `taskId`、`workspaceKey`、操作名、结果与耗时摘要，日志不包含完整对话或 token。
- 清理后台任务保留 `lastError`、下一次重试时间与用户可见重试入口；会话物理删除不提供撤销。
- UI 在显示“已同步/已合并/已归档”前必须读取 Host 返回值或最新状态，不靠乐观状态直接显示最终结果。

---

## 12. 验收标准与测试计划

### 12.1 验收用例

| ID | Given / When | Then |
| --- | --- | --- |
| A1 | 一个 managed 和一个 regular 工作区并排 | managed 是鱼图标 + 强调色，regular 是中性文件夹；没有“云/大肥鱼”等文字徽标；靠图标形状而非只靠颜色 |
| A2 | 点击工作区 `…` → “打开工作区所在目录” | 打开 `rootPath`；路径缺失时禁用并给原因 |
| A3 | 规范目录 dirty，点击打开任务到 VS Code | 不切分支；列出 dirty 文件；原文件保持 |
| A4 | 同工作区两个任务并发 | 各自运行 worktree；顶层列表仍只一份工作区 |
| A5 | 任务完成后运行 worktree 被释放 | 规范目录可安全切换该任务分支；没有任务作为顶层 workspace |
| A6 | 用户完成有文件差异的任务，autoReview 开 | 生成一次 PR/MR 并显示链接；不自动合并 |
| A7 | 再次点完成、网络重试或刷新 | 不创建第二个打开请求；复用原请求 |
| A8 | 任务无 diff，autoReview 开 | 不创建空请求 |
| A9 | 未合并/有 dirty 的任务点归档 | 阻止；除非显式“放弃并归档”二次确认 |
| A10 | 合并后归档任务 | 删 worktree、插件任务本地/远端分支，会话归档；默认分支不动 |
| A11 | 所有任务归档后归档工作区 | 只删插件任务分支，默认分支与云端仓库保留，用户分支不误删 |
| A12 | 在用户消息点编辑后重发 | 新会话只含前缀 + 编辑消息；旧会话（含原消息及后续消息）从持久化存储和索引物理删除，不可再从界面查看或恢复 |
| A13 | 编辑之前之后有文件改动 | 文件、分支、提交完全不变；界面列出受影响文件 |
| A14 | 清空聊天 | 新空会话绑定同一 task/分支；不切分支、不改文件；旧会话被物理删除，界面没有历史入口 |
| A15 | 双击日历空白日期并保存 TODO | 新 TODO 出现在该日期；无结束时间；可离线保存 |
| A16 | 两台设备编辑同一 TODO / 一台删除 | 冲突保留双方或冲突提示；删除通过墓碑传播；不静默覆盖 |
| A17 | 新电脑登录并同步日历 | TODO 按日期出现；已转化的大肥鱼关联远端身份正确 |
| A18 | TODO 转化成功 / 失败 | 成功后才 `converted` 并链接；失败仍 open；重复提交不建两个工作区 |
| A19 | 升级说明与版本号 | 发布说明明确标注 BREAKING CHANGE 和手动升级步骤；主版本号、README、DETAIL 与设计稿互相一致；没有“迁移旧数据”入口 |
| A20 | 新版本启动时存在旧 `state.json` | 新模型不读取、不转换旧文件；从空 `state.v3.json` 启动；旧记录不显示成新任务，旧文件不被改名或删除 |

### 12.2 测试层次

1. **纯领域单测**：状态机转换、schema 校验、date 解析、revision/幂等、分支归属规则。不访问真实 GitHub、Git 或 DSH。
2. **Git 集成测试**：在临时仓库用真实 `git` 验证 switch / worktree / merge-base / dirty / squash merge 后的判断；每个测试独立 tmpdir。
3. **Host 服务测试**：用假的 provider、文件系统和 session service 验证完成 saga、失败回滚、后台重试、并发锁。
4. **DSH 会话集成测试**：验证 `sessionController.fork` 的前缀、编辑后续消息不进入新会话；旧会话持久化记录和索引在编辑/清空后被物理删除；删除失败时只进清理队列并可重试；没有历史列表。所有测试用临时 session，不依赖真实用户会话。
5. **同步集成测试**：两个本地 clone 模拟两个设备，覆盖并行编辑、删除墓碑、离线 outbox、冲突、新设备首次拉取；不依赖真实网络。
6. **UI 手工/E2E**：对上述 A 用例做键盘、触屏、深色主题和减少动态效果检查。新增测试脚本使用 Node 内置 test 或团队约定的测试框架；当前包尚无测试脚本，需在实施时添加。
7. **Breaking 升级验证**：准备一个 v2 状态 fixture，启动新版本并断言从未读取/转换它，也没有基于旧文件存在的迁移提示；确认新状态文件生成、README 升级说明可达。另做一遍人工升级演练，按 10.2 的步骤重建一个普通和一个大肥鱼工作区。

公开网络验证（真实 GitHub/GitLab 建 PR）应在拥有测试仓库和凭据的受控环境进行，不能污染用户仓库。

---

## 13. 实施切片与代码影响

### 13.1 切片

| 切片 | 内容 | 依赖 | 可独立验收 |
| --- | --- | --- | --- |
| S0 基础设施 | `state.v3.json`、领域类型、状态机纯函数、并发布局；不包含旧数据迁移代码 | 无 | 领域单测、升级说明 |
| S1 工作区体验 | 鱼图标替换文件夹图标 + 颜色标识（无文字徽标）、打开目录菜单、可见性/类型 UI | S0 的工作区字段 | A1、A2 |
| S2 分支与生命周期 | 规范目录/运行 worktree、分支归属、显式完成、归档预检和清理 | S0 | A3–A5、A9–A11 |
| S3 对话操作 | 消息编辑重发、清空聊天、会话替换与物理删除 | S0；需要 S2 的任务/分支映射 | A12–A14 |
| S4 自动审查 | provider 接口、GitHub，然后 GitLab、设置同步、幂等请求 | S2 | A6–A8 |
| S5 云日历 | TODO 实体、双击创建、日历 UI、云同步、转化 | S0；转化入口接 S2 | A15–A18 |

建议顺序：S0 → S1 → S2 → S3 与 S4（在 S2 完成后可并行，S4 可视为 S2 的后续）→ S5。云日历的同步核心可以在 S1 之后并行开工，但转化 UI 要等 S2 的 workspace key 和启用任务分支规则稳定。

每个切片都包含：Host 逻辑、UI 文案、locale 补全、测试、文档；不应把“代码能跑但同步冲突丢数据/归档误删”作为可接受的中间发布。

### 13.2 代码边界

当前插件的主体是 `workspace-calendar/index.js`（Host，约 4200 行）与 `workspace-calendar/client.js`（Client，约 7000 行），没有独立测试目录。建议不要让这次功能继续全部堆进两个大文件：

- **Host**
  - `lib/domain/`：任务、工作区、TODO 的纯类型/状态转换/校验，不依赖 DSH 与 Git。
  - `lib/git/`：canonical/runtime worktree 管理、branch switch 规则、merge 检查、owner 判定。
  - `lib/services/`：任务生命周期、归档、会话替换与物理删除、TODO 转化。
  - `lib/providers/`：GitHub/GitLab review provider 适配器。
  - `lib/calendar/`：TODO 仓库读写、outbox、冲突。
  - `index.js` 继续做依赖注入、路由注册与新插件的装配；旧 1.x 数据兼容/迁移分支直接删除，不把一个 4k 行文件继续堆大。
- **Client**
  - 保持现有 `window.__ModuleLoader__` 装载方式不变；新增的 UI/纯状态模块可以按当前 Loader 支持的 require 入口组织，最终由 `client.js` 的 factory 装配，不引入未验证的构建链。
  - 所有新字符串加入 locale 字典；工作区行的大肥鱼标识复用现有 `record.managed` 判断，不复制另一套“看名字猜类型”的逻辑。
- **package/files/docs**
  - 新增 Host 子模块纳入 package 的 `files`；`docs/` 随包发布；
  - `README.md`、`DETAIL.md`、`AGENTS.md` 生成模板要在实现切片中同步更新；
  - 更新 `DETAIL.md` 中“每个任务创建 worktree”“归档只是恢复”等过时说明，并在顶部链接 breaking change 与升级指南；
  - 为设计文档保留两套格式：本 Markdown 是规范，HTML 是面向评审与理解的可视化稿；两者变更时同步。

### 13.3 与旧版设计的关系

- 这是新的主版本设计基线，不是 1.x 的兼容扩展。旧版 [任务清理设计](./task-cleanup-design.md) 与 [新会话准备设计](./session-preparation-design.md) 保留为历史资料，不再作为实现约束；新实现按本文的“隐藏/归档分离”和“物理删除旧会话”执行。
- “首次模型 turn 前准备 worktree”的思路可以继续参考，但**不继承旧的 workspace/task 数据，也不接管旧 worktree 路径**。
- 旧 `workRoot/worktrees/<repo>/<branch>` 目录不会在升级时被识别或清理；用户按 [10.2 升级步骤](#102-用户升级步骤) 自行判断。

---

## 14. 结语

这套设计把“工作区”“任务”“一次性待办”重新分开：

- 工作区是稳定项目和一个规范目录；
- 任务是分支和会话的生命周期；
- 日历 TODO 是还没有进入开发的工作意图；
- worktree、会话替换与同步缓存都是实现手段，不上升成用户需要管理的对象。

确认的三个决策（后台临时 worktree、显式完成、对话回退不等于文件回退）是所有流程的前提。按本设计实施时，最重要的保护是：**不自动覆盖用户文件，不删未合并分支，不把未知状态显示成成功，不在编辑/清空后保留旧会话，不把 breaking change 伪装成兼容升级。**
