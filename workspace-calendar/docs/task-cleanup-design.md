# 已归档任务清理与会话删除机制设计（v2）

> 状态：设计稿，未修改代码。  
> 范围：`dsh-dafeiyu-workspace` 插件的任务生命周期、会话删除、Git 分支清理和大肥鱼工作区删除流程。  
> 已确认决策：
> 1. 使用创造模式，在插件内自己实现会话删除 API。
> 2. 删除大肥鱼工作区时必须弹窗二选一：还原为原始工作区后删除（云端记录保留），或先归档并删除全部任务再删除工作区。
> 3. 允许删除未合并分支，但必须显式 force。
> 4. 批量清理按工作区进行。
> 5. 不做删除前备份标签。
> 6. 只影响大肥鱼（cloud/managed）工作区，原生工作区的行为保持不变。

## 1. 背景与问题

当前插件把每个任务映射为一个 Git 分支，并在任务启动或打开时创建对应的工作树。任务归档后，分支、工作树和会话记录仍然保留：

- 归档只改变会话归档状态和插件状态中的 `archivedAt`，不删除分支。
- 工作区删除只删除工作区注册，不删除该工作区的任务分支。
- DSH 当前没有向插件暴露会话删除能力，归档任务会长期留在会话列表和任务列表中。
- 随着任务数量增长，本地分支、远端分支、工作树目录和会话记录持续累积，难以辨认和管理。

用户期望的清理路径是：

```text
未归档任务 --归档--> 已归档任务 --删除--> 删除会话 + 删除任务分支 + 删除工作树
```

归档保留恢复能力；删除是不可逆的最终清理。

## 2. 现状分析

### 2.1 任务与分支模型

- 任务记录保存在插件状态文件 `$DSH_HOME/workspace-calendar/state.json` 的 `workspaces[workspaceId].tasks[sessionId]` 中。
- 任务记录包含 `branch`、`worktreePath`、`archivedAt`、`autoBranch` 等字段。
- 任务分支默认由 `generatedBranch(sessionId)` 生成，之后可能被 `autoNameTaskBranches()` 重命名为可读名称。
- 工作树由 `ensureWorktree()` 创建，默认位于 `workRoot/worktrees/<repo>/<branch>`，也可能复用已有工作树或主工作区目录。
- 多个任务可以共享同一个分支（`assignBranch()` 允许把多个任务指向同一分支），因此工作树也可能被多个任务共享。

### 2.2 归档与恢复

- `archiveWorkspace()` 归档工作区的全部会话，并写入 `archivedAt`。
- `unarchiveWorkspace()` 恢复全部会话并清除归档时间。
- 任务级归档/恢复通过 DSH 的 `archiveSession` / `unarchiveSession` 完成。
- 归档是可逆的；删除必须是显式的、不可逆的清理动作。

### 2.3 当前没有任务删除，也没有会话删除 API

- 插件状态中没有 `deletedAt` 或类似的墓碑字段。
- `statePayload()` 从 `workspace.sessionIds` 构造任务列表，而不是只读 `record.tasks`。
- `tick()` 会遍历 `workspace.sessionIds` 并调用 `ensureTaskRecord()`，因此**单纯从状态中删除任务记录会被下一轮轮询重新创建**。
- DSH 的 `workspaceRegistry` 只提供 `archiveSession` / `unarchiveSession`，没有删除会话的方法。
- DSH 的 `sessions` 服务（SessionStore）提供 `get()`、`liveEntryFor()`、`detachEntered()`；`sessionPersistence` 的 JSONL 后端提供 `stat()` 和 `locate()`，但没有公开的 `delete()`。
- 因此本设计采用“创造模式”：插件自己组合这些原语，实现一个受控的会话删除 API，并用插件墓碑兜底。

### 2.4 当前工作区删除

- 工作区菜单的“删除”调用 `ctx.workspaces.delete(workspaceId)`，只移除工作区注册。
- 分支、工作树、云端仓库和会话都保留。
- 原生工作区与云端工作区共用同一个删除动作，没有区分。

### 2.5 大肥鱼工作区的识别

- 插件状态中的 `record.managed === true` 表示该工作区由插件托管（大肥鱼工作区）。
- 原生工作区没有托管记录，插件只展示其基础信息，不做 Git 自动化和任务分支管理。
- 所有新增的删除、清理、会话删除能力都必须先检查 `record.managed === true`，避免影响原生工作区。

## 3. 目标与非目标

### 3.1 目标

1. 在已归档任务上提供明确的“删除任务”入口。
2. 删除任务时删除其对应的会话记录、本地分支、远端分支和工作树。
3. 删除后任务不再出现在插件的任务列表、归档列表、日历抽屉和 DSH 会话列表中。
4. 保护共享分支、默认分支、主工作区检出分支，避免误删其他任务或用户正在使用的分支。
5. 对未提交修改、未合并提交给出明确警告，并要求用户显式确认。
6. 远端删除失败不阻塞本地清理；失败可重试、可观测。
7. 删除操作幂等、可并发安全执行，重启后状态一致。
8. 提供按工作区的批量清理已归档任务能力。
9. 删除大肥鱼工作区时提供两种明确路径：还原为原始工作区后删除，或归档并删除全部任务后删除。
10. 所有新增行为只作用于大肥鱼工作区；原生工作区保持现有行为。

### 3.2 非目标

1. 不自动按时间删除分支或会话（可作为后续策略）。
2. 不删除云端仓库；删除大肥鱼工作区时云端记录保留。
3. 不改变原生工作区的创建、删除、归档行为。
4. 不强制要求所有任务都必须删除；归档仍然是默认的保留方式。
5. 不在删除时自动合并分支到默认分支。
6. 不做删除前备份标签。
7. 不在本期实现全局（跨工作区）批量清理；只做按工作区清理。

## 4. 总体方案

### 4.1 生命周期

```text
未归档任务
   │ 归档（可恢复，保留分支/工作树/会话）
   ▼
已归档任务
   │ 删除（不可逆）
   ├─ 停止活动
   ├─ 删除会话（detach + 持久化日志）
   ├─ 删除工作树
   ├─ 删除本地分支
   └─ 删除远端分支（失败则后台重试）
   ▼
已删除任务（墓碑，默认隐藏）
   │ 远端/会话文件删除失败时后台重试
   ▼
清理完成（会话、本地分支、远端分支、工作树均不存在）
```

### 4.2 删除对象

一次“删除任务”包含五个部分：

| 对象 | 处理方式 | 失败策略 |
| --- | --- | --- |
| 会话 | 停止活动；从 SessionStore detach；删除持久化日志；通知客户端移除 | 文件删除失败时写 pending，墓碑隐藏，后台重试 |
| 任务记录 | 写入 `deletedAt` 墓碑，保留分支/工作树/会话审计信息 | 本地清理成功后写入；会话文件删除失败时写 pending，墓碑仍写入 |
| 工作树 | `git worktree remove`，必要时 `--force` | 有未提交修改且未授权 force 时中止 |
| 本地分支 | `git branch -d` 或 `git branch -D` | 未合并且未授权 force 时中止；共享/默认分支跳过 |
| 远端分支 | `git push origin --delete <branch>` | 失败时记录待重试，不阻塞本地清理 |

### 4.3 安全门

删除必须同时满足：

1. 任务属于 `managed === true` 的大肥鱼工作区。
2. 任务是已归档状态（`archivedAt` 非空）。
3. 任务不是运行中；若仍在运行，先调用 `archiveSession(sessionId, { stopActivity: true })` 停止。
4. 用户在前端确认框中确认。
5. 分支不是默认分支。
6. 分支没有被其他未删除任务共享。
7. 分支没有在其他不可移除的工作树中检出（主工作区检出时，只有工作区干净才允许自动切回默认分支）。
8. 工作树没有未提交修改，或用户勾选“强制删除”。
9. 分支没有未合并提交，或用户勾选“强制删除”。

### 4.4 推荐默认值

- 单任务删除：默认不强制；遇到脏工作树或未合并分支时，确认框要求勾选“强制删除”。
- 共享分支：保留分支，只删除当前任务记录；如果工作树也被其他任务共享，则保留工作树。
- 默认分支：永远不删除。
- 远端删除失败：本地清理继续，任务隐藏，远端删除进入后台重试队列。
- 会话文件删除失败：任务隐藏，会话删除进入后台重试队列。
- 批量清理：按工作区执行，逐任务处理，单个失败不回滚已成功任务。
- 删除大肥鱼工作区：必须二选一，不能直接静默删除；云端仓库始终保留。
- 原生工作区：不进入新的删除流程，继续使用原有删除确认框。

## 5. 会话删除 API（创造模式）

### 5.1 为什么需要自己实现

DSH 当前没有向插件暴露 `deleteSession`。插件能使用的原语是：

- `ctx.get('sessions')`：SessionStore，提供 `get(sessionId)`、`liveEntryFor(session)`、`detachEntered(entry)`。
- `ctx.sessionPersistence`：持久化服务，提供 `stat(sessionId)`、`list()`；当前 JSONL 后端额外提供 `locate({ id, cwd })`，返回日志文件路径。
- `ctx.emit('api-session/removed', sessionId)`：通知客户端会话已移除。
- `ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })`：停止活动并归档。

本设计把这些原语组合成一个插件级的会话删除能力，只对已归档的大肥鱼任务开放。

### 5.2 删除步骤

```text
deleteSessionRecord(sessionId):
  1. 校验任务属于 managed 工作区，且 archivedAt 非空。
  2. 若 agent 仍在运行，调用 archiveSession(sessionId, { stopActivity: true })。
  3. 读取 session header：
       header = await ctx.sessionPersistence.stat(sessionId)?.header
     若 header 不存在，视为会话文件已删除。
  4. 若 SessionStore 中存在该会话：
       session = ctx.get('sessions').get(sessionId)
       entry = ctx.get('sessions').liveEntryFor(session)
       ctx.get('sessions').detachEntered(entry)
     该调用会从 SessionStore 移除会话，并在已宣告时发出 session/disposed；
     session/disposed 会被会话控制器转发为 api-session/removed。
  5. 删除持久化日志：
       located = ctx.sessionPersistence.locate?.({ id: sessionId, cwd: header.cwd })
       if located?.path:
           await fs.rm(located.path, { force: true })
  6. 发出 api-session/removed(sessionId)，确保冷会话也从客户端列表移除。
  7. 写入 task.sessionDeletedAt；如果文件删除失败，写入 sessionDeletePending。
```

### 5.3 关键约束

- **只删除目标任务会话**：默认不递归删除子会话（subagent）。子会话清理可作为后续增强。
- **只影响大肥鱼工作区**：会话删除 API 只对 `record.managed === true` 的任务调用；原生工作区的会话不经过该 API。
- **先停止活动**：运行中的会话先 `archiveSession(stopActivity)`，避免删除日志时仍有写入。
- **先 detach 再删文件**：detach 会触发 `session/disposed`，客户端收到 `api-session/removed` 并移除会话。
- **能力检测**：`sessionPersistence.locate` 不是抽象接口的保证；实现时用 `typeof ... === 'function'` 检测。若不存在，降级为墓碑隐藏，并在 DSH 提供正式删除 API 后切换。
- **文件删除失败可重试**：Windows 上文件可能被打开中的写句柄锁定；写入 `sessionDeletePending`，后台重试。墓碑保证任务立即从插件 UI 隐藏。
- **不删除会话目录**：只删除 `locate()` 返回的日志文件；会话附件/派生资源由 DSH 的清理策略管理，后续可扩展。
- **幂等**：会话已不在 SessionStore、日志已不存在、任务已有 `deletedAt`，都返回成功。
- **不删除 workspace registry 的 durable sessionIds**：当前没有公开的“移除会话”方法；删除日志后，重启时 workspace 的 header 索引不再包含该会话，插件墓碑继续隐藏。durable 记录中的旧 ID 不影响展示。

### 5.4 失败与降级

| 情况 | 处理 |
| --- | --- |
| `sessions.get` 不存在（冷会话） | 跳过 detach，直接删日志并发出 `api-session/removed` |
| `sessionPersistence.stat` 找不到 | 视为会话文件已删除 |
| `locate` 不存在 | 写墓碑；`sessionFileDeleted: false`；后台重试或等待 DSH API |
| 文件删除 `EPERM`/`EBUSY` | 写 `sessionDeletePending`；墓碑隐藏；后台重试 |
| 会话仍在运行 | 先 `archiveSession(stopActivity)`；失败则中止删除 |
| 会话属于原生工作区 | 不调用会话删除 API，保持原样 |
| 子会话存在 | 本期保留；P2 可递归删除 |

## 6. 数据模型

### 6.1 任务记录扩展

在 `tasks[sessionId]` 上增加可选字段，不破坏现有状态：

```json
{
  "sessionId": "session-...",
  "branch": "task-...",
  "worktreePath": "/path/to/worktree",
  "archivedAt": "2026-12-09T...",
  "deletedAt": "2026-12-09T...",
  "cleanup": {
    "at": "2026-12-09T...",
    "branch": "task-...",
    "worktreePath": "/path/to/worktree",
    "localBranchDeletedAt": "2026-12-09T...",
    "remoteBranchDeletedAt": null,
    "sessionDeletedAt": "2026-12-09T...",
    "sessionFileDeleted": true,
    "remotePending": {
      "branch": "task-...",
      "at": "2026-12-09T...",
      "attempts": 1,
      "lastError": "network timeout"
    },
    "sessionDeletePending": {
      "at": "2026-12-09T...",
      "attempts": 1,
      "lastError": "EBUSY"
    },
    "warnings": [
      "branch was not merged into main"
    ]
  }
}
```

说明：

- `deletedAt` 是墓碑标记。存在该字段的任务不再出现在 `statePayload()` 的任务列表中。
- `sessionDeletedAt` 表示会话删除已完成；`sessionFileDeleted` 表示持久化日志已删除。
- `cleanup.remotePending` 保存远端删除尚未完成的信息。
- `cleanup.sessionDeletePending` 保存会话文件删除尚未完成的信息。
- 保留 `branch` 和 `worktreePath` 便于审计、远端重试和故障排查。
- 不删除任务记录本身，避免 `tick()` 重新创建；后续可在会话已不在 `workspace.sessionIds` 中且墓碑超过一定时间后清理旧记录。

### 6.2 状态版本

新增字段是向后兼容的可选字段，不需要强制升级 `STATE_VERSION`。实现时可以在 `ensureStateLoaded()` 中为旧记录补默认值：

- `task.deletedAt` 缺省视为 `null`。
- `task.cleanup` 缺省视为 `null`。
- 不改变现有 `archivedAt`、`branch`、`worktreePath` 的语义。

如果实现中希望显式迁移，可将 `STATE_VERSION` 升到 3，并在迁移逻辑中只补默认值，不做破坏性转换。

### 6.3 状态读取过滤

以下位置必须过滤或跳过已删除任务：

| 位置 | 处理 |
| --- | --- |
| `statePayload()` | 构造任务列表时跳过 `deletedAt` 非空的任务 |
| `tick()` | 不再根据会话归档状态更新已删除任务；不重建其工作树 |
| `archiveWorkspace()` | 归档循环跳过已删除任务；已删除任务不参与 `allArchived` 判断 |
| `unarchiveWorkspace()` | 恢复循环跳过已删除任务，避免墓碑任务被“复活” |
| `autoNameTaskBranches()` | 跳过已删除任务，避免重命名已删除任务的分支 |
| `ensureTaskWorktree()` | 已删除任务直接返回，不重新创建分支/工作树 |
| `assignBranch()` | 已删除任务拒绝改分支 |
| `openTarget()` | 已删除任务回退到工作区目录，不重新创建工作树 |

`ensureTaskRecord()` 创建新记录时写入 `deletedAt: null`；已存在的记录不重置该字段。

## 7. 单任务删除流程

### 7.1 入口

新增 Host API：

| 动作 | 用途 |
| --- | --- |
| `task-delete?dryRun=1` | 返回删除预览：会话、分支、工作树、共享情况、是否未合并、是否脏、远端是否存在、阻断原因 |
| `task-delete` | 执行单任务删除（会话 + 分支 + 工作树） |
| `session-delete?sessionId=...` | 可选的独立会话删除端点，供调试或后续复用；`task-delete` 内部也调用同一实现 |

所有动作沿用现有 `/api/workspace-calendar/*` 路由和 GET 查询参数风格。删除动作是幂等的；重复调用返回“已删除”而不是报错。

### 7.2 删除预览（dry-run）

预览需要返回：

```json
{
  "ok": true,
  "dryRun": true,
  "task": {
    "sessionId": "session-...",
    "title": "任务标题",
    "archivedAt": "2026-12-09T...",
    "branch": "task-...",
    "worktreePath": "/path/to/worktree"
  },
  "session": {
    "live": true,
    "fileExists": true,
    "filePath": "/path/to/session.jsonl",
    "fileDeleteSupported": true
  },
  "branch": {
    "name": "task-...",
    "existsLocal": true,
    "existsRemote": true,
    "isDefault": false,
    "sharedBy": [],
    "mergedIntoDefault": false,
    "aheadCount": 3
  },
  "worktree": {
    "path": "/path/to/worktree",
    "exists": true,
    "dirty": false,
    "isMainWorktree": false,
    "sharedBy": []
  },
  "remote": {
    "url": "https://github.com/owner/repo.git",
    "host": "github",
    "tokenConfigured": true
  },
  "blockers": [],
  "warnings": ["branch is not merged into main"],
  "requiresForce": false,
  "canDelete": true
}
```

`blockers` 是硬阻断，例如：

- `workspace-not-managed`（原生工作区不走任务删除）
- `task-not-archived`
- `task-running`
- `workspace-path-missing`
- `branch-checked-out-elsewhere`
- `worktree-remove-failed`

`warnings` 是可用 force 继续的软阻断，例如：

- `worktree-dirty`
- `branch-unmerged`
- `branch-shared`（共享分支不会删除，只提示）
- `branch-is-default`（默认分支不会删除，只提示）
- `remote-token-missing`（远端删除可能失败）
- `session-file-delete-unsupported`（后端没有 locate，降级为墓碑隐藏）

### 7.3 单任务删除步骤

```text
previewDeleteTask(sessionId):
  info = inspectCleanup(workspace, task, { skipRemoteCheck: true })  // 只做本地检查，不发远端探测
  deletePreview = issueDeletePreview(workspace, sessionId, info)     // 绑定 workspace/session/branch/worktree
  return { ...info, deletePreview }

startDeleteTask(sessionId, { force, previewToken, workspaceId }):
  state = loadState()
  workspace, record, task = findTask(sessionId)
  if task is missing: return unknownTask
  if task.deletedAt: return { ok: true, alreadyDeleted: true }
  if an active task-delete background task exists: return it

  info = takeDeletePreview(previewToken, workspace, sessionId, task)
  if preview is missing, expired, or no longer matches:
      info = inspectCleanup(workspace, task, { skipRemoteCheck: true })
  if info.blockers is not empty:
      throw error with blockers
  if info.requiresForce and not force:
      throw error requiring force

  enqueue background task-delete
  return { ok: true, background: true, taskId, queued: true }

runTaskDeleteTask(workspace, sessionId, taskKey, info, options):
  // 远端存在性在后台解析，不占用前台请求，也不在预览阶段执行
  remoteExists = info.branch.existsRemote
  if remoteExists is unknown and branch is deletable:
      remoteExists = remoteBranchExistsAt(workspace.path, branch).exists

  withWorkspaceCleanupLock(workspace.id):
      if task is already deleted: return alreadyDeleted
      if task is no longer archived or its branch/worktree changed:
          info = inspectCleanup(workspace, task, { skipRemoteCheck: true })
          re-check blockers/force
      archiveSession(sessionId, { stopActivity: true })
      removeWorktreeIfNeeded(info, force)
      deleteLocalBranchIfNeeded(info, force)
      sessionResult = deleteSessionRecord(sessionId, info)

      task.deletedAt = now
      task.cleanup = { ..., remotePending: remoteExists === false ? null : pending }
      persistState()

  if remote branch cleanup is pending:
      release the workspace lock and let retryPendingCleanups() run it in the background
```

关键顺序说明：

1. **预览只查本地**：打开确认框时不再执行 `git ls-remote`，避免 SSH/HTTPS 往返卡住弹窗。
2. **确认复用预览**：预览 token 绑定 workspace、session、branch 和 worktree；确认时直接复用预览结果，只有 token 失效或任务分支/工作树变化时才做一次本地重检。
3. **确认立即返回**：真正的工作树、本地分支、会话和墓碑清理在后台任务里执行，不阻塞前台请求和弹窗。
4. **先停止活动、先移除工作树再删除本地分支**：避免会话和工作树仍被写入或检出。
5. **远端删除延后到后台重试**：本地清理和墓碑写入后，远端分支由 `retryPendingCleanups()` 异步删除；前台删除请求不等待网络。
6. **远端不存在时绝不 push**：后台探测到远端分支不存在时只写 `remoteBranchDeletedAt`，不会执行 `git push --delete`。
7. **会话删除放在分支清理之后**：如果分支清理失败，会话仍保留，任务仍可见，用户可以重试；如果只是会话日志文件删除失败，分支已清理，写入墓碑并记录 `sessionDeletePending`，后台重试。
8. **本地分支/工作树清理成功后才写墓碑**：如果本地清理失败，任务仍可见，用户可以重试；会话文件删除失败不阻止墓碑写入。
9. **锁内重新检查共享关系**：两个任务共享同一分支时，避免并发删除把对方仍在使用的分支删掉。

### 7.4 分支与工作树保护规则

| 场景 | 本地分支 | 远端分支 | 工作树 | 结果 |
| --- | --- | --- | --- | --- |
| 分支是默认分支（main/master） | 保留 | 保留 | 若为任务工作树且非主工作区，可移除 | 任务隐藏，分支保留 |
| 分支被其他未删除任务共享 | 保留 | 保留 | 若工作树也被共享，保留；否则移除 | 任务隐藏，分支保留 |
| 分支在当前主工作区检出 | 若工作区干净，切回默认分支后删除；否则阻断 | 删除 | 不移除主工作区 | 视情况成功或阻断 |
| 分支在其他非任务工作树检出 | 阻断 | 不删除 | 不移除 | 阻断，提示先处理该工作树 |
| 工作树有未提交修改 | 需要 force | 需要 force | `--force` 移除 | 未授权 force 时阻断 |
| 分支有未合并提交 | 需要 force（`-D`） | 需要 force | 正常移除 | 未授权 force 时阻断 |
| 工作树路径不存在 | 正常删除 | 正常删除 | `git worktree prune` | 继续 |
| 分支本地不存在 | 跳过 | 若远端存在则删除 | 正常移除 | 继续 |
| 远端分支不存在 | 正常删除 | 视为成功 | 正常移除 | 继续 |
| 远端删除失败（网络/认证） | 正常删除 | 记录待重试 | 正常移除 | 任务隐藏，后台重试 |

补充规则：

- **默认分支识别**：优先使用 `git symbolic-ref refs/remotes/origin/HEAD`，失败时回退到 `git ls-remote --symref origin HEAD`、`main`、`master`，再回退到工作区当前分支。默认分支永远不删除。预览模式（`skipRemoteCheck`）跳过 `ls-remote` 回退，只用本地信息。
- **共享判断**：默认在同一工作区的所有任务中查找 `branch` 相同且 `deletedAt` 为空的其他任务。若多个工作区注册指向同一 Git 仓库根（例如嵌套目录），应按仓库根聚合检查，避免删除另一个工作区仍在使用的分支。
- **工作树共享判断**：检查其他未删除任务的 `worktreePath` 是否与当前任务的工作树相同；同时检查 `git worktree list --porcelain` 中该路径是否被其他分支/任务使用。
- **主工作区保护**：`worktreePath === workspace.path` 时不能 `git worktree remove`；如果当前分支就是任务分支，只有在工作区干净时才能 `git checkout <default>` 后删除分支。
- **孤儿工作树**：如果分支在某个工作树中检出，但该工作树不属于任何未删除任务，可视为孤儿工作树，先 `git worktree remove`（必要时 `--force`）再继续；否则按“在其他工作树检出”阻断。
- **分支名校验**：删除前用 `git check-ref-format --branch <branch>` 校验，避免状态中的异常名称传给 Git。

### 7.5 远端分支删除

远端删除复用现有的 GitHub token 机制：

```text
remote = remoteUrl(workspace.path)
if remote is missing: return { deleted: true, skipped: true }
if branch is default or shared: return { deleted: false, skipped: true }
if branch.existsRemote is false: return { deleted: true, skipped: true }

token = resolveGithubToken()
info = parseRemoteInfo(remote)
args = ['push', 'origin', '--delete', branch]
if token != '' and info.kind == 'github':
    args = ['-c', 'http.extraheader=' + gitAuthHeader(token), ...args]
result = git(workspace.path, args)
if result.ok: return { deleted: true }
if error indicates remote ref does not exist: return { deleted: true }
return { deleted: false, pending: { branch, error } }
```

注意：

- 非 GitHub 远端没有插件 token 时，`git push --delete` 可能依赖系统凭据；失败时进入重试队列，不阻塞本地清理。
- 预览阶段不探测远端；后台任务在删除前解析一次远端存在性，远端分支不存在时直接跳过 `git push --delete`。
- 远端删除前再次检查共享关系：如果另一个任务在删除后重新使用了同名分支，取消本次远端删除。
- 远端删除失败后，后台重试必须再次确认分支未被其他任务使用、远端仍存在该分支。
- 远端默认分支永远不删除。

### 7.6 远端删除重试

在 `tick()` 中增加低优先级重试任务：

- 扫描所有 `task.cleanup.remotePending`。
- 每个工作区最多同时执行一个远端删除。
- 重试间隔采用退避：首次 1 分钟，之后 5 分钟、15 分钟、1 小时，最大 6 小时。
- 成功或确认远端分支不存在后清除 `remotePending`，写入 `remoteBranchDeletedAt`。
- 失败时更新 `attempts` 和 `lastError`，不阻塞其他任务。
- 工作区路径缺失时保留 pending，并在 大肥鱼仓库摘要中显示“待清理分支”。
- 如果分支被其他未删除任务重新使用，清除 pending，避免误删。
- 工作区注册被删除后，重试使用 `state.workspaces[id].path` 和任务记录，不依赖 `ctx.workspaceRegistry.get()`。

### 7.7 状态更新与幂等

- 删除成功后写入 `deletedAt`，并保留 `cleanup` 审计信息。
- 重复删除同一任务返回 `{ ok: true, alreadyDeleted: true }`，不报错。
- 本地分支已不存在、远端分支已不存在、会话文件已不存在都视为成功。
- 并发删除同一任务由锁串行化；第二个请求看到 `deletedAt` 后直接返回。
- 删除过程中进程重启：状态只在本地清理完成后写入；如果本地分支已删但状态未写，重试时看到分支不存在，仍可完成墓碑写入。会话文件删除失败时写 `sessionDeletePending`，不阻止墓碑。

## 8. 按工作区批量清理

### 8.1 范围

- 只清理指定工作区内 `archivedAt` 非空的已归档任务。
- 只支持大肥鱼工作区（`managed === true`）。
- 不做跨工作区的全局清理。
- 逐任务执行；单个失败不回滚已成功的任务。
- 默认 force=false；批量确认框可以勾选 force，或在工作区删除流程中强制 force=true。

### 8.2 API

`GET /api/workspace-calendar/cleanup`

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `workspaceId` | string | 必填 |
| `scope` | `archived` | 当前只支持已归档任务 |
| `dryRun` | `1` | 可选，返回批量预览 |
| `force` | `1` | 可选，批量强制清理 |

响应：

```json
{
  "ok": true,
  "workspaceId": "...",
  "dryRun": false,
  "summary": {
    "total": 12,
    "deleted": 10,
    "skipped": 1,
    "failed": 1,
    "branchesDeleted": 9,
    "sessionsDeleted": 10,
    "remotePending": 1,
    "sessionDeletePending": 0
  },
  "tasks": [
    {
      "sessionId": "...",
      "branch": "...",
      "status": "deleted",
      "sessionDeleted": true,
      "remotePending": false,
      "error": null
    }
  ]
}
```

### 8.3 UI

- 已归档工作区菜单/归档标签页提供“清理已归档任务”。
- 确认框显示任务数量、分支数量、会话数量、未合并/脏工作树数量。
- 执行时显示进度；失败项列出原因。
- 清理完成后刷新状态；如果仍有失败项，保留工作区并提示重试。

## 9. 大肥鱼工作区删除流程

### 9.1 触发条件

- 仅当 `record.managed === true` 时进入新的删除弹窗。
- 原生工作区继续使用原有的简单删除确认框，不出现二选一。
- 删除动作不能静默执行；必须让用户明确选择两种路径之一。

### 9.2 弹窗设计

标题：删除大肥鱼工作区

说明：这是一个大肥鱼工作区。请选择删除方式：

**选项 A：还原为原始工作区后删除**

- 调用 `demoteWorkspace(workspaceId, { deleteRepo: false })`。
- 停止日历追踪，移除云端标记和生成文档中的云端段落，移除 `origin`。
- 保留本地 Git 仓库、任务分支和工作树。
- **云端仓库保留**，可稍后从 大肥鱼仓库找回。
- 然后调用原生 `ctx.workspaces.delete(workspaceId)` 删除工作区注册。
- 如果 demote 失败，不删除工作区，提示错误。

**选项 B：归档并删除全部任务后删除**

- 调用 `archiveWorkspace(workspaceId)` 归档全部任务；如果已有运行中的任务，先停止。
- 调用 `cleanupWorkspace(workspaceId, { scope: 'archived', force: true })` 删除全部已归档任务：
  - 删除会话（detach + 持久化日志）。
  - 删除工作树。
  - 删除本地分支。
  - 删除远端分支；失败进入重试队列。
- 只有 cleanup 没有 hard failure（`failed === 0`）才调用原生 `ctx.workspaces.delete(workspaceId)`。
- 远端分支删除或会话文件删除的 pending 不阻塞删除；工作区删除后后台继续重试。
- 如果 archive 或 cleanup 有 hard failure，不删除工作区，提示失败原因并允许重试。
- **云端仓库保留**；工作区注册删除后，云端记录仍可从 大肥鱼仓库找回。
- 该路径默认 `force=true`，确认框明确提示“会丢弃工作树中的未提交修改，并删除未合并分支”。

**取消**：不做任何修改。

### 9.3 客户端编排（推荐，不新增 Host 删除端点）

删除动作由客户端编排，最后调用原生 `ctx.workspaces.delete`，这样原生工作区存储会同步更新，也不会绕过 DSH 的工作区删除逻辑：

**选项 A：还原为原始工作区后删除**

```text
if host.managed !== true: 使用原有删除确认框（不进入本流程）
await demoteWorkspace(workspaceId, { deleteRepo: false })
await ctx.workspaces.delete(workspaceId)
```

**选项 B：归档并删除全部任务后删除**

```text
if host.managed !== true: 使用原有删除确认框（不进入本流程）
archive = await archiveWorkspace(workspaceId)
if archive.failures.length > 0: 中止，不删除
cleanup = await cleanupWorkspace(workspaceId, { scope: 'archived', force: true })
if cleanup.summary.failed > 0: 中止，不删除
await ctx.workspaces.delete(workspaceId)
```

说明：

- 不新增 `workspace-delete` Host 端点；复用现有 `demote`、`archive`、`cleanup` 和原生 `ctx.workspaces.delete`。
- 客户端在调用 `ctx.workspaces.delete` 前必须确认 `host.managed === true`；原生工作区继续使用原有删除确认框。
- `demoteWorkspace` 必须传 `deleteRepo: false`，不能复用现有“降级”菜单的 `deleteRepo: true`。
- 如果 `demote`、`archive` 或 `cleanup` 失败，不调用 `ctx.workspaces.delete`，工作区保留。
- `cleanup.summary.failed` 只统计 hard failure（分支/工作树/会话 detach）；远端和会话文件 pending 不阻塞删除，后台继续重试。
- 工作区删除后，后台重试使用 state 记录中的 path 和任务记录，不依赖已删除的 workspace registry。
- 云端仓库始终保留；`ctx.workspaces.delete` 只删除工作区注册。

### 9.4 边界情况

| 情况 | 处理 |
| --- | --- |
| 原生工作区 | 不进入新流程，使用原删除确认框 |
| 大肥鱼工作区但无任务 | 选项 A/B 都可执行；B 的 cleanup 返回 0 |
| 大肥鱼工作区未归档 | 选项 B 先归档全部任务；选项 A 直接 demote |
| 有运行中任务 | 选项 B 先停止；选项 A 不停止，但 demote 后任务仍在 |
| cleanup 有 hard failure | 不删除工作区，提示失败项，允许重试 |
| cleanup 仅有远端/会话文件 pending | 允许删除工作区，后台继续重试 |
| demote 失败 | 不删除工作区，提示错误 |
| 云端仓库不存在 | demote/delete 仍可执行；云端记录保留（或已是 localOnly） |
| 工作区路径缺失 | 选项 A 可 demote + 删除注册；选项 B 的本地清理可能失败，需提示 |
| 用户取消 | 不修改任何状态 |

## 10. API 设计

### 10.1 `GET /api/workspace-calendar/task-delete`

参数：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `sessionId` | string | 必填，任务会话 ID |
| `dryRun` | `1` | 可选，只返回预览，不修改状态 |
| `force` | `1` | 可选，允许丢弃未提交修改和删除未合并分支 |

成功响应（执行）：

```json
{
  "ok": true,
  "sessionId": "session-...",
  "branch": "task-...",
  "deletedAt": "2026-12-09T...",
  "worktreeRemoved": true,
  "localBranchDeleted": true,
  "remoteBranchDeleted": true,
  "remotePending": false,
  "sessionDeleted": true,
  "sessionFileDeleted": true,
  "sessionDeletePending": false,
  "warnings": []
}
```

错误响应沿用现有 `{ ok: false, error: { code, message } }`。建议错误码：

| code | HTTP | 说明 |
| --- | --- | --- |
| `workspace-calendar/workspace-not-managed` | 400 | 原生工作区不执行任务删除 |
| `workspace-calendar/unknown-task` | 404 | 找不到任务 |
| `workspace-calendar/task-not-archived` | 400 | 任务未归档 |
| `workspace-calendar/task-running` | 400 | 任务仍在运行且无法停止 |
| `workspace-calendar/workspace-path-missing` | 400 | 工作区路径不存在 |
| `workspace-calendar/branch-checked-out` | 400 | 分支在其他工作树检出 |
| `workspace-calendar/worktree-dirty` | 400 | 工作树有未提交修改，需要 force |
| `workspace-calendar/branch-unmerged` | 400 | 分支有未合并提交，需要 force |
| `workspace-calendar/git-failed` | 500 | Git 命令失败 |
| `workspace-calendar/session-delete-failed` | 500 | 会话删除失败 |
| `workspace-calendar/cleanup-locked` | 409 | 同一工作区正在执行清理 |

### 10.2 `GET /api/workspace-calendar/session-delete`

可选独立端点，参数 `sessionId`。行为与 `deleteSessionRecord()` 相同，只删除会话，不处理分支。用于调试、后续复用或单独清理会话。

### 10.3 `GET /api/workspace-calendar/cleanup`

见第 8.2 节。

### 10.4 工作区删除

不新增 Host 端点；由客户端按第 9.3 节编排，最后调用原生 `ctx.workspaces.delete`。

### 10.5 路由风格

- 沿用现有 GET 查询参数风格，删除操作幂等，重复请求安全。
- `dryRun` 不写状态、不执行 Git 修改命令；只做只读探测。
- 删除动作不需要新的鉴权；沿用 DSH 插件现有的本地 HTTP 路由权限。
- 所有响应设置 `cache-control: no-store`。

## 11. 客户端与 UI 设计

### 11.1 入口

| 层级 | 入口 | 阶段 |
| --- | --- | --- |
| 单任务 | 已归档任务行悬停操作中的“删除任务”按钮 | P0 |
| 单任务 | 日历抽屉中已归档任务的“删除任务”按钮 | P0 |
| 工作区批量 | 已归档工作区菜单/归档标签页的“清理已归档任务” | P1 |
| 工作区删除 | 大肥鱼工作区删除弹窗二选一 | P0 |
| 原生工作区 | 保持现有删除确认框 | 不变 |

### 11.2 单任务删除确认框

确认框应包含：

- 任务标题、所属工作区。
- 将被删除的会话（标题/ID）。
- 将被删除的分支名称。
- 将被移除的工作树路径。
- 风险提示：
  - “此操作不可撤销。”
  - 未合并提交数量（例如“该分支有 3 个提交未合并到 main”）。
  - 工作树有未提交修改时提示。
  - 分支被其他任务共享时提示“分支将保留，仅删除当前任务”。
  - 分支是默认分支时提示“默认分支不会被删除”。
  - 会话删除能力不可用时提示“会话文件可能保留，但任务会从列表隐藏”。
- 强制选项（仅在 `requiresForce` 时显示）：
  - “丢弃工作树中的未提交修改，并删除未合并的分支。”
- 按钮：取消 / 删除任务（danger）。

交互流程：

```text
点击删除
  -> 请求 task-delete?dryRun=1
  -> 展示 loading
  -> 展示预览信息/阻断原因
  -> 用户确认（必要时勾选 force）
  -> 请求 task-delete
  -> 成功：toast + refresh
  -> 部分失败：toast 说明远端/会话待清理
```

如果 `canDelete === false`，确认按钮禁用，展示 `blockers` 的可读说明。

### 11.3 大肥鱼工作区删除弹窗

- 只在 `host?.managed === true` 时使用。
- 两个主要按钮：
  - “还原为原始工作区并删除”（secondary/danger）。
  - “归档并删除全部任务后删除”（danger）。
- 每个按钮下方显示一行说明，明确云端仓库保留、本地仓库保留、任务分支是否清理。
- 显示任务数量、分支数量、会话数量。
- 选项 B 的说明中明确“会强制丢弃未提交修改并删除未合并分支”。
- 执行时显示进度/loading；失败时保持工作区并展示错误。
- 原生工作区不显示该弹窗。

### 11.4 批量清理确认框

- 显示工作区名称、已归档任务数量、将被删除的会话/分支数量。
- 列出任务标题和分支名（可滚动）。
- 汇总风险：未合并分支数量、脏工作树数量、共享分支数量。
- 强制选项：批量丢弃未提交修改/删除未合并分支。
- 执行时显示进度（已完成/总数），失败项在结果中列出。
- 单个任务失败不回滚其他任务。

### 11.5 归档提示文案

在归档确认框中增加说明：

> 归档不会删除分支和会话。你可以在“已归档”列表中进一步删除任务并清理对应分支和会话。

### 11.6 i18n

需要新增中英文键，至少包括：

```text
task.delete
task.deleteBranch
modal.deleteTask
modal.deleteTaskDesc
modal.deleteTaskSession
modal.deleteTaskBranch
modal.deleteTaskWorktree
modal.deleteTaskWarning
modal.deleteTaskUnmerged
modal.deleteTaskDirty
modal.deleteTaskShared
modal.deleteTaskDefault
modal.deleteTaskForce
modal.deleteTaskBlocked
modal.deleteTaskLoading
modal.deleteTaskConfirm
toast.taskDeleted
toast.taskDeleteFailed
toast.taskDeletePartial
toast.remoteCleanupPending
toast.sessionDeletePending
browser.cleanupArchived
modal.cleanupArchived
modal.cleanupArchivedDesc
modal.cleanupArchivedSummary
modal.cleanupArchivedForce
toast.cleanupDone
toast.cleanupPartial
modal.deleteCloudWorkspace
modal.deleteCloudWorkspaceDesc
modal.deleteCloudWorkspaceRevert
modal.deleteCloudWorkspaceRevertDesc
modal.deleteCloudWorkspaceCleanup
modal.deleteCloudWorkspaceCleanupDesc
modal.deleteCloudWorkspaceCleanupForce
modal.deleteCloudWorkspaceRepoRetained
toast.workspaceDeleted
toast.workspaceDeleteFailed
gitmap.summary.pendingCleanup
```

### 11.7 状态展示

- 已删除任务从任务列表、归档列表、日历抽屉中消失。
- 会话删除成功后，DSH 客户端会话列表也会移除该会话。
- 远端删除或会话文件删除待重试时，可在 大肥鱼仓库摘要显示“待清理 N”，tooltip 说明原因。
- 可选：在工作区菜单中显示“有 N 个任务待清理”，点击触发重试或查看详情。

## 12. 边界情况

| 情况 | 处理 |
| --- | --- |
| 原生工作区 | 不执行任务删除/会话删除/批量清理；删除保持原行为 |
| 任务未归档 | 拒绝删除，提示先归档 |
| 任务已删除 | 幂等返回成功 |
| 任务正在运行 | 先 `archiveSession(stopActivity)`；失败则拒绝 |
| 工作区路径缺失 | 拒绝本地清理；可提示删除工作区注册或恢复路径 |
| 分支不存在 | 视为已删除，继续写墓碑 |
| 远端不存在 | 视为远端已删除 |
| 远端删除失败 | 本地清理继续，记录 pending，后台重试 |
| 分支被其他任务共享 | 保留分支和共享工作树，只写当前任务墓碑 |
| 分支是默认分支 | 保留分支，只写墓碑 |
| 分支在主工作区检出 | 工作区干净时切回默认分支再删；否则阻断 |
| 分支在其他工作树检出 | 阻断，提示先移除/切换该工作树 |
| 工作树有未提交修改 | 需要 force；未授权则阻断 |
| 分支有未合并提交 | 需要 force；未授权则阻断 |
| 工作树被锁定 | `worktree unlock` 后重试；失败则报错 |
| 会话不在 SessionStore | 跳过 detach，直接删日志并通知客户端 |
| 会话日志不存在 | 视为已删除 |
| `sessionPersistence.locate` 不存在 | 降级为墓碑隐藏；会话文件可能保留 |
| 会话日志被占用（Windows） | 写 `sessionDeletePending`，墓碑隐藏，后台重试 |
| 会话属于原生工作区 | 不调用会话删除 API |
| 子会话存在 | 本期保留；P2 可递归删除 |
| 工作区未归档但有已归档任务 | 允许单任务删除；批量清理只处理 `archivedAt` 非空的任务 |
| 工作区已归档 | 批量清理可处理全部任务 |
| 任务记录缺失但会话存在 | 创建最小墓碑记录，避免 tick 重建；分支从工作树或会话推断，无法推断则只写墓碑 |
| 会话已被 DSH 删除 | 墓碑保留；后续可清理旧墓碑 |
| 分支名含 Unicode/斜杠 | 使用 `execFile` 参数传递，不做 shell 拼接；删除前校验 ref 格式 |
| 多个任务并发删除同一共享分支 | 工作区锁串行化；锁内重新检查共享关系 |
| 删除后新任务复用同名分支 | 远端重试前重新检查共享关系，避免误删新分支 |
| 非 GitHub 远端且无 token | 尝试系统凭据；失败进入 pending，提示配置凭据或用插件同步 |
| 代理配置 | 复用 `git()` 的 proxy 参数 |
| 大肥鱼工作区删除时 cleanup 失败 | 不删除工作区，提示失败项，允许重试 |
| 大肥鱼工作区删除时 demote 失败 | 不删除工作区，提示错误 |
| 云端仓库不存在 | 删除流程仍可执行；云端记录保留或已是 localOnly |
| 用户取消删除 | 不修改任何状态 |

## 13. 安全与数据保留

### 13.1 防止误删

- 只有大肥鱼工作区的已归档任务可删除。
- 默认分支、共享分支永远不删除。
- 脏工作树、未合并分支默认阻断，必须显式 force。
- 删除前展示会话、分支名和工作树路径。
- 批量删除展示数量和分支列表。
- 大肥鱼工作区删除必须二选一，不能静默删除。

### 13.2 数据丢失说明

- 删除会话后，对话记录从 DSH 会话列表消失；如果日志文件删除失败，墓碑会隐藏任务，但会话文件可能仍保留。
- 删除本地分支会丢失该分支独有的提交（除非已合并或已推送到其他引用）。
- 删除远端分支后，GitHub 上的分支引用消失；提交对象可能仍可通过 reflog/API 恢复一段时间，但不应依赖。
- 工作树中的未提交修改在 force 删除时丢失。
- 删除大肥鱼工作区不会删除云端仓库；云端记录保留。

### 13.3 备份策略

- 本期不做删除前备份标签。
- 如未来需要，可增加 `archive/<sessionId>` 标签或配置项，但不属于本期范围。

## 14. 分阶段实施

### P0：单任务删除 + 会话删除 + 大肥鱼工作区删除流程

- Host：`inspectCleanup()`、`deleteTask()`、`deleteSessionRecord()`、`task-delete` 路由、`session-delete` 路由、状态墓碑、`statePayload()` 过滤；工作区删除复用 `demote`、`archive`、`cleanup`，不新增 Host 删除端点。
- Client：已归档任务行/日历抽屉删除按钮、确认框、dry-run 预览、force 选项、toast。
- 大肥鱼工作区删除弹窗二选一，原生工作区保持原样。
- 保护规则：默认分支、共享分支、主工作区、脏工作树、未合并分支。
- 远端删除：best-effort，失败记录 pending（后台重试可在 P1 完整实现）。
- 会话删除：detach + 日志删除 + 客户端移除；失败记录 pending。
- 测试：本地分支/工作树删除、会话删除、保护规则、幂等、tick 不复活、原生工作区不受影响。

### P1：按工作区批量清理与重试

- `cleanup` 路由与工作区批量清理 UI。
- 远端删除重试队列、会话文件删除重试队列、退避、大肥鱼仓库待清理提示。
- 批量结果汇总与失败项展示。
- 归档提示文案。

### P2：增强

- 子会话（subagent）递归删除。
- 墓碑清理策略（例如会话已不在工作区且超过 90 天）。
- 可选备份标签（本期不做）。
- 全局清理（跨工作区）可选。

## 15. 验收标准

1. 已归档的大肥鱼任务删除后，会话从 DSH 会话列表消失，本地分支不存在，工作树目录被移除。
2. 远端存在同名分支时，远端分支被删除；远端删除失败时任务仍隐藏，并在后台重试。
3. 未归档任务无法删除。
4. 原生工作区不会触发任务删除、会话删除、批量清理或新的工作区删除弹窗。
5. 默认分支、共享分支不会被删除；共享工作树不会被移除。
6. 脏工作树/未合并分支在未 force 时阻断；force 后成功。
7. 删除后任务不再出现在任务列表、归档列表、日历抽屉。
8. 轮询/重启后已删除任务不会重新出现。
9. 重复删除、并发删除安全且幂等。
10. 删除一个任务不影响同工作区其他任务的分支、工作树和会话。
11. 批量清理单个失败不回滚已成功任务，结果可读。
12. 大肥鱼工作区删除弹窗提供两种路径；选项 A 保留云端仓库；选项 B 只有在全部任务本地清理成功（hard failure 为 0）后才删除工作区；远端/会话文件 pending 不阻塞删除。
13. 删除大肥鱼工作区不会删除云端仓库；云端记录可从 大肥鱼仓库找回。
14. 删除操作日志包含任务、分支、会话、本地/远端结果，不包含 token。
15. 中英文界面文案完整。

## 16. 测试场景

- 临时 Git 仓库中创建任务分支和工作树，归档后删除，断言本地分支、工作树、远端分支、会话日志均被清理。
- 未归档任务调用删除，断言返回 `task-not-archived`，状态不变。
- 原生工作区调用任务删除，断言返回 `workspace-not-managed`，原生工作区行为不变。
- 两个任务共享同一分支/工作树，删除其中一个，断言分支和工作树保留，另一个任务仍可打开。
- 任务分支为 `main`/默认分支，删除任务，断言分支保留，任务隐藏。
- 工作树有未提交修改，未 force 时阻断；force 后删除成功。
- 分支有未合并提交，未 force 时阻断；force 后 `-D` 成功。
- 分支在主工作区检出且工作区干净，删除后主工作区切回默认分支；工作区脏时阻断。
- 远端删除失败（模拟网络/认证错误），断言本地清理完成、`remotePending` 写入、后台重试成功后清除。
- 会话日志删除失败（模拟 EBUSY），断言任务隐藏、`sessionDeletePending` 写入、后台重试成功后清除。
- 会话不在 SessionStore（冷会话），断言日志删除和 `api-session/removed` 发出。
- 重复删除、并发删除同一任务，断言幂等且无 Git 错误。
- 删除后执行 `tick()` 和重启插件，断言任务不会被重建。
- 批量清理包含成功、失败、跳过三类任务，断言成功项不回滚，失败项可读。
- 大肥鱼工作区删除选项 A：断言 demote 使用 `deleteRepo: false`，云端仓库保留，工作区注册删除。
- 大肥鱼工作区删除选项 B：断言 archive + cleanup 无 hard failure 后才调用原生删除；cleanup 有 hard failure 时不删除；仅有远端/会话文件 pending 时允许删除。
- 原生工作区删除：断言不出现二选一弹窗，行为与之前一致。
- 分支名包含 Unicode、斜杠、空格替换后的字符，断言删除命令参数安全。

## 17. 代码改动清单（设计层面，不在本次实施）

### Host

- `workspace-calendar/index.js`
  - 新增 `detectDefaultBranch()`、`listWorktrees()`、`branchExists()`、`branchIsMerged()`、`worktreeIsDirty()`、`inspectCleanup()`、`deleteTask()`、`deleteSessionRecord()`、`cleanupWorkspace()`、`retryPendingRemoteCleanup()`、`retryPendingSessionDelete()`。
  - 修改 `ensureStateLoaded()`、`ensureTaskRecord()`、`tick()`、`statePayload()`、`archiveWorkspace()`、`unarchiveWorkspace()`、`autoNameTaskBranches()`、`ensureTaskWorktree()`、`assignBranch()`、`openTarget()`、`handleApi()`、路由注册。
  - 增加清理锁、远端重试状态、会话删除重试状态。
  - 会话删除使用 `ctx.get('sessions')` 和 `ctx.sessionPersistence`，并做能力检测。

### Client

- `workspace-calendar/client.js`
  - 注入 `deleteTask`、`cleanupWorkspace`、`deleteCloudWorkspace`、`taskDeleteInfo`。
  - 在 `renderTask()` 的已归档分支增加删除按钮。
  - 在 `TaskCard` 的已归档分支增加删除按钮。
  - 新增删除确认 Modal、批量清理 Modal、大肥鱼工作区删除二选一 Modal。
  - 新增 dry-run 预览加载、force 选项、错误/阻断展示。
  - 归档确认框增加“归档不删除分支/会话”的提示。
  - 原生工作区删除保持现有逻辑。

### Locale / Docs

- `workspace-calendar/locale/zh.json`
- `workspace-calendar/locale/en.json`
- `workspace-calendar/docs/DETAIL.md`（实现后补充“任务删除、会话删除与分支清理”说明）
- 本设计文档。

## 18. 结论

推荐按“归档 → 删除 → 会话/分支/工作树清理”的模型实现：

- 归档保留恢复能力，不自动删除分支、工作树或会话。
- 删除只对已归档的大肥鱼任务开放，删除会话、工作树、本地分支和远端分支。
- 会话删除由插件自己实现：停止活动、从 SessionStore detach、删除持久化日志、通知客户端移除；失败时用墓碑隐藏并后台重试。
- 默认分支、共享分支、主工作区检出分支受保护。
- 脏工作树、未合并分支需要显式 force。
- 远端删除和会话文件删除失败不阻塞本地清理，进入后台重试。
- 批量清理按工作区进行。
- 大肥鱼工作区删除必须二选一：还原为原始工作区后删除（云端记录保留），或归档并删除全部任务后删除（云端记录保留）。
- 原生工作区的行为保持不变。

该方案能同时解决分支、工作树和会话记录无限累积的问题，并把误删风险控制在可解释、可确认的范围内。
