# 工作区、任务与大肥鱼日历 TODO 重构详细设计

> 配套 HTML 设计稿：[workspace-evolution-design.html](./workspace-evolution-design.html)
>
> 状态：实现对齐版 · v1.3 · 2026-12-18（对齐 `2.2.8` 实现）
>
> 范围：`dsh-dafeiyu-workspace` 插件，以及其在 DeepSeek Harness 中呈现的工作区列表、任务、聊天入口和日历
>
> 当前版本：`2.2.8`
>
> **后续变更（2026-12-24）：** 移除“归档任务并清理分支”和“归档工作区”两个最终归档动作；任务归档统一使用 DSH 原生 session 归档，已归档任务通过“删除任务”或“删除所有已归档任务”清理分支、worktree 与会话。下文如仍提到最终归档接口，以本条为准。
>
> **BREAKING CHANGES：** 本设计不与 1.x 的插件状态数据模型兼容；旧状态、旧任务、旧 worktree 归属和旧归档记录一律视为不存在。旧 `state.json` 不读取、不转换、不导入，也不会被自动删除。旧 `.dsh-cloud.json` / `AGENTS.md` 标记仅用于识别已有仓库，不导入旧任务或旧日历。升级方法见 [第 10 节](#10-breaking-changes-与用户升级指南)。

## 目录

0. [实现快照（2.2.8）](#0-实现快照)
1. [设计摘要](#1-设计摘要)
2. [已确认的决策与目标](#2-已确认的决策与目标)
3. [领域模型与持久化](#3-领域模型与持久化)
4. [任务、分支与归档状态机](#4-任务分支与归档状态机)
5. [关键流程](#5-关键流程)
6. [界面与交互设计](#6-界面与交互设计)
7. [Host 逻辑接口与并发控制](#7-host-逻辑接口与并发控制)
8. [云大肥鱼日历 TODO 与跨设备同步](#8-大肥鱼日历云端-todo-与跨设备同步)
9. [自动创建审查请求](#9-自动创建审查请求)
10. [Breaking Changes 与用户升级指南](#10-breaking-changes-与用户升级指南)
11. [安全、失败处理与降级](#11-安全失败处理与降级)
12. [验收标准与测试计划](#12-验收标准与测试计划)
13. [实施切片与代码影响](#13-实施切片与代码影响)
14. [结语](#14-结语)

---

## 0. 实现快照

本节记录 2026-12-18 校对时的实际实现，后文展开细节。`workspace-calendar/package.json` 当前为 `2.2.8`，Host 逻辑在 `workspace-calendar/index.js`，Client 已拆为 `client.*.js` chunks。

| 主题 | 当前实现 |
| --- | --- |
| 持久状态 | 入口只读 `state.v3.json`；`workspaces`、`todos`、`pending`、`requestResults`、`sessionCleanupQueue`、`todoSync` 都在这个文件里。没有独立的 `calendar/` 本地工作副本或 outbox。 |
| 任务与分支 | 任务记录挂在工作区的 `tasks` 字典下，以当前 session id 为键；`taskId` 稳定。初始分支为 `task-<会话短 id>`，首条用户消息后由模型总结为英文 `task-<slug>`（最多 20 个 ASCII 字符）。 |
| 首次 turn | `session/created` / `agent/created` 后台预热 worktree。`prepareGate` 开启时首次模型 turn 最多等 10 秒；准备失败、超时或无法验证工作目录会抛出 `worktree_not_ready`，**不会退回规范目录执行**。 |
| 自动审查 | 开关是工作区级 `WorkspaceRecord.autoReviewEnabled`；仅大肥鱼工作区可用，新创建的默认开启。普通工作区始终关闭、不显示开关。工作区菜单通过 `set-auto-review` 修改；`.dsh-cloud.json` 的 `settings.autoReviewEnabled` 与托管工作区设置保持同步。当前有 GitHub PR 与 GitLab MR 两个 `reviewProviders` 适配器。 |
| 审查失败边界 | 有改动且该工作区开启自动审查时，先检查 provider 和 token，再 push，再创建/复用 PR/MR。远端不受支持或缺少 token 时，完成任务返回错误且任务保持 active；push 成功但创建审查请求失败时任务可进入 completed，并保存 `reviewError` 供重试。 |
|大肥鱼日历 TODO | 本地状态为每条 TODO 的 `dirty` / `syncedRevision`，通过 GitHub Contents API 读写宿主的私有日历仓库；不再使用 Git clone、outbox 或 `baseRevision` 重放。`localCalendar` 可完全关闭同步，TODO 可导出/导入 JSON。 |
| TODO 转化 | 先选目录并确认是否初始化 Git，再创建/注册工作区。进入 managed 时调用 promotion（创建意图），已有 remote 不会被改写；成功写 `convertedTo` 后才标记 `converted`。 |
| 归档 | “隐藏”仍只是 DSH session 归档，可恢复；“归档任务并清理分支”和“归档工作区”是单独的最终清理。最终归档先调用 `preview-archive-task` / `preview-archive-workspace`，弹出包含 branch、worktree、base 与用户分支数量的确认框；未合并时需勾选专门确认，UI 会传 `discardUnmerged` / `discardBranches`。 |

第 3、4、5、7、8、9、13 节均已按上述实现改写；早期评审稿中“全局自动审查”“只支持 GitHub”“本地 clone + outbox”以及“强制放弃只在 API”的表述已不再适用。

## 1. 设计摘要

这次改动不是在现有实现上继续叠加六个按钮，而是把对象关系统一为下面这条链：

```mermaid
flowchart LR
  T[大肥鱼日历 TODO] -->|转为工作区| W[工作区<br/>普通 / 大肥鱼]
  W --> K[任务<br/>一条分支 + 一段会话]
  K -->|显式完成| R[GitHub PR / GitLab MR]
  R -->|用户接受并合并| M[已合并]
  M -->|归档任务| A[清理分支与临时目录]
  A -->|全部处理完| WA[归档工作区<br/>清理插件任务分支]
```

四个核心对象：

| 对象 | 含义 | 是否对应一个代码目录 | 是否对应 Git 分支 |
| --- | --- | --- | --- |
|大肥鱼日历 TODO | 某一天要做的待办，尚未进入开发 | 否 | 否 |
| 工作区 | 一个项目的稳定代码根目录 | 是，每个工作区只有一份用户可见目录 | 通常当前检出主分支 |
| 任务 | 工作区内的一次工作 | 否；运行期间有后台临时 worktree | 是，一条分支 |
| 审查请求 | 任务分支请求合入默认分支的 GitHub Pull Request 或 GitLab Merge Request | 否 | 否，引用两条分支 |

三条已确认的设计决策：

1. **采用后台临时 worktree、用户只看到一份工作区目录。**
2. **“完成任务”是显式动作。** 模型结束一次回复不等于任务完成。
3. **编辑消息只回退对话，不回退文件，也不回退 Git 提交。**

本文其余默认方案：

- 新任务默认各自获得一条分支；同一分支被多个任务记录引用时，归档预检以 `branch_shared` 拒绝清理。任务卡仍允许手动把分支改为已有分支，因此“一对一”不是宿主强制保证。
- 普通工作区与云托管解耦：普通工作区在需要时也可以启用任务分支；通过大肥鱼日历 TODO 转化得到的普通工作区默认启用。
- “归档”是合并后的清理动作，不等同于仅隐藏列表。另保留非破坏性的“隐藏”。
- 大肥鱼日历 TODO 跨工作区存在，因此使用独立的大肥鱼日历云端仓库，不放进某一个工作区的仓库。
- 自动创建审查请求由工作区级 `autoReviewEnabled` 控制，仅适用于大肥鱼工作区；新创建的默认开启，普通工作区始终关闭。当前支持 GitHub PR 与 GitLab MR，只创建或复用审查请求，不自动合并。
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
| 6 | 大肥鱼缺自动审查请求开关 | 工作区级 `autoReviewEnabled`、完成时幂等创建 GitHub PR / GitLab MR、不自动合并 |

### 2.2 目标

- 用户看到的顶层列表只包含真正的“工作区”，不再包含任务 worktree。
- 任务启动时不影响规范工作目录；多个任务可以并发运行且互不覆盖文件。
- 一份物理目录与多个并发任务的矛盾，通过“规范目录 + 临时执行 worktree”解决，而不是隐藏冲突。
- 用户编辑或清空对话不会产生分支、切换分支、修改文件或生成新的任务卡。
- 大肥鱼日历 TODO 即使没有工作区、没有打开任何项目，也可以在换设备后同步。
- 任务完成、审查、合并、归档的状态可追踪；危险动作先预览再执行。
- 旧版本数据按不存在处理：不设计迁移器，不保留兼容读取；在说明中明确 breaking change 并提供人工升级步骤。

### 2.3 非目标

- 不做自动接受或自动合并 Pull Request / Merge Request。
- 不把聊天回退变成代码回退、工作树快照或 Git reset。
- 不要求“同一物理目录里同时运行多个写文件任务”；该限制无法由普通 Git 工作目录规避。
- 不删除用户自己创建、插件没有记录的 Git 分支。
- 不做旧版本的数据迁移、兼容适配或回滚兼容。
- 当前不提供跨用户的日历共享或团队审批流；云端日历同步只使用 GitHub Contents API。

### 2.4 术语

| 术语 | 定义 |
| --- | --- |
| 规范工作目录（canonical checkout） | 工作区记录的 `path`。用户的工作区、VS Code 的默认打开目录、文件管理器打开的目录都是它 |
| 运行 worktree（runtime worktree） | 插件在后台为正在运行的任务创建的临时 Git worktree。不进入工作区列表，不是 DSH 工作区 |
| 任务分支 | 每个任务记录的 Git 分支；初始名为 `task-<会话短 id>`，首条用户消息后自动改名为 `task-<AI 英文摘要>`（最多 20 个 ASCII 字符） |
| 默认分支 | 工作区仓库作为合并目标的默认分支，通常是 `main`，不能写死为 `main` |
| 会话替换 | 编辑或清空时用新会话替换任务当前会话；替换成功后旧会话从持久化存储中物理删除，不保留历史版本 |
| 审查请求 | GitHub Pull Request 或 GitLab Merge Request；`ReviewRequestRecord.provider` 为 `github` 或 `gitlab` |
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
    string workspaceId
    string path
    boolean managed
    string lifecycle
  }
  TASK {
    string taskId
    string branch
    string phase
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

`state.workspaces` 以当前设备的 DSH workspace id 为键，不是以 `workspaceKey` 为键。`workspaceKey` 是跨设备稳定的 UUID，会写入 `.dsh-cloud.json`。

```ts
interface WorkspaceRecord {
  workspaceId: string         // 当前设备的 DSH id，也是 state.workspaces 的键
  workspaceKey: string        // 跨设备稳定 UUID
  title: string
  path: string                // 唯一的规范工作目录，永不为运行 worktree
  createdAt: string
  archivedAt: string | null
  managed: boolean            // true = 大肥鱼工作区
  taskBranches: boolean       // 是否启用插件任务分支能力
  visibility: 'visible' | 'hidden'
  lifecycle: 'active' | 'archiving' | 'archived'
  autoReviewEnabled: boolean  // 仅 managed 工作区可用；新建时默认 true；普通工作区恒为 false
  color: number
  tasks: Record<string, TaskRecord> // 键是任务当前 session id

  repoName: string
  remoteUrl: string | null
  remoteHost: 'github' | 'gitlab' | 'other' | null
  repoFullName: string | null
  createdByPlugin: boolean
  markerOrigin: 'created' | 'adopted' | null
  gitStatus: 'pending' | 'ok' | 'error' | 'missing-path' | 'unmanaged'
  gitError: string | null
  docsReady: boolean
  markerReady: boolean
  originChecked: boolean
  pushNoteReady: boolean

  conversion?: { todoId: string; conversionId: string; at: string }
}
```

约定：

- `path` 是唯一对用户可见的工作区目录，也是“打开工作区所在目录”和“在 VS Code 打开工作区”的目标。
- `workspaceId` 只在本机使用。跨设备引用大肥鱼工作区时使用仓库元数据和 `workspaceKey`；`convertedTo` 同时保留本机 `workspaceId` 供当前设备跳转。
- 普通工作区的 `taskBranches` 默认关闭，避免无意改写原生工作区。用户在菜单中显式启用，或通过 TODO 转化时确认启用。启用要求目录是 Git 仓库；不是时先询问是否初始化，不能直接初始化。
- `managed` 决定大肥鱼身份；`taskBranches` 只决定是否可使用分支任务。启用任务分支不会把普通工作区变成大肥鱼工作区。
- “隐藏工作区”通过 `archive` / `restore` 走 DSH 的 session 归档并维护 `archivedAt`，不会改变 `lifecycle`；“归档工作区”最终把 `lifecycle` 设为 `archived`、`visibility` 设为 `hidden`，之后不能恢复。`lifecycle` 类型仍接受 `archiving`，但当前工作区清理路径不写入该中间态。
- **自动审查是工作区级开关。** 完成流程读取 `record.autoReviewEnabled`；托管工作区的同一值写入 `.dsh-cloud.json` 的 `settings.autoReviewEnabled`。新创建的大肥鱼工作区在创建或 promotion 时默认打开，普通工作区默认关闭；已经是 `managed` 的记录保留用户设置，`demoteWorkspace` 会把开关设回 false。`set-auto-review` 负责修改状态并同步默认分支上的 marker。
- `tasks` 的键在编辑/清空会话时会从旧 session id 重绑到新 session id；因此不能把 session id 当任务身份，也不能把 `tasks` 的历史键当作任务历史。

### 3.3 任务记录

任务 ID 不能继续使用 session id。编辑消息会换一个新会话，清空聊天也会换一个新会话；如果任务以 session id 为主键，一次对话操作就会产生重复任务。

```ts
interface TaskRecord {
  taskId: string
  sessionId: string
  currentSessionId: string
  phase: 'active' | 'completed' | 'archiving' | 'archived'
  branch: string
  baseBranch: string | null
  worktreePath: string | null
  createdAt: string
  completedAt: string | null
  completedHead?: string
  archivedAt: string | null
  deletedAt: string | null
  review: ReviewRequestRecord | null
  merge: {
    state: 'unmerged' | 'merged' | 'unknown'
    detectedBy?: 'provider' | 'ancestry'
    at?: string
  }
  reviewError?: string | null
  reviewLastAttemptAt?: string | null
  prepare: {
    status: 'queued' | 'running' | 'ready' | 'failed' | 'cancelled'
    attempts: number
    error?: string | null
    retryAt?: string | null
    startedAt?: string | null
    finishedAt?: string | null
  } | null
  branchNaming?: 'summary'
  autoBranch: boolean
  goal: string
  error: string | null
  cleanup: {
    state: 'idle' | 'pending' | 'retry' | 'done'
    pendingSteps?: string[]
    lastError?: string | null
    retryAt?: string | null
    at?: string
  } | null
  archive?: {
    state: 'running' | 'retry' | 'done'
    attempts: number
    discardUnmerged: boolean
    lastError?: string | null
    retryAt?: string | null
    startedAt?: string
    updatedAt?: string
    completedAt?: string
  } | null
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
- 任务记录存放在所属工作区的 `tasks[currentSessionId]` 下；编辑/清空时 Host 先创建新会话并重绑这条记录，再删旧会话。任务里没有 `workspaceKey`，归属由外层工作区记录表达。
- 新任务默认各自得到一条分支，但宿主没有对“手动把两个任务设为同一分支”做强校验；`branch_shared` 会在归档前阻止清理共享分支。
- `currentSessionId` 是任务当前唯一的有效会话。编辑/清空成功后，旧会话不进入任何“历史”字段，也不出现在任务列表或聊天历史入口；它会被物理删除。删除失败时只在 `sessionCleanupQueue` 留 id 重试，不保留其消息内容，也不把旧会话当成可切换版本。
- 任务是否正在运行不落盘为权威字段，实时读取 DSH 会话状态（`running`、待处理审批/问题等）。界面不能把“session 存在”当成“任务正在运行”。
- 运行 worktree 路径缓存在 `worktreePath`，由 `workspaceKey + taskId` 派生，是清理后会重建的缓存，不是任务身份。完成后置为 `null`；`prepare` 记录 queued/running/ready/failed/cancelled 与重试时间。
- `archive` 记录最终归档尝试的 state、attempts、弃合并标志和失败退避；归档失败时 `phase` 保持 `archiving`，不能显示为 `archived`。

### 3.4 审查请求记录

```ts
interface ReviewRequestRecord {
  provider: 'github' | 'gitlab'
  repository: string          // owner/repo（GitHub）或 group/project（GitLab）
  number: number              // PR number 或 GitLab MR iid
  url: string
  state: 'open' | 'merged' | 'closed' | 'unknown'
  headBranch: string
  baseBranch: string
  headSha?: string
  lastSyncedAt: string
  lastError?: string | null
  apiBase?: string            // GitLab 使用，例如 https://gitlab.com/api/v4
}
```

请求的提供方返回状态是合并判断的第一来源。最终归档前会刷新 open/unknown 的 PR/MR，并用本地 `merge-base --is-ancestor` 的祖先关系作为后备；提供方返回 `merged` 优先。squash merge 后祖先关系可能不成立，不能据此否定 GitHub/GitLab 已返回的 `merged`。

### 3.5 大肥鱼日历 TODO 记录

TODO 完全独立于工作区。它在云端同步，因此不应携带本机路径或本机 workspace id 作为身份。

```ts
interface CalendarTodo {
  id: string
  schemaVersion: 1
  title: string                  // 1–120 字符
  description: string            // 0–4000 字符，允许为空
  date: string                   // 本地大肥鱼日历日：YYYY-MM-DD；没有结束时间
  createdAt: string              // UTC 审计时间，不用于日历定位
  updatedAt: string
  revision: number               // 从 1 开始，每次有效修改 +1
  dirty: boolean                 // 是否有尚未同步到云端的本地改动
  syncedRevision: number         // 最近一次已同步的 revision
  state: 'open' | 'converted' | 'archived'
  archivedAt: string | null       // 归档时间；未归档为 null
  workspaceLink?: {               // 可选的现有工作区关联；跨设备以 workspaceKey 识别
    workspaceId: string | null    // 仅本机有效，云端副本不保存
    workspaceKey: string | null
    title: string
  } | null
  convertedTo?: {
    kind: 'regular' | 'managed'
    workspaceId: string
    workspaceKey: string
    date: string
    conversionId: string
    remote?: { provider: 'github' | 'gitlab' | 'other'; repository: string; url: string }
  }
  deletedAt: string | null       // 墓碑；不从同步历史里物理消失
}
```

- `date` 是纯日期，不使用 UTC 时间戳。切换时区后日期不能偏移。
- 没有 `endDate`、`dueTime` 或结束时间字段。日历格子的位置只由 `date` 决定。
- “创建时间就是对应日期”在本设计中表达为：TODO 的日程日期就是双击的日期；`createdAt` 是技术审计字段，不在界面装作截止日期。
- 已转化的 TODO 保留为只读历史，默认不占活动 TODO 的视觉层；可展开查看并跳到工作区（如果本机存在该工作区）。
- TODO 可以关联现有工作区，也可以不关联任何工作区；关联只记录稳定身份 `workspaceKey` 和显示用标题，本机 `workspaceId` 在读取时重新解析。未关联工作区的 TODO 仍可归档，归档与恢复不依赖工作区。
- 同一个 `workspaceKey` 可能因为历史 `workspaceId` 记录尚未删除而对应多条本地 workspace 记录。解析关联时必须优先选择当前仍在 DSH 注册表中且未归档的那一条（同等条件下取最新），不能只取第一条 key 匹配；本地 `workspaceId` 只有在该工作区仍然存活时才可作为解析依据。客户端下拉选项遇到重复 key 时用 `workspaceId` 区分，避免选项 key 冲突。
- 已归档的 TODO 保留为只读记录，默认不占活动 TODO 的视觉层，可恢复为 `open`；已转化与已归档互斥。
- 日历右上角的“未归档 / 已归档 / 全部”同时筛选工作区和 TODO：未归档只显示活动 TODO（`open`），已归档只显示 `archived`，全部显示所有未删除记录（含已转化历史）。
- 上传到大肥鱼日历云端的 TODO 文件不包含本地同步字段 `dirty`、`syncedRevision`、`resolvedWorkspaceId` 和本机 `workspaceId`；云端只保存用户字段、revision、state、archivedAt、workspaceLink、convertedTo 与 deletedAt。`convertedTo` 保留原 `date` 与 `conversionId`，重复转化可用同一个 conversionId 重放结果。

### 3.6 持久化位置

| 数据 | 位置 | 说明 |
| --- | --- | --- |
| 插件状态 | `$DSH_HOME/workspace-calendar/state.v3.json` | 顶层 `version: 3`；含 `workspaces`、`pending`、`todos`、`requestResults`、`sessionCleanupQueue`、`todoSync`。旧 `state.json` 完全不读取 |
| TODO 本地数据 | 同上 `state.v3.json` 的 `todos` / `todoSync` | 不再有 `calendar/` 目录、独立本地 clone 或 outbox；`dirty` 与 `syncedRevision` 表示差异 |
|大肥鱼日历云端仓库 | GitHub 私有仓库；有 `state.todoSync.repo` 时沿用，否则 `<owner>/dsh-dafeiyu-calendar` | 仓库根 `.dsh-calendar.json`、`todos/<uuid>.json`；只在 GitHub Contents API 中读写 |
|大肥鱼仓库元数据 | `.dsh-cloud.json` 与生成的 `AGENTS.md` | 写入 `workspaceKey` 和仓库来源信息；`settings.autoReviewEnabled` 是托管工作区开关的跨设备镜像 |
| 运行 worktree | `<workRoot>/runtime/<workspaceKey>/<taskId>/` | 由任务记录缓存路径；不注册为 DSH workspace，不写入大肥鱼日历云端 |

新模型不读取旧 `state.json`，也没有迁移/兼容读取分支。`state.v3.json` 从空状态开始；旧文件留在原处，不在启动时解析、改名或删除。

### 3.7 `.dsh-cloud.json` 元数据 v2

仓库 setup 会写入下面这个 v2 元数据；旧 `.dsh-cloud.json` 或带 `dsh-cloud-workspace` 的 `AGENTS.md` 仅用于仓库识别：

```json
{
  "plugin": "dsh-dafeiyu-workspace",
  "kind": "dsh-cloud-workspace",
  "version": 2,
  "workspaceId": "当前设备的 DSH workspace id",
  "workspaceKey": "跨设备稳定 UUID",
  "workspaceTitle": "示例项目",
  "origin": "created",
  "createdAt": "2026-12-16T00:00:00.000Z",
  "settings": {
    "autoReviewEnabled": false
  }
}
```

`settings.autoReviewEnabled` 在工作区创建/配置时写入，由 `set-auto-review` 在默认分支更新。新机器或重新 setup 时，这个值会被读回 `WorkspaceRecord.autoReviewEnabled` 并控制完成行为。

**实现对齐：** 开关值现在会通过 `set-auto-review` 同时更新 state 与默认分支的 marker。默认分支当前已检出时要求工作区干净；否则用临时 Git index 在默认分支生成一个只改 `.dsh-cloud.json` 的 commit（`commitAutoReviewMarker`），不切换规范目录，也不会把设置提交到任务分支。push 失败会作为返回结果的 warning 保留，下一次同步或重试可再推；local commit 已成功时不会把开关悄悄改回。旧 v1 marker 或生成的 AGENTS 标记会用于“是否由本插件创建/采用”的识别；setup 会把默认分支 marker 中的 `autoReviewEnabled` 读回本机。

---

## 4. 任务、分支与归档状态机

### 4.1 对象生命周期

工作区生命周期：

```mermaid
stateDiagram-v2
  [*] --> active
  active --> active: 隐藏工作区（archivedAt，可恢复）
  active --> archived: 归档工作区（全部任务已归档且目录干净）
  archived --> archived: 不可恢复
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
- 有未合并分支时默认不能进入 `archiving`。最终归档的 UI 先展示 `preview-archive-task` 的 branch、base、worktree 与未合并数量；用户勾选“我确认放弃未合并的改动”后，对话框才传 `discardUnmerged: true`。普通归档不勾选时仍要求提供方返回 merged 或本地祖先检查确认已合并。
- `merged` 是任务上的事实或 `review.state`，不另立一个不可撤销的任务阶段。用户合并后仍由用户选择何时归档。
- 进入 `archived` 后任务只读；不允许再编辑对话或让 agent 继续修改该分支。需要继续工作就在工作区里新建任务。

### 4.2 不变量

以下不变量由 Host 校验，客户端不能自行推断：

1. **工作区与规范目录由 DSH registry 中的 workspace id 定位。** 任务的运行 worktree 不是 DSH workspace，不进入顶层列表。
2. **一个本地分支同一时刻最多被一个 worktree 检出。** 调用 `git switch` / `git worktree add` 前都重新检查，不依赖缓存；复用 worktree 前还要验证路径归当前任务或当前用户管理。
3. **任务记录持久化自己的 branch。** 新建任务默认使用由 session id 派生的唯一初始分支；手动选择现有分支会进入共享状态，`branch_shared` 会阻止最终的归档清理，不能把共享分支当独占分支。
4. **运行 worktree 只属于插件任务。** 它不进入工作区列表、Big Fish Repository 的顶层工作区项，也不写入大肥鱼日历云端；completed 后通常置空 `worktreePath`。
5. **只有 `phase === 'completed'` 且会话 idle 时，才能归档任务。** idle 的判定来自 DSH `sessionController.state`：没有 running turn，也没有待处理审批/问题。
6. **只有已合并（provider 返回 merged，或本地祖先检查通过）或 API 显式 `discardUnmerged: true` 的任务才允许删除任务分支。**
7. **不强制切换、不覆盖未提交改动。** dirty 的完成需要 dry-run 返回的 `commitPlanToken` 与用户确认；归档和切换分支都会拒绝 dirty，不自动 stash/reset。
8. **对话操作不修改 Git。** 编辑消息、清空聊天不调用 switch/commit/reset/stash，不删文件。
9. **打开目录只接受 workspace id。** Host 用 DSH workspace id 解析工作区记录中的 `path`，不接收客户端传来的绝对路径。
10. **破坏性动作在 Host 内重新检查。** 完成预检返回绑定 task/branch/worktree/HEAD/status 的短暂 `commitPlanToken`；最终归档在锁内重新读取 Git 与 provider 状态，不依赖客户端传来的“已合并/干净”结论。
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
| active，且运行 worktree 可用 | 打开这个运行 worktree（`mode: runtime`），不切规范目录 | 已在这个 worktree 中；必要时先创建 |
| completed，worktree 已释放 | 先在规范目录确认干净且分支未被其他 worktree 占用，再 `git switch` 到任务分支并打开规范目录 | 重新准备时先释放规范目录占用，再创建运行 worktree |
| 规范目录已检出任务分支 | 直接打开规范目录 | 目录干净时先切回基线；dirty 或处于 merge/rebase 时拒绝 |
| 分支被其他 worktree / 规范目录 dirty / 正在 Git 操作中 | 返回 `branch_occupied`、`dirty_worktree` 或 `git_operation_in_progress`，不硬切 | 不自动 stash、reset 或覆盖 |

关键规则：

- 用户点“打开工作区”只打开当前规范目录，不换分支。
- 对 `active` 任务点“在 VS Code 打开”只打开其运行 worktree，不会尝试占用规范目录。
- 对 `completed` 任务点“在 VS Code 打开”才尝试切到任务分支；规范目录干净且分支空闲时切换并打开。若切换被占用、dirty 或 Git 操作阻止，保留原分支并报错。
- 恢复一个 `completed` 任务执行时，若规范目录正在检出任务分支，必须先安全释放这个占用（干净时切回基线，脏时提示）；准备流程随后创建运行 worktree，并把任务重新置为 `active`。
- 已完成并释放 worktree 的任务，可以从规范目录切换到任务分支审阅；用户再次发送消息时，首次 turn 的 preparation gate 会重新建立隔离 worktree。

### 4.4 归档任务

最终归档的 UI 入口先调用 `preview-archive-task`，根据 Host 返回的 branch/worktree/merge 状态展示确认框；预览本身不加锁，最终执行仍由 `archive-task-final` 在锁内重新检查。前置条件：

- `phase === 'completed'`，且 Host 已确认会话 idle（没有 running turn、审批或问题）；
- 没有待提交或未跟踪且未忽略的改动；
- `review.state === 'merged'`，或本地默认分支已包含该分支（`merge-base --is-ancestor`）；或在确认框勾选放弃后传入 `discardUnmerged: true`；
- 该分支和 worktree 没有被其他任务共享（`branch_shared` / `worktree_shared`）；
- 没有活跃工作区操作占用该任务，规范目录或运行 worktree 不 dirty、没有进行中的 Git 操作。

执行步骤（在按 workspace 串行化的队列中）：

1. 在 task + workspace 串行锁内重新读取分支、worktree、dirty、merged 状态；若 review 为 open/unknown，先刷新 PR。
2. 写入 `phase = 'archiving'`，记录 `archive`（attempts、discardUnmerged、startedAt）和 `archivedAt`，并归档当前 session。
3. 通过 `inspectCleanup` 重新检查安全条件；共享分支/worktree、默认分支、其他 checkout 或 dirty 都会阻止清理。
4. 删除运行 worktree（若存在且不是规范目录、不再被其他任务使用）。随后删除远端任务分支，再删除本地任务分支；只有 provider merged 或显式放弃时才用强制删除。
5. 若远端分支已不存在，视为成功跳过；远端访问使用插件 token，不禁用已有保护。
6. 所有步骤完成后写入 `phase = 'archived'`、`cleanup.state = 'done'` 与 `archive.state = 'done'`。任务当前会话随任务只读归档并保留可查看，不默认 `session-delete`；编辑或清空时已经物理删除的旧会话不在归档范围内。
7. 部分步骤失败时保留 `phase = 'archiving'`，记录 `archive.lastError` / `cleanup.lastError` 与 `retryAt`，按 30 秒、2 分钟、10 分钟、30 分钟、2 小时退避由 tick 重试；不能把页面显示为“已归档”而实际未清理完。

“隐藏”是另一条路：调用 DSH `archiveSession` 并把 `archivedAt` 记到任务，不改 `phase`、分支与 worktree，可恢复。它不是 `archive-task-final`。界面上的“隐藏”和“归档任务并清理分支”必须用不同图标和文案，不能混用。

### 4.5 归档整个工作区

仅当该工作区没有未处理的插件任务时才能归档：

- 所有插件任务都必须已 `archived`，而不是只有 `completed`；
- 规范目录不是 dirty；
- 默认分支必须可解析。

归档执行：

- 若仍有属于插件任务的残留分支，`preview-archive-workspace` 会列出这些分支和用户分支数量；用户在确认框勾选后才传 `discardBranches: true` 并用 `git branch -D` 清理。未勾选时仍返回 `branches_left`。
- 不删除默认分支；不删除云端仓库；不删除没有插件归属记录的本地分支。
- 设置 `lifecycle = 'archived'`、`visibility = 'hidden'`、`archivedAt`，此后 `restore` 返回 `workspace_archived`。
- 保留已归档任务的当前会话与评审链接，不能因为“清空任务”而物理删除当前聊天。
- 当前实现不删除用户自建且未被任务记录引用的分支，也没有“未删除：N 个用户分支”的统计/对话框。

---

## 5. 关键流程

### 5.1 创建任务与取得运行 worktree

1. 在工作区内新建会话时，Host 建立稳定 `taskId`，先给 branch 一个 `task-<会话短 id>` 的初名；默认分支在准备时检测，不写死为 `main`。
2. `session/created` 与 `agent/created` 只入队后台准备并立即返回，不阻塞创建会话。准备流程检查规范目录、Git、远端和分支所有权，再在插件目录创建运行 worktree。
3. `prepareGate` 开启时，首次 `system-prompt/assemble` 会最多等待 10 秒，确认并把会话工作目录切到该 worktree；若失败、超时或无法验证目录，抛 `worktree_not_ready`，该轮模型不会执行。它不会退回规范目录继续跑。
4. 首条用户消息可用后，插件用模型生成不超过 20 个 ASCII 字符的英文摘要，把分支自动改名为 `task-<summary>`；失败则保留初名，之后重试。用户手动改分支名（`branch` 动作）或旧分支不会被自动改名。
5. 任务运行只读写运行 worktree。规范目录仍可停留在默认分支，用户可正常打开自己的主目录。
6. 任务完成后由 [4.4](#44-归档任务) 释放 worktree 并进入最终归档；完成后规范目录可安全切到该分支审阅。继续执行前，首次 turn 的 gate 会重新建立隔离 worktree 并把 completed 任务置回 active。

并发：

- 同一工作区的任务各自有独立 worktree，因此可并发执行。
- 写任务创建一个新提交前，不自动 rebase 到最新默认分支；合入前冲突由用户或后续任务解决，不能强制覆盖。
- 同一工作区的 branch / worktree / 完成 / 归档 / 同步等 Host 操作经 `withWorkspaceChain` 串行；同一任务的完成 / 编辑 / 清空 / 最终归档先经 `withTaskChain`，再按需取得 workspace 锁。

### 5.2 完成任务与自动创建审查请求

```mermaid
sequenceDiagram
  actor U as 用户
  participant C as 客户端
  participant H as Host 服务
  participant G as Git
  participant P as GitHub / GitLab

  U->>C: 点击“完成任务”
  C->>H: complete-task { dryRun: true }
  H->>G: 检查 session idle、branch、worktree、dirty、diff
  alt 存在未提交修改
    H-->>C: dirty 清单 + commitPlanToken
    U->>C: 确认“提交这些改动并完成”
    C->>H: complete-task { confirmDirty, commitPlanToken, requestId }
  end
  H->>G: git add -A / commit（只提交非 ignored 的改动）
  alt record.autoReviewEnabled 为真且有相对基线差异
    H->>G: push 任务分支（使用插件凭据）
    alt 远端不受支持或没有对应 token
      H-->>C: error，任务保持 active，worktree 保留
    else push 成功
      H->>P: 查询同 head/base 的 open PR/MR；没有则创建
      P-->>H: number / url / state（或创建失败）
      H->>H: 成功则保存 review；失败则保存 reviewError
    end
  end
  H->>G: 移除运行 worktree
  H-->>C: completed + review / reviewError
```

定义的“修改了文件”：

- 以任务分支相对共同祖先（merge-base）的树差异为准；不是看本地工作树是否脏，也不是拿当前默认分支最新 tip 做无意义 diff。
- 运行 worktree 里有未提交且非 ignored 的修改：先进入提交确认，不以“自动开关”为由静默 `git add -A`。
- 没有差异：不创建空审查请求，仍可进入 completed。
- 只有空白改动或忽略项：不创建请求。

完成操作的具体规则：

1. **仅显式调用触发。** 只有调用 `complete-task` 才进入流程（任务列表的“完成任务”按钮已移除，日常由对话中的 AI 提交、推送并创建 PR/MR）；模型只是结束回复、上下文压缩、关闭面板都不触发。
2. 运行中的会话先要求停止；有审批/问题时不能完成。
3. 完成前做 diff 并产生确认（在存在未提交改动时）。确认内容包括文件列表、是否新建提交、是否创建审查请求。
4. commit 成功后才做远端检查；若 commit 或后续 push 失败，任务保持 `active`，worktree 保留。若远端不受支持或缺 token，请求在 commit 之后被拒绝，任务也保持 `active`，已经产生的 commit 不回滚。
5. 工作区 `record.autoReviewEnabled` 关闭：不推送、不建 PR/MR，只提交并完成任务。
6. 工作区 `record.autoReviewEnabled` 打开且存在改动：
   - push 前解析 remote，并由 `assertReviewToken` 检查 provider（GitHub 或 GitLab）与对应 token；不受支持时抛 `review_provider_unavailable`，缺 token 时抛 `github-not-configured` 或 `gitlab-not-configured`。
   - push 成功后按同一 `(headBranch, baseBranch)` 查询 open PR/MR；有则复用，没有才创建。当前实现不会因为存在 closed 未合并的审查请求就拒绝再次创建。
   - 保存 `provider`（`github` 或 `gitlab`）、repository、number、url、state、head/base 分支和 head SHA 到统一 `ReviewRequestRecord`；GitLab 记录另存 `apiBase`。任务卡显示对应状态。不自动 accept、不自动 merge。
7. push 成功但创建 PR/MR 失败：提交与 push 不回滚；任务进入 `completed` 并把错误存到 `reviewError`，`review` 保持空，界面显示重试入口。`retry-review` 可再次 push 并创建/复用审查请求。
8. 用户重新打开任务并继续修改时，准备流程会让任务重新进入 active；再次完成且审查请求仍 open 时复用它；若没有 open 请求（例如已关闭），当前实现会新建一个。`merge` 只有在提供方返回 merged 时才在完成时记为已合并，最终归档前还会用本地祖先关系复核。

### 5.3 从任务打开 VS Code 并切换分支

“在 VS Code 打开任务”由 `open` Host 动作直接执行并返回结果；失败时返回结构化错误，不会先弹一个可选动作的预检框。客户端只显示成功提示或错误。

1. 对 `active` 任务：先确保运行 worktree 可用，然后打开该运行目录（返回 `mode: runtime`）；不切规范目录。若 worktree 无法取得、其他 checkout 占用该分支或目录缺失，返回错误，不改 branch 映射。
2. 对 `completed` 或 `archived` 任务：尝试在规范目录安全切换到任务分支再打开。若规范目录已经在任务分支上则直接打开。
3. 切换前会检查：
   - 分支没有被其他 worktree 检出，否则返回 `branch_occupied` 和占用路径；
   - 规范目录没有未提交/未跟踪且非 ignored 的改动，且不在 merge/rebase/cherry-pick/bisect 中，否则返回 `dirty_worktree` 或 `git_operation_in_progress`；
   - 目标分支本地存在；没有则尝试 fetch 远端同名分支，仍不存在返回 `branch_missing`；
   - 使用不带 force 的 `git switch <branch>`，失败保持原分支并返回 Git 错误。
4. 成功的切换只改变规范目录当前分支，不创建新的 DSH workspace、不修改任务记录的 branch、不自动提交、不改变任务 phase。打开失败不会自动 stash、reset 或强制切换。

### 5.4 编辑用户消息并重发

编辑的是**已发送的用户消息**，不是排队中的输入框（排队消息沿用 DSH 自带队列编辑）。入口只在用户消息上，不在助手消息或系统事件上。

前置条件：

- 若该 session 有任务记录，任务不能是 `archived`、`archiving`，且 `merge.state !== 'merged'`；
- 该消息属于任务当前唯一的 `currentSessionId`（没有任务记录的普通 session 也可编辑）；
- 会话处于空闲状态，没有正在生成的 turn，也没有待处理的审批/问题；否则先提示停止/处理；
- 能找到“目标用户消息之前”的稳定事件边界（上一轮完整结束后的最后一个事件）。不能截在工具调用中间、assistant 流式输出中间或审批等待中；
- 消息的 content 必须全部是 text block；带图片或文件附件的消息由 Host 以 `unsupported_message` 拒绝。客户端只在“当前用户消息节点 + 全部 text”且 session 不 running 时启用入口。

流程：

1. 客户端按 `messageId` 定位并提交，不按文本搜索，因为内容可能重复。Host 从当前 session 的事件中找这条 `user/message`，再找它之前最近的 `turn/end` 作为安全边界；没有 `turn/end` 时使用目标之前最后一个 event 的 seq。
2. Host 调 DSH `sessionController.fork({ sessionId, atSeq: boundary, allowMigration: false })`；若没有可用边界则走 `sessionController.create`。fork 只读取并复制前缀，不修改原会话。
3. 读取 fork 子会话 id；用 `sessionController.prompt(..., mode: 'queue')` 把编辑后的内容发给子会话。当前实现没有 steer 路径。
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
- 在 `completed` 且尚未合并的任务里编辑并重发，prompt 被接受后任务回到 `active`；如已有打开的 PR，后续提交仍更新该请求。
- 任务处于 `merged`（`merge.state === 'merged'`）或 `archived` / `archiving` 时，Host 以 `not_editable` 拒绝编辑和清空；聊天区的编辑/清空按钮同时被禁用并显示 `chat.readOnly` 提示。继续工作应新建任务。
- 编辑不会更改任务分支、base、review 关联，也不会触发新建任务。

### 5.5 清空聊天

“清空聊天”只重置对话上下文，不重建任务、分支或文件。

流程：

1. 点击聊天右上角的“清空聊天…”，确认说明写明“将永久删除当前对话记录，无法恢复”。若当前正在运行或有待处理审批/问题，Host 返回 `active_turn` 并保持原会话；用户必须先自行停止任务，清空流程不会暗中取消运行。
2. 为同一个 `taskId` 创建一个新的空会话：使用当前工作区/当前工作目录与 agent 预设，不复制旧对话消息，不创建新的任务分支。创建时暂时抑制自动 preparation，并把任务记录的 `prepare` 清空。
3. 如果任务处于 `completed` 且没有运行 worktree，不因“清空”本身强制创建新 worktree；清空流程不把 `completed` 改成 `active`。新会话的第一条消息仍走首次 turn 的门控，需要真正运行 agent 时再取得运行 worktree。
4. 新会话创建成功后，把任务从旧 session id 重绑到新 session id，并尝试归档、解绑、物理删除旧会话的持久化日志；旧会话不进入历史列表。
5. 删除失败时，新空会话仍为当前会话；旧会话从所有列表隐藏并进入 `sessionCleanupQueue` 后台重试。界面显示“旧会话尚未删除”，直到物理删除成功。
6. 取消或新会话创建失败时，当前会话保持不变；若只是新会话创建成功而旧会话后续删除失败，不回滚新会话。

边界：

- 清空不是取消任务运行，不会自动切分支、commit、删除 worktree、改 PR。
- 清空不会删除已经写出的文件或 Git 提交；界面要直白写出这一点。
- 清空后，旧会话里的消息已经物理删除，不能在空上下文中“重新引用旧会话”；继续发新消息即可在空上下文中工作。

### 5.6 大肥鱼日历 TODO 到工作区

```mermaid
sequenceDiagram
  actor U as 用户
  participant C as 客户端
  participant H as Host
  participant CAL as大肥鱼日历云端
  participant WS as 工作区服务

  U->>C: 双击日期 → 填写名称/描述
  C->>H: todo-save（title/description/date/requestId）
  H->>H: 写 state.todos（revision=1、dirty=true）
  H-->>C: 本地保存成功；随后按去抖自动同步（或点“同步”）
  U->>C: 以后选择“转为普通/大肥鱼工作区”
  U->>C: 在系统选择器选目录（若需要再确认初始化 Git）
  C->>H: todo-convert { id, kind, path, revision, conversionId }
  H->>WS: 创建/注册工作区；managed 再调用 promote(create:true)
  alt 创建成功
    WS-->>H: workspaceId/workspaceKey + 路径/远端
    H->>H: state=converted、convertedTo=...、revision+1、dirty=true
    H-->>C: 返回 workspaceId/workspaceKey 与已转化 TODO
  else 创建失败或取消
    WS-->>H: error
    H-->>C: TODO 保持 open，不写 converted
  end
```

规则：

- TODO 本身不创建目录、不初始化 Git、不创建会话或分支。
- 客户端先用现有目录选择器取得 `path`，再调用 `todo-convert`；Host 重新验证目录存在、是否目录、Git 状态与 revision，不信任客户端省略这些校验。若目录不是 Git 仓库，未带 `initialize: true` 时返回 `not_git_repo`，用户确认后才初始化。
- 普通工作区：注册目录并启用 `taskBranches`；不改变 `managed`。大肥鱼工作区：初始化 Git 后调用 `promoteWorkspace({ create: true, origin: 'created' })`；已有 remote 不会被改写，若没有 remote 且有 token 才创建 GitHub 仓库，无 token 则仍可保留本地 Git。
- 只有工作区真正创建成功后才把 TODO 改为 `converted`；`convertedTo` 写入 `workspaceId`、`workspaceKey`、类型、远端身份（若有）、原 TODO 日期和 `conversionId`。
- 若创建后写 TODO 失败，使用同一条 TODO id / `conversionId` 重试；Host 通过工作区记录上的 `conversion.todoId` / `conversionId` 找回已创建的工作区，不能重复创建第二个。
- 删除 TODO：写入 `deletedAt` 墓碑并隐藏活动条目；如果已转化，只删日历记录，不删工作区、分支或会话。删除已转化项要显示这句话。
- 转化中的 TODO 禁止再次转化（`todo_not_open`）；已转化后 `todo-save` 返回 `todo_converted`（只读），但仍可 `todo-delete` 写墓碑（只删日历记录，不动工作区；删除确认文案会说明这一点）。取消或失败时 TODO 保持 `open` 与原内容。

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
- 识别依据是状态里的 `record.managed === true` / 托管记录，不是 `kind` 字段、名称前缀、颜色或路径。
- 识别首先靠图标形状（鱼与文件夹不同），颜色只是第二层提示。在浅色、深色和高对比主题中，图标和强调色边缘都要可辨；不能只靠绿/灰区分。
- 任务缩进在工作区下方，属于工作区的子项，展示分支名、状态和审阅入口。任务不是另一个顶层工作区。
- 工作区菜单保留现有动作，在合适的分组加入“打开工作区所在目录”：
  - 点击后由 Host 使用该工作区的 `path` 调系统文件管理器，客户端只传 `workspaceId`。
  - 目录不存在或不是目录时返回 `path_missing` 并显示错误；有目录的隐藏/归档工作区仍可打开它。
  - 入口不依赖 VS Code、Git 操作或当前分支。

### 6.2 对话区

**位置**

- 聊天头部右上角增加“清空聊天…”（文本按钮或菜单项，带省略号表示有确认）。
- 用户消息气泡旁出现“编辑消息”图标按钮；当前实现没有额外的移动端长按入口。
- 助手消息、系统事件、工具消息没有“编辑”。

**编辑交互**

1. 点击“编辑消息”打开确认模态框，textarea 预填原文并自动聚焦；不把消息变成新的聊天消息。非纯文本消息或 session 正在运行时按钮禁用。
2. 操作区显示“取消”“重新发送”；提交期间显示“正在重新发送…”并锁定按钮。
3. 模态框说明“仅修改对话，不回退文件或提交。这条消息之后的所有消息会被永久删除，不保留历史”。`edit-message-preview` 会补充受影响文件列表“以下文件不会回退”；预览失败时仍显示“文件与提交不会回退”。
4. 成功后打开新会话并刷新；失败时原消息、编辑框内容都保留，服务端错误显示在模态框内。旧会话删除尚在重试时另行提示并继续后台重试。
5. 新会话不显示“旧版本”“历史版本”等入口；它继续绑定同一个 task 和分支，不能被当成新的 Git 任务。

**清空交互**

- 确认对话框正文必须包含：“将永久删除当前对话记录，并开启一个空白对话；无法恢复。不会切换 Git 分支，不会修改或删除文件。”
- 正在运行或有待处理输入时，Host 返回 `active_turn`，当前对话不变；清空按钮不会自动停止正在生成的内容，用户需先停止。
- 清空成功后显示空白聊天；旧会话被归档、解绑并物理删除，界面上不提供找回或历史查看入口。旧会话删除尚在重试时提示“旧会话尚未完全删除，后台会继续重试”。

### 6.3 大肥鱼日历 TODO

**月历上的层次**

- 工作区事件沿用实心时间条或紧凑卡片。
- 大肥鱼工作区带鱼形标识。
- TODO 单独一层：暖色、虚线边框、清单图标与“TODO”文字标签；不大面积使用工作区的颜色，不显示结束时间，不显示成 Git 分支。
- 同一天同时有 TODO 和工作区时，TODO 在独立的“待办”小区域，不插入工作区条内部。

**创建/编辑**

- 双击日期格中不是按钮的区域打开“新建 TODO”模态框，日期由该格预填且只读，字段为名称和描述；日期格右上角的 `+` 按钮是同样入口，便于触屏和键盘用户。
- 名称必填、描述可选；保存按钮在保存中禁用，双击不会产生两条 TODO。
- 当前日历没有“日期详情页”或键盘方向键网格导航；单击 TODO chip 直接打开它的编辑框，单击工作区 chip 打开工作区抽屉。双击 handler 会忽略来自按钮的事件。
- 创建后立刻写入 `state.todos` 并显示在当天；云端不可达时仍可继续本地编辑，`dirty` 保留。图例显示“仅本地”或最近同步时间，没有逐条“待同步”标记。
- 点击 TODO chip 打开编辑模态框可修改、删除；保存/删除带 revision 检查。删除写 `deletedAt` 墓碑，其他设备下一次同步时采用。冲突横幅提供“覆盖云端 / 另存副本 / 放弃本地”三个处理入口。
- TODO 可“转为普通工作区…”或“转为大肥鱼工作区…”，转换成功后该 TODO 从活动待办层消失并成为只读历史；失败时保持原样并提示原因。

### 6.4 工作区自动审查开关与任务卡

**工作区菜单**

```text
工作区菜单 → 自动创建审查请求：已开启 / 已关闭
需要 GitHub 或 GitLab 远端及对应 token 才能开启。
不会自动合并；没有代码改动时不会创建。
```

- 开关是 `WorkspaceRecord.autoReviewEnabled`，不是插件配置。只在大肥鱼工作区生效：新创建的大肥鱼工作区默认开启；普通工作区始终关闭，不显示开关；`demoteWorkspace` 会把它设回关闭。`set-auto-review` 对普通工作区返回 `not_managed`。
- 工作区菜单只为大肥鱼工作区显示这个开关，通过 `set-auto-review`（POST JSON，带 `requestId`）修改。`statePayload` 同时给出 `autoReviewAvailable` 和 `autoReviewProvider`（普通工作区恒为 false/null）。
- 未开启且没有受支持的 remote/token 时菜单项禁用并显示 `autoReviewUnavailable`；启用中也可以点击关闭。服务端仍会校验，不依赖客户端禁用状态。
- 开启时 Host 检查 `reviewAvailability`（GitHub 或 GitLab）；缺 provider 返回 `review_provider_unavailable`，缺 token 返回 `github-not-configured` / `gitlab-not-configured`。检查通过后才保存。
- 托管工作区通过 `commitAutoReviewMarker` 把 `settings.autoReviewEnabled` 提交到默认分支；普通工作区只有本地状态，不改仓库元数据。`autoPush` 为真时尝试推送该元数据提交，失败会保留本地 commit 并在返回结果里带 push warning。设置失败时状态回滚到旧值。
- 插件 Configure 表单不再包含全局 `autoReview`；`autoReviewEnabled` 和 `.dsh-cloud.json` 的旧字段已重新成为真实开关，并可经 `set-auto-review` 修改。
- 支持 GitHub PR 与 GitLab MR 两个 provider；GitLab token 在 Configure 表单中单独配置并存到 DSH 凭据库。

**任务卡**

- completed 且有 open 请求：显示审查徽标“审查中”（原型里的 #123 只是示意编号）与外部打开链接；merged/closed/unknown 分别显示“已合并 / 审查已关闭 / 审查状态未知”，徽标的 `title` 给出打开审查请求的提示。
- completed 且 `review` 为空、`reviewError` 非空：显示“重试创建审查请求”按钮（`title` 保存错误原因），点击触发带 `requestId` 的 `retry-review`。
- completed 且 `review` 为空、没有错误：显示“待审阅”徽标。
- 任务卡和日历抽屉对未隐藏的进行中或已完成任务显示“归档任务并清理分支”入口；点击先调用 `preview-archive-task`，再显示详细确认框，不直接调用最终归档。
- 任务列表不再提供“完成任务”按钮：提交、推送、同步到 main 或创建 PR/MR 由用户在对话中让 AI 执行；任务可直接归档。`complete-task` API 仍保留，供需要时显式提交、推送并创建审查请求。
- 已合并或已归档的任务在聊天区禁用编辑/清空按钮（`chat.readOnly`）；Host 仍以 `not_editable` 作为第二道校验。

### 6.5 归档、隐藏和确认文案

| 动作 | 触发条件 | 影响 | 可逆性 |
| --- | --- | --- | --- |
| 隐藏 | 任意可见工作区/任务 | 调 DSH `archiveSession` 并写 `archivedAt`；不改 phase/Git | 可 restore，不改 Git |
| 归档任务并清理分支 | active/completed + 已合并/祖先已包含 + 干净 + 无共享 | 删除运行 worktree、本地/远端任务分支；当前会话只读归档 | 分支删除不可逆 |
| 在确认框放弃并归档 | 预览发现未合并，用户勾选专门确认 | 传 `discardUnmerged: true`，强制清理并丢弃未合并提交 | 不可逆 |
| 归档工作区 | 所有非删除任务已 archived + 规范目录干净 | 默认分支不动；有残留任务分支时勾选确认后传 `discardBranches: true` | 不可逆，云端仓库保留 |

最终归档不再使用简单 `window.confirm`。点击入口后分别调用 `preview-archive-task` / `preview-archive-workspace`，根据 Host 返回的真实状态渲染模态框：

- **任务确认框：** 任务标题、本地分支及是否存在、远端分支状态、base 分支、将被删除的 worktree 路径、不会删除的对象、blockers / warnings；未合并时展示 `aheadCount` 与专门复选框“我确认放弃未合并的改动并继续归档”。该复选框未勾选前确认按钮保持禁用；其他 blocker（如 dirty、共享 branch/worktree、会话 busy）无法被 `discardUnmerged` 绕过。
- **工作区确认框：** 任务总数与已归档数量、待归档任务、基准分支、将删除的残留插件任务分支列表、残留任务 worktree 列表、用户自建分支数量与名称，以及 blockers。仍有残留插件分支时需勾选“确认删除残留分支”；未勾选则确认按钮禁用。
- 点击确认后，客户端才带对应的 `discard*` 与 `requestId` 调用 `archive-task-final` / `archive-workspace-final`。Host 在锁内重新读取 Git 与 provider 状态，确认框本身不是安全边界。
- 放弃未合并或残留分支的风险没有被隐藏在简单确认文案中；勾选框、警告数量与待删除列表都在最终按钮之前可见。

### 6.6 状态、空态与可访问性

- 所有图标按钮有 `aria-label` 和可见提示；状态不只通过颜色表达。
- 通用 `Modal` 在 Escape 时调用 `onClose`（busy 时调用方不接受关闭）；日历抽屉和多数菜单没有焦点陷阱或焦点归还逻辑，当前实现没有完整的键盘菜单导航。
- 日历网格支持 Tab 聚焦 `+`、Enter 打开编辑框；没有方向键移动日期或 Enter 打开日期详情的实现。双击不是打开新建 TODO 的唯一入口。
- 当前没有“这一天还没有 TODO”的日期内空态；只有整月为空时的空态文案。
- 同步状态显示：图例的“仅本地”或“已同步 + 时间”、“同步 TODO 中…”、冲突数（N）与同步错误横幅；没有“待同步（N）”计数。
- UI 字符串在 `workspace-calendar/client.locale.js` 的 zh / en / ja / es / fr / de / ru / pt 八个字典（`NEW_LOCALE` 也在这里）；`workspace-calendar/locale/*.json` 只保存插件元数据（标题、描述）。新增文案须同步这些字典。

---

## 7. Host 逻辑接口与并发控制

### 7.1 逻辑操作

所有 Git、文件系统与云端写入都在 Host 完成；客户端调用 `/api/workspace-calendar/<action>`，读取返回结构化 JSON。错误统一为 `{ ok: false, error: { code, message } }`，`code` 带 `workspace-calendar/` 前缀的稳定值；成功载荷通常为 `{ ok: true, ... }`。

新的状态修改接口由 Client 以 POST/JSON 调用并带 `requestId`。旧有的 `archive`、`restore`、`archiveWorkspace` 等 GET action 仍存在，但语义是“隐藏/恢复”而不是最终清理。客户端不直接执行 Git，也不自行判断合并状态。

| 实际 action | 主要输入 | 成功结果 | 主要失败码（摘录） |
| --- | --- | --- | --- |
| `state` / `gitmap` / `repos` / `search` / `config` | 查询参数或配置 | 当前快照、仓库列表、搜索或配置 | `github-not-configured` 等作为载荷错误 |
| `open-directory` | `workspaceId` | `{ opened: true, workspaceId, path }` | `workspace_missing`, `path_missing`, `open_failed` |
| `enable-task-branches` | `workspaceId`, `initialize` | `{ taskBranches: true, initialized }` | `workspace_missing`, `not_git_repo` |
| `complete-task` | `sessionId`; `dryRun`、`confirmDirty`、`commitPlanToken`、`requestId` | dry-run 返回 dirty/files/token；正常完成返回 `phase: completed`、review/reviewError 等 | `active_turn`, `dirty_worktree`, `stale_preflight`, `commit_failed`, `push_failed`, `review_provider_unavailable`, `github-not-configured`, `gitlab-not-configured` |
| `retry-review` | `sessionId`, `requestId` | review 或 reviewError | `not_completed`, `task_archived`, 推送/PR/MR 错误 |
| `refresh-review` | `taskId`（或 `sessionId`） | 更新后的 review，或 null | `unknown_task` |
| `preview-archive-task` | `sessionId` | 供确认框使用的 branch/worktree/base/merged/blockers/warnings，`requiresDiscardUnmerged` | `unknown_task`, `not_task_workspace` |
| `archive-task-final` | `sessionId`, `discardUnmerged?`, `requestId` | `phase: archived`、分支/worktree 清理结果 | `not_completed`, `branch_unmerged`, `dirty_worktree`, `branch_shared`, `worktree_shared`, `cleanup_failed` |
| `preview-archive-workspace` | `workspaceId` | 任务数量、待归档任务、残留分支、worktree、用户分支数量、`requiresDiscardBranches` | `workspace_missing`, `not_task_workspace` |
| `archive-workspace-final` | `workspaceId`, `discardBranches?`, `requestId` | `lifecycle: archived`、`archivedAt` | `tasks_unfinished`, `dirty_worktree`, `branches_left` |
| `set-auto-review` | `workspaceId`, `enabled`（boolean）, `requestId?` | 新的 `autoReviewEnabled`；托管工作区的默认分支 marker commit / push 结果 | `not_managed`, `not_task_workspace`, `review_provider_unavailable`, `github-not-configured`, `gitlab-not-configured`, `metadata_dirty`, `metadata_branch_occupied` |
| `open` | `sessionId` 或 `workspaceId` | VS Code 已打开；active 任务返回运行 worktree，completed 任务返回切换后的规范目录 | `branch_occupied`, `dirty_worktree`, `git_operation_in_progress`, `branch_missing`, `vscode-not-installed` |
| `edit-message-preview` | `sessionId`, `messageId` | 受影响文件 `{ files, total }` | `invalid_request`, `message_not_found`, `unsupported_message` |
| `edit-message` | `sessionId`, `messageId`, `text`, `requestId` | 新 `sessionId`、`oldSessionDeleted`、`cleanupPending` | `active_turn`, `not_editable`, `message_not_found`, `unsupported_message`, `prompt_rejected`, `session_controller_unavailable` |
| `clear-chat` | `sessionId`, `requestId` | 新 `sessionId`、`oldSessionDeleted`、`cleanupPending` | `active_turn`, `not_editable`, `create_failed`, `session_controller_unavailable` |
| `todo-save` / `todo-delete` | TODO 字段（含可选 `workspaceLink`）或 `id`、可选 `revision`、`requestId` | 带新 revision 的 TODO / 墓碑 | `validation_failed`, `sync_conflict`, `todo_converted`, `todo_deleted` |
| `todo-archive` / `todo-restore` | `id`、可选 `revision`、`requestId` | 带新 revision 的已归档 / 已恢复 TODO | `todo_not_found`, `todo_deleted`, `todo_converted`, `sync_conflict` |
| `todo-convert` | `id`, `kind`, `path`, `initialize?`, `revision`, `requestId` + `conversionId` | `workspaceId`, `workspaceKey`, `kind`, 已转化 TODO | `todo_not_open`, `todo_deleted`, `sync_conflict`, `not_git_repo`, `workspace_create_failed` |
| `todo-sync` | 可选 `requestId` | `{ pushed, adopted, conflicts, lastSyncAt }` | `local_calendar`, `calendar_repo_unrecognized`, `calendar_schema_unsupported`, `calendar_sync_failed` |
| `todo-resolve-conflict` | `id`, `choice: overwrite \| copy \| discard` | 处理后的 todo / copyId / conflicts | `not_conflict`, `todo_not_found`, `todo_conflict_missing_remote` |
| `todo-export` / `todo-import` | 无 / 导出 JSON 或 `{ todos }` | 版本 1 导出文档 / 合并结果 | `invalid_request` |

实现提示：

- `complete-task` 的 dry-run 返回的 `commitPlanToken` 绑定 `taskId`、branch、worktree、HEAD 和 porcelain status，带 5 分钟 TTL 并在成功消费后删除；执行时重新读取状态，不一致返回 `stale_preflight`。它不是 workspace revision。
- `requestId` 不是所有 action 都必需：完成（非 dry-run）、`archive-task-final`、`archive-workspace-final`、`edit-message`、`clear-chat`、`todo-convert` 强制要求；`todo-save`/`todo-delete`/`todo-archive`/`todo-restore`/`todo-sync` 等可选。已成功结果按 `action:requestId` 持久化到 `state.requestResults`，TTL 24 小时、最多 200 条，并在同进程 in-flight 去重。dry-run 不走 requestId。
- `open-directory` 只接收 `workspaceId`，Host 用 workspace registry 的 `path` 调系统文件管理器；`todo-convert` 确实接收目录选择器返回的 `path`，Host 会重新验证目录存在/是目录/Git 状态与 revision。
- 锁分为 `withTaskChain(taskId)`（完成、编辑、清空、最终归档）与 `withWorkspaceChain(workspaceId)`（切分支、准备、完成/归档、同步等）；`withState` 串行化状态写入，云 TODO 同步用 `calendarSyncInFlight` 单飞。
- `config` 现在只有 `localCalendar` 等非 review 字段；自动审查通过工作区级 `set-auto-review`。`preview-archive-task` / `preview-archive-workspace` 是独立确认预览，旧评审稿的 `previewArchiveTask`（camelCase）并没有这个 action。
- 自动审查是工作区级状态：`WorkspaceRecord.autoReviewEnabled` 控制完成行为；托管工作区的 `.dsh-cloud.json` `settings.autoReviewEnabled` 经 `set-auto-review` 在默认分支更新并作为跨设备镜像。`preview-archive-*` 只读，不抢锁也不产生请求幂等记录；最终 `archive-*-final` 在锁内再次核对。

### 7.2 完成预检返回示例

`complete-task` 的 `dryRun` 实际载荷（省略 commitPlanToken 的值）：

```json
{
  "ok": true,
  "dryRun": true,
  "taskId": "5d5a2e3a-7b6b-4a36-a77c-7b6b7d0a1f10",
  "branch": "task-fix-login",
  "phase": "active",
  "dirty": true,
  "files": ["src/auth.ts", "tests/auth.test.ts"],
  "commitPlanToken": "…uuid…",
  "changed": true,
  "baseBranch": "main"
}
```

预检不返回 diff 统计或 review 对象；完成后返回 `review` 或 `reviewError`。`changed` 来自 `git diff --name-only <base>...<branch>`，`files` 来自 worktree 的 porcelain status。

### 7.3 并发和幂等

1. `completeTask(sessionId)` 先取 `withTaskChain(taskId)`，再取 `withWorkspaceChain(workspaceId)`；并发第二次调用若读到 `phase === 'completed'`，返回 `alreadyCompleted`，不再创建 PR/MR。
2. `edit-message` 与 `clear-chat` 只看 session 取得 taskId，然后拿 task 锁；它们不和 workspace 锁互相等待。编辑/清空的旧请求若仍在队列中，按各自 `requestId` 去重。
3. 请求到达同一任务的串行链时会等待，不存在单独的 `busy` 错误码；`active_turn` 来自 `sessionController.state`（running 或 pendingInput）。
4. `archive-task-final` 在 task + workspace 锁内重读 Git 与 review；失败时写 `phase: 'archiving'`、`archive.state: 'retry'` 和 `retryAt`，由 tick 按退避重试。`archive-workspace-final` 也重新检查任务 phase 和目录状态。
5. 当前使用 revision CAS 的是 TODO 保存/删除/转化；任务没有独立 revision 字段。任务写入用会话锁、`requestId` 结果日志和完成 token，不能把这几套机制混为一个 revision。`set-auto-review` 在 workspace 锁内更新 state 并提交 marker；commit/push 失败时不会绕过锁。
6. `sessionCleanupQueue` 的旧会话删除与任务/工作区锁分离：它保留 id、taskId、reason、attempts、lastError，由 tick 重试；旧消息正文不在队列里。

### 7.4 降级矩阵

| 故障 | 当前行为 | 数据要求 |
| --- | --- | --- |
| 工作区 `autoReviewEnabled` 关闭 | 可完成任务，不创建 PR/MR，即使已有 token | 提交与 worktree 清理正常，`review` 为 null |
| `autoReviewEnabled` 开启但远端不是 GitHub/GitLab | 完成后返回 `review_provider_unavailable`，任务保持 active，worktree 与已提交内容保留 | 不生成假的 PR/MR URL/状态 |
| `autoReviewEnabled` 开启但缺少对应 provider token | 返回 `github-not-configured` 或 `gitlab-not-configured`，任务保持 active | 已产生的 commit 不回滚 |
| 完成时 push 失败 | 返回 `push_failed`，任务保持 active，worktree 保留 | 不声称已推送或已创建 PR |
| push 成功、PR 创建失败 | 任务可进入 completed，保存 `reviewError`，可 `retry-review` | 不生成 URL；已提交/已推送内容保留 |
| 规范目录 dirty 时切分支 | 返回 `dirty_worktree`，分支不变；不再弹旧式的“打开当前分支”选择 | 不 stash、不 reset |
| 归档时 worktree 或远程分支删除失败 | `phase` 保持 archiving，写 retry 退避；页面显示重试中 | 不假装 archived |
| TODO 同步 revision/sha 冲突 | `todoSync.conflicts` 保留 id，同步请求返回冲突；不写入冲突方覆盖 | 本地继续工作，通过 overwrite/copy/discard 显式解决 |
| 开启 `localCalendar` | 服务端拒绝 `todo-sync`（`local_calendar`），UI 隐藏同步按钮 | 仍可本地保存并导出/导入 JSON |
| 编辑/清空后旧会话删除失败 | 新会话继续使用；旧会话隐藏并显示清理重试提示 | 只在 `sessionCleanupQueue` 留 id 与错误，不保留历史入口 |
| preparation gate 等待超时、失败或无法验证目录 | 首次模型 turn 以 `worktree_not_ready` 拒绝执行 | 不退回规范目录运行；用户可重试 preparation |

---

## 8. 云大肥鱼日历 TODO 与跨设备同步

### 8.1 为什么是独立仓库

TODO 可以在没有任何工作区时创建，也会跨多个工作区出现。把它放进某一个项目的 Git 仓库会导致：没有项目时不能记录待办、跨工作区归属不明、工作区归档会连带丢 TODO。

因此 TODO 存在插件状态里，并同步到一个由插件管理的 GitHub 私有仓库。**当前实现没有 Git 工作副本**：不走 clone/fetch/push，而是通过 GitHub Contents API 读写仓库中的 JSON 文件。也没有 `calendarRepo` 配置项或“选择已有日历仓库”的 UI。

- 仓库名：优先使用 `state.todoSync.repo`（首次成功后记下）；为空时回退为 `<githubOwner，或 token 所属用户>/dsh-dafeiyu-calendar`。
- 第一次同步时，若该仓库 404，则创建一个 `private: true, auto_init: true` 的仓库，并写入 `.dsh-calendar.json`；若仓库已存在但没有有效标记、标记的 `kind` 不是 `dsh-calendar` 或 `schemaVersion !== 1`，则拒绝使用。
- 不同机器上的 `state.todoSync.repo` 不会自动跟随：新机器首次同步只会按默认命名规则找到仓库。当前没有修改/选择日历仓库名的配置入口。

仓库结构：

```text
.dsh-calendar.json              { "plugin": "dsh-dafeiyu-workspace", "kind": "dsh-calendar", "schemaVersion": 1, "createdAt": "…" }
todos/<uuid>.json               每个 TODO 一个文件（删除后留下墓碑）
```

云端 TODO 文件的示例（不含本地 `dirty` / `syncedRevision`）：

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
  "convertedTo": null,
  "deletedAt": null
}
```

### 8.2 同步协议

- 本地写（`todo-save` / `todo-delete` / `todo-archive` / `todo-restore`）只改 `state.v3.json` 的 `todos`：立即给界面返回，递增 `revision` 并置 `dirty = true`。云端不可达也能继续使用本地大肥鱼日历。
- 自动同步是去抖的：启动、状态读取（轮询/打开日历）以及本地写后调用 `scheduleTodoAutoSync`；本地写会把节流时间清零以允许马上同步，平时的自动同步最多每 5 分钟一次。用户也可在日历标题栏点“同步 TODO”（`todo-sync`）。
- `syncCalendarTodos()` 先通过 Contents API 列 `todos/` 并读取每个文件，得到 `(todo, sha)`；不执行 Git fetch/merge。
- 比较规则（`syncedRevision` 是本地上次公认的云端 revision）：
  - 本地 `dirty`，云端 `revision > syncedRevision`：若用户字段相等则采纳云端并清 dirty；否则把该 id 放入冲突列表，不覆盖任何一方。
  - 本地 `dirty`，云端 revision 未前进：用 Contents API `PUT` 写本地快照，带当前 `sha`（已有文件）或新建；成功后才把 `syncedRevision` 设为本条 revision 并清 dirty。
  - 本地不 dirty，云端 revision 更高：采纳云端；云端有而本地没有的 id 也直接采纳。
  - 本地有云端没有的 id：按本地版本推送（包括 `deletedAt` 墓碑）。
- 若 `PUT` 返回 409/422（远端在被读取后又变化），记入冲突列表并停止覆盖该条。冲突 id 保存在 `state.todoSync.conflicts` 并显示在日历横幅；用户通过 `todo-resolve-conflict` 选择：
  - `overwrite`：用本地内容覆盖云端，新 revision 取 `max(local, remote) + 1`；
  - `copy`：保留本地意图为新的 TODO `id`（标题加“ (副本)”），原 id 采纳云端版本后立即尝试推送副本；
  - `discard`：放弃本地改动，采纳云端版本。
- 删除写 `deletedAt` 墓碑并递增 revision，因此其他设备会收到“删除”而不是把缺文件当新建。冲突的删除与编辑同样走上述显式选择。
- 推送只对 GitHub API 使用 `Authorization: Bearer` 与凭据库里的 token；写进仓库的 JSON 不含 token/路径。日历仓库不放在任何用户工作区目录下。
- `localCalendar: true` 时服务端在 `syncCalendarTodos` 直接返回 `local_calendar`，UI 隐藏同步按钮；这不会丢掉本地 TODO。
- 同步失败写 `todoSync.error` / `lastErrorAt`，不删除本地 TODO；下次写操作或手动“同步 TODO”会再次触发。当前自动重试是上述节流调度，不是独立的指数退避队列。
- 冲突和失败不阻止继续创建/编辑 TODO；界面不会把“仅本地”或冲突显示成“已同步”。

### 8.3 换电脑流程

1. 新电脑安装插件并配置同一 GitHub 账号的 token；`localCalendar` 显式关闭（2.1 起默认开启）。首次安装时本地 `todos` 为空且 `todoSync.repo` 为空，自动调度不会主动创建/拉取仓库；用户需要点一次“同步 TODO”来触发首次发现。
2. `todo-sync` 按 8.1 的命名规则查找（或创建）默认的 `dsh-dafeiyu-calendar`。只有会落到同一默认仓库名时，两个账号/机器才会自动会合；非默认仓库名目前无法在设置中指定。
3. 拉取后 TODO 按稳定 `id` 出现在相同日期；本地 `todoSync.repo` / `lastSyncAt` 记录在这次同步结果中。
4. 已转为大肥鱼的 TODO 会保存 `convertedTo.remote`（若当时有 remote）；但当前 UI 只把 `converted` 作为只读标记，不提供“跳到对应工作区”的链接。另一台设备仍需自己在大肥鱼仓库找回/打开该仓库。
5. 已转为普通工作区的 TODO 仍保存本机 `workspaceId`；它不能代表另一台设备的本地目录，当前没有识别 UI 的跨设备跳转。
6. 已删除的 TODO 通过墓碑消失；TODO 日期是纯 `YYYY-MM-DD`，不因时区变化移动。

### 8.4 校验与备份

- 保存校验：名称非空且 ≤120 字符，描述 ≤4000 字符，`date` 必须是真实存在的 `YYYY-MM-DD`；Host 拒绝空的更新内容。revision 不匹配的 TODO 不能覆盖写入；已转化 TODO 拒绝 `todo-save`，已删 TODO 拒绝保存（410），但删除已转化 TODO 仍允许写墓碑。
- 新建时 TODO `id` 由 Host 生成 UUID（`randomUUID`），不按名称/日期生成；导入文件若带合法 `id` 则沿用。
- 云端 TODO 的 `schemaVersion !== 1` 或仓库标记不是 `dsh-calendar` 时返回明确错误并拒绝覆盖；不会猜测或强写。
- `todo-export` 输出 `{ version: 1, plugin, kind: "dsh-workspace-calendar-todos", exportedAt, todos }`（不包含墓碑与本地同步字段）；`todo-import` 接受该格式、TODO 数组或单条 TODO，最多 5000 条，逐条验证并合并，较旧 `updatedAt` 的已有项会跳过。导入项会被标为 `dirty` 并在下次同步推送。
- 用户手动同步遇到冲突时只报告冲突，不自动选择“覆盖”。

---

## 9. 自动创建审查请求

### 9.1 工作区级开关

- 实际开关是 `WorkspaceRecord.autoReviewEnabled`，`completeTaskCore` 用它决定是否在完成一个有差异的任务时 push 并创建/复用审查请求。它不再是插件级 `config.autoReview`。
- 新创建的大肥鱼工作区默认 `true`：`ensureWorkspaceRecord(st, workspace, true)` 新建记录时写入 `autoReviewEnabled: managed === true`；普通工作区默认 `false`。一个普通工作区被 promotion 为 managed 时（状态从非 managed 转为 managed）也默认打开；已是 managed 且用户关了开关，不会因为重新 setup 被改回 true。`demoteWorkspace` 将其设为 false。
- 工作区菜单只为 `managed === true` 的大肥鱼工作区显示开关，通过 POST `set-auto-review { workspaceId, enabled, requestId? }` 修改；Host 在 `withWorkspaceChain` 中更新状态。普通工作区的 `autoReviewEnabled`、`autoReviewAvailable` 均为 false，`set-auto-review` 返回 `not_managed`。`statePayload` 为每个工作区提供这三个字段。
- 打开前用 `reviewAvailability(info)` 检查：远端必须是 GitHub 或 GitLab，并存在对应 token。失败返回 `review_provider_unavailable`、`github-not-configured` 或 `gitlab-not-configured`，状态不变。关闭不要求 token 或 remote。
- 托管工作区的 marker 仍然携带 `settings.autoReviewEnabled`。`set-auto-review` 调用 `commitAutoReviewMarker` 在默认分支生成一个只改 `.dsh-cloud.json` 的 commit：规范目录当前就在默认分支时要求工作区干净；否则用临时 index 对默认分支执行 `read-tree` / `update-index` / `write-tree` / `commit-tree` / `update-ref`，不切换规范目录、不触碰任务分支。默认分支被其他 worktree 检出时返回 `metadata_branch_occupied`。
- 若 marker commit 失败，状态回滚到旧值。提交成功且 `autoPush` 为真时会尝试 push 默认分支；push 失败保留本地 commit，并在 `set-auto-review` 的返回结果里带 `push: { ok: false, error }`，下一次 sync 可再推。普通工作区没有托管 marker，只保存本机 state 字段。
- 插件 Configure 表单不再有全局 `autoReview`。`WorkspaceRecord.autoReviewEnabled` 与 `.dsh-cloud.json` 的 `settings.autoReviewEnabled` 已重新成为真实开关；setup 读取默认分支 marker 后会把它写回本机记录，修改它们会改变实际行为。
- GitHub token 优先读 DSH 凭据库 `workspace-calendar/github-token`，再有旧 `config.githubToken` 和 `GITHUB_TOKEN` / `GH_TOKEN` 环境变量回退。GitLab token 使用独立凭据 `workspace-calendar/gitlab-token`，也有 `config.gitlabToken` 与 `GITLAB_TOKEN` / `GLAB_TOKEN` 回退。Configure 表单分别为两者提供密码输入框和清除选项。
- `autoReviewEnabled` 的默认规则是：新 managed 工作区 true；新普通工作区 false；现有记录保留已存的值（loader 只对缺失字段补 false）；demote 后为 false。`markerBefore.settings.autoReviewEnabled` 在仓库 setup 时覆盖本机记录。

### 9.2 `reviewProviders` 抽象

Host 现在有 `reviewProviders = { github, gitlab }`，每个 provider 都有同一组方法：`findOpen(request)`、`create(request)`、`refresh(review)`。`ensureReviewRequest(workspace, task, baseBranch)` 从 `parseRemoteInfo(remote).kind` 选择 provider，并统一保存 `ReviewRequestRecord`；完成、`retry-review`、状态轮询和归档前刷新都走这层，不再各自写 GitHub 分支逻辑。

- **GitHub**：现有 REST Pull Request 流程包装为 provider：按 `head=owner:branch` 与 `base` 找 open PR；没有则 `POST /pulls`；刷新 `GET /pulls/{number}`。同一 head/base 的 open 请求复用。创建竞态时 `ensureReviewRequest` 会再次 `findOpen`，找到就返回，不重复创建。
- **GitLab**：使用 GitLab API v4。`gitlabApiBase(info)` 由 remote 的 protocol / hostPort 得到 `https://<host>/api/v4`（HTTP remote 保持 http）；用 `PRIVATE-TOKEN` 调 `GET /projects/{urlencoded-namespace/project}/merge_requests?state=opened&source_branch=...&target_branch=...`，没有则 `POST /projects/{project}/merge_requests`；刷新 `GET /projects/{project}/merge_requests/{iid}`。`ReviewRequestRecord` 的 `provider='gitlab'`、`number=iid`、`apiBase` 一起保存；Git 推送用 `oauth2:<token>` 的 transient Basic header。
- `ReviewRequestRecord` 兼容两种 provider：GitHub 用 `number` 为 PR number，GitLab 用 `number` 为 MR iid；两者都保存 repository、url、state、headBranch、baseBranch、headSha、lastSyncedAt、lastError。
- `parseRemoteInfo` 识别 `github.com` 为 `github`，含 `gitlab` 的 host 为 `gitlab`，其余为 `other`。GitLab 支持其 API 能识别的自托管主机名；不需要额外的 provider 单例文件。
- **不创建 GitLab 仓库**：现有云端仓库创建仍走 GitHub；GitLab 用来连接已有 remote 的工作区并创建 MR，当前不提供 GitLab 项目创建/删除。

### 9.3 完成、失败与重试

1. 用户点“完成任务”，Client 先 `complete-task { dryRun: true }`。Host 验证任务未归档、session idle、branch/worktree、dirty、diff，并返回 `commitPlanToken`；有 dirty 时用户确认后再带 `confirmDirty: true` 与 token 调用。
2. Host 在 task + workspace 锁内执行 `git add -A`（仅非 ignored）并 `git commit -m "chore(task): <title>"`。`changed = git diff --name-only <base>...<branch>` 非空才算有改动。
3. 仅当 `record.autoReviewEnabled === true && changed`：
   - push 前 `assertReviewToken(remoteInfo)`：只允许 GitHub 或 GitLab 远端，且对应 token 存在。缺 token 或不受支持在 commit 之后报错，任务保持 `active`，已产生的 commit 与 worktree 不回滚。
   - 用对应 provider 的 token 调 `pushBranch`（工作分支）→ 再 `ensureReviewRequest` → `findOpen` 复用或 `create`。
   - 成功后保存 review 记录（尤其 provider、number、url、state、headSha），任务卡显示状态；不自动 accept、不自动 merge。
   - `create` 失败被捕获并写入 `reviewError`；任务仍可 `completed`，`review` 为 null，UI 提供“重试创建审查请求”。`retry-review` 用同一套 provider 和 `assertReviewToken` 重新 push 并创建/复用。
4. 任务完成时 `merge` 只在 review/provider 已返回 merged 时才设置为 `merged`；否则为 `unmerged`。最终归档前还会用本地 `merge-base --is-ancestor` 复核。
5. 任务没有差异时不创建空审查请求。`autoReviewEnabled=false` 时即使有差异也不 push、不创建 PR/MR，照常完成。

### 9.4 刷新与合并判断

- `statePayload`（UI 轮询/打开面板）安排 `refreshPendingReviews`，只刷新 `open` / `unknown` 的 review，全局节流 35 秒；最终归档前刷新该任务；用户可显式调用 `refresh-review`。没有“每次完成预检都刷新”的路径。
- GitHub `refresh` 用 PR 的 merged/state 字段；GitLab 用 `merged_at` 和 `state`（`opened` 映射 open）。刷新更新 url、headSha、lastSyncedAt、lastError；提供方返回 merged 时把任务 `merge.state` 设为 merged，`detectedBy: 'provider'`。
- 没有 PR/MR 或 provider 不可用时使用本地祖先关系作为最终归档的后备（`detectedBy: 'ancestry'`）；GitHub 或 GitLab 的 `merged` 优先。squash merge 后祖先不成立，不能据此否定 provider 的 merged。
- 插件从不调用 accept、merge 或自动合并；评审由用户去 GitHub、GitLab 或 IDE 完成。

### 9.5 幂等与 UI 边界

- 同一已完成任务再次 `complete-task` 返回 `alreadyCompleted: true`，不会新建 PR/MR；重复点击还由 `requestId` 结果日志拦截。
- 任务重新 active 并产生新提交后，再次完成会查询并复用仍 open 的 PR/MR；没有 open 请求时当前实现会新建（包括原请求已 closed 但未合并的情况）。`merge.state === 'merged'` 后编辑/清空以 `not_editable` 拒绝；继续工作应新建任务。
- `refresh-review` 只读 provider 并更新持久状态，不创建/修改 PR/MR；不要求 `requestId`。
- `complete-task`、最终归档、编辑/清空、转化要求 `requestId`；`set-auto-review` 的 `requestId` 可选，客户端会带。`preview-archive-*` 只读，不写结果日志。
- 仍不自动接受/合并；`autoReviewEnabled` 只影响有差异的完成，不影响已合并且只读的任务。UI 的开关/禁用状态只是提示，最终以 Host 的 provider、token、branch 与锁内校验为准。

---

## 10. Breaking Changes 与用户升级指南

> **这是 breaking change。** 新模型不读取、不转换、不导入旧版本插件的 `state.json`、任务、归档/隐藏记录、worktree 归属或旧日历记录。旧数据对新版本视为不存在；不设计迁移器，也没有兼容读取分支。当前仍是 `2.x` 主版本线（本次对齐的包版本为 `2.2.8`），README、DETAIL 与升级文档已显著标注。

### 10.1 不兼容范围

| 旧版本对象 | 新版本的处理 |
| --- | --- |
| `$DSH_HOME/workspace-calendar/state.json`（version 2） | 完全不读取；新状态写入独立的 `state.v3.json`。旧文件留在原处，不改名、不解析、不删除 |
| 旧 `workspaces[].tasks[sessionId]`、旧归档/隐藏记录 | 视为不存在；不导入成新 `WorkspaceRecord` / `TaskRecord`，也没有 `legacy` 字段或兼容层 |
| 旧插件创建的任务 worktree 及其 workspace 注册 | 新插件不认领、不接管、不自动清理；见 10.2 由用户判断哪些还需要保留 |
| 旧 `.dsh-cloud.json` v1 / 旧 `AGENTS.md` 云标记 | 不作 state 迁移输入；仓库 search/setup 仍把 marker 或 AGENTS 标记用于“由本插件创建/采用”的识别，重新关联后 setup 写 v2 元数据 |
| 旧日历视图 | 不导入；从新 `CalendarTodo` 和新的大肥鱼日历云端仓库开始 |
| 旧任务会话 | 不自动挂到新任务上；它们仍是 DSH 自己管理的会话，用户需要时应在升级前保存或导出 |

关键点：**不做自动迁移，也不把“当作不存在”理解为自动删除。** 新插件的启动路径不会打开旧 `state.json` 或解释其中的字段。旧仓库、文件、分支和会话留在原处，由用户按升级指南决定是否保留或清理。

### 10.2 用户升级步骤

升级前建议先留一份人工备份与信息清单；新版本不会自动使用它们，但需要手动迁移或回退时会有用：

1. **记录在意的内容**：工作区根目录、未合并的分支、旧任务中仍需的文件改动、重要聊天。可备份 `$DSH_HOME/workspace-calendar/state.json` 和旧 worktree 目录；如果不需要，可跳过。
2. **安装新主版本（2.x）**。第一次启动创建空的 `state.v3.json`；旧 `state.json` 被忽略，插件不提供“迁移旧数据”按钮或导入向导。升级前先阅读 README 的 breaking change 说明。
3. **重新添加工作区**：
   - 普通工作区：用“添加工作区”选择原来的项目目录。目录和文件不会因升级改变；需要使用任务分支时，显式启用 task branches。
   - 大肥鱼工作区：通过大肥鱼仓库“找回为工作区/关联已有仓库”，或创建流程选择已有远程并指定原来的目录。不会重建或改指远程；新模型写入新的 `.dsh-cloud.json` v2。新创建的大肥鱼工作区默认打开 `autoReviewEnabled`；已有关联仓库如果 marker 里有合法的 `settings.autoReviewEnabled`，该值会重新读入并生效，否则按新 managed 的默认值 true 处理。普通工作区不显示此开关，也不自动创建审查请求。
4. **处理旧任务分支和 worktree**：
   - 先用 `git worktree list`、`git status` 检查旧目录；把要保留的提交合并、cherry-pick 或导出补丁到默认分支。确认没有未提交修改、没有需要保留的内容后，才用 `git worktree remove <path>` 清理。
   - 新插件不把旧任务导入成新任务；需要继续的工作先回到默认分支，再在工作区里新建任务。
   - 若 DSH 自己的工作区注册表仍列出旧 worktree 目录，在 DSH 的工作区管理里移除这些多余的工作区项；这一步不删除目录本身。
5. **旧会话**：新插件不会自动把旧会话挂到新任务上。需要的话在升级或删除前查看/导出。新模型的“编辑消息/清空聊天”只会物理删除它自己创建的任务会话。
6. **日历**：新 TODO 从零开始。配置 GitHub token 并显式关闭 `localCalendar`（2.1 起默认开启），然后点一次“同步 TODO”来触发默认仓库的发现（新机器本地还没有 `todoSync.repo`，自动调度不会单独发起首次拉取）。旧版本由工作区派生出的日历时间线不会导入。
7. **降级**：不支持无缝回退。若需回到旧版本，先恢复之前备份的环境；新版写出的 `state.v3.json` 和 `.dsh-cloud.json` v2 不保证旧版本能理解。

### 10.3 发布与文案

- 版本号必须反映 breaking：当前包为 `2.2.8`，仍是 2.x 主版本线；不能以 1.x patch/minor 伪装成兼容升级。
- `README.md`、`DETAIL.md` 顶部增加“升级前必读 / Breaking Changes”；链接到本节和 HTML 稿的升级区块。
- 不在代码中检测旧 `state.json`，也不根据旧文件是否存在弹出迁移提示；升级说明由 README、DETAIL、发布说明和本设计稿承载，避免暗示存在自动迁移。
- 更新生成的 `AGENTS.md` / `README` 模板：写成“工作区一份规范目录；运行中的任务有插件管理的隔离目录”；新模板不覆盖旧工作区里已经生成的文件，这在 Breaking 说明中注明即可。
- 新增客户端文案进入 `workspace-calendar/client.locale.js` 的 `zh`、`en`、`ja`、`es`、`fr`、`de`、`ru`、`pt` 字典；`locale/*.json` 只同步插件元数据标题和描述。不提供迁移入口、迁移预览或兼容回滚 UI。

---

## 11. 安全、失败处理与降级

### 11.1 安全

- 打开目录只接受 workspace id；不使用 `shell: true` 拼接命令，系统文件管理器参数作为独立参数传递。
- `todo-convert` 接收的是目录选择器返回的 `path`，Host 必须重新 stat/解析目录、检查 Git 状态并做 revision 校验；不是只信客户端结论。普通 workspace 文件操作与 todo 转换都走 `path.resolve` / registry。
- GitHub token 优先从 DSH credential store 的 `workspace-calendar/github-token` 读取，也保留旧 `config.githubToken` 与 `GITHUB_TOKEN` / `GH_TOKEN` 环境变量回退。GitLab token 使用独立的 `workspace-calendar/gitlab-token` 凭据，并有 `config.gitlabToken`、`GITLAB_TOKEN`、`GLAB_TOKEN` 回退。token 不写进仓库、日历 JSON、PR/MR 正文或日志；GitLab 的 Git 推送使用瞬态 Basic `oauth2:<token>` header，GitHub token 不作为 GitLab token 使用。
- 任何 push 都不使用 `--force` 或 `--force-with-lease`；自动审查只增加提交，不改写历史。
- 归档前不强制删除 dirty worktree；不使用 `git clean` 或 `reset --hard` 作为完成/切换的捷径。
- 用户自己的未知分支不因工作区归档被删；只清理任务记录引用、通过共享/默认分支/其他 checkout 检查且已满足合并条件的任务分支。删除远端分支只在 provider merged，或用户在最终的详细确认框中明确勾选放弃时执行。
- 文件列表展示时按文本节点渲染；错误和 git 输出在进入状态/API 前不包含 token。

### 11.2 原子性与失败恢复

| 步骤 | 失败后的处理 |
| --- | --- |
| 创建工作区（TODO 转化） | 不把 TODO 标为 converted；重复请求用 conversionId 找回已有结果 |
| commit/push | commit 或 push 失败时任务保持 active，worktree 保留；已成功生成的 commit 不回滚 |
| 自动审查的远端不支持 / 缺 token | 在 commit 之后报错，任务保持 active；不生成 review |
| push 成功但创建 PR/MR 失败 | 任务可进入 completed；`review` 为空，`reviewError` 保留，可 `retry-review`，不声称有 URL |
| 删除 worktree | 若因占用失败，任务保留 archiving + cleanup retry，不删 branch |
| 删除 branch | 如果删除失败，保留 archiving，不能把任务显示为 archived |
| 编辑 fork/prompt 失败 | 旧任务和旧会话不变；新子会话立即物理删除，删除失败进入 `sessionCleanupQueue`，用户可重试编辑 |
| 编辑成功但旧会话删除失败 | 任务使用新会话；旧会话隐藏并进入清理队列重试，不提供历史入口，不保留旧消息内容 |
| 清空聊天 | 新空会话创建成功后才切 current；旧会话物理删除，删除失败进入清理队列；新会话创建失败时保留旧会话 |
|大肥鱼日历云端保存/同步 | 本地成功并置 `dirty`；冲突时保留双方并进入 `todoSync.conflicts`，不自动覆盖；错误写入 `todoSync.error` |

### 11.3 可观测性

- 当前可观测性主要是持久化字段与告警日志：任务 `prepare`、`reviewError`、`archive`、`cleanup`，工作区 `gitStatus` / `gitError`，云 TODO 的 `todoSync.error` / `conflicts`，以及 `state.cleanup` 之类队列。Host 没有一套独立的逐次转换审计/耗时指标；logger 只输出失败或警告，不包含完整对话或 token。
- 后台清理保留 `lastError`、`retryAt` 与用户可触发 `retry-review` / `prepare-retry` 的入口；会话物理删除不提供撤销，旧会话删除重试记录在 `sessionCleanupQueue`。
- UI 在显示“已同步/已合并/已归档”前必须读取 Host 返回值或最新状态，不靠乐观状态直接显示最终结果。

---

## 12. 验收标准与测试计划

### 12.1 验收用例（按 2.2.8 行为）

| ID | Given / When | Then |
| --- | --- | --- |
| A1 | 一个 managed 和一个 regular 工作区并排 | managed 是鱼图标 + 强调色，regular 是中性文件夹；没有“云/大肥鱼”文字徽标；状态不只靠颜色 |
| A2 | 工作区菜单 → “打开工作区所在目录” | Host 用 `workspaceId` 解析 `path` 并打开；缺目录返回 `path_missing` |
| A3 | 规范目录 dirty，打开 completed 任务到 VS Code | 返回 `dirty_worktree`，分支不变；不会自动 stash/reset |
| A4 | 同工作区两个 active 任务 | 各自准备运行 worktree；顶层列表仍只有一份工作区，worktree 不是 DSH workspace |
| A5 | preparation gate 超时/失败 | 首次模型 turn 抛 `worktree_not_ready`；不退回规范目录执行，可重试 preparation |
| A6 | 有未提交改动的任务点击完成 | dry-run 返回文件与 `commitPlanToken`；用户确认后才 `git add -A` + commit，过期 token 返回 `stale_preflight` |
| A7 | 工作区 `autoReviewEnabled` 开、有差异、GitHub remote 与 token 可用 | 完成后 push 并创建/复用 open PR，显示链接；不自动合并 |
| A8 | 工作区 `autoReviewEnabled` 关，或开启但无 diff | 不创建空 PR；任务可完成 |
| A9 | 工作区 `autoReviewEnabled` 开但远端不是 GitHub/GitLab或缺对应 token | 完成在 commit 后报错，任务保持 active，不生成假的 review |
| A10 | push 成功但 PR/MR 创建失败 | 任务可 completed，`review` 为空且有 `reviewError`，显示重试并可 `retry-review` |
| A11 | 未合并任务点击“归档任务并清理分支” | 先展示 `preview-archive-task`；未勾选放弃时确认按钮禁用；不带 `discardUnmerged` 直接调 API 返回 `branch_unmerged` |
| A12 | provider merged 或 ancestry 已合并且任务干净 | 完成归档后删除 worktree 与本地/远端任务分支，phase 为 archived，默认分支不动 |
| A13 | 工作区归档时还有非 archived 任务 | 返回 `tasks_unfinished`；只允许所有任务 archived 且规范目录干净 |
| A14 | 在用户消息点编辑后重发 | fork 前缀 + 编辑消息，新会话只含这一段；prompt 接受后任务重绑；旧会话物理删除，失败仅进清理队列 |
| A15 | 编辑前后有文件改动 | 文件、分支、提交不变；预览列出受影响文件 |
| A16 | 清空聊天 | 同一 task 得到新空会话；不切分支、不改文件；completed 不被清空改成 active；旧会话删除/清理同链路 |
| A17 | 双击日历空白日期并保存 TODO | 新 TODO 立即写入本地 `todos`，显示在该日期，没有结束时间；可用 `+` 入口 |
| A18 | 两台设备编辑同一条 TODO / 一台删除 | revision/sha 对比后进入 conflicts 或墓碑；界面有 overwrite/copy/discard 选项，不静默覆盖 |
| A19 | 新电脑配置同账号并点一次“同步 TODO” | 按默认仓库名发现仓库，TODO 按 id 与纯日期出现；无本地状态时可先手动触发首次同步 |
| A20 | TODO 转化成功 / 失败 | 选目录、必要时确认初始化 Git；成功后写 converted 与 convertedTo；失败保持 open，重试复用 conversionId 不建两个工作区 |
| A21 | 升级说明与版本号 | 发布说明标注 BREAKING 和手动步骤；版本线为 2.x（当前 2.2.8）；README、DETAIL、设计稿一致；无迁移入口 |
| A22 | 新版本启动时存在旧 `state.json` | 只读 `state.v3.json`；旧记录不显示成新任务，旧文件不改名/不删除；旧 marker 仅用于仓库识别 |
| A23 | 新建 managed / regular 工作区，或 promotion / demotion | managed 的 `autoReviewEnabled` 默认 true，regular 默认 false；promote 从 regular 首次转 managed 时打开；demote 设回 false；已有 managed 的 false 不被 setup 改回 |
| A24 | 工作区菜单切换 `set-auto-review` | 受支持的 GitHub/GitLab remote 且 token 存在时更新 state，托管工作区同时提交默认分支 `.dsh-cloud.json`；不支持或缺 token 时拒绝并回滚 state；push 失败保留本地 commit 并返回 warning |
| A25 | GitLab remote 且配置 GitLab token，完成有差异的任务 | 走 `reviewProviders.gitlab`：找 open MR 或 create，保存 `provider:'gitlab'`、iid、apiBase、state；刷新可检测 merged；不自动合并 |
| A26 | 已合并或已归档任务的聊天区 | 编辑/清空按钮禁用，API 仍以 `not_editable` 拒绝；普通浏览器与日历抽屉的最终归档按钮都先打开确认框，不再直接报 `branch_unmerged` |
| A27 | 工作区最终归档确认框 | preview 列出 base、残留任务分支、残留 worktree、待归档任务、用户分支数量；有残留分支时只有勾选后才启用确认并传 `discardBranches: true` |

### 12.2 验证现状与补充测试

截至本版，`workspace-calendar/package.json` **没有 `scripts.test`，仓库也没有测试目录或测试文件**。上面的用例是当前实现的验收口径，不是本版已运行通过的测试结果。建议后续补以下层次：

1. **Host 纯函数/状态测试**：字段归一化、date 解析、TODO revision/sha 冲突判断、workspace/task phase 转换与请求结果缓存。
2. **Git 集成测试**：临时仓库验证 worktree 所有权、`branch_occupied`、dirty 检查、commit token、merge-base/ancestry、归档清理和重试；不访问真实用户仓库。
3. **Host API 测试**：假的 session/controller/provider/filesystem 覆盖完成 saga、session fork/edit/clear、旧会话物理删除、后台重试；断言错误码和状态不被伪装。
4. **会话集成测试**：用临时 session 验证 fork 前缀、编辑后用新内容产生后续消息、旧 session 删除路径与 `sessionCleanupQueue`；不依赖真实用户会话。
5. **同步集成测试**：用假的 GitHub Contents API 模拟两台设备，覆盖 `dirty`/`syncedRevision`、sha 409/422、墓碑、overwrite/copy/discard；不依赖真实网络。
6. **UI 手工/E2E**：鱼图标与文件夹图标、菜单键盘行为、TODO `+`/双击、工作区级 `autoReview` 开关与可用性、GitHub/GitLab provider、详细归档确认框及 discard 复选框、disabled 的只读聊天操作、深色主题与窄屏；当前日历没有方向键网格导航。
7. **Breaking 升级验证**：准备旧 `state.json` fixture，断言不读取、不转换、不删除；确认 `state.v3.json` 新建或恢复、README/DETAIL 的升级链接可达。

需要真实 GitHub 验证时，只在受控测试仓库和测试凭据中进行，不能污染用户仓库。

---

## 13. 实施切片与代码影响

### 13.1 当前交付状态

下表不是排期，而是 2.2.8 的实际状态：

| 切片 | 已实现 | 尚未实现 / 已知边界 |
| --- | --- | --- |
| S0 状态与基础设施 | `state.v3.json`、`workspaces/tasks/todos` 结构、`requestResults`、`sessionCleanupQueue`、锁与请求幂等 | 没有单独 `lib/domain/` 纯函数层；没有自动化测试脚本 |
| S1 工作区体验 | 鱼/文件夹图标、`managed` 区分、打开目录菜单、任务分支启用、TODO 转化入口 | 菜单没有完整键盘导航 |
| S2 分支与生命周期 | runtime worktree、首轮 fail-closed gate、AI 任务分支改名、complete/archive-final/workspace-final、预览确认与详细归档框、重试、UI 强制放弃入口 | 手动选共享分支仍不被提前禁止；没有自动化测试 |
| S3 对话操作 | 消息预览/编辑重发、清空聊天、fork/create、旧会话物理删除、`sessionCleanupQueue`、只读时禁用编辑/清空 | Host 仍以 `not_editable`/运行状态拒绝；没有自动化测试 |
| S4 自动审查 | `reviewProviders` 下的 GitHub PR / GitLab MR create/reuse、push、refresh、merge 标记、retry-review；工作区级 `autoReviewEnabled`、token/remote 预检、默认分支 marker 同步 | 不创建 GitLab 仓库；跨设备同步依赖 setup 读取默认分支 marker；没有真实 provider 集成测试 |
| S5 云大肥鱼日历 TODO | 本地 TODO、GitHub Contents 同步、冲突三角色处理、删除墓碑、`localCalendar`、JSON 导出导入、TODO 转化 | 没有本地 clone/outbox；没有 `calendarRepo` 配置/选择器；没有已转化 TODO 的跨设备跳转 UI |

### 13.2 代码边界（当前实际）

Host 仍集中在 `workspace-calendar/index.js`（约 6900 行）：`createRuntime` 内包含状态加载/保存、Git/worktree、仓库 setup、GitHub/GitLab API、完成任务、最终归档、会话编辑/清空、TODO 同步与 HTTP 路由。`reviewProviders` 就是当前 Host 代码内的 provider 抽象，尚未拆成独立文件；`lib/calendar/`、`lib/domain/` 等文件级拆分建议仍未落地。

Client 已实际拆成包内 chunks，由 `window.__ModuleLoader__.load` entry 的 `deps` 列出全部同步 `require`，再由 factory 装配：

| 文件 | 当前职责 |
| --- | --- |
| `client.js` | 入口、依赖声明、store/action 注入、slot 注册、chat 组件注册、临时恢复 archived session 的视图逻辑 |
| `client.runtime.js` | 共享 store、请求/API helper、React primitives（Modal/Toast 等）、UTC/本地日期 helper、轮询与客户端诊断 |
| `client.locale.js` | 8 种语言的 UI 字典、`NEW_LOCALE` 覆盖、面板元数据 |
| `client.browser.js` | 工作区列表、添加/云目录流程、完成任务/归档工作区 UI、任务卡、仓库关联弹窗 |
| `client.calendar.js` | 月历、TODO 对话框、TODO 转化/冲突、用户消息编辑与清空聊天组件 |
| `client.gitmap.js` |大肥鱼仓库、仓库搜索/找回/关联、后台同步任务 |
| `client.config.js` | 配置表单、token 字段、配置导入导出、TODO 导入导出 |
| `client.slots.js` | 日历/Big Fish Repository 的切换按钮、VS Code 行按钮 |
| `client.styles.js` | 所有 `wc-*` 样式字符串 |

其他实际文件：

- `workspace-calendar/package.json`：版本 `2.2.8`，`files` 包含 `index.js`、`client.js`、`client.*.js`、`cordis.patch.yml`、`locale/*.json`、`docs`、`icon.svg`、`README.md`、`LICENSE`。`dsh.client.inject` 声明依赖 workspace/sidebar/conversation/chat 四个 UI 包。
- `workspace-calendar/locale/*.json`：只放插件标题/描述等元数据；UI 文案在 `client.locale.js`。
- `workspace-calendar/docs/` 随包发布，包含 `workspace-evolution-design.md` 与本 HTML；`DETAIL.md` 是用户向说明。旧的两个设计与本文没有依赖关系。
- 没有测试文件或 test script。生成文档/README 模板、推送提示和 marker 的拼接逻辑当前都在 `index.js` 中。

### 13.3 与旧版设计的关系

- 这是新的主版本设计基线，不是 1.x 的兼容扩展。旧版 [任务清理设计](./task-cleanup-design.md) 与 [新会话准备设计](./session-preparation-design.md) 保留为历史资料，不再作为实现约束；新实现按本文的“隐藏/归档分离”和“物理删除旧会话”执行。
- “首次模型 turn 前准备 worktree”的思路沿用，但 **不继承旧的 workspace/task 数据，也不接管旧 worktree 路径**；现在的 gate 在失败时 fail closed。
- 旧 `workRoot/worktrees/<repo>/<branch>` 目录不会在升级时被识别或清理；用户按 [10.2 升级步骤](#102-用户升级步骤) 自行判断。

---

## 14. 结语

这套设计把“工作区”“任务”“一次性待办”重新分开：

- 工作区是稳定项目和一个规范目录；
- 任务是分支和会话的生命周期；
- 大肥鱼日历 TODO 是还没有进入开发的工作意图；
- worktree、会话替换与同步缓存都是实现手段，不上升成用户需要管理的对象。

确认的三个决策（后台临时 worktree、显式完成、对话回退不等于文件回退）仍然是所有流程的前提。当前实现（包版本仍为 2.2.8）的保护目标是：**不自动覆盖用户文件，默认不删未合并分支，不把未知状态显示成成功，不在编辑/清空后保留旧会话，不把 breaking change 伪装成兼容升级。** 本文与 HTML 稿同步记录现状：自动审查是工作区级并支持 GitHub/GitLab，最终归档有详细确认框，强制放弃只在用户明确勾选后发生。
