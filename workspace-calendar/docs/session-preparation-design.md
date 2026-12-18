# 新会话创建卡顿：`agent/created` 监听器改造设计

> 状态：P0/P1/P2 均已实施（2026-12-10 至 2026-12-11）。
> 范围：`dsh-dafeiyu-workspace` 插件 Host 半区（`index.js`）与 Client 半区（`client.js`）。
> 结论先行：
> 1. **保留** `ctx.on('agent/created', …)` 的注册位置，不要挪走；但监听器必须**同步返回**，不得 `await` 仓库初始化、工作树创建或网络请求。
> 2. 把仓库初始化、worktree 创建、`workingDirectory.set` 改为插件自己的**后台准备任务**（入队、单飞、串行化、tick 兜底）。
> 3. 为保住“任务会话必须在自己的 worktree 里运行”这一核心语义，增加**首轮门控**：在 `system-prompt/assemble` 中等待该会话的准备任务（有超时、失败放行），确保第一条用户消息组装提示词时 cwd 已切换。
> 4. 顺带修复一个并发放大问题：`promoteWorkspace()` 与 `ensureTaskWorktree()` 都会调用 `ensureWorkspaceRepository()`，当前没有单飞，`prepare` 流程与客户端 `promote` 可能并发执行 GitHub 建仓、`git init`、push，进一步拖长卡顿。

> **2026-12-18 安全加固：** 首轮门控改为 fail-closed。准备失败、超时或无法验证 `workingDirectory` 时，`system-prompt/assemble` 抛错并**不调用 `next()`**，不再允许模型在规范目录中执行；下方 4.5 的“超时/失败放行”只保留了初版设计的历史背景。另新增运行 worktree 归属校验（只接受本任务的派生路径或已记录路径，且必须由当前 OS 用户拥有、位于 `workRoot` 内），以及完成任务/归档的预检 token、任务/工作区锁和 `requestId` 幂等。

---

## 1. 根因

### 1.1 触发点

`workspace-calendar/index.js` 当前在 `start()` 中注册：

```js
ctx.effect(() => ctx.on('agent/created', async payload => {
  try { await onAgentCreated(payload) } catch (error) { /* log */ }
}), 'workspace-calendar: agent/created')
```

`onAgentCreated()`（`index.js:3569`）在监听器里同步等待了整条任务准备链路：

```text
sessionHeader()                      // 读取会话头
ensureStateLoaded()                  // 读状态文件
promoteWorkspace()                   // pending 云工作区意图时：ensureWorkspaceRepository()
withState(ensureTaskRecord)          // 全量 JSON 序列化 + 写 state.json
ensureTaskWorktree()                 // 必要时 ensureWorkspaceRepository()；git worktree add；写 README/AGENTS
workingDirectory.set(agent, worktree) // 校验目录、追加会话事件、注入用户通知
```

其中可能阻塞数秒到无限期的操作：

| 操作 | 位置 | 最坏耗时 |
| --- | --- | --- |
| GitHub REST `fetch` | `githubRequest()`（`index.js:564`） | **无超时，可无限挂起** |
| `git clone` / `git init` / `git push` | `ensureWorkspaceRepository()`（`index.js:1050`） | 单条命令 120s，多条叠加 |
| `git worktree add` | `ensureWorktree()`（`index.js:1723`） | 本地通常 <1s，大仓库/网络盘可达数秒 |
| 全量状态写盘 | `withState()`（`index.js:417`） | 任务多时 JSON 序列化 + 写盘 |
| `workingDirectory.set` | `index.js:3594` | 本地 fs 校验，通常很快 |

### 1.2 为什么监听器慢会卡住“添加新会话”

DSH 的创建流程对 `agent/created` 是**串行、等待**的分发，且 `session.create` 会等待 agent 创建完成：

- `dsh-agent` 的 `announce()` 执行 `await this.ctx.serial(entry.carrier, 'agent/created', …)`（`dsh-agent/lib/index.js:703-719`）。
- 官方文档明确：创建监听器共享初始化生命周期，**所需的异步工具与提示词安装完成后，监听器才可返回**；不得等待 `agent.whenIdle()` 或自身 dispose（`dsh-agent/README.zh.md:207`）。
- `dsh-agent-loop` 的创建顺序是：完成 `session/created` → setup/commit → 进入 AgentRegistry → **等待串行 `agent/created` 监听器** → 才释放已排队输入（`dsh-agent-loop/README.zh.md:110`）。
- `dsh-api-session-controller` 的 `session.create` 直接 `await this.agents.createSession(...)`（`dsh-api-session-controller/lib/index.js:666-684`），因此监听器不返回，HTTP 创建请求就不返回，UI 表现为“卡住”。

### 1.3 两个附带问题

1. **并发重复建仓**：`prepare` 写入 pending 意图后，客户端在创建 workspace 后会显式调用 `promote`；同时新会话的 `agent/created` 也会走 `promoteWorkspace()`。两条路径都会进入 `ensureWorkspaceRepository()`，而该函数没有单飞保护，可能并发执行 GitHub 建仓、`git init`、push。
2. **resume 也走全链路**：每次打开已有会话（`agent/created` 的 `source` 为 resume）都会重新执行 `git worktree list`、文档写入和 `workingDirectory.set`，打开会话也变慢。

### 1.4 可用的同步信息

监听器里其实不需要 `await sessionHeader()`：`agent.session.header` 已包含 `cwd`、`origin`、`createdAt`，可同步读取。`workspaceForPath()` 也是同步的。因此“登记 + 入队”可以做到完全同步。

---

## 2. 目标与非目标

### 2.1 目标

1. 添加新会话时，`session.create` 在毫秒级返回，不再被 Git/GitHub 操作阻塞。
2. 任务分支、worktree、`workingDirectory` 的最终结果与现在一致；任务会话仍应尽量在 worktree 中运行第一条消息。
3. 仓库初始化与 worktree 创建具备单飞、幂等、重试和可观测性，重启后可恢复。
4. 不改变普通（非 cloud/managed）工作区的行为。
5. 失败可降级：准备失败时不阻塞会话创建，也不无限阻塞首轮；记录错误并重试。

### 2.2 非目标

- 不改变工作区创建/`promote` 的交互流程。
- 不引入新的 DSH 服务或外部依赖。
- 不在本次设计中处理任务删除/清理流程（已有独立设计）。

---

## 3. 方案对比

| 方案 | 会话创建延迟 | 首轮 cwd 正确性 | 复杂度 | 恢复能力 |
| --- | --- | --- | --- | --- |
| **A. 监听器同步返回 + 后台准备队列 + 首轮门控（推荐）** | ~0 | 门控内保证；超时/失败放行 | 中 | tick 兜底 + 重试 |
| B. 监听器限时等待（如 2s）+ 后台续作 | 最多 2s | 常见路径正确，超时后不保证 | 低 | 弱 |
| C. 取消 `agent/created` 注册，只靠 tick 轮询 | ~0 | 首轮大概率在根目录 | 低 | 4s 延迟，重启后仍会漏 |
| D. `session/created` 预热 + `agent/created` 轻量等待 | ~0 | 仍需门控 | 中高 | 中 |
| E. 保持现状 | 可达 120s 或无限 | 正确 | 低 | 无 |

**推荐 A**。理由：

- 保留 `agent/created` 是正确的生命周期钩子：它是唯一能拿到 live agent、并在首轮前执行 `workingDirectory.set` 的时机；去掉它只靠 tick 会引入 4s 延迟，且插件重载/重启后会漏掉已创建的会话。
- 单纯后台化（不做门控）会让首轮在根目录运行，破坏“任务在独立 worktree 中执行”的核心语义。
- 限时等待（B）仍会阻塞创建，且阈值难调；门控把等待转移到“首轮开始前”，UI 先返回，体验更好。
- `session/created` 是同步分发且不被 await（`dsh-session/lib/index.js:1918-1942`），可作为后续优化（提前预热），但 agent 尚不存在，无法设置 cwd，收益有限。

---

## 4. 推荐方案详细设计

### 4.1 总览

```text
agent/created（同步监听器）
  └─ 读取 agent.session.header（同步）
  └─ 过滤 subagent / 非注册工作区
  └─ prepareSession(agent) 入队，立即返回
        └─ 后台准备任务（串行、单飞、可重试）
              ├─ 消费 pending 云工作区意图（promote）
              ├─ ensureWorkspaceRepository（单飞）
              ├─ ensureWorktree（按工作区串行）
              ├─ 写 task.prepare 状态
              └─ agent 仍存活时 workingDirectory.set(agent, worktree)

system-prompt/assemble（门控，prepend）
  └─ 若该会话准备任务在飞：等待（超时 10s，失败/超时放行）
  └─ 保证首轮提示词组装时 cwd 已是 worktree

tick（4s，兜底）
  └─ 遍历 live agents，对未 ready 的任务补入队（带退避）
```

### 4.2 监听器改造

目标：监听器体内没有任何 `await`。

```js
ctx.effect(() => ctx.on('agent/created', ({ agent }) => {
  try {
    const header = agent?.session?.header
    if (header === undefined || header.origin === 'subagent') return
    if (workspaceForPath(header.cwd) === undefined) return
    void prepareSession(agent).catch(error => {
      ctx.logger.warn(`workspace-calendar: preparation failed for ${agent.id}: ${String(error)}`)
    })
  } catch (error) {
    ctx.logger.warn(`workspace-calendar: agent/created handler failed: ${String(error)}`)
  }
}), 'workspace-calendar: agent/created')
```

注意：

- 监听器返回 `undefined`，Cordis 的串行分发不会等待任何 Promise，创建流程立即继续。
- 错误在监听器内部捕获，避免 reject 导致会话创建失败（当前行为是 catch 后仅记录，保持一致）。
- `workspaceForPath` 同步，`prepareSession` 只做 Map 去重后启动后台任务。

### 4.3 后台准备任务

新增模块级（`createRuntime` 内）状态：

```js
const preparationJobs = new Map()      // sessionId -> Promise（在飞任务）
const preparationRetryAt = new Map()   // sessionId -> 下次允许重试的时间戳
const workspaceChains = new Map()      // workspaceId -> Promise（worktree 串行链）
const repoSetup = new Map()            // workspaceId -> Promise（仓库初始化单飞）
```

`prepareSession()` 的职责：

1. 若已有在飞任务，返回同一个 Promise（幂等）。
2. 若 `task.prepare.status === 'ready'` 且 worktree 目录存在，返回已完成的 Promise。
3. 若处于失败退避期，返回已完成的 Promise（门控放行，避免每次请求重试）。
4. 否则创建任务并登记到 `preparationJobs`。

```js
function prepareSession(agent) {
  const id = String(agent.id)
  const inFlight = preparationJobs.get(id)
  if (inFlight !== undefined) return inFlight
  const header = agent.session?.header
  if (header === undefined || header.origin === 'subagent') return Promise.resolve()
  const workspace = workspaceForPath(header.cwd)
  if (workspace === undefined) return Promise.resolve()
  const record = state.workspaces?.[String(workspace.id)]
  const pending = state.pending?.[pathKey(workspace.path)]
  if (record?.managed !== true && pending?.mode !== 'cloud') return Promise.resolve()
  const task = record?.tasks?.[id]
  if (task?.prepare?.status === 'ready' && task.worktreePath && existsSync(task.worktreePath)) {
    return Promise.resolve()
  }
  const retryAt = preparationRetryAt.get(id)
  if (retryAt !== undefined && Date.now() < retryAt) return Promise.resolve()
  const run = runPreparation(agent).finally(() => { preparationJobs.delete(id) })
  preparationJobs.set(id, run)
  return run
}
```

> 注意：`prepareSession()` 需要先判断 `managed` 或 pending 云意图，否则普通工作区的会话在每次 `system-prompt/assemble` 时都会入队一个立即退出的任务。pending 意图存在时仍要入队，由 `runPreparation()` 消费并完成 `promote`。

`runPreparation()` 的步骤（全部在后台执行）：

1. `await ensureStateLoaded()`。
2. 重新确认 `header.origin !== 'subagent'`，`workspaceForPath(header.cwd)` 找到工作区。
3. 消费 pending 意图：`promoteWorkspace(id, intent)`（内部走单飞 `ensureWorkspaceRepository`）；非 managed 则直接结束。
4. `withState(st => ensureTaskRecord(st, workspace, id, header))`，写入 `prepare: { status: 'running', startedAt }`。
5. 若 `task.deletedAt`：标记 `ready` 并结束。
6. 快路径：`task.worktreePath` 存在且目录存在 → 直接进入第 9 步（resume/已准备场景，不再执行 Git）。
7. 仓库未就绪（`record.gitStatus !== 'ok'`）时 `await ensureWorkspaceRepository(id)`（单飞）；仍失败则标记 `failed` 并设置退避。
8. 按工作区串行执行 `ensureTaskWorktree(id, sessionId)`（内部已写 `worktreePath`）。
9. 若 `ctx.get('agents')?.get(id)` 仍存活，`await workingDirectory.set(agent, worktree)`；捕获并记录错误。
10. 标记 `prepare.status = 'ready'`、`finishedAt`，清除 `error`/`retryAt`。

失败处理：

- `prepare.status = 'failed'`、`error`、`attempts += 1`，`retryAt = now + backoff`（1m → 5m → 15m，上限 5 次）。
- 错误同时写入 `task.error`（沿用现有 UI 字段），并 `ctx.logger.warn`。
- 任务被归档/删除时不再重试。

### 4.4 单飞与串行化

**仓库初始化单飞**：把 `ensureWorkspaceRepository()` 拆成两层，所有调用方共享同一个 Promise：

```js
function ensureWorkspaceRepository(workspaceId) {
  const key = String(workspaceId)
  const running = repoSetup.get(key)
  if (running !== undefined) return running
  const run = runEnsureWorkspaceRepository(key).finally(() => { repoSetup.delete(key) })
  repoSetup.set(key, run)
  return run
}
```

`scheduleEnsure()` 改为 `void ensureWorkspaceRepository(id).catch(...)`；`ensureTaskWorktree()`、`promoteWorkspace()` 继续 `await` 它，但不再产生并发重复执行。

**worktree 串行**：同一仓库的 `git worktree add`、文档写入和 `worktree list` 按 workspace 串行，避免 Git 锁竞争和 README/AGENTS 并发写：

```js
function withWorkspaceChain(workspaceId, operation) {
  const key = String(workspaceId)
  const run = (workspaceChains.get(key) ?? Promise.resolve()).then(operation)
  workspaceChains.set(key, run.then(() => {}, () => {}))
  return run
}
```

`ensureTaskWorktree()` 的 Git 段（第 7-9 步）包在 `withWorkspaceChain` 内。

### 4.5 首轮门控

注册一个 `system-prompt/assemble` 前置监听器，仅当该会话有在飞准备任务时等待：

```js
const PREPARE_GATE_TIMEOUT_MS = 10_000

ctx.effect(() => ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
  const agent = context.agent
  if (agent === undefined) return next()
  const header = agent.session?.header
  if (header === undefined || header.origin === 'subagent') return next()
  if (workspaceForPath(header.cwd) === undefined) return next()
  const job = prepareSession(agent)
  await Promise.race([job, new Promise(resolve => setTimeout(resolve, PREPARE_GATE_TIMEOUT_MS))])
  return next()
}, { prepend: true }), 'workspace-calendar: preparation gate')
```

关键点：

- 门控只等待“本会话在飞的准备任务”；已 ready、失败退避中、非 managed 会话都立即放行。
- 超时或失败时放行，首轮仍可运行（可能落在根目录），准备任务完成后 `workingDirectory.set` 会在会话中追加变更事件与通知，后续步骤/轮次使用 worktree。
- `workingDirectory` 服务的 `system-prompt/assemble` 钩子在 `next()` 之后读取目录状态（`dsh-working-directory/lib/index.js:52-69`），因此门控内完成的 `set` 会被同一轮提示词看到。
- 门控超时/放行时记录 `ctx.logger.warn`，便于定位慢仓库。

**备选**：若担心门控依赖 DSH 内部顺序，可把门控降级为“只在监听器里等待已就绪的快路径”，慢路径完全后台化（方案 B）。设计上保留一个配置开关 `prepareGate`（默认开），便于回退。

### 4.6 tick 兜底

在 `tick()` 末尾增加 live agent 对账：

```js
const agents = ctx.get('agents')
if (agents !== undefined) {
  for (const agent of agents.list()) {
    const header = agent.session?.header
    if (header === undefined || header.origin === 'subagent') continue
    const workspace = workspaceForPath(header.cwd)
    if (workspace === undefined) continue
    const record = state.workspaces[String(workspace.id)]
    if (record?.managed !== true) continue
    const task = record.tasks?.[String(agent.id)]
    if (task === undefined || task.deletedAt || task.archivedAt) continue
    void prepareSession(agent).catch(error => {
      ctx.logger.warn(`workspace-calendar: tick preparation failed for ${agent.id}: ${String(error)}`)
    })
  }
}
```

`prepareSession` 自带去重与退避，tick 每 4s 调用不会重复建 worktree。该对账覆盖：插件重载、`agent/created` 丢失、后台任务失败后的恢复。

### 4.7 状态与可观测性

在任务记录中新增：

```json
{
  "prepare": {
    "status": "queued|running|ready|failed",
    "startedAt": "…",
    "finishedAt": "…",
    "error": null,
    "attempts": 0,
    "retryAt": null
  }
}
```

- `ensureTaskRecord()` 初始化 `prepare: null`；`ensureStateLoaded()` 做旧状态迁移（缺字段补 `null`，`running` 改为 `queued`）。
- `statePayload()` 的任务项增加 `prepare: task?.prepare ?? null`，客户端可显示“准备中/失败”徽标。
- `debug` 接口增加准备队列快照（在飞 sessionId、工作区、重试时间），便于排查。
- 可选：把准备任务写入现有 `backgroundTasks`（`kind: 'prepare'`），在 GIT 地图“后台任务”里可见、可取消；需要补一条客户端文案。

### 4.8 超时与取消

- `githubRequest()` 增加 `AbortSignal.timeout(20_000)`（并保留调用方传入的 signal 组合），避免无限挂起。
- Git 命令保留现有 120s 超时；后台任务中可对 clone/push 使用更短超时（如 60s），失败后由重试机制处理。
- 插件 `stop()` 时置 `stopped`，准备任务在关键步骤前检查并提前退出；已在执行的 Git 命令无法中断，但结果不会阻塞任何 UI。
- 会话在准备过程中被归档/删除时，任务在下一步检查 `task.deletedAt`/`archivedAt` 后退出。

---

## 5. 代码改动清单

### 5.1 Host（`workspace-calendar/index.js`）

1. 新增常量：`GITHUB_TIMEOUT_MS`、`PREPARE_GATE_TIMEOUT_MS`、`PREPARE_RETRY_*`。
2. 新增运行时状态：`preparationJobs`、`preparationRetryAt`、`workspaceChains`、`repoSetup`。
3. 重构 `ensureWorkspaceRepository()` 为单飞包装 + `runEnsureWorkspaceRepository()`；`scheduleEnsure()` 改用新包装。
4. 新增 `prepareSession()`、`runPreparation()`、`markPreparation()`、`withWorkspaceChain()`。
5. 重写 `agent/created` 监听器（同步、入队）。
6. 新增 `system-prompt/assemble` 门控监听器。
7. `tick()` 增加 live agent 对账。
8. `ensureTaskRecord()` / `ensureStateLoaded()` 增加 `prepare` 字段与迁移。
9. `statePayload()` 任务项增加 `prepare`。
10. `githubRequest()` 增加超时。
11. `onAgentCreated()` 逻辑并入 `runPreparation()` 后删除（或保留为薄封装）。

### 5.2 Client（`workspace-calendar/client.js` + `locale/*.json`）

1. 任务卡片/抽屉显示 `prepare.status`（准备中、失败+错误信息）。
2. 可选：GIT 地图后台任务列表支持 `kind: 'prepare'` 文案与取消。
3. 新增 8 种语言的文案键。

### 5.3 文档

- 更新 `workspace-calendar/docs/DETAIL.md` 中“每个任务获得分支和工作树”的描述，补充后台准备与首轮门控。
- 本设计文档保留为决策记录。

---

## 6. 风险与回滚

| 风险 | 缓解 |
| --- | --- |
| 门控依赖 DSH `system-prompt/assemble` 顺序 | 提供 `prepareGate` 配置开关；默认开，异常时可关闭退回方案 B |
| 后台任务与插件 dispose 竞争 | `stopped` 检查；`withState` 本身串行安全；cwd 设置前检查 agent 存活 |
| 状态迁移损坏旧数据 | 迁移只补字段，不改已有值；写盘前保持现有原子替换 |
| 单飞导致一个失败阻塞其他调用方 | 失败后 Promise 结束并清除，后续调用重新执行；tick 有退避 |
| 首轮在根目录运行（门控超时） | 记录警告 + 会话内 cwd 变更通知；后续轮次自动纠正 |
| 并发多会话创建 | 按 workspace 串行 + 全局单飞；tick 去重 |

回滚路径：保留 `onAgentCreated()` 的旧实现，用配置开关 `prepareMode: 'inline' | 'background'` 切换；默认 `background`，出问题时切回 `inline`。

---

## 7. 验证计划

1. **创建延迟**：在 managed 工作区连续新建 5 个会话，记录 `session.create` 耗时，目标 <200ms；确认 UI 不再转圈。
2. **后台结果**：创建后 1-3s 内 `statePayload` 出现 `prepare.status=ready`、`branch`、`worktreePath`；`git worktree list` 正确。
3. **首轮目录**：首条消息要求模型报告 `pwd`/当前目录，确认是 worktree 而非工作区根目录。
4. **慢仓库**：断网或使用不可达 GitHub 令牌，创建会话应立即可用；准备任务失败可见、按退避重试；首轮门控 10s 后放行。
5. **并发**：同时创建多个会话，确认没有重复分支、重复 worktree、并发 `git init`/push。
6. **恢复**：准备进行中重载插件，tick 能重新入队并完成；已 ready 任务不重复执行 Git。
7. **回归**：普通工作区、subagent、归档/恢复、`assignBranch`、VS Code 打开、任务删除/清理流程不受影响。
8. **resume**：打开已有任务会话，确认快路径不执行多余 Git，cwd 正确。

---

## 8. 分期实施

- **P0（修复卡顿）**：监听器同步化 + 后台准备队列 + 仓库单飞 + `githubRequest` 超时 + 状态字段 + tick 兜底。此阶段先不做门控，首轮可能落在根目录（可接受临时降级）。
- **P1（语义恢复）**：`system-prompt/assemble` 门控 + 失败/超时放行 + 客户端“准备中/失败”提示。
- **P2（体验与可观测）**：后台任务面板接入、取消/重试入口、`session/created` 预热、按仓库串行优化。

建议先落地 P0 + P1 再发版；P2 可独立迭代。

---

## 9. 未采纳方案说明

- **只靠 tick、不注册 `agent/created`**：实现最简单，但新建会话后最多 4s 才准备，且首轮几乎必然在根目录；插件重载后对已创建会话的恢复也依赖轮询，不如事件可靠。
- **监听器限时等待（2s）**：能保住常见路径，但最坏情况仍阻塞创建 2s；阈值受仓库大小/网络影响，难以统一。
- **完全后台化、不做门控**：创建最快，但首轮可能写错目录；对“每个任务独立 worktree”的产品语义破坏较大。
- **在 `session/created` 做全部准备**：该事件是同步分发且不被 await，适合提前预热；但此时 agent 还不存在，无法设置 cwd，仍需 `agent/created` 或门控配合。

---

## 10. P0 实施记录（2026-12-10）

已按本设计落地 P0，代码位于 `workspace-calendar/index.js`：

- `agent/created` 监听器改为同步登记 + 入队，`session.create` 不再等待 Git/GitHub 操作。
- 新增后台准备队列（`prepareSession()` / `runPreparation()`）：按会话去重、按工作区串行 `ensureTaskWorktree()`、仓库初始化单飞（`ensureWorkspaceRepository()` 共享同一 Promise）。
- `githubRequest()` 增加 20s 超时；Git 命令保留 120s 超时。
- 任务状态新增 `prepare`（`queued/running/ready/failed`，含 `attempts`、`retryAt`），失败按 1m → 5m → 15m 退避重试，`tick()` 兜底恢复插件重载或事件丢失的会话。
- `statePayload()` 暴露 `prepare`，`debug` 暴露准备队列快照。
- 未包含 P1 的首轮门控与客户端“准备中”展示。因此慢仓库场景下，首轮可能短暂落在工作区根目录；准备完成后 `workingDirectory.set` 会纠正并追加变更通知。

验证：用 mock ctx + 临时 Git 仓库做了三组冒烟测试（新建会话、并发/去重/失败、pending 云意图 promote）。`agent/created` 同步返回 0–2ms，后台在约 150–500ms 内完成 worktree 与 cwd 设置；并发创建未产生重复分支/工作树；失败任务记录了明确错误与重试时间。

---

## 11. P1/P2 实施记录（2026-12-11）

### P1：首轮门控与客户端状态

- `system-prompt/assemble` 前置监听器（`prepend: true`）在首轮提示词组装前等待该会话在飞的准备任务，默认最多 10s；超时、失败或取消时放行并记录警告。门控内完成的 `workingDirectory.set` 会被同一轮提示词看到。
- 配置新增 `prepareGate`（默认开启），可在插件配置中关闭门控；关闭后行为退化为 P0。
- 客户端在侧边栏任务行、日历任务卡显示“准备中 / 准备失败 / 已取消”徽标；失败时展示错误并提供“重试准备”按钮；准备中禁用 VS Code 打开按钮。
- 新增 8 种语言的对应文案。

### P2：预热、后台面板与取消/重试

- 注册 `session/created` 同步监听器：在 agent 创建前即开始仓库与 worktree 准备，`agent/created` 加入同一任务；agent 就绪后由后台任务设置 cwd。该监听器只读取会话头，不阻塞创建。
- `backgroundTaskPayload()` 把准备任务并入 GIT 地图的“后台任务”面板：显示状态、分支、会话、错误与下次重试时间；运行中可取消，失败/取消后可重试。
- 新增 `prepare-retry` API（`sessionId`）：清除退避并重新入队；agent 不在线时由 tick 兜底。
- 取消语义：取消后 `task.prepare.status = 'cancelled'`，tick 不再自动重试；只有显式重试或新会话事件才重新开始（`prepareSession()` 会跳过 cancelled）。
- 准备任务与 `backgroundTasks` 分离，避免被 120s 的完成态清理影响；失败/取消状态随任务记录持久化，重启后仍可重试。

验证：新增第四组冒烟测试覆盖预热 + 门控（`next()` 在 cwd 设置之后才被调用）、失败任务进入后台面板、门控对退避任务快速放行、取消后 tick 不重试、显式重试后成功。P0 的三组测试保持通过。
