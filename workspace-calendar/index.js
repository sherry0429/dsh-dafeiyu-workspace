/**
 * 云·大肥鱼工作区 — Host half.
 *
 * Owns the v3 durable plugin state (workspaces, task branches, review
 * requests, calendar TODOs), Git/GitHub automation, and the HTTP endpoints the
 * Client half reads. The Client half replaces the workspace browser and adds
 * the calendar, TODO and GIT map panels.
 *
 * A workspace can opt into task branches without becoming a cloud workspace.
 * Cloud workspaces additionally receive generated docs, a cloud marker and
 * automatic review requests. `state.v3.json` is intentionally a breaking new
 * model; old state.json data is never read or migrated.
 */
import { promises as fs } from 'node:fs'
import { existsSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'

const execFileAsync = promisify(execFile)
const dshRequire = createRequire(path.join(process.env.DSH_INSTALL_DIR ?? process.cwd(), 'package.json'))
const z = dshRequire('@deepseek-ai/schemastery')
const STATE_VERSION = 3
const ROUTE_PREFIX = '/api/workspace-calendar'
const GIT_TIMEOUT_MS = 120_000
const GITHUB_TIMEOUT_MS = 20_000
const PREPARE_GATE_TIMEOUT_MS = 10_000
const PREPARE_RETRY_BASE_MS = 60_000
const PREPARE_RETRY_MAX_MS = 15 * 60_000
const BRANCH_NAMING_TIMEOUT_MS = 8_000
const BRANCH_NAMING_RETRY_MS = 60_000
const BRANCH_SUMMARY_MAX_CHARS = 20
const MAX_BUFFER = 16 * 1024 * 1024
const MARKER_FILE = '.dsh-cloud.json'
const MARKER_TOKEN = 'dsh-cloud-workspace'
const PLUGIN_NAME = 'dsh-dafeiyu-workspace'
const AGENTS_CLOUD_NOTE_PATTERN = new RegExp(`<!-- ${MARKER_TOKEN}: managed by [^>]+ -->`)
const AGENTS_CLOUD_NOTE_REMOVAL = new RegExp(`\\n?${AGENTS_CLOUD_NOTE_PATTERN.source}\\n?`, 'g')
const PUSH_NOTE_TOKEN = 'dsh-git-push-note'
const PENDING_TTL_MS = 15 * 60_000
const GIT_INFO_TTL_MS = 15_000
const REPO_CACHE_TTL_MS = 120_000
const GITMAP_CACHE_TTL_MS = 10_000
const MAX_GITHUB_PAGES = 3
const STATE_FILE = 'state.v3.json'
const TODO_TITLE_MAX = 120
const TODO_DESC_MAX = 4000
const TODO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TODO_SYNC_TTL_MS = 35_000
const TODO_AUTO_SYNC_INTERVAL_MS = 5 * 60_000
/** Fixed prefix for the always-present main-branch task of a cloud workspace. */
const MAIN_TASK_TITLE_PREFIX = 'M '

/** Plugin configuration shown in Plugin Manager. */
export const Config = z.object({
  /** Base directory for branch worktrees. Cloned repositories are placed in the workspace's registered directory. Empty uses `$DSH_HOME/workspace-calendar`. */
  workRoot: z.string().default(''),
  /** HTTP(S) proxy for git operations, e.g. `http://127.0.0.1:7897`. Empty uses direct access. */
  proxy: z.string().default(''),
  /** GitHub token used to create repositories and push. Empty falls back to GITHUB_TOKEN or GH_TOKEN. */
  githubToken: z.string().default(''),
  /** GitLab token used to push branches and create/update merge requests. Empty falls back to GITLAB_TOKEN or GLAB_TOKEN. */
  gitlabToken: z.string().default(''),
  /** GitHub account or organization that owns new repositories. Empty uses the token's user. */
  githubOwner: z.string().default(''),
  /** Whether newly created GitHub repositories are private. Existing remotes are never changed. */
  githubPrivate: z.boolean().default(true),
  /** Default workspace lifetime in days when no archive time exists. */
  defaultArchiveDays: z.natural().min(1).max(3650).default(90),
  /** Push repositories after archive or an explicit sync. */
  autoPush: z.boolean().default(true),
  /** Command used to launch VS Code. */
  vscodeCommand: z.string().default('code'),
  /** Wait for task worktree preparation before the first model turn of a session. */
  prepareGate: z.boolean().default(true),
  /** Keep the calendar TODOs local to this profile and never synchronize them with a cloud calendar repository. */
  localCalendar: z.boolean().default(true),
})

/** Required Host services. */
export const inject = ['webServer', 'workspaceRegistry', 'sessionPersistence', 'configEditor']

/** Run a child process and capture bounded output. */
async function run(command, args, options = {}) {
  try {
    const { env: extraEnv, ...rest } = options
    const { stdout, stderr } = await execFileAsync(command, args, {
      windowsHide: true,
      maxBuffer: MAX_BUFFER,
      timeout: GIT_TIMEOUT_MS,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GCM_INTERACTIVE: 'never',
        ...(extraEnv ?? {}),
      },
      ...rest,
    })
    return { ok: true, out: String(stdout ?? '').trim(), err: String(stderr ?? '').trim() }
  } catch (error) {
    return {
      ok: false,
      out: String(error?.stdout ?? '').trim(),
      err: String(error?.stderr ?? error?.message ?? error).trim(),
      code: typeof error?.code === 'number' ? error.code : undefined,
    }
  }
}

/** Active HTTP(S) proxy for git child processes, set by the plugin runtime. */
let activeProxy = ''

/** Run Git in a directory, applying the configured proxy when present. */
function git(cwd, args, options = {}) {
  // Git for Windows still limits paths unless core.longpaths is enabled. Large
  // repositories (and their worktrees) contain paths beyond MAX_PATH, so apply
  // this per command instead of relying on the user's global Git config.
  const longPaths = process.platform === 'win32' ? ['-c', 'core.longpaths=true'] : []
  const prefix = activeProxy === ''
    ? []
    : ['-c', `http.proxy=${activeProxy}`, '-c', `https.proxy=${activeProxy}`]
  return run('git', [...longPaths, ...prefix, ...args], { cwd, ...options })
}

/** Resolve the repository root containing a workspace directory. */
async function repositoryRoot(directory) {
  const result = await git(directory, ['rev-parse', '--show-toplevel'])
  return result.ok && result.out !== '' ? result.out : directory
}

/** Throw a readable error when a Git command fails. */
function gitOrThrow(result, context) {
  if (!result.ok) throw new Error(`${context}: ${result.err || result.out || 'git failed'}`)
  return result.out
}

/** Compare two paths on the current platform. */
function samePath(left, right) {
  const canonical = value => {
    const resolved = path.resolve(value)
    try { return realpathSync.native(resolved) } catch { return resolved }
  }
  const a = canonical(left)
  const b = canonical(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

/** Normalize a directory path for maps and pending intents. */
function pathKey(directory) {
  const resolved = path.resolve(String(directory ?? ''))
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/** Slug suitable for repository and directory names. */
function slugify(input) {
  const value = String(input ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return value || 'workspace'
}

/** Branch name generated for a task before its summary is known. */
function generatedBranch(sessionId) {
  const raw = String(sessionId)
    .replace(/^session-/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 12)
    .toLowerCase()
  return `task-${raw || randomUUID().slice(0, 8)}`
}

/** New tasks wait for an explicit initialization before a worktree is created. */
function idlePreparation() {
  return {
    status: 'idle',
    startedAt: null,
    finishedAt: null,
    error: null,
    attempts: 0,
    retryAt: null,
  }
}

/** ASCII slug for an AI-generated branch summary, at most 20 characters. */
function branchSummarySlug(input) {
  let value = String(input ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (value.length > BRANCH_SUMMARY_MAX_CHARS) {
    const cut = value.slice(0, BRANCH_SUMMARY_MAX_CHARS)
    const boundary = cut.lastIndexOf('-')
    value = boundary > 0 ? cut.slice(0, boundary) : cut
    value = value.replace(/-+$/g, '')
  }
  return value
}

/** First eligible human text message from a session log. */
function firstUserMessageText(session) {
  if (session === undefined || session === null || typeof session.snapshotEvents !== 'function') return ''
  let events
  try { events = session.snapshotEvents() } catch { return '' }
  for (const event of events) {
    if (event?.type !== 'user/message') continue
    if (event.data?.source?.kind !== 'user') continue
    const content = Array.isArray(event.data.content) ? event.data.content : []
    const text = content
      .filter(block => block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
      .map(block => block.text)
      .join('\n')
      .trim()
    if (text !== '') return text
  }
  return ''
}

/** Validate a partial plugin configuration update. */
function normalizeConfigPatch(input) {
  const patch = {}
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('configuration update must be an object')
  }
  if (typeof input.workRoot === 'string') patch.workRoot = input.workRoot.trim()
  if (typeof input.proxy === 'string') patch.proxy = input.proxy.trim()
  // githubToken is handled separately through the credential store.
  if (typeof input.githubOwner === 'string') patch.githubOwner = input.githubOwner.trim()
  if (typeof input.githubPrivate === 'boolean') patch.githubPrivate = input.githubPrivate
  if (typeof input.autoPush === 'boolean') patch.autoPush = input.autoPush
  if (typeof input.prepareGate === 'boolean') patch.prepareGate = input.prepareGate
  if (typeof input.localCalendar === 'boolean') patch.localCalendar = input.localCalendar
  if (typeof input.vscodeCommand === 'string') patch.vscodeCommand = input.vscodeCommand.trim() || 'code'
  if (input.defaultArchiveDays !== undefined) {
    const days = Number(input.defaultArchiveDays)
    if (!Number.isFinite(days)) throw new Error('defaultArchiveDays must be a number')
    const rounded = Math.round(days)
    if (rounded < 1 || rounded > 3650) throw new Error('defaultArchiveDays must be between 1 and 3650')
    patch.defaultArchiveDays = rounded
  }
  return patch
}

/** ISO date string plus days. */
function addDays(iso, days) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return new Date(Date.now() + days * 86_400_000).toISOString()
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString()
}

/** Whether a directory is empty. */
async function isDirectoryEmpty(directory) {
  try {
    const entries = await fs.readdir(directory, { withFileTypes: true })
    return entries.length === 0
  } catch {
    return false
  }
}

/** Sum regular-file sizes below a directory without following symbolic links. */
async function directoryUsage(directory) {
  let bytes = 0
  let files = 0
  const stack = [directory]
  while (stack.length > 0) {
    const current = stack.pop()
    let entries
    try {
      entries = await fs.readdir(current, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const child = path.join(current, entry.name)
      try {
        if (entry.isDirectory()) {
          stack.push(child)
        } else if (entry.isFile()) {
          const info = await fs.lstat(child)
          bytes += Number(info.size) || 0
          files += 1
        }
      } catch {
        // A file can disappear or be unreadable while the usage is counted.
      }
    }
  }
  return { bytes, files }
}

/** Parse a Git remote URL into its host, provider kind, and repository name. */
function parseRemoteInfo(input) {
  const raw = String(input ?? '').trim()
  if (raw === '') return undefined
  let host = ''
  let protocol = 'https'
  let hostPort = ''
  let pathPart = ''
  try {
    if (/^(https?|ssh|git):\/\//i.test(raw)) {
      const url = new URL(raw)
      protocol = url.protocol.replace(/:$/, '')
      host = url.hostname
      hostPort = url.protocol === 'http:' || url.protocol === 'https:' ? url.host : url.hostname
      pathPart = url.pathname
    } else {
      const match = /^(?:[^@/\s]+@)?([^:/\s]+)[:/](.+)$/.exec(raw)
      if (match === null) return undefined
      host = match[1]
      hostPort = host
      pathPart = match[2]
    }
  } catch {
    return undefined
  }
  pathPart = pathPart.replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.git$/i, '')
  if (pathPart === '') return undefined
  const segments = pathPart.split('/').filter(Boolean)
  const repo = segments.at(-1) ?? ''
  const kind = /(^|\.)github\.com$/i.test(host) ? 'github' : (/gitlab/i.test(host) ? 'gitlab' : 'other')
  const owner = kind === 'github' ? (segments[0] ?? '') : segments.slice(0, -1).join('/')
  const fullName = kind === 'github' ? `${owner}/${repo}` : pathPart
  const webUrl = kind === 'github'
    ? `https://github.com/${fullName}`
    : `${protocol === 'http' ? 'http' : 'https'}://${hostPort || host}/${fullName}`
  return { host, hostPort: hostPort || host, protocol, kind, owner, repo, fullName, webUrl }
}

/** Marker payload written into every cloud workspace repository. */
function markerPayload(workspace, record) {
  return {
    plugin: PLUGIN_NAME,
    kind: MARKER_TOKEN,
    version: 2,
    workspaceId: String(workspace.id),
    workspaceKey: record.workspaceKey ?? String(workspace.id),
    workspaceTitle: workspace.title,
    origin: record.markerOrigin === 'created' ? 'created' : 'adopted',
    createdAt: workspace.createdAt,
    settings: {
      autoReviewEnabled: record.autoReviewEnabled === true,
    },
  }
}

/** Guidance appended to every generated AGENTS.md about pushes and credentials. */
const AGENTS_PUSH_NOTE = [
  '## Git push and credentials',
  '',
  "- The plugin's GitHub token lives in the DSH credential store, not in the system Git credential manager.",
  '- Prefer the plugin sync action (Big Fish Repository or workspace menu → 同步) or let the plugin push; it applies the token as a transient HTTP header.',
  '- A raw `git push`, `git fetch`, or `git ls-remote` in a shell uses the system Git credential helper and may pop a GitHub login dialog or fail with "could not read Username". That does not mean the plugin token is missing.',
  '- If a manual push is required, configure Git credentials or use the plugin sync action instead.',
  '',
  `<!-- ${PUSH_NOTE_TOKEN} -->`,
  '',
].join('\n')

/** Parse `git worktree list --porcelain`. */
function parseWorktrees(output) {
  const entries = []
  let current
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) {
      current = { path: line.slice('worktree '.length) }
    } else if (current !== undefined && line.startsWith('branch ')) {
      current.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '')
      entries.push(current)
      current = undefined
    } else if (current !== undefined && line.startsWith('detached')) {
      entries.push({ ...current, branch: undefined })
      current = undefined
    }
  }
  if (current !== undefined) entries.push(current)
  return entries
}

/** JSON response helper. */
function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** Error JSON helper. */
function errorJson(error, status = 500) {
  const code = error?.code ?? (error instanceof Error ? 'workspace-calendar/error' : 'workspace-calendar/unknown')
  return json({ ok: false, error: { code, message: error instanceof Error ? error.message : String(error) } }, status)
}

/** Build a cleanup error with a stable code and HTTP status. */
function cleanupError(code, message, status = 500) {
  const error = new Error(message)
  error.code = `workspace-calendar/${code}`
  error.status = status
  return error
}

/** Create the Host runtime. */
function createRuntime(ctx, config) {
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const workRoot = path.resolve(config.workRoot && config.workRoot.trim() !== ''
    ? config.workRoot
    : path.join(dshHome, 'workspace-calendar'))
  const proxy = (config.proxy || '').trim()
  activeProxy = proxy
  // v3 is intentionally a new file: old state.json is not read, imported or
  // rewritten. This is the breaking boundary described in the design docs.
  const stateFile = path.join(dshHome, 'workspace-calendar', STATE_FILE)
  const githubOwner = (config.githubOwner || '').trim()
  const defaultArchiveDays = Number.isFinite(config.defaultArchiveDays) ? config.defaultArchiveDays : 90
  const autoPush = config.autoPush !== false
  const vscodeCommand = (config.vscodeCommand || 'code').trim() || 'code'

  let state
  let stateLoading
  let saveChain = Promise.resolve()
  let tickRunning = false
  let stopped = false
  let clientError = null
  let githubTokenLogin = ''
  let configMigration = null
  const ensureAttempts = new Map()
  const preparationJobs = new Map()
  const mainTaskJobs = new Map()
  const preparationMeta = new Map()
  const preparationRetryAt = new Map()
  const branchNamingRetryAt = new Map()
  const workspaceChains = new Map()
  const taskChains = new Map()
  const repoSetup = new Map()
  const vscodeCache = { at: 0, value: null }
  const gitInfoCache = new Map()
  const repoCache = new Map()
  const searchCache = new Map()
  const repoSummaryCache = { at: 0, pluginRepos: 0, orphanRepos: 0, linkedRepos: 0 }
  let repoSummaryInFlight = false
  const gitmapCache = { at: 0, data: null }
  const workRootSizeCache = { at: 0, path: '', value: { bytes: 0, files: 0 } }
  const cleanupLocks = new Map()
  const cleanupRetryAt = new Map()
  const defaultBranchCache = new Map()
  const repoRootCache = new Map()
  const remoteBranchCache = new Map()
  const backgroundTasks = new Map()
  const cleanupRunning = new Set()
  const cancelledCleanup = new Set()
  const suppressedAutoPrepare = new Set()
  let cleanupRetryRunning = false

  async function ensureStateLoaded() {
    if (state !== undefined) return state
    if (stateLoading !== undefined) return stateLoading
    stateLoading = (async () => {
      const freshState = () => ({
        version: STATE_VERSION,
        workspaces: {},
        pending: {},
        todos: {},
        requestResults: {},
        sessionCleanupQueue: [],
        todoSync: { repo: null, lastSyncAt: null, error: null, conflicts: [] },
      })
      await fs.mkdir(path.dirname(stateFile), { recursive: true })
      try {
        const parsed = JSON.parse(await fs.readFile(stateFile, 'utf8'))
        if (parsed !== null && typeof parsed === 'object' && parsed.version === STATE_VERSION && parsed.workspaces !== null && typeof parsed.workspaces === 'object') {
          state = parsed
        } else {
          state = freshState()
        }
      } catch (error) {
        if (error?.code !== 'ENOENT') {
          ctx.logger.warn(`workspace-calendar: state file unreadable, starting fresh: ${String(error)}`)
        }
        state = freshState()
      }
      if (!state.workspaces) state.workspaces = {}
      if (!state.pending || typeof state.pending !== 'object') state.pending = {}
      if (!state.todos || typeof state.todos !== 'object') state.todos = {}
      if (!state.requestResults || typeof state.requestResults !== 'object' || Array.isArray(state.requestResults)) state.requestResults = {}
      if (!Array.isArray(state.sessionCleanupQueue)) state.sessionCleanupQueue = []
      if (!state.todoSync || typeof state.todoSync !== 'object') {
        state.todoSync = { repo: null, lastSyncAt: null, error: null, conflicts: [] }
      }
      if (!Array.isArray(state.todoSync.conflicts)) state.todoSync.conflicts = []
      let recordsChanged = false
      for (const record of Object.values(state.workspaces)) {
        if (typeof record.workspaceKey !== 'string' || record.workspaceKey === '') {
          record.workspaceKey = randomUUID()
          recordsChanged = true
        }
        if (typeof record.taskBranches !== 'boolean') {
          record.taskBranches = record.managed === true
          recordsChanged = true
        }
        if (record.visibility !== 'visible' && record.visibility !== 'hidden') {
          record.visibility = 'visible'
          recordsChanged = true
        }
        if (record.lifecycle !== 'archiving' && record.lifecycle !== 'archived') record.lifecycle = 'active'
        if (typeof record.autoReviewEnabled !== 'boolean') {
          record.autoReviewEnabled = false
          recordsChanged = true
        }
        if (record.markerReady === undefined) {
          record.markerReady = false
          recordsChanged = true
        }
        if (record.originChecked === undefined) {
          record.originChecked = false
          recordsChanged = true
        }
        if (record.pushNoteReady === undefined) {
          record.pushNoteReady = false
          recordsChanged = true
        }
        for (const task of Object.values(record.tasks ?? {})) {
          if (typeof task.taskId !== 'string' || task.taskId === '') {
            task.taskId = randomUUID()
            recordsChanged = true
          }
          if (typeof task.currentSessionId !== 'string' || task.currentSessionId === '') {
            task.currentSessionId = task.sessionId
            recordsChanged = true
          }
          if (!['active', 'completed', 'archiving', 'archived'].includes(task.phase)) {
            task.phase = 'active'
            recordsChanged = true
          }
          if (task.baseBranch === undefined) {
            task.baseBranch = null
            recordsChanged = true
          }
          if (task.completedAt === undefined) {
            task.completedAt = null
            recordsChanged = true
          }
          if (task.review === undefined) {
            task.review = null
            recordsChanged = true
          }
          if (task.merge === undefined) {
            task.merge = { state: 'unmerged' }
            recordsChanged = true
          }
          if (task.deletedAt === undefined) {
            task.deletedAt = null
            recordsChanged = true
          }
          if (task.cleanup === undefined) {
            task.cleanup = null
            recordsChanged = true
          }
          if (task.prepare === undefined) {
            task.prepare = null
            recordsChanged = true
          } else if (task.prepare !== null && task.prepare.status === 'running') {
            // In-flight jobs do not survive a plugin restart; let the next tick retry.
            task.prepare.status = 'queued'
            recordsChanged = true
          }
        }
      }
      for (const todo of Object.values(state.todos)) {
        if (todo === null || typeof todo !== 'object') continue
        if (!['open', 'converted', 'archived'].includes(todo.state)) {
          todo.state = 'open'
          recordsChanged = true
        }
        if (todo.state === 'archived') {
          if (typeof todo.archivedAt !== 'string' || todo.archivedAt === '') {
            todo.archivedAt = typeof todo.updatedAt === 'string' && todo.updatedAt !== '' ? todo.updatedAt : new Date().toISOString()
            recordsChanged = true
          }
        } else if (todo.archivedAt !== null && todo.archivedAt !== undefined) {
          todo.archivedAt = null
          recordsChanged = true
        }
        if (todo.archivedAt === undefined) {
          todo.archivedAt = null
          recordsChanged = true
        }
        if (todo.workspaceLink === undefined) {
          todo.workspaceLink = null
          recordsChanged = true
        } else if (todo.workspaceLink !== null && (typeof todo.workspaceLink !== 'object' || Array.isArray(todo.workspaceLink))) {
          todo.workspaceLink = null
          recordsChanged = true
        }
      }
      if (recordsChanged) await saveState()
      return state
    })()
    return stateLoading
  }

  async function saveState() {
    await fs.mkdir(path.dirname(stateFile), { recursive: true })
    const temporary = `${stateFile}.tmp-${randomUUID()}`
    await fs.writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
    await fs.rename(temporary, stateFile)
  }

  /** Serialize state mutation and persist only when the value changed. */
  function withState(mutate) {
    const run = saveChain.then(async () => {
      await ensureStateLoaded()
      const before = JSON.stringify(state)
      const result = await mutate(state)
      const after = JSON.stringify(state)
      if (after !== before) await saveState()
      return result
    })
    saveChain = run.then(() => {}, () => {})
    return run
  }

  /** Serialize Git worktree work per workspace without blocking the caller. */
  function withWorkspaceChain(workspaceId, operation) {
    const key = String(workspaceId)
    const run = (workspaceChains.get(key) ?? Promise.resolve()).then(operation)
    workspaceChains.set(key, run.then(() => {}, () => {}))
    return run
  }

  /** Serialize user-visible mutations of one task (complete, archive, edit, clear). */
  function withTaskChain(taskId, operation) {
    const key = String(taskId)
    const previous = taskChains.get(key) ?? Promise.resolve()
    const run = previous.then(operation, operation)
    const tail = run.then(() => {}, () => {})
    taskChains.set(key, tail)
    void tail.finally(() => {
      if (taskChains.get(key) === tail) taskChains.delete(key)
    })
    return run
  }

  const pendingRequestResults = new Map()
  const REQUEST_RESULT_TTL_MS = 24 * 60 * 60 * 1000
  const REQUEST_RESULT_MAX = 200

  /**
   * Contract for every side-effecting action: a requestId makes an exact retry
   * return the first success instead of creating or deleting a second object.
   * The result journal is persisted in plugin state and bounded.
   */
  async function withRequestId(action, input, operation, options = {}) {
    const raw = input !== null && typeof input === 'object' ? input.requestId : undefined
    const requestId = typeof raw === 'string' ? raw.trim() : ''
    if (requestId === '') {
      if (options.required === true) throw cleanupError('invalid_request', `${action} requires requestId`, 400)
      return operation()
    }
    if (requestId.length > 200) throw cleanupError('invalid_request', 'requestId is too long', 400)
    const key = `${action}:${requestId}`
    const inFlight = pendingRequestResults.get(key)
    if (inFlight !== undefined) return inFlight
    await ensureStateLoaded()
    const cached = state.requestResults?.[key]
    if (cached !== undefined) return cached.result
    const run = (async () => {
      const result = await operation()
      await withState(st => {
        if (!st.requestResults || typeof st.requestResults !== 'object' || Array.isArray(st.requestResults)) st.requestResults = {}
        const now = Date.now()
        st.requestResults[key] = { at: new Date(now).toISOString(), action, requestId, result }
        for (const [entryKey, entry] of Object.entries(st.requestResults)) {
          const at = Date.parse(entry?.at ?? '')
          if (!Number.isFinite(at) || now - at > REQUEST_RESULT_TTL_MS) delete st.requestResults[entryKey]
        }
        const remaining = Object.entries(st.requestResults)
        if (remaining.length > REQUEST_RESULT_MAX) {
          remaining.sort((left, right) => String(left[1].at).localeCompare(String(right[1].at)))
          for (const [entryKey] of remaining.slice(0, remaining.length - REQUEST_RESULT_MAX)) delete st.requestResults[entryKey]
        }
      })
      return result
    })()
    pendingRequestResults.set(key, run)
    try { return await run } finally { pendingRequestResults.delete(key) }
  }

  /** Smallest unused color index in the 0..499 workspace palette. */
  function assignWorkspaceColor(st) {
    const used = new Set(Object.values(st.workspaces)
      .map(item => item.color)
      .filter(value => Number.isInteger(value) && value >= 0 && value < 500))
    let color = 0
    while (used.has(color) && color < 499) color += 1
    return color
  }

  function ensureWorkspaceRecord(st, workspace, managed = false) {
    const id = String(workspace.id)
    let record = st.workspaces[id]
    if (record === undefined) {
      record = {
        workspaceId: id,
        workspaceKey: randomUUID(),
        title: workspace.title,
        path: workspace.path,
        createdAt: workspace.createdAt,
        archivedAt: null,
        managed,
        taskBranches: managed === true,
        visibility: 'visible',
        lifecycle: 'active',
        autoReviewEnabled: managed === true,
        repoName: slugify(workspace.title),
        remoteUrl: null,
        remoteHost: null,
        repoFullName: null,
        createdByPlugin: false,
        markerOrigin: null,
        createRemote: false,
        localOnly: false,
        linkUrl: null,
        linkFullName: null,
        gitStatus: managed ? 'pending' : 'unmanaged',
        gitError: null,
        docsReady: false,
        markerReady: false,
        originChecked: false,
        pushNoteReady: false,
        color: assignWorkspaceColor(st),
        tasks: {},
      }
      st.workspaces[id] = record
    } else {
      if (record.tasks === undefined || record.tasks === null) record.tasks = {}
      if (record.title !== workspace.title) record.title = workspace.title
      if (record.path !== workspace.path) record.path = workspace.path
      if (record.createdAt === undefined || record.createdAt === null) record.createdAt = workspace.createdAt
      if (record.repoName === undefined || record.repoName === null) record.repoName = slugify(workspace.title)
      if (!Number.isInteger(record.color) || record.color < 0 || record.color >= 500) record.color = assignWorkspaceColor(st)
      const wasManaged = record.managed === true
      if (typeof record.managed !== 'boolean') record.managed = managed
      if (managed) {
        record.managed = true
        record.taskBranches = true
        if (!wasManaged) record.autoReviewEnabled = true
      }
      if (typeof record.taskBranches !== 'boolean') record.taskBranches = record.managed === true
      if (record.visibility !== 'hidden') record.visibility = 'visible'
      if (record.lifecycle !== 'archiving' && record.lifecycle !== 'archived') record.lifecycle = 'active'
      if (typeof record.autoReviewEnabled !== 'boolean') record.autoReviewEnabled = false
      if (typeof record.workspaceKey !== 'string' || record.workspaceKey === '') record.workspaceKey = randomUUID()
    }
    return record
  }

  function ensureTaskRecord(st, workspace, sessionId, header) {
    let record = st.workspaces[String(workspace.id)]
    if (record === undefined) record = ensureWorkspaceRecord(st, workspace, false)
    const id = String(sessionId)
    let task = record.tasks[id]
    if (task === undefined) {
      task = {
        taskId: randomUUID(),
        currentSessionId: id,
        phase: 'active',
        baseBranch: null,
        completedAt: null,
        review: null,
        merge: { state: 'unmerged' },
        sessionId: id,
        branch: generatedBranch(id),
        worktreePath: null,
        createdAt: header !== undefined && header !== null
          ? new Date(header.createdAt).toISOString()
          : new Date().toISOString(),
        archivedAt: null,
        deletedAt: null,
        cleanup: null,
        prepare: idlePreparation(),
        branchNaming: 'summary',
        error: null,
        goal: '',
        autoBranch: true,
      }
      record.tasks[id] = task
    }
    if (task.branch === undefined || task.branch === null || task.branch === '') task.branch = generatedBranch(id)
    if (task.goal === undefined || task.goal === null) task.goal = ''
    if (task.autoBranch === undefined || task.autoBranch === null) task.autoBranch = true
    if (task.deletedAt === undefined) task.deletedAt = null
    if (task.cleanup === undefined) task.cleanup = null
    if (task.prepare === undefined) task.prepare = null
    if (typeof task.taskId !== 'string' || task.taskId === '') task.taskId = randomUUID()
    if (typeof task.currentSessionId !== 'string' || task.currentSessionId === '') task.currentSessionId = id
    if (!['active', 'completed', 'archiving', 'archived'].includes(task.phase)) task.phase = 'active'
    if (task.baseBranch === undefined) task.baseBranch = null
    if (task.completedAt === undefined) task.completedAt = null
    if (task.review === undefined) task.review = null
    if (task.merge === undefined) task.merge = { state: 'unmerged' }
    if (header !== undefined && header !== null && (task.createdAt === undefined || task.createdAt === null)) {
      task.createdAt = new Date(header.createdAt).toISOString()
    }
    return task
  }

  /** Find the managed workspace containing a directory. */
  function workspaceForPath(directory) {
    if (directory === undefined || directory === null || directory === '') return undefined
    let target
    try {
      target = path.resolve(directory)
    } catch {
      return undefined
    }
    const normalized = process.platform === 'win32' ? target.toLowerCase() : target
    let best
    for (const workspace of ctx.workspaceRegistry.list()) {
      const candidate = path.resolve(workspace.path)
      const candidateNormalized = process.platform === 'win32' ? candidate.toLowerCase() : candidate
      if (normalized === candidateNormalized || normalized.startsWith(`${candidateNormalized}${path.sep}`)) {
        if (best === undefined || candidate.length > best.path.length) best = workspace
      }
    }
    return best
  }

  /** Read one session header without opening the session. */
  async function sessionHeader(sessionId) {
    try {
      const snapshot = await ctx.sessionPersistence.stat(sessionId)
      return snapshot?.header
    } catch {
      return undefined
    }
  }

  /** Resolve the GitHub token from the credential store, then config/env fallbacks. */
  async function resolveGithubToken() {
    const credentials = ctx.get('credentials')
    if (credentials !== undefined) {
      try {
        const record = await credentials.readRecord('workspace-calendar/github-token')
        if (record !== undefined && record.kind === 'api-key' && typeof record.key === 'string' && record.key !== '') {
          return record.key
        }
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: credential read failed: ${String(error)}`)
      }
    }
    return (config.githubToken || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim()
  }

  /** Resolve a GitLab token from the credential store, legacy config, or environment. */
  async function resolveGitlabToken() {
    const credentials = ctx.get('credentials')
    if (credentials !== undefined) {
      try {
        const record = await credentials.readRecord('workspace-calendar/gitlab-token')
        if (record !== undefined && record.kind === 'api-key' && typeof record.key === 'string' && record.key !== '') {
          return record.key
        }
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: GitLab credential read failed: ${String(error)}`)
      }
    }
    return (config.gitlabToken || process.env.GITLAB_TOKEN || process.env.GLAB_TOKEN || '').trim()
  }

  /** Pick the token that matches a remote URL's provider. */
  async function resolveGitTokenForRemoteValue(remote) {
    const info = parseRemoteInfo(remote)
    if (info?.kind === 'gitlab') return resolveGitlabToken()
    if (info?.kind === 'github') return resolveGithubToken()
    return ''
  }

  /** Pick the provider token for the current origin of a directory. */
  async function resolveGitTokenForDirectory(directory) {
    return resolveGitTokenForRemoteValue(await remoteUrl(directory))
  }

  /** GitHub REST request. */
  async function githubRequest(pathname, init = {}) {
    const token = await resolveGithubToken()
    if (token === '') {
      const error = new Error('GitHub token is not configured; set it in the plugin configuration or GITHUB_TOKEN')
      error.code = 'github-not-configured'
      throw error
    }
    const timeout = AbortSignal.timeout(GITHUB_TIMEOUT_MS)
    const signal = init.signal === undefined
      ? timeout
      : (typeof AbortSignal.any === 'function' ? AbortSignal.any([init.signal, timeout]) : init.signal)
    const response = await fetch(`https://api.github.com${pathname}`, {
      ...init,
      signal,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'user-agent': 'dsh-workspace-calendar',
        ...(init.headers ?? {}),
      },
    })
    const text = await response.text()
    let body
    try {
      body = text === '' ? undefined : JSON.parse(text)
    } catch {
      body = text
    }
    return { status: response.status, ok: response.ok, body }
  }

  /** Resolve the GitHub owner and whether the token may create repositories there. */
  async function githubOwnerInfo() {
    const user = await githubRequest('/user')
    if (!user.ok || user.body === undefined || typeof user.body.login !== 'string') {
      throw new Error(`GitHub user lookup failed (${user.status})`)
    }
    const tokenLogin = user.body.login
    githubTokenLogin = tokenLogin
    const owner = githubOwner || tokenLogin
    if (owner.toLowerCase() === tokenLogin.toLowerCase()) {
      return { owner, tokenLogin, organization: false, canCreate: true }
    }
    const info = await githubRequest(`/users/${encodeURIComponent(owner)}`)
    if (!info.ok || info.body === undefined) {
      throw new Error(`GitHub account lookup failed for ${owner} (${info.status})`)
    }
    const organization = info.body.type === 'Organization'
    return { owner, tokenLogin, organization, canCreate: organization }
  }

  /** Git HTTPS auth header for GitHub or GitLab. */
  function gitAuthHeader(token, kind = 'github') {
    if (kind === 'gitlab') {
      return `Authorization: Basic ${Buffer.from(`oauth2:${token}`).toString('base64')}`
    }
    const user = githubOwner || githubTokenLogin
    if (user === '') return `Authorization: Bearer ${token}`
    return `Authorization: Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`
  }

  /** Git arguments carrying the provider token for clone/fetch/push. */
  function gitAuthArgs(token, kind) {
    if (token === '' || (kind !== 'github' && kind !== 'gitlab')) return []
    return ['-c', `http.extraheader=${gitAuthHeader(token, kind)}`]
  }

  /** Find or create a GitHub repository for one workspace. */
  async function ensureGithubRepository(record, options = {}) {
    const { owner, organization, canCreate } = await githubOwnerInfo()
    const baseName = slugify(options.name || record.repoName || record.title)
    const candidates = [baseName, `${baseName}-${String(record.workspaceId).slice(0, 8)}`]
    const taken = new Set(Object.values(state.workspaces)
      .filter(item => item.workspaceId !== String(record.workspaceId) && item.managed === true && typeof item.repoFullName === 'string')
      .map(item => item.repoFullName))
    for (const name of candidates) {
      const fullName = `${owner}/${name}`
      const existing = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
      if (existing.ok && existing.body !== undefined) {
        if (taken.has(fullName) && name !== candidates[candidates.length - 1]) continue
        const marker = await detectRepoMarker(owner, name).catch(() => undefined)
        return {
          owner,
          name,
          fullName,
          cloneUrl: String(existing.body.clone_url),
          htmlUrl: String(existing.body.html_url),
          created: false,
          markerOrigin: marker?.origin === 'created' ? 'created' : 'adopted',
        }
      }
      if (existing.status !== 404) {
        throw new Error(`GitHub repository lookup failed (${existing.status}): ${JSON.stringify(existing.body)}`)
      }
      if (!canCreate) {
        throw new Error(`GitHub repository ${owner}/${name} does not exist and the token cannot create it under ${owner}`)
      }
      const createPath = organization
        ? `/orgs/${encodeURIComponent(owner)}/repos`
        : '/user/repos'
      const created = await githubRequest(createPath, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          private: config.githubPrivate !== false,
          description: `云·大肥鱼工作区 ${record.title}`,
          auto_init: false,
        }),
      })
      if (created.ok && created.body !== undefined) {
        return {
          owner,
          name,
          fullName,
          cloneUrl: String(created.body.clone_url),
          htmlUrl: String(created.body.html_url),
          created: true,
          markerOrigin: 'created',
        }
      }
      if (created.status === 422) {
        const raced = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
        if (raced.ok && raced.body !== undefined) {
          return {
            owner,
            name,
            fullName,
            cloneUrl: String(raced.body.clone_url),
            htmlUrl: String(raced.body.html_url),
            created: false,
            markerOrigin: 'adopted',
          }
        }
      }
      if (name === candidates[candidates.length - 1]) {
        throw new Error(`GitHub repository creation failed (${created.status}): ${JSON.stringify(created.body)}`)
      }
    }
    throw new Error('GitHub repository creation failed')
  }

  /** Return the configured remote URL, if any. */
  async function remoteUrl(directory) {
    const remotes = await git(directory, ['remote', '-v'])
    if (!remotes.ok) return undefined
    for (const line of remotes.out.split(/\r?\n/)) {
      const match = /^(\S+)\s+(\S+)\s+\((fetch|push)\)$/.exec(line.trim())
      if (match !== null) return match[2]
    }
    return undefined
  }

  /** Add or replace origin. */
  async function setOrigin(directory, url) {
    const existing = await remoteUrl(directory)
    if (existing === undefined) {
      gitOrThrow(await git(directory, ['remote', 'add', 'origin', url]), 'git remote add origin')
    } else {
      gitOrThrow(await git(directory, ['remote', 'set-url', 'origin', url]), 'git remote set-url origin')
    }
  }

  /** Ensure a local Git identity so an initial commit can succeed. */
  async function ensureIdentity(directory) {
    const name = await git(directory, ['config', 'user.name'])
    if (!name.ok || name.out === '') {
      await git(directory, ['config', 'user.name', 'DeepSeek Harness'])
    }
    const email = await git(directory, ['config', 'user.email'])
    if (!email.ok || email.out === '') {
      await git(directory, ['config', 'user.email', 'dsh@localhost'])
    }
  }

  /** Create the local repository and an initial commit. */
  async function initializeRepository(directory) {
    let initialized = await git(directory, ['init', '-b', 'main'])
    if (!initialized.ok) {
      initialized = await git(directory, ['init'])
      if (!initialized.ok) throw new Error(`git init failed: ${initialized.err}`)
      await git(directory, ['symbolic-ref', 'HEAD', 'refs/heads/main'])
    }
    const ignoreFile = path.join(directory, '.gitignore')
    if (!existsSync(ignoreFile)) {
      await fs.writeFile(ignoreFile, [
        'node_modules/',
        '.env',
        '.DSH/',
        'dist/',
        'build/',
        '.venv/',
        '__pycache__/',
        '*.log',
        '',
      ].join('\n'), 'utf8')
    }
    await ensureIdentity(directory)
    const added = await git(directory, ['add', '-A'])
    if (added.ok) {
      const commit = await git(directory, ['commit', '-m', 'Initial commit'])
      if (!commit.ok && !/nothing to commit|no changes added/i.test(commit.err)) {
        throw new Error(`git commit failed: ${commit.err}`)
      }
    }
    const branch = await git(directory, ['branch', '--show-current'])
    return branch.ok && branch.out !== '' ? branch.out : 'main'
  }

  /** Push a branch with the token as a transient HTTP header when applicable. */
  async function pushBranch(directory, branch, token) {
    const remote = await remoteUrl(directory)
    if (remote === undefined) return { ok: false, error: 'no remote configured' }
    const info = parseRemoteInfo(remote)
    const args = ['push', '-u', 'origin', branch]
    if (token !== '' && (info?.kind === 'github' || info?.kind === 'gitlab')) {
      if (info.kind === 'github' && githubTokenLogin === '' && githubOwner === '') {
        try { await githubOwnerInfo() } catch { /* fall back to Bearer */ }
      }
      const auth = `http.extraheader=${gitAuthHeader(token, info.kind)}`
      const result = await git(directory, ['-c', auth, ...args])
      if (result.ok) return { ok: true }
      const fallback = await git(directory, ['-c', auth, 'push', '-u', 'origin', 'HEAD'])
      if (fallback.ok) return { ok: true }
      return { ok: false, error: fallback.err || result.err }
    }
    const result = await git(directory, args)
    return result.ok ? { ok: true } : { ok: false, error: result.err }
  }

  /** Clone a known remote into an empty workspace directory. */
  async function cloneRepository(directory, url, token) {
    const info = parseRemoteInfo(url)
    const auth = gitAuthArgs(token, info?.kind)
    const clone = await git(directory, [...auth, 'clone', '--origin', 'origin', url, '.'])
    if (!clone.ok) throw new Error(`git clone failed: ${clone.err}`)
  }

  /** Adopt an existing remote repository into a workspace directory. */
  async function adoptRepository(directory, url, record, token) {
    const info = parseRemoteInfo(url)
    const empty = await isDirectoryEmpty(directory)
    if (empty) {
      await cloneRepository(directory, url, token)
    } else {
      const initialized = await git(directory, ['init'])
      if (!initialized.ok) throw new Error(`git init failed: ${initialized.err}`)
      await git(directory, ['symbolic-ref', 'HEAD', 'refs/heads/main'])
      await setOrigin(directory, url)
      const fetch = await git(directory, [...gitAuthArgs(token, info?.kind), 'fetch', 'origin'])
      if (!fetch.ok) throw new Error(`git fetch failed: ${fetch.err}`)
      let branch = 'main'
      const head = await git(directory, ['remote', 'show', 'origin'])
      if (head.ok) {
        const match = /HEAD branch:\s*(\S+)/.exec(head.out)
        if (match !== null) branch = match[1]
      }
      const checkout = await git(directory, ['checkout', '-B', branch, '--track', `origin/${branch}`])
      if (!checkout.ok) {
        const forced = await git(directory, ['checkout', '-f', '-B', branch, `origin/${branch}`])
        if (!forced.ok) throw new Error(`git checkout failed: ${forced.err || checkout.err}`)
      }
    }
    record.remoteUrl = url
    record.remoteHost = info?.kind ?? null
    record.repoFullName = info?.fullName ?? record.repoFullName ?? null
    record.repoName = info?.repo ?? record.repoName ?? null
    if (!record.markerOrigin) record.markerOrigin = 'adopted'
  }

  /** Generate and commit README.md, AGENTS.md, and the cloud marker once per repository. */
  async function ensureWorkspaceDocs(directory, workspace, record, goal = '') {
    const root = await repositoryRoot(directory)
    const readmePath = path.join(root, 'README.md')
    const agentsPath = path.join(root, 'AGENTS.md')
    const markerPath = path.join(root, MARKER_FILE)
    const title = workspace.title || path.basename(directory)
    const createdAt = workspace.createdAt || new Date().toISOString()
    const remote = record.remoteUrl || 'not configured'
    const about = [
      '## About this project',
      '',
      `${title} is a 云·大肥鱼工作区 (cloud workspace) managed as a Git repository by the workspace-calendar plugin. Each task is a branch; the plugin provides Big Fish Calendar for browsing workspace lifetimes and Big Fish Repository for cloud-repository status.`,
      '',
    ].join('\n')
    const goalSection = [
      '## Branch goal',
      '',
      goal || '',
      '',
    ].join('\n')
    const cloudSection = [
      '## Cloud workspace',
      '',
      'This workspace is a 云·大肥鱼工作区 managed by the workspace-calendar plugin. The plugin tracks it in Big Fish Calendar and keeps its repository synchronized with the configured cloud remote. The `.dsh-cloud.json` marker identifies repositories created or adopted by the plugin.',
      '',
    ].join('\n')
    const agentsCloudNote = `<!-- ${MARKER_TOKEN}: managed by ${PLUGIN_NAME} -->`
    const hasReadme = existsSync(readmePath)
    const hasAgents = existsSync(agentsPath)
    let changed = false
    if (hasReadme) {
      const current = await fs.readFile(readmePath, 'utf8')
      let next = current.replace(/^- Workspace path: .*$/m, '').replace(/\n{3,}/g, '\n\n')
      if (!/^## About this project$/m.test(next)) {
        next = /^## Tasks and branches$/m.test(next)
          ? next.replace(/^## Tasks and branches$/m, `${about}\n## Tasks and branches`)
          : `${next.trimEnd()}\n\n${about}`
      }
      if (!/^## Branch goal$/m.test(next)) {
        next = /^## Tasks and branches$/m.test(next)
          ? next.replace(/^## Tasks and branches$/m, `${goalSection}\n## Tasks and branches`)
          : `${next.trimEnd()}\n\n${goalSection}`
      }
      if (record.managed === true && !/^## Cloud workspace$/m.test(next)) {
        next = `${next.trimEnd()}\n\n${cloudSection}`
      }
      if (next !== current) {
        await fs.writeFile(readmePath, next, 'utf8')
        changed = true
      }
    }
    if (!hasReadme) {
      await fs.writeFile(readmePath, [
        `# ${title}`,
        '',
        `${title} is a 云·大肥鱼工作区 (cloud workspace) managed as a Git repository by the workspace-calendar plugin.`,
        '',
        `- Created: ${createdAt}`,
        `- Remote: ${remote}`,
        '',
        about,
        goalSection,
        '## Tasks and branches',
        '',
        'This workspace is one Git repository. Each task is a separate Git branch. While a task runs, the plugin uses a hidden temporary worktree for isolation; opening a finished task in VS Code safely switches this canonical workspace to that branch, and archiving removes the branch.',
        '',
        '## Big Fish Calendar',
        '',
        'The Big Fish Calendar panel shows this workspace from its creation time to its archive time, or to the configured default lifetime when no archive time exists. Open the panel from the left navigation to browse workspaces and tasks.',
        '',
        cloudSection,
        '## Notes',
        '',
        'This file is generated once by the plugin. Edit it freely; the plugin will not overwrite an existing file.',
        '',
      ].join('\n'), 'utf8')
      changed = true
    }
    if (!hasAgents) {
      await fs.writeFile(agentsPath, [
        `# Agent instructions for ${title}`,
        '',
        'This workspace is one Git repository. Tasks are Git branches, not separate repositories.',
        '',
        '- Work on the branch assigned to the task by the workspace-calendar plugin. Do not switch branches or create a new repository unless the task requires it.',
        '- Tasks are Git branches. While a task runs, the plugin gives it a hidden temporary worktree as the working directory; the user-facing workspace remains one canonical directory. Keep changes scoped to the workspace.',
        '- Do not rewrite README.md or AGENTS.md unless the task requires it; the plugin generates them once.',
        '- Keep the repository history readable: commit coherent changes with descriptive messages.',
        "- The Big Fish Calendar panel lists tasks and their branches; use it to open a task's conversation or VS Code worktree.",
        '',
        '## Cloud workspace',
        '',
        'This workspace is a 云·大肥鱼工作区 managed by the workspace-calendar plugin. The Big Fish Repository panel lists its cloud-repository status.',
        '',
        agentsCloudNote,
        '',
        AGENTS_PUSH_NOTE,
        '',
        'This file is generated once by the plugin. Edit it freely; the plugin will not overwrite an existing file.',
        '',
      ].join('\n'), 'utf8')
      changed = true
    } else if (record.managed === true) {
      const current = await fs.readFile(agentsPath, 'utf8')
      let next = current
      if (!AGENTS_CLOUD_NOTE_PATTERN.test(next)) {
        next = `${next.trimEnd()}\n\n${agentsCloudNote}\n`
      } else if (!next.includes(agentsCloudNote)) {
        next = next.replace(AGENTS_CLOUD_NOTE_PATTERN, agentsCloudNote)
      }
      if (!next.includes(PUSH_NOTE_TOKEN)) {
        next = `${next.trimEnd()}\n\n${AGENTS_PUSH_NOTE}\n`
      }
      if (next !== current) {
        await fs.writeFile(agentsPath, next, 'utf8')
        changed = true
      }
    }
    if (record.managed === true) {
      const nextMarker = `${JSON.stringify(markerPayload(workspace, record), null, 2)}\n`
      const currentMarker = existsSync(markerPath) ? await fs.readFile(markerPath, 'utf8') : undefined
      if (currentMarker !== nextMarker) {
        await fs.writeFile(markerPath, nextMarker, 'utf8')
        changed = true
      }
    } else if (existsSync(markerPath)) {
      await fs.rm(markerPath, { force: true })
      changed = true
    }
    if (!changed) {
      if (record.managed === true) record.pushNoteReady = true
      return false
    }
    await ensureIdentity(root)
    const paths = ['README.md', 'AGENTS.md']
    if (existsSync(markerPath)) paths.push(MARKER_FILE)
    const added = await git(root, ['add', ...paths])
    if (!added.ok) throw new Error(`git add workspace docs failed: ${added.err}`)
    const commit = await git(root, ['commit', '-m', 'Update cloud workspace metadata'])
    if (!commit.ok && !/nothing to commit|no changes added/i.test(commit.err)) {
      throw new Error(`git commit workspace docs failed: ${commit.err}`)
    }
    if (record.managed === true) record.pushNoteReady = true
    return true
  }

  /** Read plugin metadata from a workspace directory when present; malformed files are ignored. */
  async function readCloudMarker(directory) {
    const defaultBranch = await detectDefaultBranch(directory).catch(() => '')
    if (defaultBranch !== '') {
      const fromDefaultBranch = await git(directory, ['show', `refs/heads/${defaultBranch}:${MARKER_FILE}`])
      if (fromDefaultBranch.ok && fromDefaultBranch.out !== '') {
        try {
          const parsed = JSON.parse(fromDefaultBranch.out)
          if (parsed !== null && typeof parsed === 'object') return parsed
        } catch { /* fall through to the working-tree copy */ }
      }
    }
    try {
      const raw = await fs.readFile(path.join(directory, MARKER_FILE), 'utf8')
      const parsed = JSON.parse(raw)
      return parsed !== null && typeof parsed === 'object' ? parsed : undefined
    } catch {
      return undefined
    }
  }

  /** Remove the cloud marker and generated cloud sections from a demoted workspace. */
  async function removeCloudDocs(directory) {
    const root = await repositoryRoot(directory)
    const markerPath = path.join(root, MARKER_FILE)
    let changed = false
    if (existsSync(markerPath)) {
      await fs.rm(markerPath, { force: true })
      changed = true
    }
    const readmePath = path.join(root, 'README.md')
    if (existsSync(readmePath)) {
      const current = await fs.readFile(readmePath, 'utf8')
      const next = current.replace(/\n## Cloud workspace\n[\s\S]*?(?=\n## |\n*$)/, '\n').replace(/\n{3,}/g, '\n\n')
      if (next !== current) {
        await fs.writeFile(readmePath, next, 'utf8')
        changed = true
      }
    }
    const agentsPath = path.join(root, 'AGENTS.md')
    if (existsSync(agentsPath)) {
      const current = await fs.readFile(agentsPath, 'utf8')
      const next = current.replace(AGENTS_CLOUD_NOTE_REMOVAL, '\n')
      if (next !== current) {
        await fs.writeFile(agentsPath, next, 'utf8')
        changed = true
      }
    }
    if (!changed) return false
    await ensureIdentity(root)
    await git(root, ['add', '-A', '--', 'README.md', 'AGENTS.md', MARKER_FILE])
    const commit = await git(root, ['commit', '-m', 'Remove cloud workspace metadata'])
    if (!commit.ok && !/nothing to commit|no changes added/i.test(commit.err)) {
      throw new Error(`git commit failed: ${commit.err}`)
    }
    return true
  }

  /** Live Git facts for one workspace directory, cached briefly. */
  async function workspaceGitInfo(directory, options = {}) {
    const key = pathKey(directory)
    if (options.fresh !== true) {
      const cached = gitInfoCache.get(key)
      if (cached !== undefined && Date.now() - cached.at < GIT_INFO_TTL_MS) return cached.value
    }
    const value = {
      exists: existsSync(directory),
      empty: false,
      hasGit: false,
      root: null,
      remoteUrl: null,
      remoteHost: null,
      repoFullName: null,
      repoName: null,
      branch: null,
    }
    if (value.exists) {
      value.empty = await isDirectoryEmpty(directory)
      const hasGit = await git(directory, ['rev-parse', '--git-dir'])
      if (hasGit.ok) {
        value.hasGit = true
        value.root = await repositoryRoot(directory)
        value.remoteUrl = (await remoteUrl(directory)) ?? null
        const info = parseRemoteInfo(value.remoteUrl)
        if (info !== undefined) {
          value.remoteHost = info.kind
          value.repoFullName = info.fullName
          value.repoName = info.repo
        }
        const branch = await git(directory, ['rev-parse', '--abbrev-ref', 'HEAD'])
        if (branch.ok && branch.out !== '') value.branch = branch.out
      }
    }
    gitInfoCache.set(key, { at: Date.now(), value })
    return value
  }

  /** Ensure one managed workspace has a Git repository, docs, marker, and remote. */
  function ensureWorkspaceRepository(workspaceId) {
    const key = String(workspaceId)
    const running = repoSetup.get(key)
    if (running !== undefined) return running
    const run = runEnsureWorkspaceRepository(key).finally(() => { repoSetup.delete(key) })
    repoSetup.set(key, run)
    return run
  }

  /** Run one repository setup; every concurrent caller awaits the same promise. */
  async function runEnsureWorkspaceRepository(workspaceId) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) return
    await ensureStateLoaded()
    const id = String(workspace.id)
    const record = state.workspaces[id]
    if (record === undefined || record.managed !== true) return
    const directory = workspace.path
    if (!existsSync(directory)) {
      await withState(st => {
        const current = st.workspaces[id]
        if (current !== undefined) {
          current.gitStatus = 'missing-path'
          current.gitError = `workspace directory is missing: ${directory}`
        }
      })
      return
    }
    try {
      const githubToken = await resolveGithubToken()
      const hasGit = await git(directory, ['rev-parse', '--git-dir'])
      if (!hasGit.ok) {
        if (record.linkUrl) {
          await adoptRepository(directory, record.linkUrl, record, await resolveGitTokenForRemoteValue(record.linkUrl))
        } else if (record.remoteUrl && await isDirectoryEmpty(directory)) {
          await cloneRepository(directory, record.remoteUrl, await resolveGitTokenForRemoteValue(record.remoteUrl))
        } else {
          await initializeRepository(directory)
        }
      }
      const existingRemote = await remoteUrl(directory)
      if (existingRemote === undefined && record.linkUrl) {
        await setOrigin(directory, record.linkUrl)
      }
      let remoteCreated = false
      let currentRemote = await remoteUrl(directory)
      if (currentRemote === undefined && record.createRemote === true && record.localOnly !== true && githubToken !== '') {
        const repository = await ensureGithubRepository(record)
        await setOrigin(directory, repository.cloneUrl)
        record.remoteUrl = repository.cloneUrl
        record.remoteHost = 'github'
        record.repoName = repository.name
        record.repoFullName = repository.fullName
        const createdByPlugin = repository.created === true || repository.markerOrigin === 'created'
        record.createdByPlugin = createdByPlugin
        record.markerOrigin = createdByPlugin ? 'created' : (record.markerOrigin ?? 'adopted')
        remoteCreated = true
        currentRemote = repository.cloneUrl
      }
      if (currentRemote !== undefined) {
        record.remoteUrl = currentRemote
        const info = parseRemoteInfo(currentRemote)
        if (info !== undefined) {
          record.remoteHost = info.kind
          record.repoFullName = info.fullName
          record.repoName = info.repo
        }
      }
      if (record.originChecked !== true) {
        const remoteInfo = parseRemoteInfo(record.remoteUrl)
        if (remoteInfo?.kind === 'github' && typeof record.repoFullName === 'string' && record.repoFullName.includes('/') && githubToken !== '' && record.markerOrigin !== 'created') {
          const [owner, name] = record.repoFullName.split('/')
          try {
            const repo = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
            const description = String(repo.body?.description ?? '')
            if (repo.ok && /DeepSeek Harness workspace|云·大肥鱼工作区/i.test(description)) {
              record.createdByPlugin = true
              record.markerOrigin = 'created'
            }
            record.originChecked = true
          } catch (error) {
            ctx.logger.warn(`workspace-calendar: repository origin check failed: ${String(error)}`)
          }
        } else if (remoteInfo?.kind !== 'github' || githubToken !== '' || record.markerOrigin === 'created') {
          record.originChecked = true
        }
      }
      const markerBefore = await readCloudMarker(directory)
      if (markerBefore?.plugin === PLUGIN_NAME) {
        if (typeof markerBefore.workspaceKey === 'string' && markerBefore.workspaceKey !== '') record.workspaceKey = markerBefore.workspaceKey
        if (typeof markerBefore.settings?.autoReviewEnabled === 'boolean') record.autoReviewEnabled = markerBefore.settings.autoReviewEnabled
      }
      const docsChanged = await ensureWorkspaceDocs(directory, workspace, record)
      if ((remoteCreated || docsChanged) && autoPush && currentRemote !== undefined) {
        const branchResult = await git(directory, ['branch', '--show-current'])
        const branch = branchResult.ok && branchResult.out !== '' ? branchResult.out : 'main'
        const pushed = await pushBranch(directory, branch, await resolveGitTokenForDirectory(directory))
        if (!pushed.ok) ctx.logger.warn(`workspace-calendar: docs push failed: ${pushed.error}`)
      }
      await withState(st => {
        const current = st.workspaces[id]
        if (current !== undefined) {
          current.gitStatus = 'ok'
          current.gitError = null
          current.docsReady = true
          current.markerReady = true
          current.originChecked = record.originChecked === true
          current.pushNoteReady = record.pushNoteReady === true
          current.managed = true
          if (record.workspaceKey !== undefined && record.workspaceKey !== null) current.workspaceKey = record.workspaceKey
          if (typeof record.autoReviewEnabled === 'boolean') current.autoReviewEnabled = record.autoReviewEnabled
          if (record.remoteUrl !== undefined && record.remoteUrl !== null) current.remoteUrl = record.remoteUrl
          if (record.remoteHost !== undefined && record.remoteHost !== null) current.remoteHost = record.remoteHost
          if (record.repoName !== undefined && record.repoName !== null) current.repoName = record.repoName
          if (record.repoFullName !== undefined && record.repoFullName !== null) current.repoFullName = record.repoFullName
          if (record.markerOrigin !== undefined && record.markerOrigin !== null) current.markerOrigin = record.markerOrigin
          if (record.createdByPlugin !== undefined) current.createdByPlugin = record.createdByPlugin
          if (record.linkUrl !== undefined) current.linkUrl = record.linkUrl
          if (record.linkFullName !== undefined) current.linkFullName = record.linkFullName
        }
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await withState(st => {
        const current = st.workspaces[id]
        if (current !== undefined) {
          current.gitStatus = 'error'
          current.gitError = message
        }
      })
      ctx.logger.warn(`workspace-calendar: repository setup failed for ${workspace.title}: ${message}`)
    }
  }

  /** Schedule one repository setup without overlapping attempts. */
  function scheduleEnsure(workspaceId) {
    const id = String(workspaceId)
    ensureAttempts.set(id, Date.now())
    void ensureWorkspaceRepository(id)
      .catch(error => { ctx.logger.warn(`workspace-calendar: ensure failed: ${String(error)}`) })
  }

  /** Ask the session's model for a short English branch summary. */
  async function summarizeBranchName(agent, text) {
    const llm = ctx.get('llm')
    if (llm === undefined || typeof llm.stream !== 'function') return ''
    const header = agent.session?.requestHeader?.()
    const config = header?.config
    const titleSnapshot = ctx.get('sessionTitle')?.get(agent.session)
    const sourceRoute = titleSnapshot?.source
    const provider = config?.provider ?? agent.options?.provider ?? sourceRoute?.provider
    const model = config?.model ?? agent.options?.model ?? sourceRoute?.model?.model
    if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') return ''
    const system = [
      'You name Git branches for an AI coding session.',
      'Summarize the user request in English for a branch name.',
      'Use at most 20 characters, lowercase words separated by hyphens.',
      'Return only the summary, without quotes, punctuation, or explanation.',
    ].join('\n')
    const messages = [{
      role: 'user',
      content: [{ type: 'text', text: String(text ?? '').slice(0, 4000) }],
    }]
    let output = ''
    let finish
    try {
      const signal = AbortSignal.timeout(BRANCH_NAMING_TIMEOUT_MS)
      for await (const chunk of llm.stream({
        provider,
        model,
        system,
        messages,
        maxTokens: 64,
        sessionId: agent.session.id,
        signal,
      })) {
        if (chunk.type === 'text-delta') output += chunk.text
        else if (chunk.type === 'finish') finish = chunk.reason
      }
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: branch summary failed for ${agent.id}: ${String(error)}`)
      return ''
    }
    if (finish !== undefined && finish.kind !== 'stop' && finish.kind !== 'max-tokens') return ''
    return output
  }

  /** Rename new task branches to task-<English summary of the first prompt>. */
  async function autoNameTaskBranches(workspaces) {
    const agents = ctx.get('agents')
    const sessionTitle = ctx.get('sessionTitle')
    if (agents === undefined || sessionTitle === undefined) return
    for (const workspace of workspaces) {
      const record = state.workspaces[String(workspace.id)]
      if (!taskEnabled(record)) continue
      for (const [sessionId, task] of Object.entries(record.tasks ?? {})) {
        if (task.deletedAt) continue
        if (task.autoBranch === false) continue
        // Only tasks created with the summary naming scheme; existing
        // branches keep their names.
        if (task.branchNaming !== 'summary') continue
        if (task.branch !== generatedBranch(sessionId)) continue
        const retryAt = branchNamingRetryAt.get(sessionId)
        if (retryAt !== undefined && Date.now() < retryAt) continue
        const agent = agents.get(sessionId)
        if (agent === undefined) continue
        let title
        try { title = sessionTitle.get(agent.session)?.title } catch { title = undefined }
        if (typeof title !== 'string' || title === '') continue
        await withState(st => {
          const current = st.workspaces[String(workspace.id)]?.tasks?.[sessionId]
          if (current !== undefined) current.goal = title
        })
        const firstText = firstUserMessageText(agent.session) || title
        const summary = await summarizeBranchName(agent, firstText)
        const slug = branchSummarySlug(summary) || branchSummarySlug(title)
        if (slug === '') {
          branchNamingRetryAt.set(sessionId, Date.now() + BRANCH_NAMING_RETRY_MS)
          continue
        }
        const target = `task-${slug}`
        if (target === task.branch) {
          await withState(st => {
            const current = st.workspaces[String(workspace.id)]?.tasks?.[sessionId]
            if (current !== undefined) current.autoBranch = false
          })
          branchNamingRetryAt.delete(sessionId)
          continue
        }
        const branches = await listBranches(workspace.path)
        if (branches.includes(target)) {
          await withState(st => {
            const current = st.workspaces[String(workspace.id)]?.tasks?.[sessionId]
            if (current !== undefined) {
              current.branch = target
              current.worktreePath = null
              current.autoBranch = false
            }
          })
          branchNamingRetryAt.delete(sessionId)
          continue
        }
        const renamed = await git(workspace.path, ['branch', '-m', task.branch, target])
        if (!renamed.ok) {
          ctx.logger.warn(`workspace-calendar: branch rename failed for ${sessionId}: ${renamed.err || renamed.out || 'git failed'}`)
          branchNamingRetryAt.set(sessionId, Date.now() + BRANCH_NAMING_RETRY_MS)
          continue
        }
        await withState(st => {
          const current = st.workspaces[String(workspace.id)]?.tasks?.[sessionId]
          if (current !== undefined) {
            current.branch = target
            current.autoBranch = false
          }
        })
        branchNamingRetryAt.delete(sessionId)
        const remote = await remoteUrl(workspace.path)
        const remoteInfo = parseRemoteInfo(remote)
        const token = await resolveGitTokenForRemoteValue(remote)
        if (token !== '' && autoPush) {
          const pushed = await pushBranch(workspace.path, target, token)
          if (!pushed.ok) ctx.logger.warn(`workspace-calendar: readable branch push failed: ${pushed.error}`)
          if (remoteInfo?.kind === 'github' || remoteInfo?.kind === 'gitlab') {
            await git(workspace.path, [...gitAuthArgs(token, remoteInfo.kind), 'push', 'origin', '--delete', task.branch])
          }
        }
      }
    }
  }

  /** Promote a workspace to a cloud workspace and start its repository setup. */
  async function promoteWorkspace(workspaceId, intent = {}) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    const id = String(workspace.id)
    await withState(st => {
      const record = ensureWorkspaceRecord(st, workspace, true)
      record.managed = true
      record.gitStatus = 'pending'
      record.gitError = null
      record.createRemote = intent.create === true
      record.localOnly = intent.localOnly === true
      if (typeof intent.repoUrl === 'string' && intent.repoUrl !== '') record.linkUrl = intent.repoUrl
      if (typeof intent.repoFullName === 'string' && intent.repoFullName !== '') record.linkFullName = intent.repoFullName
      if (typeof intent.repoName === 'string' && intent.repoName !== '') record.repoName = slugify(intent.repoName)
      if (intent.origin === 'created' || intent.origin === 'adopted') record.markerOrigin = intent.origin
      else if (!record.markerOrigin) record.markerOrigin = 'adopted'
      if (typeof intent.repoUrl === 'string' && intent.repoUrl !== '') {
        const info = parseRemoteInfo(intent.repoUrl)
        if (info !== undefined) {
          record.remoteHost = info.kind
          record.repoFullName = info.fullName
          record.repoName = info.repo
        }
      }
      delete st.pending[pathKey(workspace.path)]
    })
    await ensureWorkspaceRepository(id)
    scheduleMainTaskEnsure([workspace])
    const record = state.workspaces[id]
    return { ok: true, workspaceId: id, managed: true, gitStatus: record?.gitStatus ?? 'pending', error: record?.gitError ?? null }
  }

  /** Demote a cloud workspace back to a regular workspace. */
  async function demoteWorkspace(workspaceId, options = {}) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    await ensureStateLoaded()
    const id = String(workspace.id)
    const record = state.workspaces[id]
    if (record === undefined || record.managed !== true) {
      return { ok: true, workspaceId: id, managed: false, deleted: false, deleteError: null }
    }
    const directory = workspace.path
    const deleteRepo = options.deleteRepo !== false
    const repoFullName = record.repoFullName
    let deleted = false
    let deleteError = null
    const token = await resolveGithubToken()
    if (deleteRepo && record.createdByPlugin === true && typeof repoFullName === 'string' && repoFullName.includes('/') && token !== '') {
      const shared = Object.values(state.workspaces).some(item => item.workspaceId !== id && item.managed === true && item.repoFullName === repoFullName)
      if (!shared) {
        const [owner, name] = repoFullName.split('/')
        try {
          const response = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, { method: 'DELETE' })
          if (response.ok || response.status === 404) deleted = true
          else deleteError = `GitHub ${response.status}: ${JSON.stringify(response.body)}`
        } catch (error) {
          deleteError = String(error?.message ?? error)
        }
      }
    }
    if (existsSync(directory)) {
      const remote = await remoteUrl(directory)
      if (remote !== undefined) {
        await git(directory, ['remote', 'remove', 'origin'])
      }
      try {
        await removeCloudDocs(directory)
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: removing cloud docs failed: ${String(error)}`)
      }
    }
    await withState(st => {
      const current = st.workspaces[id]
      if (current !== undefined) {
        current.managed = false
        current.autoReviewEnabled = false
        current.gitStatus = 'unmanaged'
        current.gitError = null
        current.remoteUrl = null
        current.remoteHost = null
        current.repoFullName = null
        current.createdByPlugin = false
        current.markerOrigin = null
        current.createRemote = false
        current.localOnly = false
        current.linkUrl = null
        current.linkFullName = null
        current.docsReady = false
      }
    })
    gitInfoCache.delete(pathKey(directory))
    return { ok: true, workspaceId: id, managed: false, deleted, deleteError }
  }

  /**
   * Commit an updated .dsh-cloud.json on the default branch without switching the
   * canonical checkout. When the canonical checkout is already on the default
   * branch it must be clean; otherwise a temporary index builds the commit.
   */
  async function commitAutoReviewMarker(workspace, record) {
    const directory = workspace.path
    if (!existsSync(directory)) throw cleanupError('workspace_missing', '工作区目录不存在', 404)
    const defaultBranch = await detectDefaultBranch(directory)
    const current = await git(directory, ['branch', '--show-current'])
    const currentBranch = current.ok ? current.out : ''
    const root = await repositoryRoot(directory)
    const markerPath = path.join(root, MARKER_FILE)
    const nextText = `${JSON.stringify(markerPayload(workspace, record), null, 2)}\n`
    const existingText = existsSync(markerPath) ? await fs.readFile(markerPath, 'utf8') : null
    if (currentBranch === defaultBranch) {
      const status = await gitWorktreeStatus(directory)
      if (status.dirty || status.operation !== null) {
        throw cleanupError('metadata_dirty', '工作区主分支有未提交修改或正在 Git 操作中，无法保存自动审查设置', 409)
      }
      if (existingText === nextText) return { committed: false, branch: defaultBranch }
      await fs.writeFile(markerPath, nextText, 'utf8')
      await ensureIdentity(directory)
      const added = await git(directory, ['add', '--', MARKER_FILE])
      if (!added.ok) {
        if (existingText === null) await fs.rm(markerPath, { force: true })
        else await fs.writeFile(markerPath, existingText, 'utf8')
        throw new Error(`git add ${MARKER_FILE} failed: ${added.err || added.out || 'git failed'}`)
      }
      const committed = await git(directory, ['commit', '--only', '-m', 'Update automatic review setting', '--', MARKER_FILE])
      if (!committed.ok) {
        await git(directory, ['reset', '--', MARKER_FILE])
        if (existingText === null) await fs.rm(markerPath, { force: true })
        else await fs.writeFile(markerPath, existingText, 'utf8')
        throw new Error(`git commit ${MARKER_FILE} failed: ${committed.err || committed.out || 'git failed'}`)
      }
      return { committed: true, branch: defaultBranch }
    }

    const worktrees = await git(directory, ['worktree', 'list', '--porcelain'])
    const entries = worktrees.ok ? parseWorktrees(worktrees.out) : []
    if (entries.some(entry => entry.branch === defaultBranch)) {
      throw cleanupError('metadata_branch_occupied', `默认分支 ${defaultBranch} 正在被另一个 worktree 检出`, 409)
    }
    const head = await git(directory, ['rev-parse', `refs/heads/${defaultBranch}`])
    if (!head.ok || head.out === '') throw cleanupError('metadata_branch_missing', `找不到默认分支 ${defaultBranch}`, 409)
    const currentMarker = await git(directory, ['show', `${head.out}:${MARKER_FILE}`])
    if (currentMarker.ok && currentMarker.out === nextText.trim()) return { committed: false, branch: defaultBranch }

    const suffix = randomUUID()
    const temporaryMarker = path.join(os.tmpdir(), `dsh-workspace-marker-${suffix}.json`)
    const temporaryIndex = path.join(os.tmpdir(), `dsh-workspace-marker-${suffix}.index`)
    try {
      await fs.writeFile(temporaryMarker, nextText, 'utf8')
      const hash = await git(directory, ['hash-object', '-w', temporaryMarker])
      if (!hash.ok || hash.out === '') throw new Error(`git hash-object failed: ${hash.err || 'git failed'}`)
      const env = { env: { GIT_INDEX_FILE: temporaryIndex } }
      const readTree = await git(directory, ['read-tree', head.out], env)
      if (!readTree.ok) throw new Error(`git read-tree failed: ${readTree.err || 'git failed'}`)
      const updateIndex = await git(directory, ['update-index', '--add', '--cacheinfo', `100644,${hash.out},${MARKER_FILE}`], env)
      if (!updateIndex.ok) throw new Error(`git update-index failed: ${updateIndex.err || 'git failed'}`)
      const tree = await git(directory, ['write-tree'], env)
      if (!tree.ok || tree.out === '') throw new Error(`git write-tree failed: ${tree.err || 'git failed'}`)
      await ensureIdentity(directory)
      const commit = await git(directory, ['commit-tree', tree.out, '-p', head.out, '-m', 'Update automatic review setting'])
      if (!commit.ok || commit.out === '') throw new Error(`git commit-tree failed: ${commit.err || 'git failed'}`)
      const updated = await git(directory, ['update-ref', `refs/heads/${defaultBranch}`, commit.out, head.out])
      if (!updated.ok) throw new Error(`git update-ref failed: ${updated.err || 'git failed'}`)
      return { committed: true, branch: defaultBranch, commit: commit.out }
    } finally {
      await fs.rm(temporaryMarker, { force: true }).catch(() => {})
      await fs.rm(temporaryIndex, { force: true }).catch(() => {})
    }
  }

  /** Set the per-workspace automatic-review flag and keep the cloud marker in sync. */
  async function setWorkspaceAutoReview(workspaceId, enabled) {
    await ensureStateLoaded()
    return withWorkspaceChain(workspaceId, async () => {
      const workspace = ctx.workspaceRegistry.get(workspaceId)
      if (workspace === undefined) throw cleanupError('workspace_missing', '工作区不存在或尚未注册', 404)
      const record = state.workspaces[String(workspace.id)]
      if (!taskEnabled(record)) throw cleanupError('not_task_workspace', '该工作区未启用任务分支', 400)
      if (record.managed !== true) throw cleanupError('not_managed', '自动创建审查请求仅适用于大肥鱼工作区', 400)
      const nextEnabled = enabled === true
      if (nextEnabled) {
        const remote = await remoteUrl(workspace.path) ?? record.remoteUrl ?? undefined
        await assertReviewToken(parseRemoteInfo(remote))
      }
      const previous = record.autoReviewEnabled === true
      await withState(st => {
        const current = st.workspaces[String(workspace.id)]
        if (current !== undefined) current.autoReviewEnabled = nextEnabled
      })
      let metadata
      try {
        metadata = await commitAutoReviewMarker(workspace, record)
      } catch (error) {
        await withState(st => {
          const current = st.workspaces[String(workspace.id)]
          if (current !== undefined) current.autoReviewEnabled = previous
        })
        throw error
      }
      let push = null
      if (metadata.committed && autoPush) {
        const remote = await remoteUrl(workspace.path)
        if (remote !== undefined) {
          const token = await resolveGitTokenForRemoteValue(remote)
          push = await pushBranch(workspace.path, metadata.branch, token)
          if (!push.ok) ctx.logger.warn(`workspace-calendar: auto-review metadata push failed: ${push.error}`)
        }
      }
      return {
        ok: true,
        workspaceId: String(workspace.id),
        autoReviewEnabled: nextEnabled,
        metadata,
        push: push === null ? null : push.ok ? { ok: true } : { ok: false, error: push.error ?? 'git push failed' },
      }
    })
  }

  /** Link an existing cloud repository to a workspace and promote it. */
  async function linkWorkspace(workspaceId, repo) {
    const url = String(repo.url ?? '').trim()
    if (url === '') throw new Error('repository URL is required')
    const info = parseRemoteInfo(url)
    return promoteWorkspace(workspaceId, {
      create: false,
      repoUrl: url,
      repoFullName: repo.fullName ?? info?.fullName ?? '',
      repoName: repo.name ?? info?.repo ?? '',
      origin: repo.origin === 'created' ? 'created' : 'adopted',
    })
  }

  /** Remember the intent of an in-flight directory-flow addition. */
  async function prepareIntent(input) {
    const rawPath = String(input.path ?? '').trim()
    if (rawPath === '') throw new Error('path is required')
    let directory = path.resolve(rawPath)
    try { directory = await fs.realpath(directory) } catch { /* keep the resolved path */ }
    const intent = {
      path: directory,
      mode: input.mode === 'normal' ? 'normal' : 'cloud',
      create: input.create === true,
      localOnly: input.localOnly === true,
      repoUrl: typeof input.repoUrl === 'string' && input.repoUrl !== '' ? input.repoUrl : null,
      repoFullName: typeof input.repoFullName === 'string' && input.repoFullName !== '' ? input.repoFullName : null,
      repoName: typeof input.repoName === 'string' && input.repoName !== '' ? input.repoName : null,
      origin: input.origin === 'created' ? 'created' : 'adopted',
      at: Date.now(),
    }
    await withState(st => {
      if (!st.pending || typeof st.pending !== 'object') st.pending = {}
      st.pending[pathKey(intent.path)] = intent
    })
    return { ok: true, intent }
  }

  /** Inspect a directory before creating a cloud workspace. */
  async function inspectPath(input) {
    const directory = path.resolve(String(input.path ?? '').trim())
    const exists = existsSync(directory)
    if (!exists) return { ok: true, path: directory, exists: false, directory: false, empty: false, hasGit: false }
    let isDirectory = false
    try {
      const stat = await fs.stat(directory)
      isDirectory = stat.isDirectory()
    } catch { /* keep false */ }
    const empty = isDirectory ? await isDirectoryEmpty(directory) : false
    const info = isDirectory ? await workspaceGitInfo(directory, { fresh: true }) : { hasGit: false }
    return {
      ok: true,
      path: directory,
      exists,
      directory: isDirectory,
      empty,
      hasGit: info.hasGit === true,
      root: info.root ?? null,
      remoteUrl: info.remoteUrl ?? null,
      remoteHost: info.remoteHost ?? null,
      repoFullName: info.repoFullName ?? null,
      repoName: info.repoName ?? null,
      branch: info.branch ?? null,
    }
  }

  /** Detect whether a GitHub repository carries the plugin marker. */
  async function detectRepoMarker(owner, name) {
    const marker = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${encodeURIComponent(MARKER_FILE)}`)
    if (marker.ok && marker.body !== undefined && typeof marker.body.content === 'string' && marker.body.content !== '') {
      try {
        const text = Buffer.from(marker.body.content, 'base64').toString('utf8')
        const parsed = JSON.parse(text)
        if (parsed !== null && typeof parsed === 'object') {
          return {
            source: 'marker',
            origin: parsed.origin === 'created' ? 'created' : 'adopted',
            workspaceId: typeof parsed.workspaceId === 'string' ? parsed.workspaceId : null,
            workspaceTitle: typeof parsed.workspaceTitle === 'string' ? parsed.workspaceTitle : null,
          }
        }
      } catch { /* fall through to AGENTS.md */ }
    }
    const agents = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/AGENTS.md`)
    if (agents.ok && agents.body !== undefined && typeof agents.body.content === 'string' && agents.body.content !== '') {
      try {
        const text = Buffer.from(agents.body.content, 'base64').toString('utf8')
        if (text.includes(MARKER_TOKEN) || /generated once by the plugin/i.test(text) && /workspace calendar plugin/i.test(text)) {
          return { source: 'agents.md', origin: 'created', workspaceId: null, workspaceTitle: null }
        }
      } catch { /* not a plugin repository */ }
    }
    return undefined
  }

  /** List GitHub repositories under the configured owner and detect plugin markers. */
  async function listGithubRepos(owner, organization, refresh, knownFullNames = new Set()) {
    const cacheKey = `${owner}:${organization}`
    const cached = repoCache.get(cacheKey)
    if (refresh !== true && cached !== undefined && Date.now() - cached.at < REPO_CACHE_TTL_MS) return cached.repos
    const raw = []
    for (let page = 1; page <= MAX_GITHUB_PAGES; page += 1) {
      const pathname = organization
        ? `/orgs/${encodeURIComponent(owner)}/repos?per_page=100&page=${page}&sort=updated`
        : (owner.toLowerCase() === githubTokenLogin.toLowerCase()
          ? `/user/repos?affiliation=owner&per_page=100&page=${page}&sort=updated`
          : `/users/${encodeURIComponent(owner)}/repos?per_page=100&page=${page}&sort=updated`)
      const response = await githubRequest(pathname)
      if (!response.ok || !Array.isArray(response.body)) {
        throw new Error(`GitHub repository listing failed (${response.status})`)
      }
      raw.push(...response.body)
      if (response.body.length < 100) break
    }
    const repos = []
    for (let index = 0; index < raw.length; index += 4) {
      const slice = raw.slice(index, index + 4)
      await Promise.all(slice.map(async repo => {
        const fullName = String(repo.full_name ?? `${owner}/${repo.name}`)
        const description = typeof repo.description === 'string' ? repo.description : ''
        // The plugin writes a recognizable description when it creates a
        // repository. Check the marker only for those repositories and for
        // repositories already linked to a local workspace; a large account
        // would otherwise cost two API requests per repository.
        const candidate = knownFullNames.has(fullName)
          || /DeepSeek Harness workspace|云·大肥鱼工作区/i.test(description)
        let marker
        if (candidate && typeof repo.size === 'number' && repo.size > 0) {
          try { marker = await detectRepoMarker(owner, repo.name) } catch { marker = undefined }
        }
        repos.push({
          name: String(repo.name),
          fullName,
          owner: String(repo.owner?.login ?? owner),
          description,
          private: repo.private === true,
          htmlUrl: String(repo.html_url ?? ''),
          cloneUrl: String(repo.clone_url ?? ''),
          defaultBranch: typeof repo.default_branch === 'string' ? repo.default_branch : null,
          updatedAt: typeof repo.updated_at === 'string' ? repo.updated_at : null,
          pushedAt: typeof repo.pushed_at === 'string' ? repo.pushed_at : null,
          createdByPlugin: marker?.origin === 'created' || marker?.source === 'agents.md',
          markerOrigin: marker?.origin ?? null,
          markerSource: marker?.source ?? null,
          markerWorkspaceId: marker?.workspaceId ?? null,
          markerWorkspaceTitle: marker?.workspaceTitle ?? null,
        })
      }))
    }
    repos.sort((left, right) => String(right.pushedAt ?? right.updatedAt ?? '').localeCompare(String(left.pushedAt ?? left.updatedAt ?? '')))
    repoCache.set(cacheKey, { at: Date.now(), repos })
    return repos
  }

  /** Index local workspaces by the cloud repository they point at. */
  async function workspaceRepoIndex() {
    const map = new Map()
    for (const workspace of ctx.workspaceRegistry.list()) {
      const id = String(workspace.id)
      const record = state.workspaces[id]
      const managed = record?.managed === true
      const gitInfo = await workspaceGitInfo(workspace.path)
      const repoFullName = managed ? (record?.repoFullName ?? gitInfo.repoFullName) : gitInfo.repoFullName
      if (typeof repoFullName === 'string' && repoFullName !== '') {
        map.set(repoFullName, {
          workspaceId: id,
          title: workspace.title,
          createdByPlugin: managed ? (record?.createdByPlugin === true || record?.markerOrigin === 'created') : false,
        })
      }
    }
    return map
  }

  /** Search GitHub repositories under the configured owner and annotate local links. */
  async function searchGithubRepos(rawQuery, owner, organization) {
    const query = rawQuery.trim()
    if (query === '') return []
    const cacheKey = `${owner}:${organization}:${query.toLowerCase()}`
    const cached = searchCache.get(cacheKey)
    if (cached !== undefined && Date.now() - cached.at < 30_000) return cached.repos
    const qualifier = query.includes('/')
      ? `repo:${query}`
      : `${query} ${organization ? `org:${owner}` : `user:${owner}`}`
    const response = await githubRequest(`/search/repositories?q=${encodeURIComponent(qualifier)}&per_page=30&sort=updated&order=desc`)
    if (!response.ok || response.body === undefined || !Array.isArray(response.body.items)) {
      throw new Error(`GitHub repository search failed (${response.status})`)
    }
    const known = await workspaceRepoIndex()
    const knownFullNames = new Set(known.keys())
    const repos = []
    const raw = response.body.items
    for (let index = 0; index < raw.length; index += 4) {
      const slice = raw.slice(index, index + 4)
      await Promise.all(slice.map(async repo => {
        const fullName = String(repo.full_name ?? `${repo.owner?.login ?? owner}/${repo.name}`)
        const description = typeof repo.description === 'string' ? repo.description : ''
        const local = known.get(fullName)
        // The plugin writes a recognizable description when it creates a
        // repository, so only those results need the marker check.
        const candidate = local !== undefined || /DeepSeek Harness workspace|云·大肥鱼工作区/i.test(description)
        let marker
        if (candidate && typeof repo.size === 'number' && repo.size > 0) {
          try { marker = await detectRepoMarker(repo.owner?.login ?? owner, repo.name) } catch { marker = undefined }
        }
        repos.push({
          name: String(repo.name),
          fullName,
          owner: String(repo.owner?.login ?? owner),
          description,
          private: repo.private === true,
          htmlUrl: String(repo.html_url ?? ''),
          cloneUrl: String(repo.clone_url ?? ''),
          defaultBranch: typeof repo.default_branch === 'string' ? repo.default_branch : null,
          updatedAt: typeof repo.updated_at === 'string' ? repo.updated_at : null,
          pushedAt: typeof repo.pushed_at === 'string' ? repo.pushed_at : null,
          createdByPlugin: marker?.origin === 'created' || marker?.source === 'agents.md' || local?.createdByPlugin === true,
          markerOrigin: marker?.origin ?? (local?.createdByPlugin === true ? 'created' : null),
          markerSource: marker?.source ?? null,
          markerWorkspaceId: marker?.workspaceId ?? null,
          markerWorkspaceTitle: marker?.workspaceTitle ?? null,
          workspaceId: local?.workspaceId ?? null,
          workspaceTitle: local?.title ?? null,
          previousWorkspaceTitle: null,
          orphan: local === undefined,
        })
      }))
    }
    const previous = new Map()
    for (const record of Object.values(state.workspaces)) {
      if (ctx.workspaceRegistry.get(record.workspaceId) === undefined && typeof record.repoFullName === 'string') {
        previous.set(record.repoFullName, record.title)
      }
    }
    for (const repo of repos) {
      repo.previousWorkspaceTitle = previous.get(repo.fullName) ?? null
    }
    repos.sort((left, right) => String(right.pushedAt ?? right.updatedAt ?? '').localeCompare(String(left.pushedAt ?? left.updatedAt ?? '')))
    searchCache.set(cacheKey, { at: Date.now(), repos })
    return repos
  }

  /** Refresh GitHub repository counts in the background without blocking the GIT map. */
  async function refreshRepoSummary() {
    if (repoSummaryInFlight) return
    repoSummaryInFlight = true
    try {
      const token = await resolveGithubToken()
      if (token === '') return
      const { owner, organization } = await githubOwnerInfo()
      const known = await workspaceRepoIndex()
      const knownFullNames = new Set(known.keys())
      for (const record of Object.values(state.workspaces)) if (typeof record.repoFullName === 'string' && record.repoFullName !== '') knownFullNames.add(record.repoFullName)
      const repos = await listGithubRepos(owner, organization, true, knownFullNames)
      let pluginRepos = 0
      let orphanRepos = 0
      let linkedRepos = 0
      for (const repo of repos) {
        const linked = known.get(repo.fullName)
        if (linked !== undefined) {
          linkedRepos += 1
          if (linked.createdByPlugin === true) repo.createdByPlugin = true
        }
        if (repo.createdByPlugin) pluginRepos += 1
        if (linked === undefined && (repo.createdByPlugin || repo.markerOrigin !== null)) orphanRepos += 1
      }
      repoSummaryCache.at = Date.now()
      repoSummaryCache.pluginRepos = pluginRepos
      repoSummaryCache.orphanRepos = orphanRepos
      repoSummaryCache.linkedRepos = linkedRepos
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: repository summary refresh failed: ${String(error)}`)
    } finally {
      repoSummaryInFlight = false
    }
  }

  /** Poll workspaces and sessions, assigning branches and archive times. */
  async function tick() {
    if (stopped || tickRunning) return
    tickRunning = true
    try {
      await ensureStateLoaded()
      const workspaces = ctx.workspaceRegistry.list()
      const archived = new Set(ctx.workspaceRegistry.archivedSessionIds.map(String))
      const snapshots = await ctx.sessionPersistence.list()
      const headers = new Map(snapshots.map(snapshot => [String(snapshot.header.id), snapshot.header]))
      const now = new Date().toISOString()
      await withState(st => {
        if (!st.pending || typeof st.pending !== 'object') st.pending = {}
        for (const [key, intent] of Object.entries(st.pending)) {
          if (Date.now() - Number(intent.at ?? 0) > PENDING_TTL_MS) delete st.pending[key]
        }
        for (const workspace of workspaces) {
          const id = String(workspace.id)
          const key = pathKey(workspace.path)
          const intent = st.pending[key]
          let record = st.workspaces[id]
          if (intent !== undefined && intent.mode === 'cloud') {
            record = ensureWorkspaceRecord(st, workspace, true)
            record.managed = true
            record.gitStatus = 'pending'
            record.gitError = null
            record.createRemote = intent.create === true
            record.localOnly = intent.localOnly === true
            record.linkUrl = intent.repoUrl ?? null
            record.linkFullName = intent.repoFullName ?? null
            if (intent.repoName) record.repoName = slugify(intent.repoName)
            if (intent.origin === 'created') record.markerOrigin = 'created'
            else if (!record.markerOrigin) record.markerOrigin = 'adopted'
            if (intent.repoUrl) {
              const info = parseRemoteInfo(intent.repoUrl)
              if (info !== undefined) {
                record.remoteHost = info.kind
                record.repoFullName = info.fullName
                record.repoName = info.repo
              }
            }
            delete st.pending[key]
          } else if (intent !== undefined) {
            delete st.pending[key]
          }
          if (!taskEnabled(record)) continue
          if (record.title !== workspace.title) record.title = workspace.title
          if (record.path !== workspace.path) record.path = workspace.path
          for (const sessionId of workspace.sessionIds) {
            const sid = String(sessionId)
            const header = headers.get(sid)
            const task = ensureTaskRecord(st, workspace, sid, header)
            if (task.deletedAt) continue
            if (archived.has(sid)) {
              if (task.archivedAt === undefined || task.archivedAt === null) task.archivedAt = now
            } else if (task.archivedAt !== undefined && task.archivedAt !== null) {
              task.archivedAt = null
            }
          }
        }
      })
      scheduleMainTaskEnsure(workspaces)
      const taskWorkspaces = workspaces.filter(workspace => taskEnabled(state.workspaces[String(workspace.id)]))
      await autoNameTaskBranches(taskWorkspaces)
      await retryPendingCleanups()
      await retryArchivingTasks()
      await retrySessionCleanups()
      pruneBackgroundTasks()
      for (const workspace of workspaces) {
        const record = state.workspaces[String(workspace.id)]
        if (record === undefined || record.managed !== true) continue
        const needs = record.gitStatus === 'pending' || record.gitStatus === 'error' || record.gitStatus === 'missing-path' || record.docsReady !== true || record.markerReady !== true || record.originChecked !== true || record.pushNoteReady !== true
        if (!needs) continue
        const last = ensureAttempts.get(String(workspace.id)) ?? 0
        if (Date.now() - last >= 60_000) scheduleEnsure(workspace.id)
      }
      // Safety net: recover sessions whose agent/created event was missed
      // (plugin reload, failed background job) without blocking anything.
      const agents = ctx.get('agents')
      if (agents !== undefined) {
        for (const agent of agents.list()) {
          const header = agent.session?.header
          if (header === undefined || header === null || header.origin === 'subagent') continue
          const workspace = workspaceForPath(header.cwd)
          if (workspace === undefined) continue
          const record = state.workspaces[String(workspace.id)]
          if (!taskEnabled(record)) continue
          const task = record.tasks?.[String(agent.id)]
          if (task !== undefined && (task.deletedAt || task.archivedAt)) continue
          // Do not reset a live agent's working directory on every tick; only
          // re-prepare tasks that are not ready yet or whose worktree vanished.
          if (task?.prepare?.status === 'ready' && typeof task.worktreePath === 'string' && existsSync(task.worktreePath)) continue
          // A cancelled preparation stays cancelled until an explicit retry.
          if (task?.prepare?.status === 'cancelled') continue
          // New tasks wait for the explicit "Initialize" action before checkout.
          if (task?.prepare?.status === 'idle') continue
          void prepareSession(agent).catch(error => {
            ctx.logger.warn(`workspace-calendar: tick preparation failed for ${agent.id}: ${String(error)}`)
          })
        }
      }
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: poll failed: ${String(error)}`)
    } finally {
      tickRunning = false
    }
  }

  /** List branches of a repository. */
  async function listBranches(directory) {
    const result = await git(directory, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])
    if (!result.ok) return []
    return result.out.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  }

  /** Locate the task record for a session across workspaces. */
  function findTaskInRecord(record, sessionId) {
    const id = String(sessionId)
    const direct = record?.tasks?.[id]
    if (direct !== undefined) return direct
    for (const task of Object.values(record?.tasks ?? {})) {
      if (String(task.sessionId ?? '') === id || String(task.currentSessionId ?? '') === id) return task
    }
    return undefined
  }

  function findTask(sessionId) {
    const id = String(sessionId)
    for (const record of Object.values(state.workspaces)) {
      const task = findTaskInRecord(record, id)
      if (task !== undefined) return { record, task }
    }
    return undefined
  }

  /** Locate a task by its stable plugin id. */
  function findTaskById(taskId) {
    const id = String(taskId)
    for (const record of Object.values(state.workspaces)) {
      for (const task of Object.values(record.tasks ?? {})) {
        if (String(task.taskId ?? '') === id) return { record, task }
      }
    }
    return undefined
  }

  /** Whether a workspace can use plugin-managed task branches. */
  function taskEnabled(record) {
    return record !== undefined && record !== null && (record.managed === true || record.taskBranches === true)
  }

  /** Fixed display name for a cloud workspace's main-branch task. */
  function mainTaskTitle(workspace) {
    const title = workspace?.title === undefined || workspace?.title === null ? '' : String(workspace.title)
    return `${MAIN_TASK_TITLE_PREFIX}${title}`.trimEnd()
  }

  /** Find the existing main-branch task for a workspace, ignoring tombstones. */
  function findMainTaskRecord(record, workspace) {
    const sessionIds = new Set((workspace?.sessionIds ?? []).map(String))
    for (const [key, task] of Object.entries(record?.tasks ?? {})) {
      if (task?.mainTask !== true || task.deletedAt) continue
      const candidates = [key, task.sessionId, task.currentSessionId]
        .filter(value => value !== undefined && value !== null && String(value) !== '')
        .map(String)
      if (candidates.some(id => sessionIds.has(id))) return { key, task }
    }
    return undefined
  }

  /** Keep a main task's canonical checkout on the workspace default branch. */
  async function ensureMainTaskOnDefaultBranch(workspace, task) {
    const defaultBranch = await detectDefaultBranch(workspace.path)
    const branch = typeof task?.branch === 'string' && task.branch !== '' ? task.branch : defaultBranch
    if (branch !== defaultBranch) return false
    const switched = await switchCanonicalToTaskBranch(workspace, defaultBranch)
    if (!switched.ok) {
      throw cleanupError(switched.code ?? 'branch_switch_failed', switched.message ?? `无法切换到默认分支 ${defaultBranch}`, 409)
    }
    task.worktreePath = workspace.path
    return true
  }

  /** Rename a main task's session and remember the applied title. */
  async function applyMainTaskTitle(workspaceId, sessionId, title) {
    const controller = ctx.get('sessionController')
    if (controller === undefined || typeof controller.rename !== 'function') return false
    try {
      await controller.rename({ sessionId, title })
      await withState(st => {
        for (const record of Object.values(st.workspaces)) {
          for (const task of Object.values(record.tasks ?? {})) {
            if (task?.mainTask !== true) continue
            if (String(task.currentSessionId ?? task.sessionId ?? '') !== String(sessionId)) continue
            task.title = title
          }
        }
      })
      return true
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: could not rename main task ${sessionId}: ${String(error)}`)
      return false
    }
  }

  /**
   * Ensure a cloud workspace has its default main-branch task. The task is
   * created already prepared against the canonical workspace directory, so it
   * needs no initialization overlay and stays on the default branch.
   */
  async function ensureMainTask(workspace) {
    await ensureStateLoaded()
    if (stopped) return
    const workspaceId = String(workspace.id)
    const liveWorkspace = ctx.workspaceRegistry.get(workspaceId)
    if (liveWorkspace === undefined || !existsSync(liveWorkspace.path)) return
    const record = state.workspaces?.[workspaceId]
    if (record === undefined || record.managed !== true || record.lifecycle === 'archived' || !taskEnabled(record)) return
    const desiredTitle = mainTaskTitle(liveWorkspace)
    const existing = findMainTaskRecord(record, liveWorkspace)
    if (existing !== undefined) {
      const sessionId = String(existing.task.currentSessionId ?? existing.task.sessionId ?? existing.key)
      if (existing.task.title !== desiredTitle) await applyMainTaskTitle(workspaceId, sessionId, desiredTitle)
      return
    }
    const controller = ctx.get('sessionController')
    if (controller === undefined || typeof controller.create !== 'function') return
    const defaultBranch = await detectDefaultBranch(liveWorkspace.path)
    const sessionId = `session-${randomUUID()}`
    const now = new Date().toISOString()
    let prepared = false
    await withState(st => {
      const current = st.workspaces[workspaceId]
      if (current === undefined || current.managed !== true || current.lifecycle === 'archived' || !taskEnabled(current)) return
      if (findMainTaskRecord(current, liveWorkspace) !== undefined) return
      const task = ensureTaskRecord(st, liveWorkspace, sessionId, undefined)
      task.mainTask = true
      task.title = null
      task.branch = defaultBranch
      task.baseBranch = defaultBranch
      task.worktreePath = liveWorkspace.path
      task.prepare = {
        status: 'ready',
        startedAt: now,
        finishedAt: now,
        error: null,
        attempts: 0,
        retryAt: null,
      }
      task.autoBranch = false
      task.error = null
      prepared = true
    })
    if (!prepared) return
    let created
    try {
      created = await controller.create({ workspaceId, sessionId })
    } catch (error) {
      const attached = ctx.workspaceRegistry.get(workspaceId)?.sessionIds?.map(String).includes(sessionId) === true
      if (!attached) {
        await withState(st => {
          const current = st.workspaces[workspaceId]
          const task = current?.tasks?.[sessionId]
          if (task?.mainTask === true) delete current.tasks[sessionId]
        })
      }
      throw error
    }
    const actualSessionId = String(created?.sessionId ?? '')
    if (actualSessionId !== '' && actualSessionId !== sessionId) {
      await withState(st => {
        const current = st.workspaces[workspaceId]
        const task = current?.tasks?.[sessionId]
        if (task === undefined) return
        delete current.tasks[sessionId]
        task.sessionId = actualSessionId
        task.currentSessionId = actualSessionId
        current.tasks[actualSessionId] = task
      })
    }
    await applyMainTaskTitle(workspaceId, actualSessionId === '' ? sessionId : actualSessionId, desiredTitle)
  }

  /** Start main-task reconciliation for cloud workspaces without blocking a poll. */
  function scheduleMainTaskEnsure(workspaces) {
    const controller = ctx.get('sessionController')
    if (controller === undefined) return
    for (const workspace of workspaces) {
      const workspaceId = String(workspace.id)
      const record = state.workspaces?.[workspaceId]
      if (record === undefined || record.managed !== true || record.lifecycle === 'archived' || !taskEnabled(record)) continue
      if (mainTaskJobs.has(workspaceId)) continue
      const job = ensureMainTask(workspace).catch(error => {
        ctx.logger.warn(`workspace-calendar: main task ensure failed for ${workspaceId}: ${String(error)}`)
      }).finally(() => {
        if (mainTaskJobs.get(workspaceId) === job) mainTaskJobs.delete(workspaceId)
      })
      mainTaskJobs.set(workspaceId, job)
    }
  }

  /** Whether a path sits below a directory (the directory itself is not inside it). */
  function pathIsInside(parent, child) {
    const relative = path.relative(path.resolve(parent), path.resolve(child))
    return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
  }

  /** Stable, traversal-safe segment for a plugin-derived worktree path. */
  function worktreePathSegment(value) {
    const encoded = encodeURIComponent(String(value ?? '')).replace(/\./g, '%2E')
    return encoded === '' ? 'unknown' : encoded
  }

  /** The one runtime worktree path derived for this workspaceKey + taskId. */
  function expectedRuntimeWorktreePath(record, task) {
    return path.join(workRoot, 'runtime', worktreePathSegment(record.workspaceKey ?? record.workspaceId), worktreePathSegment(task.taskId))
  }

  /** Ensure a branch worktree exists and return its path. */
  async function ensureWorktree(workspace, record, task) {
    const directory = workspace.path
    const branch = task.branch
    const head = await git(directory, ['rev-parse', '--verify', 'HEAD'])
    if (!head.ok) {
      await ensureIdentity(directory)
      await git(directory, ['add', '-A'])
      const commit = await git(directory, ['commit', '--allow-empty', '-m', 'Initial commit'])
      if (!commit.ok) throw new Error(`git commit failed: ${commit.err || commit.out || 'git failed'}`)
    }
    const root = await repositoryRoot(directory)
    const relative = path.relative(root, directory)
    const nested = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
    const inWorktree = target => nested ? path.join(target, relative) : target
    const ensureTarget = async target => {
      const resolved = inWorktree(target)
      if (nested) await fs.mkdir(resolved, { recursive: true })
      return resolved
    }
    const ensureDocs = async target => {
      try {
        await ensureWorkspaceDocs(target, workspace, record, task.goal || '')
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: workspace docs failed for ${target}: ${String(error)}`)
      }
    }
    // The main task works directly in the canonical workspace on the default
    // branch instead of owning a separate branch/worktree.
    if (task.mainTask === true && branch === await detectDefaultBranch(directory)) {
      await ensureMainTaskOnDefaultBranch(workspace, task)
      await ensureDocs(directory)
      return directory
    }
    const runtimeRoot = expectedRuntimeWorktreePath(record, task)
    const expectedVisiblePath = inWorktree(runtimeRoot)
    // A branch name alone does not prove ownership: a user can have another
    // checkout of the same branch under a different path. Only accept a
    // worktree this task recorded, its derived runtime path, and a path owned
    // by this OS user inside the plugin workRoot (never another task/workspace).
    const isOwnedByThisTask = candidate => {
      if (typeof candidate !== 'string' || candidate === '') return false
      const resolved = path.resolve(candidate)
      if (samePath(resolved, directory)) return false
      if (!pathIsInside(workRoot, resolved)) return false
      try {
        const info = statSync(resolved)
        if (!info.isDirectory()) return false
        if (typeof process.getuid === 'function' && info.uid !== process.getuid()) return false
      } catch { return false }
      const recorded = typeof task.worktreePath === 'string' && task.worktreePath !== '' && samePath(task.worktreePath, resolved)
      if (!recorded && !samePath(expectedVisiblePath, resolved) && !samePath(runtimeRoot, resolved)) return false
      for (const otherRecord of Object.values(state.workspaces)) {
        for (const otherTask of Object.values(otherRecord.tasks ?? {})) {
          if (String(otherTask.taskId ?? '') === String(task.taskId ?? '')) continue
          if (typeof otherTask.worktreePath === 'string' && otherTask.worktreePath !== '' && samePath(otherTask.worktreePath, resolved)) return false
        }
      }
      for (const registered of ctx.workspaceRegistry.list()) {
        if (!samePath(registered.path, directory) && samePath(registered.path, resolved)) return false
      }
      return true
    }
    const worktrees = await git(directory, ['worktree', 'list', '--porcelain'])
    if (worktrees.ok) {
      const entries = parseWorktrees(worktrees.out)
      let existing = entries.find(entry => entry.branch === branch)
      // A completed task may be checked out in the canonical directory for
      // review. Running it must not reuse the user's canonical checkout:
      // safely move that checkout back to the default branch, then create the
      // hidden execution worktree that owns the task branch.
      if (existing !== undefined && samePath(existing.path, directory) && taskEnabled(record)) {
        const base = await detectDefaultBranch(directory)
        if (base === branch) {
          throw cleanupError('branch_occupied', `任务分支 ${branch} 就是默认分支，无法创建独立运行 worktree`, 409)
        }
        const stateNow = await gitWorktreeStatus(directory)
        if (stateNow.operation !== null || stateNow.dirty) {
          throw cleanupError('dirty_worktree', '工作区正在该任务分支上且有未提交修改（或处于 Git 操作中），请先处理后再继续任务', 409)
        }
        const switched = await git(directory, ['switch', base])
        if (!switched.ok) throw new Error(`could not release task branch from canonical workspace: ${switched.err || 'git switch failed'}`)
        existing = undefined
      }
      if (existing !== undefined) {
        const candidate = nested ? path.join(existing.path, relative) : existing.path
        if (!isOwnedByThisTask(candidate)) {
          throw cleanupError('branch_occupied', `任务分支 ${branch} 已被其他 worktree 占用：${existing.path}`, 409)
        }
        task.worktreePath = await ensureTarget(existing.path)
        await ensureDocs(existing.path)
        return task.worktreePath
      }
    }
    const current = await git(directory, ['rev-parse', '--abbrev-ref', 'HEAD'])
    if (current.ok && current.out === branch) {
      throw cleanupError('branch_occupied', `任务分支 ${branch} 正在规范目录中检出，无法创建隔离运行 worktree`, 409)
    }
    let target = runtimeRoot
    if (existsSync(target)) {
      target = `${target}-${randomUUID().slice(0, 4)}`
    }
    await fs.mkdir(path.dirname(target), { recursive: true })
    const branchExists = await git(directory, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])
    const added = branchExists.ok
      ? await git(directory, ['worktree', 'add', target, branch])
      : await git(directory, ['worktree', 'add', '-b', branch, target, 'HEAD'])
    if (!added.ok) {
      if (/already checked out|already exists/i.test(added.err)) {
        const retry = await git(directory, ['worktree', 'list', '--porcelain'])
        const entries = retry.ok ? parseWorktrees(retry.out) : []
        const existing = entries.find(entry => entry.branch === branch)
        if (existing !== undefined) {
          const candidate = nested ? path.join(existing.path, relative) : existing.path
          if (isOwnedByThisTask(candidate)) {
            task.worktreePath = await ensureTarget(existing.path)
            await ensureDocs(existing.path)
            return task.worktreePath
          }
          throw cleanupError('branch_occupied', `任务分支 ${branch} 已被其他 worktree 占用：${existing.path}`, 409)
        }
      }
      // A failed checkout (for example a path that was too long before Git's
      // long-path support took effect) can leave a half-populated directory and
      // a stale worktree registration. Clean it up so the next retry starts
      // from a clean state instead of accumulating timestamped siblings.
      if (existsSync(target)) {
        try { await fs.rm(target, { recursive: true, force: true }) } catch { /* prune below still helps */ }
      }
      await git(directory, ['worktree', 'prune'])
      throw new Error(`git worktree add failed: ${added.err || added.out || 'git failed'}`)
    }
    task.worktreePath = await ensureTarget(target)
    await ensureDocs(target)
    return task.worktreePath
  }

  /** Ensure a task's worktree, updating state. */
  async function ensureTaskWorktree(workspaceId, sessionId, options = {}) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) return undefined
    await ensureStateLoaded()
    const record = state.workspaces[String(workspaceId)]
    if (!taskEnabled(record)) return undefined
    let task
    await withState(st => {
      const current = st.workspaces[String(workspaceId)]
      if (!taskEnabled(current)) return
      task = ensureTaskRecord(st, workspace, sessionId, undefined)
    })
    if (task === undefined) return undefined
    if (task.deletedAt) return task.worktreePath ?? workspace.path
    const run = async () => {
      const current = state.workspaces[String(workspaceId)]
      if (!taskEnabled(current)) return undefined
      if (current.managed === true && current.gitStatus !== 'ok') await ensureWorkspaceRepository(workspaceId)
      const refreshed = state.workspaces[String(workspaceId)]
      if (!taskEnabled(refreshed)) return undefined
      const currentTask = refreshed.tasks?.[String(sessionId)]
      if (currentTask === undefined) return undefined
      if (currentTask.deletedAt) return currentTask.worktreePath ?? workspace.path
      try {
        const worktree = await ensureWorktree(workspace, refreshed, currentTask)
        await withState(st => {
          const target = st.workspaces[String(workspaceId)]?.tasks?.[String(sessionId)]
          if (target !== undefined) {
            target.worktreePath = worktree
            target.error = null
          }
        })
        return worktree
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        await withState(st => {
          const target = st.workspaces[String(workspaceId)]?.tasks?.[String(sessionId)]
          if (target !== undefined) target.error = message
        })
        ctx.logger.warn(`workspace-calendar: worktree failed for ${sessionId}: ${message}`)
        if (options.rethrow === true) throw error
        return undefined
      }
    }
    return options.locked === true ? run() : withWorkspaceChain(workspaceId, run)
  }

  /**
   * Enqueue (or join) background preparation for a live agent or a freshly
   * created session: repository, task worktree, and working directory.
   * Never blocks the caller.
   */
  async function prepareSession(target, options = {}) {
    const sessionId = target?.session?.id !== undefined
      ? String(target.session.id)
      : (target?.id === undefined ? undefined : String(target.id))
    if (sessionId === undefined || suppressedAutoPrepare.has('*') || suppressedAutoPrepare.has(sessionId)) return Promise.resolve()
    const header = target?.session?.header ?? target?.header
    if (header === undefined || header === null || header.origin === 'subagent') return Promise.resolve()
    const inFlight = preparationJobs.get(sessionId)
    if (inFlight !== undefined) {
      // An automatic idle-skipping run must not swallow an explicit initialize.
      if (options.force === true && preparationMeta.get(sessionId)?.force !== true) {
        return inFlight.then(() => prepareSession(target, options))
      }
      return inFlight
    }
    if (state === undefined) return Promise.resolve()
    const workspace = workspaceForPath(header.cwd)
    if (workspace === undefined) return Promise.resolve()
    const workspaceId = String(workspace.id)
    const record = state.workspaces?.[workspaceId]
    const pending = state.pending?.[pathKey(workspace.path)]
    if (!taskEnabled(record) && pending?.mode !== 'cloud') return Promise.resolve()
    const task = record?.tasks?.[sessionId]
    if (task?.prepare?.status === 'cancelled') return Promise.resolve()
    if (task?.prepare?.status === 'idle' && options.force !== true) return Promise.resolve()
    if (task?.prepare?.status === 'ready' && typeof task.worktreePath === 'string' && existsSync(task.worktreePath)) {
      if (task.mainTask === true) {
        try {
          await ensureMainTaskOnDefaultBranch(workspace, task)
        } catch (error) {
          ctx.logger.warn(`workspace-calendar: main task branch check failed for ${sessionId}: ${String(error)}`)
        }
      }
      const live = ctx.get('agents')?.get(sessionId)
      return live === undefined ? Promise.resolve() : enterWorktree(live, task.worktreePath)
    }
    const retryAt = preparationRetryAt.get(sessionId)
    if (retryAt !== undefined && Date.now() < retryAt) return Promise.resolve()
    const meta = {
      workspaceId,
      startedAt: new Date().toISOString(),
      status: 'running',
      cancelRequested: false,
      force: options.force === true,
    }
    preparationMeta.set(sessionId, meta)
    const run = runPreparation(sessionId, workspace, header, meta, options).finally(() => {
      preparationJobs.delete(sessionId)
      if (preparationMeta.get(sessionId) === meta) preparationMeta.delete(sessionId)
    })
    preparationJobs.set(sessionId, run)
    return run
  }

  /** Throw a cancellation marker when the user cancelled this preparation. */
  function throwIfPreparationCancelled(meta) {
    if (meta?.cancelRequested === true) {
      const error = new Error('preparation cancelled')
      error.code = 'prepare-cancelled'
      throw error
    }
  }

  /** Prepare one task session in the background: repository, worktree, and cwd. */
  async function runPreparation(sessionId, workspace, header, meta, options = {}) {
    const workspaceId = String(workspace.id)
    try {
      if (stopped) return
      throwIfPreparationCancelled(meta)
      await ensureStateLoaded()
      throwIfPreparationCancelled(meta)
      const liveWorkspace = ctx.workspaceRegistry.get(workspaceId)
      if (liveWorkspace === undefined) return
      if (!existsSync(liveWorkspace.path)) {
        throw new Error(`workspace directory is missing: ${liveWorkspace.path}`)
      }
      const intent = state.pending?.[pathKey(liveWorkspace.path)]
      if (intent !== undefined && intent.mode === 'cloud') {
        await promoteWorkspace(workspaceId, intent)
        const promoted = state.workspaces?.[workspaceId]
        if (promoted !== undefined && promoted.gitStatus !== 'ok') {
          throw new Error(promoted.gitError ?? 'repository setup failed')
        }
        throwIfPreparationCancelled(meta)
      }
      let record = state.workspaces?.[workspaceId]
      if (!taskEnabled(record)) return
      let task
      let waitsForInitialization = false
      await withState(st => {
        const current = st.workspaces[workspaceId]
        if (!taskEnabled(current)) return
        task = ensureTaskRecord(st, liveWorkspace, sessionId, header)
        if (task.prepare?.status === 'idle' && options.force !== true) {
          waitsForInitialization = true
          return
        }
        task.prepare = {
          status: 'running',
          startedAt: meta?.startedAt ?? new Date().toISOString(),
          finishedAt: null,
          error: null,
          attempts: Number.isInteger(task.prepare?.attempts) ? task.prepare.attempts : 0,
          retryAt: null,
        }
        if (task.phase === 'completed' && task.merge?.state !== 'merged' && task.phase !== 'archived' && task.phase !== 'archiving') {
          task.phase = 'active'
          task.completedAt = null
        }
      })
      if (task === undefined) return
      if (waitsForInitialization) return
      if (task.deletedAt) {
        await markPreparationReady(workspaceId, sessionId, undefined, meta)
        return
      }
      throwIfPreparationCancelled(meta)
      let worktree = task.worktreePath
      if (typeof worktree !== 'string' || worktree === '' || !existsSync(worktree)) {
        if (record.managed === true && record.gitStatus !== 'ok') {
          await ensureWorkspaceRepository(workspaceId)
          record = state.workspaces?.[workspaceId]
          if (record === undefined || record.gitStatus !== 'ok') {
            throw new Error(record?.gitError ?? 'repository setup failed')
          }
        }
        throwIfPreparationCancelled(meta)
        worktree = await ensureTaskWorktree(workspaceId, sessionId)
        throwIfPreparationCancelled(meta)
      }
      if (worktree === undefined || worktree === null || worktree === '') {
        throw new Error(task.error ?? 'worktree preparation failed')
      }
      if (stopped) return
      throwIfPreparationCancelled(meta)
      const liveAgent = ctx.get('agents')?.get(sessionId)
      if (liveAgent !== undefined) await enterWorktree(liveAgent, worktree)
      await markPreparationReady(workspaceId, sessionId, worktree, meta)
      preparationRetryAt.delete(sessionId)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (error?.code === 'prepare-cancelled') {
        await markPreparationCancelled(workspaceId, sessionId)
        return
      }
      await markPreparationFailed(workspaceId, sessionId, message, workspace, header)
      ctx.logger.warn(`workspace-calendar: preparation failed for ${sessionId}: ${message}`)
    }
  }

  /** Enter a task worktree for a live agent; failures are logged, not thrown. */
  async function enterWorktree(agent, worktree) {
    const workingDirectory = ctx.get('workingDirectory')
    if (workingDirectory === undefined) return
    try {
      await workingDirectory.set(agent, worktree)
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: could not enter worktree for ${agent.id}: ${String(error)}`)
    }
  }

  /** Mark a task's background preparation as ready, unless it was cancelled. */
  async function markPreparationReady(workspaceId, sessionId, worktree, meta) {
    if (meta?.cancelRequested === true) {
      await markPreparationCancelled(workspaceId, sessionId)
      return
    }
    await withState(st => {
      const task = st.workspaces[String(workspaceId)]?.tasks?.[String(sessionId)]
      if (task === undefined) return
      if (typeof worktree === 'string' && worktree !== '') task.worktreePath = worktree
      task.error = null
      task.prepare = {
        status: 'ready',
        startedAt: task.prepare?.startedAt ?? null,
        finishedAt: new Date().toISOString(),
        error: null,
        attempts: Number.isInteger(task.prepare?.attempts) ? task.prepare.attempts : 0,
        retryAt: null,
      }
    })
  }

  /** Mark a task's background preparation as cancelled by the user. */
  async function markPreparationCancelled(workspaceId, sessionId) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) return
    await withState(st => {
      const current = st.workspaces[String(workspaceId)]
      if (!taskEnabled(current)) return
      const task = ensureTaskRecord(st, workspace, sessionId, undefined)
      task.prepare = {
        status: 'cancelled',
        startedAt: task.prepare?.startedAt ?? null,
        finishedAt: new Date().toISOString(),
        error: null,
        attempts: Number.isInteger(task.prepare?.attempts) ? task.prepare.attempts : 0,
        retryAt: null,
      }
    })
  }

  /** Record a failed preparation attempt and schedule a bounded retry. */
  async function markPreparationFailed(workspaceId, sessionId, message, workspace, header) {
    const now = Date.now()
    const existing = state.workspaces?.[String(workspaceId)]?.tasks?.[String(sessionId)]?.prepare
    const attempts = Number.isInteger(existing?.attempts) ? existing.attempts + 1 : 1
    const delay = Math.min(PREPARE_RETRY_BASE_MS * (2 ** (attempts - 1)), PREPARE_RETRY_MAX_MS)
    preparationRetryAt.set(String(sessionId), now + delay)
    await withState(st => {
      const current = st.workspaces[String(workspaceId)]
      if (!taskEnabled(current)) return
      const task = ensureTaskRecord(st, workspace, sessionId, header)
      task.error = message
      task.prepare = {
        status: 'failed',
        startedAt: existing?.startedAt ?? null,
        finishedAt: new Date(now).toISOString(),
        error: message,
        attempts,
        retryAt: new Date(now + delay).toISOString(),
      }
    })
  }

  /** Resolve with whether the promise settled before the timeout. */
  function waitForPromise(promise, timeoutMs) {
    return new Promise(resolve => {
      let settled = false
      const finish = value => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      }
      const timer = setTimeout(() => finish(false), timeoutMs)
      promise.then(() => finish(true), () => finish(false))
    })
  }

  /** Verify (and if needed apply) the session's actual working directory for a ready worktree. */
  async function ensureGateWorkingDirectory(agent, task) {
    const workingDirectory = ctx.get('workingDirectory')
    if (workingDirectory === undefined || typeof workingDirectory.get !== 'function' || typeof workingDirectory.set !== 'function') {
      throw cleanupError('worktree_not_ready', '无法验证会话工作目录，已阻止本轮模型执行以保护任务隔离', 503)
    }
    let current
    try { current = workingDirectory.get(agent.session) } catch (error) {
      throw cleanupError('worktree_not_ready', `无法读取会话工作目录，已阻止本轮模型执行：${String(error?.message ?? error)}`, 409)
    }
    if (typeof current === 'string' && samePath(current, task.worktreePath)) return
    try { await workingDirectory.set(agent, task.worktreePath) } catch (error) {
      throw cleanupError('worktree_not_ready', `无法把会话工作目录切换到任务 worktree，已阻止本轮模型执行：${String(error?.message ?? error)}`, 409)
    }
    try { current = workingDirectory.get(agent.session) } catch { current = undefined }
    if (typeof current !== 'string' || !samePath(current, task.worktreePath)) {
      throw cleanupError('worktree_not_ready', '会话工作目录仍不在任务 worktree 中，已阻止本轮模型执行', 409)
    }
  }

  /** Hold the first model turn until this session's task worktree is ready. Fail closed. */
  async function waitForPreparationGate(agent) {
    const header = agent.session?.header
    if (header === undefined || header === null || header.origin === 'subagent') return
    const workspace = workspaceForPath(header.cwd)
    if (workspace === undefined) return
    const record = state.workspaces?.[String(workspace.id)]
    const pending = state.pending?.[pathKey(workspace.path)]
    if (!taskEnabled(record) && pending?.mode !== 'cloud') return
    const task = record?.tasks?.[String(agent.id)]
    if (task?.prepare?.status === 'ready' && typeof task.worktreePath === 'string' && existsSync(task.worktreePath)) {
      if (task.mainTask === true) await ensureMainTaskOnDefaultBranch(workspace, task)
      await ensureGateWorkingDirectory(agent, task)
      return
    }
    // A new chat can stay uninitialized while the user is only looking at it.
    // The first real turn is an explicit enough signal to create the worktree.
    const initialize = task?.prepare?.status === 'idle'
    const settled = await waitForPromise(prepareSession(agent, initialize ? { force: true } : {}), PREPARE_GATE_TIMEOUT_MS)
    const after = state.workspaces?.[String(workspace.id)]?.tasks?.[String(agent.id)] ?? task
    if (after?.prepare?.status !== 'ready' || typeof after.worktreePath !== 'string' || !existsSync(after.worktreePath)) {
      const reason = after?.prepare?.error ?? after?.error ?? (settled ? '工作树准备未完成' : `等待超过 ${Math.round(PREPARE_GATE_TIMEOUT_MS / 1000)} 秒`)
      const message = `任务 worktree 尚未就绪，已阻止本轮模型执行以保护隔离：${reason}`
      ctx.logger.warn(`workspace-calendar: preparation gate blocked ${agent.id}: ${message}`)
      throw cleanupError('worktree_not_ready', message, 409)
    }
    await ensureGateWorkingDirectory(agent, after)
  }

  /** Assign a branch to a task and switch a live agent into its worktree. */
  async function assignBranch(sessionId, branch) {
    await ensureStateLoaded()
    const found = findTask(sessionId)
    if (found === undefined) throw new Error(`unknown task: ${sessionId}`)
    if (found.task.deletedAt) throw cleanupError('task-deleted', 'task has been deleted', 400)
    const trimmed = String(branch ?? '').trim()
    if (trimmed === '') throw new Error('branch name must not be empty')
    const workspace = ctx.workspaceRegistry.get(found.record.workspaceId)
    if (workspace === undefined) throw new Error('workspace is no longer registered')
    const check = await git(workspace.path, ['check-ref-format', '--branch', trimmed])
    if (!check.ok) throw new Error(`invalid branch name: ${trimmed}`)
    await withState(st => {
      const target = st.workspaces[String(workspace.id)]?.tasks?.[String(sessionId)]
      if (target !== undefined) {
        target.branch = trimmed
        target.worktreePath = null
        target.error = null
        target.autoBranch = false
      }
    })
    if (!taskEnabled(found.record)) return trimmed
    const worktree = await ensureTaskWorktree(workspace.id, sessionId)
    if (worktree !== undefined) {
      const agents = ctx.get('agents')
      const agent = agents?.get(sessionId)
      const workingDirectory = ctx.get('workingDirectory')
      if (agent !== undefined && workingDirectory !== undefined) {
        try {
          await workingDirectory.set(agent, worktree)
        } catch (error) {
          ctx.logger.warn(`workspace-calendar: could not enter worktree for ${sessionId}: ${String(error)}`)
        }
      }
    }
    return worktree ?? trimmed
  }

  /** Candidate VS Code launcher commands for this platform. */
  function vscodeCandidates() {
    const base = vscodeCommand
    if (process.platform === 'win32') {
      const list = []
      if (/\.(cmd|exe|bat)$/i.test(base)) list.push(base)
      else list.push(`${base}.cmd`, `${base}.exe`, base)
      list.push('code.cmd', 'code.exe', 'code')
      return [...new Set(list)]
    }
    if (process.platform === 'darwin') {
      const list = [base, 'code']
      const names = ['Visual Studio Code', 'Visual Studio Code - Insiders', 'VSCodium']
      for (const name of names) {
        list.push(`/Applications/${name}.app/Contents/Resources/app/bin/code`)
        list.push(path.join(os.homedir(), 'Applications', `${name}.app`, 'Contents', 'Resources', 'app', 'bin', 'code'))
      }
      return [...new Set(list)]
    }
    return [...new Set([base, 'code'])]
  }

  /** macOS app bundles that can open a folder in VS Code without the `code` shell command. */
  function macVscodeApps() {
    return [
      { name: 'Visual Studio Code', bundleId: 'com.microsoft.VSCode' },
      { name: 'Visual Studio Code - Insiders', bundleId: 'com.microsoft.VSCodeInsiders' },
      { name: 'VSCodium', bundleId: 'com.vscodium' },
    ]
  }

  /** Resolve a launch strategy: a `code`-like binary, or macOS `open -a`. */
  async function resolveVscode() {
    if (Date.now() - vscodeCache.at < 60_000) return vscodeCache.value
    let resolved = null
    for (const command of vscodeCandidates()) {
      const result = await run(command, ['--version'], {
        timeout: 5_000,
        shell: process.platform === 'win32' || /\.(cmd|bat)$/i.test(command),
      })
      if (result.ok) { resolved = { kind: 'binary', command }; break }
    }
    if (resolved === null && process.platform === 'darwin') {
      for (const app of macVscodeApps()) {
        if (existsSync(`/Applications/${app.name}.app`) || existsSync(path.join(os.homedir(), 'Applications', `${app.name}.app`))) {
          resolved = { kind: 'open', app: app.name }
          break
        }
      }
      if (resolved === null) {
        // LaunchServices can find an app installed outside the usual folders.
        for (const app of macVscodeApps()) {
          const found = await run('/usr/bin/mdfind', [`kMDItemCFBundleIdentifier == '${app.bundleId}'`], { timeout: 5_000 })
          if (found.ok && found.out !== '') {
            resolved = { kind: 'open', app: app.name }
            break
          }
        }
      }
    }
    vscodeCache.at = Date.now()
    vscodeCache.value = resolved
    return resolved
  }

  /** Check whether VS Code is installed. */
  async function checkVscode() {
    return (await resolveVscode()) !== null
  }

  /** Launch VS Code on a directory. */
  async function openVscode(target) {
    const resolved = await resolveVscode()
    if (resolved === null) {
      const error = new Error('VS Code is not installed or could not be found. Install Visual Studio Code, or set the VS Code command in the plugin configuration. On macOS you can also run “Shell Command: Install ‘code’ command in PATH” from the VS Code Command Palette.')
      error.code = 'vscode-not-installed'
      throw error
    }
    if (resolved.kind === 'open') {
      const child = spawn('open', ['-a', resolved.app, target], { detached: true, stdio: 'ignore' })
      child.unref()
      return target
    }
    const command = process.platform === 'win32' && !/\.(cmd|exe|bat)$/i.test(resolved.command)
      ? `${resolved.command}.cmd`
      : resolved.command
    const child = spawn(command, ['--reuse-window', target], {
      detached: true,
      stdio: 'ignore',
      shell: process.platform === 'win32' || /\.(cmd|bat)$/i.test(command),
    })
    child.unref()
    return target
  }

  /** Open a directory with the platform file manager. */
  async function openPlatformDirectory(target) {
    const resolved = path.resolve(target)
    let stat
    try {
      stat = await fs.stat(resolved)
    } catch {
      throw cleanupError('path_missing', `目录不存在：${resolved}`, 404)
    }
    if (!stat.isDirectory()) throw cleanupError('path_missing', `路径不是目录：${resolved}`, 400)
    // The Desktop host exposes a verified opener that uses the real native
    // file manager (Electron shell). Prefer it: spawning explorer.exe from the
    // background host process can silently fail to bring a window forward on
    // Windows, especially when the window is minimized or behind the app.
    const desktopFiles = ctx.get('desktopFiles')
    if (desktopFiles !== undefined && typeof desktopFiles.open === 'function') {
      let available = true
      if (typeof desktopFiles.canOpen === 'function') {
        try { available = (await desktopFiles.canOpen()) === true } catch { available = true }
      }
      if (available) {
        try {
          const opened = await desktopFiles.open({ path: resolved }, AbortSignal.timeout(15_000))
          if (opened === undefined || opened === null || opened.opened !== false) return resolved
        } catch (error) {
          ctx.logger.warn(`workspace-calendar: desktop opener failed for ${resolved}: ${String(error)}`)
        }
      }
    }
    let command
    let args
    if (process.platform === 'darwin') {
      command = 'open'
      args = [resolved]
    } else if (process.platform === 'win32') {
      command = 'explorer.exe'
      args = [resolved]
    } else {
      command = 'xdg-open'
      args = [resolved]
    }
    try {
      const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
      child.on('error', error => {
        ctx.logger.warn(`workspace-calendar: file manager failed for ${resolved}: ${String(error)}`)
      })
      child.unref()
    } catch (error) {
      throw cleanupError('open_failed', `无法打开目录：${String(error?.message ?? error)}`, 500)
    }
    return resolved
  }

  /** Open the canonical workspace directory with the platform file manager. */
  async function openWorkspaceDirectory(workspaceId) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw cleanupError('workspace_missing', '工作区不存在或尚未注册', 404)
    const target = await openPlatformDirectory(workspace.path)
    return { opened: true, workspaceId: String(workspace.id), path: target }
  }

  /** Describe the plugin work directory for the settings form. */
  async function workRootInfo() {
    const exists = existsSync(workRoot)
    let usage = { bytes: 0, files: 0 }
    if (exists) {
      if (workRootSizeCache.at > 0 && workRootSizeCache.path === workRoot && Date.now() - workRootSizeCache.at < 30_000) {
        usage = workRootSizeCache.value
      } else {
        usage = await directoryUsage(workRoot)
        workRootSizeCache.at = Date.now()
        workRootSizeCache.path = workRoot
        workRootSizeCache.value = usage
      }
    }
    return {
      ok: true,
      path: workRoot,
      exists,
      sizeBytes: usage.bytes,
      fileCount: usage.files,
    }
  }

  /** Open the plugin work directory, creating it when it does not exist yet. */
  async function openWorkRoot() {
    await fs.mkdir(workRoot, { recursive: true })
    const target = await openPlatformDirectory(workRoot)
    return { ok: true, opened: true, path: target }
  }

  /** Find directories that look like Git worktrees below the legacy worktrees root. */
  async function legacyWorktreeRoots(directory, depth = 0) {
    if (depth > 4) return []
    let entries
    try { entries = await fs.readdir(directory, { withFileTypes: true }) } catch { return [] }
    if (entries.some(entry => entry.name === '.git')) return [directory]
    const found = []
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      found.push(...await legacyWorktreeRoots(path.join(directory, entry.name), depth + 1))
    }
    return found
  }

  /** Delete empty directories bottom-up and answer whether the directory is now gone. */
  async function removeEmptyDirectories(directory) {
    let entries
    try { entries = await fs.readdir(directory, { withFileTypes: true }) } catch { return true }
    let remaining = false
    for (const entry of entries) {
      if (!entry.isDirectory()) { remaining = true; continue }
      if (!(await removeEmptyDirectories(path.join(directory, entry.name)))) remaining = true
    }
    if (remaining) return false
    try { await fs.rmdir(directory); return true } catch { return false }
  }

  /**
   * New tasks live under workRoot/runtime. Clean up the pre-2.0
   * workRoot/worktrees directory: keep worktrees still referenced by a task
   * record and dirty worktrees, remove the rest, then drop empty directories.
   */
  async function pruneLegacyWorktrees() {
    const legacyRoot = path.join(workRoot, 'worktrees')
    if (!existsSync(legacyRoot)) return
    const referenced = new Set()
    const remember = value => {
      if (typeof value !== 'string' || value === '') return
      try { referenced.add(pathKey(path.resolve(value))) } catch { /* ignore malformed paths */ }
    }
    for (const workspace of ctx.workspaceRegistry.list()) remember(workspace.path)
    for (const record of Object.values(state.workspaces ?? {})) {
      remember(record.path)
      for (const task of Object.values(record.tasks ?? {})) remember(task.worktreePath)
    }
    for (const root of await legacyWorktreeRoots(legacyRoot)) {
      if (referenced.has(pathKey(root))) continue
      const status = await git(root, ['status', '--porcelain'])
      if (status.ok && status.out !== '') continue
      let mainRepository = ''
      try {
        const dotGit = path.join(root, '.git')
        const info = await fs.stat(dotGit)
        if (info.isFile()) {
          const text = await fs.readFile(dotGit, 'utf8')
          const match = /^gitdir:\s*(.+)$/im.exec(text.trim())
          if (match !== null) mainRepository = path.dirname(path.dirname(path.dirname(path.resolve(root, match[1].trim()))))
        }
      } catch { /* prune is best-effort */ }
      try {
        await fs.rm(root, { recursive: true, force: true })
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: could not remove legacy worktree ${root}: ${String(error)}`)
        continue
      }
      if (mainRepository !== '') await git(mainRepository, ['worktree', 'prune'])
    }
    await removeEmptyDirectories(legacyRoot)
  }

  /** Explain recent Git state so branch switching never overwrites in-flight work. */
  async function gitWorktreeStatus(directory) {
    if (!existsSync(directory)) return { dirty: false, files: [], operation: null }
    const status = await git(directory, ['status', '--porcelain'])
    const files = status.ok
      ? status.out.split(/\r?\n/).filter(Boolean).map(line => line.slice(3)).slice(0, 40)
      : []
    const gitDirResult = await git(directory, ['rev-parse', '--absolute-git-dir'])
    let operation = null
    if (gitDirResult.ok) {
      const gitDir = gitDirResult.out
      for (const [file, label] of [['MERGE_HEAD', 'merge'], ['REBASE_HEAD', 'rebase'], ['CHERRY_PICK_HEAD', 'cherry-pick'], ['BISECT_LOG', 'bisect']]) {
        if (existsSync(path.join(gitDir, file))) { operation = label; break }
      }
      if (operation === null && existsSync(path.join(gitDir, 'rebase-merge'))) operation = 'rebase'
    }
    return { dirty: status.ok && status.out !== '', files, operation }
  }

  /** Check out a task branch into the canonical workspace directory without force. */
  async function switchCanonicalToTaskBranch(workspace, branch) {
    const directory = path.resolve(workspace.path)
    const worktrees = await git(directory, ['worktree', 'list', '--porcelain'])
    const entries = worktrees.ok ? parseWorktrees(worktrees.out).map(entry => ({ ...entry, path: path.resolve(entry.path) })) : []
    const occupiedElsewhere = entries.find(entry => entry.branch === branch && !samePath(entry.path, directory))
    if (occupiedElsewhere !== undefined) {
      return { ok: false, code: 'branch_occupied', path: occupiedElsewhere.path, message: '该分支正在被另一个 worktree 检出' }
    }
    const current = await git(directory, ['branch', '--show-current'])
    if (current.ok && current.out === branch) return { ok: true, switched: false, path: directory, branch }
    const stateNow = await gitWorktreeStatus(directory)
    if (stateNow.operation !== null) {
      return { ok: false, code: 'git_operation_in_progress', message: `工作区正在 ${stateNow.operation}，不能切换分支`, operation: stateNow.operation }
    }
    if (stateNow.dirty) {
      return { ok: false, code: 'dirty_worktree', message: '工作区有未提交修改，未切换分支', files: stateNow.files }
    }
    if (!(await branchExists(directory, branch))) {
      const remote = await remoteUrl(directory)
      const info = parseRemoteInfo(remote)
      const token = await resolveGitTokenForRemoteValue(remote)
      const fetch = await git(directory, [...gitAuthArgs(token, info?.kind), 'fetch', 'origin', `refs/heads/${branch}:refs/remotes/origin/${branch}`])
      if (!fetch.ok) return { ok: false, code: 'branch_missing', message: `任务分支不存在：${branch}` }
      const created = await git(directory, ['switch', '--track', `origin/${branch}`])
      if (!created.ok) return { ok: false, code: 'git_failed', message: created.err || 'git switch failed' }
      return { ok: true, switched: true, path: directory, branch, previousBranch: current.out || null }
    }
    const previousBranch = current.ok && current.out !== '' ? current.out : null
    const switched = await git(directory, ['switch', branch])
    if (!switched.ok) return { ok: false, code: 'git_failed', message: switched.err || 'git switch failed', previousBranch }
    return { ok: true, switched: true, path: directory, branch, previousBranch }
  }

  /** Open a task or workspace in VS Code. */
  async function openTarget(sessionId, workspaceId) {
    await ensureStateLoaded()
    if (sessionId !== undefined && sessionId !== null && sessionId !== '') {
      const found = findTask(sessionId)
      if (found === undefined) {
        // A regular workspace has no task record; open its session directory.
        const header = await sessionHeader(sessionId)
        const workspace = header !== undefined ? workspaceForPath(header.cwd) : undefined
        const target = workspace?.path ?? header?.cwd
        if (target === undefined || target === null || target === '' || !existsSync(target)) {
          throw new Error(`unknown task: ${sessionId}`)
        }
        return { path: await openVscode(target), sessionId: String(sessionId), branch: null }
      }
      const workspace = ctx.workspaceRegistry.get(found.record.workspaceId)
      if (found.task.deletedAt) {
        const target = found.record.path ?? workspace?.path
        if (target === undefined || target === null || target === '' || !existsSync(target)) {
          throw new Error(`directory is missing: ${target}`)
        }
        return { path: await openVscode(target), sessionId: String(sessionId), branch: found.task.branch }
      }
      if (workspace === undefined) throw new Error('workspace is no longer registered')
      if (!taskEnabled(found.record)) {
        const target = found.task.worktreePath ?? found.record.path ?? workspace.path
        if (!existsSync(target)) throw new Error(`directory is missing: ${target}`)
        return { path: await openVscode(target), sessionId: String(sessionId), branch: found.task.branch }
      }
      if (found.task.phase === 'completed' || found.task.phase === 'archived') {
        const switched = await switchCanonicalToTaskBranch(workspace, found.task.branch)
        if (!switched.ok) {
          throw cleanupError(switched.code ?? 'branch_switch_failed', switched.message ?? 'could not switch branch', 409)
        }
        return {
          path: await openVscode(workspace.path),
          sessionId: String(sessionId),
          branch: found.task.branch,
          switched: switched.switched === true,
          previousBranch: switched.previousBranch ?? null,
        }
      }
      const worktree = await ensureTaskWorktree(workspace.id, sessionId)
      const target = worktree ?? found.record.path ?? workspace.path
      if (!existsSync(target)) throw new Error(`directory is missing: ${target}`)
      return {
        path: await openVscode(target),
        sessionId: String(sessionId),
        branch: found.task.branch,
        switched: false,
        mode: samePath(target, workspace.path) ? 'workspace' : 'runtime',
      }
    }
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    if (!existsSync(workspace.path)) throw new Error(`directory is missing: ${workspace.path}`)
    return { path: await openVscode(workspace.path), workspaceId: String(workspace.id) }
  }

  /** Human title for a task used by commit messages and review requests. */
  function taskDisplayTitle(task) {
    if (typeof task.goal === 'string' && task.goal.trim() !== '') return task.goal.trim().slice(0, 120)
    try {
      const session = ctx.get('sessions')?.get(task.currentSessionId)
      const text = session === undefined ? '' : firstUserMessageText(session)
      if (text !== '') return text.split(/\r?\n/).find(line => line.trim() !== '')?.trim().slice(0, 120) || task.branch
    } catch { /* title is best-effort */ }
    return task.branch || 'Task'
  }

  /** GitLab API base URL for a parsed remote. */
  function gitlabApiBase(info) {
    return `${info?.protocol === 'http' ? 'http' : 'https'}://${info?.hostPort || info?.host}/api/v4`
  }

  /** GitLab REST request. */
  async function gitlabRequest(apiBase, pathname, init = {}) {
    const token = await resolveGitlabToken()
    if (token === '') {
      const error = new Error('GitLab token is not configured; set it in the plugin configuration or GITLAB_TOKEN')
      error.code = 'gitlab-not-configured'
      throw error
    }
    const timeout = AbortSignal.timeout(GITHUB_TIMEOUT_MS)
    const signal = init.signal === undefined
      ? timeout
      : (typeof AbortSignal.any === 'function' ? AbortSignal.any([init.signal, timeout]) : init.signal)
    const response = await fetch(`${apiBase}${pathname}`, {
      ...init,
      signal,
      headers: {
        accept: 'application/json',
        'private-token': token,
        ...(init.headers ?? {}),
      },
    })
    const text = await response.text()
    let body
    try {
      body = text === '' ? undefined : JSON.parse(text)
    } catch {
      body = text
    }
    return { status: response.status, ok: response.ok, body }
  }

  /** Map GitHub/GitLab review payloads to the shared durable record shape. */
  function githubReviewRecord(pr, details) {
    const merged = pr.merged === true || (pr.merged_at !== undefined && pr.merged_at !== null)
    return {
      provider: 'github',
      repository: details.repository,
      number: Number(pr.number),
      url: String(pr.html_url ?? ''),
      state: merged ? 'merged' : pr.state === 'open' ? 'open' : pr.state === 'closed' ? 'closed' : 'unknown',
      headBranch: details.headBranch,
      baseBranch: details.baseBranch,
      headSha: typeof pr.head?.sha === 'string' ? pr.head.sha : details.headSha,
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    }
  }

  function gitlabReviewRecord(mr, details) {
    const merged = mr.merged_at !== undefined && mr.merged_at !== null || mr.state === 'merged'
    return {
      provider: 'gitlab',
      repository: details.repository,
      number: Number(mr.iid),
      url: String(mr.web_url ?? ''),
      state: merged ? 'merged' : mr.state === 'opened' ? 'open' : mr.state === 'closed' ? 'closed' : 'unknown',
      headBranch: details.headBranch,
      baseBranch: details.baseBranch,
      headSha: typeof mr.sha === 'string' ? mr.sha : details.headSha,
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
      apiBase: details.apiBase,
    }
  }

  /** Uniform provider contract used by completion, retry, polling and archive refresh. */
  const reviewProviders = {
    github: {
      kind: 'github',
      async findOpen({ info, headBranch, baseBranch }) {
        const head = `${info.owner}:${headBranch}`
        const listed = await githubRequest(`/repos/${encodeURIComponent(info.owner)}/${encodeURIComponent(info.repo)}/pulls?state=open&head=${encodeURIComponent(head)}&base=${encodeURIComponent(baseBranch)}`)
        if (!listed.ok || !Array.isArray(listed.body) || listed.body.length === 0) return null
        return githubReviewRecord(listed.body[0], { repository: info.fullName, headBranch, baseBranch })
      },
      async create({ info, headBranch, baseBranch, title, body }) {
        const created = await githubRequest(`/repos/${encodeURIComponent(info.owner)}/${encodeURIComponent(info.repo)}/pulls`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title, head: headBranch, base: baseBranch, body }),
        })
        if (!created.ok || created.body === undefined) {
          throw new Error(`GitHub pull request creation failed (${created.status}): ${created.body?.message ?? JSON.stringify(created.body)}`)
        }
        return githubReviewRecord(created.body, { repository: info.fullName, headBranch, baseBranch })
      },
      async refresh(review) {
        const segments = String(review.repository ?? '').split('/')
        if (segments.length !== 2) return { ...review, lastError: 'invalid GitHub repository', lastSyncedAt: new Date().toISOString() }
        const [owner, repo] = segments
        const response = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${encodeURIComponent(review.number)}`)
        if (!response.ok || response.body === undefined) {
          return { ...review, lastError: `GitHub PR lookup failed (${response.status})`, lastSyncedAt: new Date().toISOString() }
        }
        return githubReviewRecord(response.body, {
          repository: review.repository,
          headBranch: review.headBranch,
          baseBranch: review.baseBranch,
          headSha: review.headSha,
        })
      },
    },
    gitlab: {
      kind: 'gitlab',
      async findOpen({ info, apiBase, headBranch, baseBranch }) {
        const project = encodeURIComponent(info.fullName)
        const query = new URLSearchParams({ state: 'opened', source_branch: headBranch, target_branch: baseBranch, per_page: '20' })
        const listed = await gitlabRequest(apiBase, `/projects/${project}/merge_requests?${query.toString()}`)
        if (!listed.ok || !Array.isArray(listed.body) || listed.body.length === 0) return null
        return gitlabReviewRecord(listed.body[0], { repository: info.fullName, headBranch, baseBranch, apiBase })
      },
      async create({ info, apiBase, headBranch, baseBranch, title, body }) {
        const project = encodeURIComponent(info.fullName)
        const created = await gitlabRequest(apiBase, `/projects/${project}/merge_requests`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ source_branch: headBranch, target_branch: baseBranch, title, description: body }),
        })
        if (!created.ok || created.body === undefined) {
          throw new Error(`GitLab merge request creation failed (${created.status}): ${created.body?.message ?? JSON.stringify(created.body)}`)
        }
        return gitlabReviewRecord(created.body, { repository: info.fullName, headBranch, baseBranch, apiBase })
      },
      async refresh(review) {
        if (typeof review.apiBase !== 'string' || review.apiBase === '') {
          return { ...review, lastError: 'GitLab API base is missing', lastSyncedAt: new Date().toISOString() }
        }
        const project = encodeURIComponent(review.repository)
        const response = await gitlabRequest(review.apiBase, `/projects/${project}/merge_requests/${encodeURIComponent(review.number)}`)
        if (!response.ok || response.body === undefined) {
          return { ...review, lastError: `GitLab MR lookup failed (${response.status})`, lastSyncedAt: new Date().toISOString() }
        }
        return gitlabReviewRecord(response.body, {
          repository: review.repository,
          headBranch: review.headBranch,
          baseBranch: review.baseBranch,
          headSha: review.headSha,
          apiBase: review.apiBase,
        })
      },
    },
  }

  /** Return the provider for a remote or a structured unsupported-provider error. */
  function reviewProviderForRemote(info) {
    if (info?.kind === 'github' || info?.kind === 'gitlab') return reviewProviders[info.kind]
    const error = new Error('当前远端不支持自动创建审查请求（支持 GitHub Pull Request 与 GitLab Merge Request）')
    error.code = 'review_provider_unavailable'
    throw error
  }

  /** Verify provider availability and credentials before a workspace enables auto-review. */
  async function reviewAvailability(info) {
    if (info?.kind !== 'github' && info?.kind !== 'gitlab') {
      return { ok: false, code: 'review_provider_unavailable', message: '当前远端不支持自动创建审查请求；需要 GitHub 或 GitLab 远端' }
    }
    const token = info.kind === 'gitlab' ? await resolveGitlabToken() : await resolveGithubToken()
    if (token === '') {
      const label = info.kind === 'gitlab' ? 'GitLab' : 'GitHub'
      return { ok: false, code: `${info.kind}-not-configured`, message: `${label} token is not configured` }
    }
    return { ok: true, provider: info.kind }
  }

  /** Ensure the workspace's provider has a valid token for review automation. */
  async function assertReviewToken(info) {
    const availability = await reviewAvailability(info)
    if (!availability.ok) {
      throw cleanupError(
        availability.code,
        availability.message,
        String(availability.code).endsWith('-not-configured') ? 400 : 409,
      )
    }
  }

  /** Fetch the current review state through the provider recorded on the task. */
  async function refreshReviewRecord(review) {
    if (review === null || review === undefined) return review
    const provider = reviewProviders[review.provider]
    if (provider === undefined) return { ...review, lastSyncedAt: new Date().toISOString() }
    return provider.refresh(review)
  }

  /** Create or reuse the open review request for a completed task (GitHub PR or GitLab MR). */
  async function ensureReviewRequest(workspace, task, baseBranch) {
    const remote = await remoteUrl(workspace.path)
    const info = parseRemoteInfo(remote)
    const provider = reviewProviderForRemote(info)
    await assertReviewToken(info)
    const request = {
      info,
      apiBase: info.kind === 'gitlab' ? gitlabApiBase(info) : undefined,
      headBranch: task.branch,
      baseBranch,
      title: taskDisplayTitle(task),
      body: [
        `Automated review request for task \`${task.taskId}\`.`,
        '',
        `Branch: \`${task.branch}\` → \`${baseBranch}\``,
        '',
        'Created by dsh-dafeiyu-workspace when the task was completed. This request is never merged automatically.',
      ].join('\n'),
    }
    const existing = await provider.findOpen(request)
    if (existing !== null) return existing
    try {
      return await provider.create(request)
    } catch (error) {
      // A concurrent caller may have created the request between findOpen and create.
      const raced = await provider.findOpen(request).catch(() => null)
      if (raced !== null) return raced
      throw error
    }
  }

  /** Remove a completed task's hidden runtime worktree, without touching canonical workspace files. */
  async function removeRuntimeWorktreeForCompletion(workspace, task) {
    const worktree = task.worktreePath
    if (typeof worktree !== 'string' || worktree === '' || !existsSync(worktree)) return { removed: true, skipped: true }
    if (samePath(worktree, workspace.path)) return { removed: true, skipped: true, canonical: true }
    const status = await gitWorktreeStatus(worktree)
    if (status.dirty) {
      throw cleanupError('dirty_worktree', `worktree has uncommitted changes: ${status.files.slice(0, 5).join(', ')}`, 409)
    }
    const result = await git(workspace.path, ['worktree', 'remove', worktree])
    if (!result.ok) {
      await git(workspace.path, ['worktree', 'prune'])
      if (!existsSync(worktree)) return { removed: true }
      throw cleanupError('worktree_remove_failed', `git worktree remove failed: ${result.err || result.out || 'git failed'}`, 500)
    }
    await git(workspace.path, ['worktree', 'prune'])
    return { removed: true }
  }

  const COMMIT_PLAN_TTL_MS = 5 * 60_000
  const commitPlans = new Map()

  /** Issue a bound, short-lived confirmation token from a completion preview. */
  function issueCommitPlan(snapshot) {
    const now = Date.now()
    for (const [token, plan] of commitPlans) if (now - plan.at > COMMIT_PLAN_TTL_MS) commitPlans.delete(token)
    if (commitPlans.size >= 200) {
      const oldest = [...commitPlans.entries()].sort((left, right) => left[1].at - right[1].at)[0]
      if (oldest !== undefined) commitPlans.delete(oldest[0])
    }
    const token = randomUUID()
    commitPlans.set(token, { ...snapshot, at: now })
    return token
  }

  /** Whether a token still describes the same task/worktree state as the preview. */
  function commitPlanMatches(token, snapshot) {
    const plan = commitPlans.get(String(token))
    if (plan === undefined) return false
    if (Date.now() - plan.at > COMMIT_PLAN_TTL_MS) { commitPlans.delete(String(token)); return false }
    return plan.taskId === snapshot.taskId
      && plan.branch === snapshot.branch
      && plan.worktree === snapshot.worktree
      && plan.head === snapshot.head
      && plan.status === snapshot.status
  }

  /** Record a review attempt failure on the task without pretending a review exists. */
  async function recordTaskReviewFailure(taskId, message) {
    await withState(st => {
      for (const record of Object.values(st.workspaces)) {
        for (const task of Object.values(record.tasks ?? {})) {
          if (String(task.taskId) !== String(taskId)) continue
          task.reviewError = message
          task.reviewLastAttemptAt = new Date().toISOString()
        }
      }
    })
  }

  /**
   * Explicit task completion. Runs a confirmation preview, commits the runtime
   * worktree to the task branch, pushes first (when auto-review is on), then
   * creates or reuses the review request before releasing the worktree.
   */
  async function completeTask(sessionId, options = {}) {
    await ensureStateLoaded()
    const initial = findTask(sessionId)
    if (initial === undefined) throw cleanupError('unknown_task', `unknown task: ${sessionId}`, 404)
    const workspaceId = String(initial.record.workspaceId)
    const taskId = String(initial.task.taskId)
    if (options.dryRun === true) return completeTaskCore(workspaceId, taskId, options)
    return withTaskChain(taskId, () => withWorkspaceChain(workspaceId, () => completeTaskCore(workspaceId, taskId, { ...options, __locked: true })))
  }

  async function completeTaskCore(workspaceId, taskId, options = {}) {
    await ensureStateLoaded()
    const found = findTaskById(taskId)
    if (found === undefined) throw cleanupError('unknown_task', `unknown task: ${taskId}`, 404)
    const record = found.record
    const task = found.task
    const sessionId = String(task.currentSessionId ?? task.sessionId ?? '')
    if (!taskEnabled(record)) throw cleanupError('not_task_workspace', '该工作区未启用任务分支', 400)
    if (task.deletedAt) throw cleanupError('task_deleted', '任务已删除', 400)
    if (task.phase === 'archived' || task.phase === 'archiving') throw cleanupError('task_archived', '任务已归档，不能再完成任务', 400)
    if (task.phase === 'completed') {
      const alreadyReview = task.review === null || task.review === undefined ? null : task.review
      return { ok: true, alreadyCompleted: true, taskId: task.taskId, phase: task.phase, review: alreadyReview, reviewError: task.reviewError ?? null }
    }
    const workspace = ctx.workspaceRegistry.get(record.workspaceId)
    if (workspace === undefined) throw cleanupError('workspace_missing', '工作区不存在或尚未注册', 404)
    // A running turn or a pending approval/question must not be committed under.
    await assertSessionIdle(sessionId)
    let worktree = task.worktreePath
    if (typeof worktree !== 'string' || worktree === '' || !existsSync(worktree)) {
      worktree = await ensureTaskWorktree(workspace.id, sessionId, options.__locked === true ? { locked: true, rethrow: true } : { rethrow: true })
    }
    if (typeof worktree !== 'string' || worktree === '' || !existsSync(worktree)) {
      throw cleanupError('worktree_missing', task.error ?? '找不到任务的运行 worktree', 409)
    }
    const current = await git(worktree, ['branch', '--show-current'])
    if (!current.ok || current.out !== task.branch) {
      throw cleanupError('wrong_branch', `任务 worktree 当前不在 ${task.branch} 上`, 409)
    }
    const status = await gitWorktreeStatus(worktree)
    const head = await git(worktree, ['rev-parse', 'HEAD'])
    const headSha = head.ok ? head.out : ''
    const porcelain = await git(worktree, ['status', '--porcelain'])
    const statusText = porcelain.ok ? porcelain.out : ''
    const baseBranch = task.baseBranch || await detectDefaultBranch(workspace.path)
    const snapshot = { taskId: String(task.taskId), branch: task.branch, worktree, head: headSha, status: statusText }

    if (options.dryRun === true) {
      const diffPreview = await git(worktree, ['diff', '--name-only', `${baseBranch}...${task.branch}`])
      const changed = diffPreview.ok ? diffPreview.out.trim() !== '' : undefined
      return {
        ok: true,
        dryRun: true,
        taskId: task.taskId,
        branch: task.branch,
        phase: task.phase,
        dirty: status.dirty,
        files: status.files,
        commitPlanToken: issueCommitPlan(snapshot),
        changed,
        baseBranch,
      }
    }

    if (status.dirty && options.confirmDirty !== true) {
      throw cleanupError('dirty_worktree', `任务 worktree 有未提交修改：${status.files.slice(0, 12).join(', ')}。确认后再完成任务。`, 409)
    }
    const suppliedToken = options.commitPlanToken === undefined || options.commitPlanToken === null ? '' : String(options.commitPlanToken)
    if (suppliedToken !== '') {
      if (!commitPlanMatches(suppliedToken, snapshot)) {
        throw cleanupError('stale_preflight', '完成预检已过期（worktree 或 HEAD 已变化），请刷新后重新确认', 409)
      }
      commitPlans.delete(suppliedToken)
    } else if (status.dirty) {
      throw cleanupError('stale_preflight', '完成任务前需要先预检并确认提交计划，请刷新后重试', 409)
    }

    let committed = false
    if (status.dirty) {
      await ensureIdentity(worktree)
      const added = await git(worktree, ['add', '-A'])
      if (!added.ok) throw cleanupError('commit_failed', `git add failed: ${added.err || added.out || 'git failed'}`, 500)
      const title = taskDisplayTitle(task)
      const commit = await git(worktree, ['commit', '-m', `chore(task): ${title}`])
      if (!commit.ok && !/nothing to commit|no changes added/i.test(`${commit.err}\n${commit.out}`)) {
        throw cleanupError('commit_failed', `git commit failed: ${commit.err || commit.out || 'git failed'}`, 500)
      }
      committed = commit.ok
    }
    const diff = await git(worktree, ['diff', '--name-only', `${baseBranch}...${task.branch}`])
    const changed = diff.ok && diff.out.trim() !== ''
    let review = task.review ?? null
    let reviewError = null
    const autoReviewEnabled = record.managed === true && record.autoReviewEnabled === true
    if (autoReviewEnabled && changed) {
      const remote = await remoteUrl(workspace.path)
      const remoteInfo = remote === undefined ? undefined : parseRemoteInfo(remote)
      await assertReviewToken(remoteInfo)
      const token = await resolveGitTokenForRemoteValue(remote)
      const pushed = await pushBranch(worktree, task.branch, token)
      if (!pushed.ok) {
        throw cleanupError('push_failed', `推送任务分支失败，任务保持 active 且保留 worktree：${pushed.error ?? 'git push failed'}`, 502)
      }
      try {
        review = await ensureReviewRequest(workspace, task, baseBranch)
      } catch (error) {
        reviewError = error instanceof Error ? error.message : String(error)
        ctx.logger.warn(`workspace-calendar: review request failed for ${task.taskId}: ${reviewError}`)
      }
    }
    const removed = await removeRuntimeWorktreeForCompletion(workspace, task)
    const now = new Date().toISOString()
    const merged = review?.state === 'merged'
    const savedReview = review
    await withState(st => {
      const currentRecord = st.workspaces[String(record.workspaceId)]
      const target = currentRecord?.tasks?.[String(sessionId)]
      if (target === undefined) return
      target.phase = 'completed'
      target.completedAt = now
      target.completedHead = headSha
      target.baseBranch = baseBranch
      target.worktreePath = null
      target.prepare = null
      target.review = savedReview
      target.reviewError = reviewError
      target.reviewLastAttemptAt = changed && autoReviewEnabled ? now : target.reviewLastAttemptAt ?? null
      target.merge = merged
        ? { state: 'merged', detectedBy: 'provider', at: now }
        : { state: 'unmerged' }
    })
    return {
      ok: true,
      taskId: task.taskId,
      phase: 'completed',
      branch: task.branch,
      changed,
      committed,
      review: savedReview,
      reviewError,
      worktreeRemoved: removed.removed === true,
      switchedMessage: autoReviewEnabled && changed && reviewError !== null
        ? '完成并提交成功，但审查请求创建失败；请修复后重试。'
        : null,
    }
  }

  /** Retry push + create/reuse the review request for an already completed task. */
  async function retryReviewRequest(sessionId) {
    await ensureStateLoaded()
    const initial = findTask(sessionId)
    if (initial === undefined) throw cleanupError('unknown_task', `unknown task: ${sessionId}`, 404)
    const workspaceId = String(initial.record.workspaceId)
    const taskId = String(initial.task.taskId)
    return withTaskChain(taskId, () => withWorkspaceChain(workspaceId, async () => {
      const found = findTaskById(taskId)
      if (found === undefined) throw cleanupError('unknown_task', `unknown task: ${sessionId}`, 404)
      const record = found.record
      const task = found.task
      if (!taskEnabled(record)) throw cleanupError('not_task_workspace', '该工作区未启用任务分支', 400)
      if (record.managed !== true) throw cleanupError('not_managed', '自动创建审查请求仅适用于大肥鱼工作区', 400)
      if (task.deletedAt) throw cleanupError('task_deleted', '任务已删除', 400)
      if (task.phase === 'archived' || task.phase === 'archiving') throw cleanupError('task_archived', '任务已归档，不能再创建审查请求', 400)
      if (task.phase !== 'completed') throw cleanupError('not_completed', '只有已完成的任务可以重试创建审查请求', 409)
      const workspace = ctx.workspaceRegistry.get(record.workspaceId)
      if (workspace === undefined) throw cleanupError('workspace_missing', '工作区不存在或尚未注册', 404)
      const baseBranch = task.baseBranch || await detectDefaultBranch(workspace.path)
      const diff = await git(workspace.path, ['diff', '--name-only', `${baseBranch}...${task.branch}`])
      if (!diff.ok) throw cleanupError('git_failed', `无法比较任务分支与基线：${diff.err || diff.out || 'git diff failed'}`, 500)
      const changed = diff.out.trim() !== ''
      if (!changed) {
        await recordTaskReviewFailure(taskId, '没有相对基线的代码改动，不会创建空审查请求')
        return { ok: true, taskId: task.taskId, review: task.review ?? null, reviewError: '没有相对基线的代码改动，不会创建空审查请求' }
      }
      const remote = await remoteUrl(workspace.path)
      const info = remote === undefined ? undefined : parseRemoteInfo(remote)
      try {
        await assertReviewToken(info)
      } catch (error) {
        await recordTaskReviewFailure(taskId, error instanceof Error ? error.message : String(error))
        throw error
      }
      const token = await resolveGitTokenForRemoteValue(remote)
      const pushed = await pushBranch(workspace.path, task.branch, token)
      if (!pushed.ok) {
        const message = `git push failed: ${pushed.error ?? 'git push failed'}`
        await recordTaskReviewFailure(taskId, `推送任务分支失败：${message}`)
        throw cleanupError('push_failed', `推送任务分支失败：${message}`, 502)
      }
      try {
        const review = await ensureReviewRequest(workspace, task, baseBranch)
        await withState(st => {
          for (const currentRecord of Object.values(st.workspaces)) {
            for (const currentTask of Object.values(currentRecord.tasks ?? {})) {
              if (String(currentTask.taskId) !== String(task.taskId)) continue
              currentTask.review = review
              currentTask.reviewError = null
              currentTask.reviewLastAttemptAt = new Date().toISOString()
              currentTask.merge = review.state === 'merged'
                ? { state: 'merged', detectedBy: 'provider', at: new Date().toISOString() }
                : { state: 'unmerged' }
            }
          }
        })
        return { ok: true, taskId: task.taskId, review, reviewError: null }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        await recordTaskReviewFailure(taskId, message)
        ctx.logger.warn(`workspace-calendar: review retry failed for ${task.taskId}: ${message}`)
        return { ok: true, taskId: task.taskId, review: task.review ?? null, reviewError: message }
      }
    }))
  }

  /** Build a detailed, read-only confirmation for final task archival. */
  async function previewArchiveTask(sessionId) {
    await ensureStateLoaded()
    const found = findTask(String(sessionId))
    if (found === undefined) throw cleanupError('unknown_task', `unknown task: ${sessionId}`, 404)
    const workspace = ctx.workspaceRegistry.get(found.record.workspaceId)
    if (workspace === undefined) throw cleanupError('workspace_missing', '工作区不存在或尚未注册', 404)
    const record = found.record
    const task = found.task
    if (!taskEnabled(record)) throw cleanupError('not_task_workspace', '该工作区未启用任务分支', 400)
    if (task.deletedAt) throw cleanupError('task_deleted', '任务已删除', 400)
    const info = await inspectCleanup(workspace.id, sessionId, { allowUnarchived: true })
    const blockers = info.blockers.filter(blocker => blocker.code !== 'task-not-archived')
    const pushBlocker = (code, message) => {
      if (!blockers.some(item => item.code === code)) blockers.push({ code, message })
    }
    if (task.phase !== 'active' && task.phase !== 'completed' && task.phase !== 'archiving') {
      pushBlocker('not_completed', '只有进行中或已完成的任务才能归档')
    }
    if (task.phase === 'active' || task.phase === 'completed') {
      try {
        await assertSessionIdle(task.currentSessionId ?? sessionId)
      } catch (error) {
        pushBlocker(String(error?.code ?? 'active_turn').replace(/^workspace-calendar\//, ''), error instanceof Error ? error.message : String(error))
      }
    }
    if (info.branch.sharedBy.length > 0) pushBlocker('branch_shared', `任务分支仍被 ${info.branch.sharedBy.length} 个其他任务共享`)
    if (info.worktree.sharedBy.length > 0) pushBlocker('worktree_shared', `任务 worktree 仍被 ${info.worktree.sharedBy.length} 个其他任务使用`)
    if (info.worktree.dirty) pushBlocker('dirty_worktree', '任务 worktree 有未提交修改，不能归档；请先提交或清理')
    const merged = task.review?.state === 'merged' || info.branch.mergedIntoDefault === true
    const normalizedBlockers = blockers
    return {
      ok: true,
      dryRun: true,
      task: {
        taskId: task.taskId,
        sessionId: String(sessionId),
        title: taskDisplayTitle(task),
        branch: task.branch,
        baseBranch: info.branch.defaultBranch,
        phase: task.phase,
      },
      baseBranch: info.branch.defaultBranch,
      branch: info.branch,
      worktree: info.worktree,
      remote: info.remote,
      merged,
      requiresDiscardUnmerged: !merged,
      blockers: normalizedBlockers,
      warnings: info.warnings.filter(warning => !normalizedBlockers.some(blocker => blocker.code === warning.code)),
      canArchive: normalizedBlockers.length === 0 && merged,
      canDiscardUnmerged: normalizedBlockers.length === 0 && !merged,
    }
  }

  /** Build a detailed, read-only confirmation for final workspace archival. */
  async function previewWorkspaceArchive(workspaceId) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw cleanupError('workspace_missing', '工作区不存在或尚未注册', 404)
    const record = state.workspaces[String(workspace.id)]
    if (!taskEnabled(record)) throw cleanupError('not_task_workspace', '该工作区未启用任务分支', 400)
    const defaultBranch = await detectDefaultBranch(workspace.path)
    const branches = existsSync(workspace.path) ? await listBranches(workspace.path) : []
    const taskRecords = Object.values(record.tasks ?? {}).filter(task => !task.deletedAt)
    const pending = taskRecords.filter(task => task.phase !== 'archived')
    const pluginBranchNames = new Set(taskRecords.map(task => task.branch).filter(branch => typeof branch === 'string' && branch !== ''))
    const branchesToDelete = branches.filter(branch => branch !== defaultBranch && pluginBranchNames.has(branch))
    const userBranches = branches.filter(branch => branch !== defaultBranch && !pluginBranchNames.has(branch))
    const worktreePaths = [...new Set(taskRecords
      .map(task => task.worktreePath)
      .filter(value => typeof value === 'string' && value !== '' && existsSync(value)))]
    const status = existsSync(workspace.path) ? await gitWorktreeStatus(workspace.path) : { dirty: false, files: [], operation: null }
    const blockers = []
    const warnings = []
    if (record.lifecycle === 'archived') blockers.push({ code: 'already_archived', message: '工作区已经归档' })
    if (pending.length > 0) blockers.push({ code: 'tasks_unfinished', message: `还有 ${pending.length} 个任务未归档` })
    if (status.dirty || status.operation !== null || !existsSync(workspace.path)) {
      blockers.push({ code: 'dirty_worktree', message: status.operation === null ? '规范工作目录有未提交修改或路径不存在' : `规范工作目录正在进行 ${status.operation}` })
    }
    if (worktreePaths.length > 0) {
      blockers.push({ code: 'worktrees_remaining', message: `仍有 ${worktreePaths.length} 个任务 worktree 尚未清理` })
    }
    if (userBranches.length > 0) {
      warnings.push({ code: 'user-branches-kept', message: `${userBranches.length} 个由用户创建的本地分支不会被删除`, branches: userBranches })
    }
    return {
      ok: true,
      dryRun: true,
      workspace: { workspaceId: String(workspace.id), title: workspace.title },
      baseBranch: defaultBranch,
      taskCount: taskRecords.length,
      archivedTaskCount: taskRecords.length - pending.length,
      pendingTasks: pending.map(task => ({ taskId: task.taskId, branch: task.branch, phase: task.phase })),
      branches: branchesToDelete,
      branchesToDelete,
      userBranches,
      userBranchCount: userBranches.length,
      worktrees: worktreePaths,
      blockers,
      warnings,
      requiresDiscardBranches: blockers.length === 0 && branchesToDelete.length > 0,
      canFinalize: blockers.length === 0 && branchesToDelete.length === 0,
      canDiscardBranches: blockers.length === 0 && branchesToDelete.length > 0,
    }
  }

  const ARCHIVE_RETRY_DELAYS_MS = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000, 2 * 60 * 60_000]

  /** Finalise one completed task: refresh its review state, then remove its worktree and branches. */
  async function archiveTaskFinal(sessionId, options = {}) {
    await ensureStateLoaded()
    const initial = findTask(sessionId)
    if (initial === undefined) throw cleanupError('unknown_task', `unknown task: ${sessionId}`, 404)
    const workspaceId = String(initial.record.workspaceId)
    const taskId = String(initial.task.taskId)
    return withTaskChain(taskId, () => withWorkspaceChain(workspaceId, () => archiveTaskFinalCore(workspaceId, taskId, options)))
  }

  async function archiveTaskFinalCore(workspaceId, taskId, options = {}) {
    await ensureStateLoaded()
    const found = findTaskById(taskId)
    if (found === undefined) throw cleanupError('unknown_task', `unknown task: ${taskId}`, 404)
    const record = found.record
    const task = found.task
    const sessionId = String(task.currentSessionId ?? task.sessionId ?? '')
    const workspace = ctx.workspaceRegistry.get(record.workspaceId)
    if (workspace === undefined) throw cleanupError('workspace_missing', '工作区不存在或尚未注册', 404)
    if (!taskEnabled(record)) throw cleanupError('not_task_workspace', '该工作区未启用任务分支', 400)
    if (task.phase === 'archived') return { ok: true, alreadyArchived: true, taskId: task.taskId, branch: task.branch }
    if (task.phase !== 'active' && task.phase !== 'completed' && task.phase !== 'archiving') {
      throw cleanupError('not_completed', '只有进行中或已完成的任务才能归档', 409)
    }
    const savedArchive = task.archive !== undefined && task.archive !== null && typeof task.archive === 'object' ? task.archive : null
    const discardUnmerged = options.discardUnmerged === true || savedArchive?.discardUnmerged === true
    const attempts = Number.isInteger(savedArchive?.attempts) ? savedArchive.attempts : 0
    // A task that has not entered archiving must also be idle; retry runs already
    // passed this gate and the session may be archived now.
    if (task.phase === 'active' || task.phase === 'completed') await assertSessionIdle(sessionId)
    let review = task.review ?? null
    let reviewError = null
    if (review !== null && (review.state === 'open' || review.state === 'unknown')) {
      try { review = await refreshReviewRecord(review) } catch (error) { reviewError = error instanceof Error ? error.message : String(error) }
    }
    const baseBranch = task.baseBranch || await detectDefaultBranch(workspace.path)
    const ancestry = await branchMergeInfo(workspace.path, task.branch, baseBranch)
    const providerMerged = review?.state === 'merged'
    if (!providerMerged && !ancestry.merged && discardUnmerged !== true) {
      throw cleanupError('branch_unmerged', `任务分支 ${task.branch} 尚未合并到 ${baseBranch}。请先合并，或明确选择放弃改动后归档。`, 409)
    }
    const currentBranch = await git(workspace.path, ['branch', '--show-current'])
    if (currentBranch.ok && currentBranch.out === task.branch) {
      const canonicalStatus = await gitWorktreeStatus(workspace.path)
      if (canonicalStatus.operation !== null || canonicalStatus.dirty) {
        throw cleanupError('dirty_worktree', '工作区当前在该任务分支上且有未提交修改（或处于 Git 操作中），不能归档', 409)
      }
    }
    if (task.worktreePath && existsSync(task.worktreePath) && !samePath(task.worktreePath, workspace.path)) {
      const runtimeStatus = await gitWorktreeStatus(task.worktreePath)
      if (runtimeStatus.dirty) throw cleanupError('dirty_worktree', '任务 worktree 仍有未提交修改，不能归档', 409)
    }
    const now = new Date().toISOString()
    const startedAt = typeof savedArchive?.startedAt === 'string' ? savedArchive.startedAt : now
    await withState(st => {
      const target = st.workspaces[String(record.workspaceId)]?.tasks?.[String(sessionId)]
      if (target === undefined) return
      target.archivedAt = target.archivedAt ?? now
      target.phase = 'archiving'
      if (review !== null) target.review = review
      target.reviewError = reviewError ?? target.reviewError ?? null
      target.merge = providerMerged || ancestry.merged
        ? { state: 'merged', detectedBy: providerMerged ? 'provider' : 'ancestry', at: now }
        : target.merge ?? { state: 'unmerged' }
      target.baseBranch = baseBranch
      target.archive = {
        ...(target.archive ?? {}),
        state: 'running',
        attempts,
        lastError: null,
        retryAt: null,
        discardUnmerged,
        startedAt,
        updatedAt: now,
      }
    })
    try {
      await ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: could not hide archived task session ${sessionId}: ${String(error)}`)
    }
    try {
      const info = await inspectCleanup(workspace.id, sessionId)
      if (!info.canDelete) {
        const blocker = info.blockers[0]
        throw cleanupError(blocker?.code ?? 'cannot_archive', blocker?.message ?? 'task cannot be archived', 409)
      }
      if (info.branch.sharedBy.length > 0) {
        throw cleanupError('branch_shared', `任务分支 ${task.branch} 仍被其他任务共享，不能归档`, 409)
      }
      if (info.worktree.sharedBy.length > 0) {
        throw cleanupError('worktree_shared', '任务 worktree 仍被其他任务使用，不能归档', 409)
      }
      const worktreeWasPresent = info.worktree.exists && !info.worktree.isMainWorktree
      const worktreeResult = await removeTaskWorktree(workspace, info, false)
      if (worktreeWasPresent && worktreeResult.removed !== true) {
        throw cleanupError('cleanup_failed', '运行 worktree 尚未移除，将在后台重试', 500)
      }
      const remoteResult = await deleteTaskRemoteBranch(workspace, info, options.remoteBranches)
      const localResult = await deleteTaskBranch(workspace, info, providerMerged || discardUnmerged)
      if (!remoteResult.deleted) {
        throw cleanupError('cleanup_failed', remoteResult.pending?.lastError ?? remoteResult.error ?? '远端任务分支删除失败，将在后台重试', 502)
      }
      if (!localResult.deleted && await branchExists(workspace.path, task.branch)) {
        throw cleanupError('cleanup_failed', '本地任务分支未删除，将在后台重试', 500)
      }
      const completedAt = new Date().toISOString()
      await withState(st => {
        const target = st.workspaces[String(record.workspaceId)]?.tasks?.[String(sessionId)]
        if (target === undefined) return
        target.phase = 'archived'
        target.archivedAt = target.archivedAt ?? completedAt
        target.worktreePath = null
        target.cleanup = {
          state: 'done',
          pendingSteps: [],
          lastError: null,
          retryAt: null,
          at: completedAt,
        }
        target.archive = {
          ...(target.archive ?? {}),
          state: 'done',
          attempts: attempts + 1,
          lastError: null,
          retryAt: null,
          discardUnmerged,
          startedAt,
          updatedAt: completedAt,
          completedAt,
        }
      })
      return {
        ok: true,
        taskId: task.taskId,
        phase: 'archived',
        branch: task.branch,
        worktreeRemoved: worktreeResult.removed === true,
        localBranchDeleted: localResult.deleted === true,
        remoteBranchDeleted: remoteResult.deleted === true || remoteResult.skipped === true,
        remotePending: false,
        reviewError,
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const failedAt = new Date().toISOString()
      const nextAttempt = attempts + 1
      const delay = ARCHIVE_RETRY_DELAYS_MS[Math.min(nextAttempt - 1, ARCHIVE_RETRY_DELAYS_MS.length - 1)]
      const retryAt = new Date(Date.now() + delay).toISOString()
      await withState(st => {
        const target = st.workspaces[String(record.workspaceId)]?.tasks?.[String(sessionId)]
        if (target === undefined) return
        target.phase = 'archiving'
        target.archivedAt = target.archivedAt ?? failedAt
        target.archive = {
          ...(target.archive ?? {}),
          state: 'retry',
          attempts: nextAttempt,
          lastError: message,
          retryAt,
          discardUnmerged,
          startedAt,
          updatedAt: failedAt,
        }
        target.cleanup = {
          ...(target.cleanup ?? {}),
          state: 'retry',
          pendingSteps: Array.isArray(target.cleanup?.pendingSteps) && target.cleanup.pendingSteps.length > 0 ? target.cleanup.pendingSteps : ['archive-cleanup'],
          lastError: message,
          retryAt,
        }
      })
      throw error
    }
  }

  let archiveRetryRunning = false
  /** Retry partial archive cleanup from tick; never pretend an incomplete archive is complete. */
  async function retryArchivingTasks() {
    if (archiveRetryRunning) return
    archiveRetryRunning = true
    try {
      await ensureStateLoaded()
      const now = Date.now()
      const jobs = []
      for (const record of Object.values(state.workspaces)) {
        if (!taskEnabled(record)) continue
        for (const [sessionId, task] of Object.entries(record.tasks ?? {})) {
          if (task.deletedAt || task.phase !== 'archiving') continue
          if (task.archive?.state !== 'retry') continue
          const retryAt = Date.parse(task.archive.retryAt ?? '')
          if (Number.isFinite(retryAt) && retryAt > now) continue
          jobs.push({ sessionId, discardUnmerged: task.archive?.discardUnmerged === true })
        }
      }
      for (const job of jobs) {
        try {
          await archiveTaskFinal(job.sessionId, { discardUnmerged: job.discardUnmerged })
        } catch (error) {
          ctx.logger.warn(`workspace-calendar: archive cleanup retry failed for ${job.sessionId}: ${String(error)}`)
        }
      }
    } finally {
      archiveRetryRunning = false
    }
  }

  /** Finalise an entire workspace after all of its plugin tasks have been archived. */
  async function archiveWorkspaceFinal(workspaceId, options = {}) {
    await ensureStateLoaded()
    return withWorkspaceChain(workspaceId, () => archiveWorkspaceFinalCore(workspaceId, options))
  }

  async function archiveWorkspaceFinalCore(workspaceId, options = {}) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw cleanupError('workspace_missing', '工作区不存在或尚未注册', 404)
    const record = state.workspaces[String(workspace.id)]
    if (!taskEnabled(record)) throw cleanupError('not_task_workspace', '该工作区未启用任务分支', 400)
    if (record.lifecycle === 'archived') return { ok: true, alreadyArchived: true, workspaceId: String(workspace.id) }
    const active = Object.values(record.tasks ?? {}).filter(task => !task.deletedAt && task.phase !== 'archived')
    if (active.length > 0) {
      throw cleanupError('tasks_unfinished', `还有 ${active.length} 个任务未归档，不能归档整个工作区`, 409)
    }
    const status = await gitWorktreeStatus(workspace.path)
    if (status.dirty || status.operation !== null) throw cleanupError('dirty_worktree', '工作区有未提交修改或 Git 操作进行中，不能归档', 409)
    const branches = await listBranches(workspace.path)
    const leftover = []
    for (const branch of branches) {
      if (branch === await detectDefaultBranch(workspace.path)) continue
      const taskUses = Object.values(record.tasks ?? {}).some(task => task.branch === branch && task.branchCreatedByPlugin !== false)
      if (taskUses) leftover.push(branch)
    }
    if (leftover.length > 0 && options.discardBranches !== true) {
      throw cleanupError('branches_left', `仍有插件任务分支未清理：${leftover.join(', ')}`, 409)
    }
    if (leftover.length > 0) {
      for (const branch of leftover) await git(workspace.path, ['branch', '-D', branch])
    }
    const now = new Date().toISOString()
    await withState(st => {
      const current = st.workspaces[String(workspace.id)]
      if (current !== undefined) {
        current.lifecycle = 'archived'
        current.visibility = 'hidden'
        current.archivedAt = now
      }
    })
    return { ok: true, workspaceId: String(workspace.id), archivedAt: now, keptBranch: await detectDefaultBranch(workspace.path) }
  }

  /** Refresh GitHub state for open review requests (called opportunistically by polling). */
  let reviewRefreshRunning = false
  let reviewRefreshAt = 0
  async function refreshPendingReviews() {
    if (reviewRefreshRunning || Date.now() - reviewRefreshAt < TODO_SYNC_TTL_MS) return
    reviewRefreshRunning = true
    reviewRefreshAt = Date.now()
    try {
      await ensureStateLoaded()
      for (const record of Object.values(state.workspaces)) {
        for (const task of Object.values(record.tasks ?? {})) {
          if (task.review === null || task.review === undefined) continue
          if (task.review.state !== 'open' && task.review.state !== 'unknown') continue
          try {
            const updated = await refreshReviewRecord(task.review)
            await withState(st => {
              const target = st.workspaces[String(record.workspaceId)]?.tasks?.[task.currentSessionId]
              if (target === undefined) return
              target.review = updated
              if (updated.state === 'merged') {
                target.merge = { state: 'merged', detectedBy: 'provider', at: new Date().toISOString() }
              }
            })
          } catch (error) {
            ctx.logger.warn(`workspace-calendar: review refresh failed for ${task.taskId}: ${String(error)}`)
          }
        }
      }
    } finally {
      reviewRefreshRunning = false
    }
  }

  /** Enable task branches for a regular workspace; explicit init is the only way to add Git here. */
  async function enableTaskBranches(workspaceId, options = {}) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw cleanupError('workspace_missing', '工作区不存在或尚未注册', 404)
    const info = await workspaceGitInfo(workspace.path, { fresh: true })
    if (!info.hasGit) {
      if (options.initialize !== true) {
        throw cleanupError('not_git_repo', '该目录不是 Git 仓库；确认后可初始化仓库并启用任务分支', 409)
      }
      await initializeRepository(workspace.path)
    }
    const record = ensureWorkspaceRecord(state, workspace, false)
    await withState(st => {
      const current = ensureWorkspaceRecord(st, workspace, false)
      current.taskBranches = true
    })
    return { ok: true, workspaceId: String(workspaceId), taskBranches: true, initialized: !info.hasGit }
  }

  /** Push every branch of a workspace. */
  async function syncWorkspace(workspaceId, options = {}) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    const branches = await listBranches(workspace.path)
    const token = await resolveGitTokenForDirectory(workspace.path)
    const results = []
    let cancelled = false
    options.onProgress?.(0, branches.length)
    for (const branch of branches) {
      if (options.shouldCancel?.() === true) {
        cancelled = true
        break
      }
      results.push({ branch, ...(await pushBranch(workspace.path, branch, token)) })
      options.onProgress?.(results.length, branches.length)
    }
    if (!cancelled && state.workspaces[String(workspace.id)]?.managed === true) {
      await withState(st => {
        const record = st.workspaces[String(workspace.id)]
        if (record !== undefined) {
          record.gitStatus = results.every(item => item.ok || item.skipped) ? 'ok' : 'error'
          record.gitError = results.every(item => item.ok || item.skipped) ? null : (results.find(item => !item.ok)?.error ?? null)
        }
      })
    }
    return { workspaceId: String(workspace.id), branches: results, cancelled }
  }

  /** Remove finished background tasks after a short visibility window. */
  function pruneBackgroundTasks() {
    const now = Date.now()
    for (const [id, task] of backgroundTasks) {
      if (task.finishedAt === undefined || task.finishedAt === null) continue
      if (now - Date.parse(task.finishedAt) > 120_000) backgroundTasks.delete(id)
    }
  }

  /** Start a background sync task and return immediately. */
  async function startSyncTask(workspaceId) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw cleanupError('unknown-workspace', `unknown workspace: ${workspaceId}`, 404)
    const record = state.workspaces[String(workspace.id)]
    if (record?.managed !== true) throw cleanupError('workspace-not-managed', 'workspace is not a cloud workspace', 400)
    if (!existsSync(workspace.path)) throw cleanupError('workspace-path-missing', `workspace path is missing: ${workspace.path}`, 400)
    const active = [...backgroundTasks.values()].find(task => task.kind === 'sync' && String(task.workspaceId) === String(workspace.id) && (task.status === 'queued' || task.status === 'running'))
    if (active !== undefined) return { ok: true, taskId: active.id, alreadyRunning: true }
    const id = `sync:${workspace.id}:${randomUUID()}`
    const now = new Date().toISOString()
    const task = {
      id,
      kind: 'sync',
      workspaceId: String(workspace.id),
      title: workspace.title,
      status: 'queued',
      progress: { done: 0, total: 0 },
      startedAt: null,
      updatedAt: now,
      finishedAt: null,
      cancelRequested: false,
      cancelable: true,
      error: null,
    }
    backgroundTasks.set(id, task)
    void runSyncTask(workspace, task)
    return { ok: true, taskId: id, alreadyRunning: false }
  }

  /** Run a background sync task with progress and cancellation checks. */
  async function runSyncTask(workspace, task) {
    const now = () => new Date().toISOString()
    if (task.cancelRequested) {
      task.status = 'cancelled'
      task.finishedAt = now()
      task.updatedAt = task.finishedAt
      task.cancelable = false
      return
    }
    task.status = 'running'
    task.startedAt = now()
    task.updatedAt = task.startedAt
    try {
      const result = await syncWorkspace(workspace.id, {
        shouldCancel: () => task.cancelRequested === true,
        onProgress: (done, total) => {
          task.progress = { done, total }
          task.updatedAt = now()
        },
      })
      if (task.cancelRequested) {
        task.status = 'cancelled'
        task.error = null
      } else {
        const failures = (result.branches ?? []).filter(item => item.ok !== true && item.skipped !== true)
        task.status = failures.length > 0 ? 'failed' : 'done'
        task.error = failures.length > 0 ? (failures[0].error ?? 'sync failed') : null
      }
    } catch (error) {
      task.status = task.cancelRequested ? 'cancelled' : 'failed'
      task.error = task.cancelRequested ? null : String(error?.message ?? error)
    } finally {
      task.finishedAt = now()
      task.updatedAt = task.finishedAt
      task.cancelable = false
      pruneBackgroundTasks()
    }
  }

  /** Cancel one visible background task. */
  async function cancelBackgroundTask(taskId) {
    const id = String(taskId ?? '')
    if (id === '') throw cleanupError('unknown-background-task', 'taskId is required', 400)
    const syncTask = backgroundTasks.get(id)
    if (syncTask !== undefined) {
      syncTask.cancelRequested = true
      if (syncTask.status === 'queued' || syncTask.status === 'running') {
        syncTask.status = 'cancelled'
        syncTask.finishedAt = new Date().toISOString()
        syncTask.updatedAt = syncTask.finishedAt
        syncTask.cancelable = false
      }
      return { ok: true, taskId: id, cancelled: true }
    }
    if (id.startsWith('cleanup:')) {
      const [, workspaceId, sessionId, kind] = id.split(':')
      cancelledCleanup.add(id)
      await withState(st => {
        const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
        if (target?.cleanup === undefined || target.cleanup === null) return
        if (kind === 'remote') target.cleanup.remotePending = null
        if (kind === 'session') target.cleanup.sessionDeletePending = null
      })
      return { ok: true, taskId: id, cancelled: true }
    }
    if (id.startsWith('prepare:')) {
      const [, workspaceId, sessionId] = id.split(':')
      const meta = preparationMeta.get(sessionId)
      if (meta !== undefined) {
        meta.cancelRequested = true
        meta.status = 'cancelled'
      }
      preparationRetryAt.delete(sessionId)
      const workspace = ctx.workspaceRegistry.get(workspaceId)
      if (workspace !== undefined) {
        await withState(st => {
          const current = st.workspaces[workspaceId]
          if (current === undefined || current.managed !== true) return
          const task = ensureTaskRecord(st, workspace, sessionId, undefined)
          task.prepare = {
            ...(task.prepare ?? {}),
            status: 'cancelled',
            error: null,
            retryAt: null,
            finishedAt: new Date().toISOString(),
          }
        })
      }
      return { ok: true, taskId: id, cancelled: true }
    }
    throw cleanupError('unknown-background-task', `unknown background task: ${id}`, 404)
  }

  /** Visible background tasks for one workspace. */
  function backgroundTaskPayload(workspaceId) {
    pruneBackgroundTasks()
    const tasks = []
    for (const task of backgroundTasks.values()) {
      if (String(task.workspaceId) !== String(workspaceId)) continue
      tasks.push({ ...task })
    }
    const record = state.workspaces[String(workspaceId)]
    for (const [sessionId, task] of Object.entries(record?.tasks ?? {})) {
      const prep = task.prepare
      if (prep === undefined || prep === null || prep.status === 'ready' || prep.status === 'idle' || task.deletedAt) continue
      const meta = preparationMeta.get(sessionId)
      const running = meta !== undefined && meta.status === 'running'
      const status = running
        ? 'running'
        : prep.status === 'failed'
          ? 'failed'
          : prep.status === 'cancelled'
            ? 'cancelled'
            : 'queued'
      tasks.push({
        id: `prepare:${workspaceId}:${sessionId}`,
        kind: 'prepare',
        workspaceId: String(workspaceId),
        title: task.branch ?? sessionId,
        status,
        progress: { done: running ? 1 : 0, total: 2 },
        startedAt: prep.startedAt ?? null,
        updatedAt: prep.finishedAt ?? prep.startedAt ?? null,
        finishedAt: prep.status === 'failed' || prep.status === 'cancelled' ? (prep.finishedAt ?? null) : null,
        cancelable: running,
        retryable: !running,
        error: prep.error ?? null,
        nextRetryAt: prep.retryAt ?? null,
        detail: { branch: task.branch ?? null, sessionId },
      })
    }
    for (const [sessionId, task] of Object.entries(record?.tasks ?? {})) {
      if (!task.deletedAt || task.cleanup === undefined || task.cleanup === null) continue
      if (task.cleanup.remotePending) {
        const id = `cleanup:${workspaceId}:${sessionId}:remote`
        tasks.push({
          id,
          kind: 'remote-cleanup',
          workspaceId: String(workspaceId),
          title: task.branch ?? sessionId,
          status: cleanupRunning.has(id) ? 'running' : 'queued',
          progress: { done: 0, total: 1 },
          startedAt: task.cleanup.remotePending.at ?? null,
          updatedAt: task.cleanup.remotePending.at ?? null,
          finishedAt: null,
          cancelable: true,
          error: task.cleanup.remotePending.lastError ?? null,
          nextRetryAt: cleanupRetryAt.get(`${workspaceId}:${sessionId}`) ?? null,
          detail: { branch: task.branch ?? null, sessionId },
        })
      }
      if (task.cleanup.sessionDeletePending) {
        const id = `cleanup:${workspaceId}:${sessionId}:session`
        tasks.push({
          id,
          kind: 'session-cleanup',
          workspaceId: String(workspaceId),
          title: task.branch ?? sessionId,
          status: cleanupRunning.has(id) ? 'running' : 'queued',
          progress: { done: 0, total: 1 },
          startedAt: task.cleanup.sessionDeletePending.at ?? null,
          updatedAt: task.cleanup.sessionDeletePending.at ?? null,
          finishedAt: null,
          cancelable: true,
          error: task.cleanup.sessionDeletePending.lastError ?? null,
          nextRetryAt: cleanupRetryAt.get(`${workspaceId}:${sessionId}`) ?? null,
          detail: { branch: task.branch ?? null, sessionId },
        })
      }
    }
    return tasks
  }

  /** Clear a failed or cancelled preparation and enqueue it again. */
  async function retryPreparation(sessionId) {
    await ensureStateLoaded()
    const found = findTask(sessionId)
    if (found === undefined) throw cleanupError('unknown-task', `unknown task: ${sessionId}`, 404)
    const workspace = ctx.workspaceRegistry.get(found.record.workspaceId)
    if (workspace === undefined) throw cleanupError('workspace-not-registered', 'workspace is no longer registered', 404)
    const id = String(sessionId)
    preparationRetryAt.delete(id)
    await withState(st => {
      const task = st.workspaces[String(workspace.id)]?.tasks?.[id]
      if (task === undefined) return
      task.prepare = {
        ...(task.prepare ?? {}),
        status: 'queued',
        error: null,
        retryAt: null,
        finishedAt: null,
      }
    })
    const agent = ctx.get('agents')?.get(id)
    let queued = false
    if (agent !== undefined) {
      queued = true
      void prepareSession(agent, { force: true }).catch(error => {
        ctx.logger.warn(`workspace-calendar: retry preparation failed for ${id}: ${String(error)}`)
      })
    } else {
      const header = await sessionHeader(id)
      if (header !== undefined && header !== null) {
        queued = true
        void prepareSession({ id, header }, { force: true }).catch(error => {
          ctx.logger.warn(`workspace-calendar: retry preparation failed for ${id}: ${String(error)}`)
        })
      }
    }
    return { ok: true, sessionId: id, queued }
  }

  /** Serialize cleanup work for one workspace. */
  function withWorkspaceCleanupLock(workspaceId, operation) {
    // Completion, archive finalisation and task deletion all mutate the same
    // branch/worktree set. One per-workspace queue prevents them interleaving.
    return withWorkspaceChain(workspaceId, operation)
  }

  /** Cached repository root for a workspace directory. */
  async function cachedRepositoryRoot(directory) {
    const key = pathKey(directory)
    const cached = repoRootCache.get(key)
    if (cached !== undefined && Date.now() - cached.at < 60_000) return cached.value
    const root = await repositoryRoot(directory)
    repoRootCache.set(key, { at: Date.now(), value: root })
    return root
  }

  /** Whether a local branch exists. */
  async function branchExists(directory, branch) {
    if (branch === undefined || branch === null || branch === '') return false
    const result = await git(directory, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])
    return result.ok
  }

  /** Default branch for a workspace repository. */
  async function detectDefaultBranch(directory) {
    const key = pathKey(directory)
    const cached = defaultBranchCache.get(key)
    if (cached !== undefined && Date.now() - cached.at < 60_000) return cached.value
    let branch = ''
    const symbolic = await git(directory, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
    if (symbolic.ok && symbolic.out !== '') branch = symbolic.out.replace(/^origin\//, '')
    if (branch === '') {
      const remote = await remoteUrl(directory)
      const info = remote === undefined ? undefined : parseRemoteInfo(remote)
      const token = await resolveGitTokenForRemoteValue(remote)
      if (token !== '' && info?.kind === 'github' && githubTokenLogin === '' && githubOwner === '') {
        try { await githubOwnerInfo() } catch { /* fall back to Bearer */ }
      }
      const auth = gitAuthArgs(token, info?.kind)
      const remoteHead = await git(directory, [...auth, 'ls-remote', '--symref', 'origin', 'HEAD'])
      if (remoteHead.ok) {
        const match = /^ref:\s+refs\/heads\/(\S+)\s+HEAD/m.exec(remoteHead.out)
        if (match !== null) branch = match[1]
      }
    }
    if (branch === '') {
      for (const candidate of ['main', 'master']) {
        if (await branchExists(directory, candidate)) {
          branch = candidate
          break
        }
      }
    }
    if (branch === '') {
      const current = await git(directory, ['branch', '--show-current'])
      if (current.ok && current.out !== '') branch = current.out
    }
    if (branch === '') branch = 'main'
    defaultBranchCache.set(key, { at: Date.now(), value: branch })
    return branch
  }

  /** Merge and ahead facts for a branch. */
  async function branchMergeInfo(directory, branch, defaultBranch) {
    if (branch === '' || branch === defaultBranch) return { merged: true, ahead: 0 }
    const merged = await git(directory, ['merge-base', '--is-ancestor', branch, defaultBranch])
    const ahead = await git(directory, ['rev-list', '--count', `${defaultBranch}..${branch}`])
    return { merged: merged.ok, ahead: ahead.ok ? (Number(ahead.out) || 0) : 0 }
  }

  /** Whether a worktree has uncommitted changes. */
  async function worktreeIsDirty(directory) {
    if (!existsSync(directory)) return false
    const result = await git(directory, ['status', '--porcelain'])
    return result.ok && result.out !== ''
  }

  /** Whether a remote branch exists. */
  async function remoteBranchExistsAt(directory, branch) {
    const key = `${pathKey(directory)}::${branch}`
    const cached = remoteBranchCache.get(key)
    if (cached !== undefined && Date.now() - cached.at < 30_000) return cached.value
    const remote = await remoteUrl(directory)
    if (remote === undefined) {
      const value = { exists: false, remote: undefined, info: undefined }
      remoteBranchCache.set(key, { at: Date.now(), value })
      return value
    }
    const info = parseRemoteInfo(remote)
    const token = await resolveGitTokenForRemoteValue(remote)
    if (token !== '' && info?.kind === 'github' && githubTokenLogin === '' && githubOwner === '') {
      try { await githubOwnerInfo() } catch { /* fall back to Bearer */ }
    }
    const auth = gitAuthArgs(token, info?.kind)
    const result = await git(directory, [...auth, 'ls-remote', '--heads', 'origin', branch])
    const value = result.ok
      ? { exists: result.out !== '', remote, info }
      : { exists: null, remote, info, error: result.err }
    remoteBranchCache.set(key, { at: Date.now(), value })
    return value
  }

  /** All remote branch names, or null when the remote cannot be queried. */
  async function remoteBranchNamesAt(directory) {
    const remote = await remoteUrl(directory)
    if (remote === undefined) return new Set()
    const info = parseRemoteInfo(remote)
    const token = await resolveGitTokenForRemoteValue(remote)
    if (token !== '' && info?.kind === 'github' && githubTokenLogin === '' && githubOwner === '') {
      try { await githubOwnerInfo() } catch { /* fall back to Bearer */ }
    }
    const auth = gitAuthArgs(token, info?.kind)
    const result = await git(directory, [...auth, 'ls-remote', '--heads', 'origin'])
    if (!result.ok) return null
    const branches = new Set()
    for (const line of result.out.split(/\r?\n/)) {
      const match = /^[0-9a-f]+\s+refs\/heads\/(.+)$/.exec(line.trim())
      if (match !== null) branches.add(match[1])
    }
    return branches
  }

  /** Branch references across managed workspaces in the same repository. */
  async function collectBranchRefs(workspaceId, workspacePath, branch, excludeSessionId) {
    const root = await cachedRepositoryRoot(workspacePath)
    const refs = []
    for (const [id, record] of Object.entries(state.workspaces)) {
      if (!taskEnabled(record)) continue
      const registered = ctx.workspaceRegistry.get(id)
      const directory = registered?.path ?? record.path
      if (directory === undefined || directory === null || directory === '' || !existsSync(directory)) continue
      if (String(id) !== String(workspaceId)) {
        const otherRoot = await cachedRepositoryRoot(directory)
        if (!samePath(otherRoot, root)) continue
      }
      for (const [sessionId, task] of Object.entries(record.tasks ?? {})) {
        if (String(sessionId) === String(excludeSessionId)) continue
        if (task.deletedAt) continue
        if (task.branch !== branch) continue
        refs.push({ workspaceId: id, sessionId, worktreePath: task.worktreePath ?? null })
      }
    }
    return refs
  }

  /** Session facts for cleanup previews. */
  async function inspectSession(sessionId) {
    const sessions = ctx.get('sessions')
    let live = false
    try { live = sessions?.get(sessionId) !== undefined } catch { /* ignore */ }
    let fileExists = false
    let filePath = null
    let fileDeleteSupported = false
    let error = null
    try {
      const snapshot = await ctx.sessionPersistence.stat(sessionId)
      const header = snapshot?.header
      if (header !== undefined && header !== null) {
        const locate = ctx.sessionPersistence.locate
        if (typeof locate === 'function') {
          fileDeleteSupported = true
          const located = locate.call(ctx.sessionPersistence, { id: sessionId, cwd: header.cwd })
          filePath = located?.path ?? null
          fileExists = filePath !== null && existsSync(filePath)
        }
      } else {
        fileDeleteSupported = true
      }
    } catch (caught) {
      if (String(caught?.name ?? '').includes('NotFound')) {
        fileDeleteSupported = true
      } else {
        error = String(caught?.message ?? caught)
      }
    }
    return { live, fileExists, filePath, fileDeleteSupported, error }
  }

  /** Inspect one task before deletion. */
  async function inspectCleanup(workspaceId, sessionId, options = {}) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw cleanupError('unknown-workspace', `unknown workspace: ${workspaceId}`, 404)
    const record = state.workspaces[String(workspace.id)]
    if (!taskEnabled(record)) throw cleanupError('not_task_workspace', 'workspace does not have task branches', 400)
    const task = record.tasks?.[String(sessionId)]
    if (task === undefined) throw cleanupError('unknown-task', `unknown task: ${sessionId}`, 404)
    const archived = task.archivedAt !== undefined && task.archivedAt !== null
    const pathMissing = !existsSync(workspace.path)
    const branch = typeof task.branch === 'string' ? task.branch : ''
    const defaultBranch = pathMissing ? 'main' : await detectDefaultBranch(workspace.path)
    const existsLocal = branch !== '' && !pathMissing ? await branchExists(workspace.path, branch) : false
    const mergeInfo = existsLocal ? await branchMergeInfo(workspace.path, branch, defaultBranch) : { merged: true, ahead: 0 }
    const refs = branch !== '' ? await collectBranchRefs(workspace.id, workspace.path, branch, sessionId) : []
    const sharedBy = refs.map(ref => String(ref.sessionId))
    const isDefault = branch !== '' && branch === defaultBranch
    let entries = []
    if (!pathMissing) {
      const worktrees = await git(workspace.path, ['worktree', 'list', '--porcelain'])
      entries = worktrees.ok ? parseWorktrees(worktrees.out) : []
    }
    const branchEntry = entries.find(entry => entry.branch === branch)
    const worktreePath = branchEntry?.path !== undefined
      ? path.resolve(branchEntry.path)
      : (task.worktreePath !== undefined && task.worktreePath !== null && task.worktreePath !== ''
        ? path.resolve(task.worktreePath)
        : null)
    const isMainWorktree = worktreePath !== null && samePath(worktreePath, workspace.path)
    const worktreeExists = worktreePath !== null && existsSync(worktreePath)
    const dirty = worktreeExists ? await worktreeIsDirty(worktreePath) : false
    const worktreeSharedBy = worktreePath === null
      ? []
      : refs.filter(ref => ref.worktreePath !== null && samePath(ref.worktreePath, worktreePath)).map(ref => String(ref.sessionId))
    const otherCheckouts = entries.filter(entry => entry.branch === branch && (worktreePath === null || !samePath(entry.path, worktreePath)))
    const blockers = []
    const warnings = []
    if (!archived && options.allowUnarchived !== true) blockers.push({ code: 'task-not-archived', message: 'task is not archived' })
    if (pathMissing) blockers.push({ code: 'workspace-path-missing', message: `workspace path is missing: ${workspace.path}` })
    if (!isDefault && sharedBy.length === 0 && existsLocal && otherCheckouts.length > 0) {
      const nonMain = otherCheckouts.filter(entry => !samePath(entry.path, workspace.path))
      if (nonMain.length > 0) {
        blockers.push({ code: 'branch-checked-out', message: `branch is checked out in ${nonMain.map(entry => entry.path).join(', ')}` })
      } else if (dirty) {
        blockers.push({ code: 'branch-checked-out-main-dirty', message: 'branch is checked out in the main workspace and the workspace has uncommitted changes' })
      }
    }
    const willDeleteBranch = existsLocal && !isDefault && sharedBy.length === 0
    const willRemoveWorktree = worktreePath !== null && !isMainWorktree && worktreeSharedBy.length === 0
    const requiresForce = (willRemoveWorktree && dirty) || (willDeleteBranch && !mergeInfo.merged)
    if (dirty) warnings.push({ code: 'worktree-dirty', message: 'worktree has uncommitted changes' })
    if (!mergeInfo.merged) warnings.push({ code: 'branch-unmerged', message: `branch has ${mergeInfo.ahead} unmerged commit(s)`, ahead: mergeInfo.ahead })
    if (sharedBy.length > 0) warnings.push({ code: 'branch-shared', message: 'branch is shared by another task', sharedBy })
    if (isDefault) warnings.push({ code: 'branch-is-default', message: `branch is the default branch (${defaultBranch})` })
    const remote = pathMissing ? undefined : await remoteUrl(workspace.path)
    const remoteInfo = remote === undefined ? undefined : parseRemoteInfo(remote)
    const token = await resolveGitTokenForRemoteValue(remote)
    if (token === '' && (remoteInfo?.kind === 'github' || remoteInfo?.kind === 'gitlab')) {
      warnings.push({
        code: 'remote-token-missing',
        message: `${remoteInfo.kind === 'gitlab' ? 'GitLab' : 'GitHub'} token is not configured; remote branch deletion may fail`,
      })
    }
    let existsRemote = null
    if (options.skipRemoteCheck !== true && remote !== undefined && branch !== '') {
      const remoteCheck = await remoteBranchExistsAt(workspace.path, branch)
      existsRemote = remoteCheck.exists
    }
    const session = await inspectSession(sessionId)
    if (!session.fileDeleteSupported) warnings.push({ code: 'session-file-delete-unsupported', message: 'session file deletion is not supported by this backend' })
    return {
      ok: true,
      dryRun: true,
      task: {
        sessionId: String(sessionId),
        title: task.goal || task.branch || String(sessionId),
        archivedAt: task.archivedAt ?? null,
        branch,
        worktreePath,
      },
      session,
      branch: {
        name: branch,
        defaultBranch,
        existsLocal,
        existsRemote,
        isDefault,
        sharedBy,
        otherCheckouts: otherCheckouts.map(entry => entry.path),
        mergedIntoDefault: mergeInfo.merged,
        aheadCount: mergeInfo.ahead,
      },
      worktree: {
        path: worktreePath,
        exists: worktreeExists,
        dirty,
        isMainWorktree,
        sharedBy: worktreeSharedBy,
      },
      remote: {
        url: remote ?? null,
        host: remoteInfo?.kind ?? null,
        tokenConfigured: token !== '',
      },
      blockers,
      warnings,
      requiresForce,
      canDelete: blockers.length === 0,
    }
  }

  /** Remove a task worktree when it is safe to do so. */
  async function removeTaskWorktree(workspace, info, force) {
    if (info.worktree.path === null || info.worktree.sharedBy.length > 0 || info.worktree.isMainWorktree) {
      return { removed: false, skipped: true }
    }
    if (!info.worktree.exists) {
      await git(workspace.path, ['worktree', 'prune'])
      return { removed: false, skipped: true }
    }
    if (info.worktree.dirty && !force) {
      throw cleanupError('worktree-dirty', 'worktree has uncommitted changes; pass force to discard them', 400)
    }
    const args = ['worktree', 'remove', ...(force ? ['--force'] : []), info.worktree.path]
    let result = await git(workspace.path, args)
    if (!result.ok) {
      await git(workspace.path, ['worktree', 'prune'])
      result = await git(workspace.path, args)
    }
    if (!result.ok) {
      await git(workspace.path, ['worktree', 'unlock', info.worktree.path])
      result = await git(workspace.path, args)
    }
    if (!result.ok && /not a working tree|is not a working tree/i.test(result.err) && existsSync(info.worktree.path)) {
      await fs.rm(info.worktree.path, { recursive: true, force: true })
      return { removed: true }
    }
    if (!result.ok) throw cleanupError('worktree-remove-failed', `git worktree remove failed: ${result.err || result.out}`, 500)
    return { removed: true }
  }

  /** Delete a local task branch when it is safe to do so. */
  async function deleteTaskBranch(workspace, info, force) {
    if (info.branch.name === '' || info.branch.isDefault || info.branch.sharedBy.length > 0 || !info.branch.existsLocal) {
      return { deleted: false, skipped: true }
    }
    const nonMain = info.branch.otherCheckouts.filter(entry => !samePath(entry, workspace.path))
    if (nonMain.length > 0) {
      throw cleanupError('branch-checked-out', `branch is checked out in ${nonMain.join(', ')}`, 400)
    }
    if (info.branch.otherCheckouts.some(entry => samePath(entry, workspace.path))) {
      if (info.worktree.dirty) {
        throw cleanupError('branch-checked-out-main-dirty', 'branch is checked out in the main workspace and the workspace has uncommitted changes', 400)
      }
      const checkout = await git(workspace.path, ['checkout', info.branch.defaultBranch])
      if (!checkout.ok) throw cleanupError('git-failed', `git checkout ${info.branch.defaultBranch} failed: ${checkout.err || checkout.out}`, 500)
    }
    const flag = force || !info.branch.mergedIntoDefault ? '-D' : '-d'
    const result = await git(workspace.path, ['branch', flag, info.branch.name])
    if (!result.ok) {
      if (flag === '-d' && /not fully merged/i.test(result.err)) {
        throw cleanupError('branch-unmerged', `branch ${info.branch.name} is not fully merged; pass force to delete it`, 400)
      }
      throw cleanupError('git-failed', `git branch ${flag} ${info.branch.name} failed: ${result.err || result.out}`, 500)
    }
    return { deleted: true }
  }

  /** Delete a remote branch at a directory. */
  async function deleteRemoteBranchAt(directory, branch) {
    if (branch === undefined || branch === null || branch === '') return { deleted: true, skipped: true }
    const cacheKey = `${pathKey(directory)}::${branch}`
    const remote = await remoteUrl(directory)
    if (remote === undefined) {
      remoteBranchCache.delete(cacheKey)
      return { deleted: true, skipped: true }
    }
    const info = parseRemoteInfo(remote)
    const token = await resolveGitTokenForRemoteValue(remote)
    if (token !== '' && info?.kind === 'github' && githubTokenLogin === '' && githubOwner === '') {
      try { await githubOwnerInfo() } catch { /* fall back to Bearer */ }
    }
    const auth = gitAuthArgs(token, info?.kind)
    const result = await git(directory, [...auth, 'push', 'origin', '--delete', branch])
    if (result.ok) {
      remoteBranchCache.delete(cacheKey)
      return { deleted: true }
    }
    if (/remote ref does not exist|unable to delete/i.test(result.err)) {
      remoteBranchCache.delete(cacheKey)
      return { deleted: true, skipped: true }
    }
    return { deleted: false, error: result.err || result.out }
  }

  /** Delete a task remote branch when it is safe to do so. */
  async function deleteTaskRemoteBranch(workspace, info, remoteBranches) {
    if (info.branch.name === '' || info.branch.isDefault || info.branch.sharedBy.length > 0) {
      return { deleted: false, skipped: true }
    }
    if (remoteBranches instanceof Set && !remoteBranches.has(info.branch.name)) {
      return { deleted: true, skipped: true }
    }
    const result = await deleteRemoteBranchAt(workspace.path, info.branch.name)
    if (result.deleted) return result
    return {
      deleted: false,
      pending: {
        branch: info.branch.name,
        at: new Date().toISOString(),
        attempts: 1,
        lastError: result.error ?? 'remote branch deletion failed',
      },
    }
  }

  /** Delete a session and its persisted log when possible. */
  async function deleteSessionRecord(sessionId) {
    const sessions = ctx.get('sessions')
    let live = false
    if (sessions !== undefined) {
      try {
        const session = sessions.get(sessionId)
        if (session !== undefined) {
          live = true
          const entry = sessions.liveEntryFor(session)
          if (entry !== undefined) sessions.detachEntered(entry)
        }
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: session detach failed for ${sessionId}: ${String(error)}`)
      }
    }
    let fileDeleted = false
    let filePath = null
    let pending = null
    let warning = null
    try {
      const snapshot = await ctx.sessionPersistence.stat(sessionId)
      const header = snapshot?.header
      if (header === undefined || header === null) {
        fileDeleted = true
      } else {
        const locate = ctx.sessionPersistence.locate
        if (typeof locate === 'function') {
          const located = locate.call(ctx.sessionPersistence, { id: sessionId, cwd: header.cwd })
          filePath = located?.path ?? null
          if (filePath !== null) {
            try {
              await fs.rm(filePath, { force: true })
              fileDeleted = true
            } catch (error) {
              pending = {
                at: new Date().toISOString(),
                attempts: 1,
                filePath,
                lastError: String(error?.message ?? error),
              }
            }
          } else {
            warning = 'session-file-path-unavailable'
          }
        } else {
          warning = 'session-file-delete-unsupported'
        }
      }
    } catch (error) {
      if (String(error?.name ?? '').includes('NotFound')) {
        fileDeleted = true
      } else {
        pending = {
          at: new Date().toISOString(),
          attempts: 1,
          filePath,
          lastError: String(error?.message ?? error),
        }
      }
    }
    try { ctx.emit('api-session/removed', sessionId) } catch (error) {
      ctx.logger.warn(`workspace-calendar: api-session/removed failed for ${sessionId}: ${String(error)}`)
    }
    return { live, fileDeleted, filePath, pending, warning }
  }

  /** Read the raw event log for a session without requiring it to be live. */
  async function readSessionEvents(sessionId) {
    const query = ctx.get('sessionQuery')
    if (query?.readSession !== undefined) {
      try {
        const snapshot = await query.readSession(sessionId)
        if (Array.isArray(snapshot?.events)) return snapshot.events
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: sessionQuery.readSession failed for ${sessionId}: ${String(error)}`)
      }
    }
    const session = ctx.get('sessions')?.get?.(sessionId)
    if (session !== undefined && typeof session.snapshotEvents === 'function') {
      try { return session.snapshotEvents() } catch { return [] }
    }
    return []
  }

  /** Ask the session controller whether a live turn or a pending interaction exists. */
  async function sessionActivity(sessionId) {
    const controller = ctx.get('sessionController')
    if (controller?.state === undefined) return { known: false }
    try {
      const stateNow = await controller.state({ sessionId }, AbortSignal.timeout(5_000))
      return {
        known: true,
        running: stateNow?.running === true,
        pendingInput: Array.isArray(stateNow?.pendingInput) ? stateNow.pendingInput : [],
      }
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: session state failed for ${sessionId}: ${String(error)}`)
      return { known: false, error: String(error?.message ?? error) }
    }
  }

  /** If the session controller reports an active turn or pending input, block destructive actions. */
  async function sessionBusy(sessionId) {
    const activity = await sessionActivity(sessionId)
    if (!activity.known) return false
    return activity.running === true || activity.pendingInput.length > 0
  }

  /** Fail closed unless the controller proves the session is idle. */
  async function assertSessionIdle(sessionId) {
    const activity = await sessionActivity(sessionId)
    if (!activity.known) {
      throw cleanupError('session_state_unavailable', '无法读取当前会话运行状态，已阻止本次操作；请稍后重试', 503)
    }
    if (activity.running === true) {
      throw cleanupError('active_turn', '当前会话仍在运行，请先停止后再继续', 409)
    }
    if (activity.pendingInput.length > 0) {
      const labels = { approval: '审批', question: '提问', other: '输入' }
      const pending = [...new Set(activity.pendingInput.map(kind => labels[kind] ?? String(kind)))]
      throw cleanupError('active_turn', `当前会话仍在等待处理（${pending.join('、')}），请先处理后再继续`, 409)
    }
  }

  /** Find a durable user message event by the id the Chat UI passes to user-actions. */
  function findUserMessageEvent(events, messageId) {
    for (const event of events) {
      if (event?.type !== 'user/message') continue
      if (String(event.data?.id ?? '') !== String(messageId)) continue
      return event
    }
    return undefined
  }

  /** Extract plain text from a DSH user message; reject messages with non-text attachments. */
  function editableTextOfUserMessage(event) {
    const content = Array.isArray(event?.data?.content) ? event.data.content : []
    if (!content.every(block => block !== null && typeof block === 'object' && block.type === 'text')) {
      throw cleanupError('unsupported_message', '带有图片或文件附件的消息暂不支持编辑', 400)
    }
    return content.map(block => typeof block.text === 'string' ? block.text : '').join('\n')
  }

  /** Select a completed-turn boundary before the target user message. */
  function forkBoundaryBefore(events, targetSeq) {
    const before = events.filter(event => Number(event?.seq) < Number(targetSeq)).sort((a, b) => Number(a.seq) - Number(b.seq))
    const turnEnd = [...before].reverse().find(event => event.type === 'turn/end')
    if (turnEnd !== undefined) return Number(turnEnd.seq)
    const last = before.at(-1)
    return last === undefined ? undefined : Number(last.seq)
  }

  /** Archive then physically delete one session; queue a retry when the durable file cannot be removed yet. */
  async function removeReplacedSession(sessionId, taskId, reason) {
    let sessionWorkspace
    try {
      sessionWorkspace = ctx.workspaceRegistry.list().find(workspace => workspace.sessionIds.includes(sessionId))
    } catch { /* workspace lookup is best-effort during replacement */ }
    try {
      await ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
    } catch { /* the session may already be archived or cold */ }
    if (sessionWorkspace !== undefined && typeof sessionWorkspace.detachSession === 'function') {
      try { await sessionWorkspace.detachSession(sessionId) } catch (error) {
        ctx.logger.warn(`workspace-calendar: could not detach replaced session ${sessionId}: ${String(error)}`)
      }
    }
    const result = await deleteSessionRecord(sessionId)
    if (result.fileDeleted) {
      try { await ctx.workspaceRegistry.unarchiveSession(sessionId) } catch { /* stale archive ids are harmless and cleaned here */ }
    }
    if (!result.fileDeleted) {
      await withState(st => {
        if (!Array.isArray(st.sessionCleanupQueue)) st.sessionCleanupQueue = []
        const existing = st.sessionCleanupQueue.find(entry => String(entry.sessionId) === String(sessionId))
        if (existing === undefined) {
          st.sessionCleanupQueue.push({
            sessionId: String(sessionId),
            taskId: taskId ?? null,
            reason,
            attempts: 1,
            lastError: result.pending?.lastError ?? result.warning ?? 'session file could not be deleted',
            at: new Date().toISOString(),
          })
        } else {
          existing.attempts = Number(existing.attempts ?? 0) + 1
          existing.lastError = result.pending?.lastError ?? existing.lastError ?? null
        }
      })
    } else {
      await withState(st => {
        if (Array.isArray(st.sessionCleanupQueue)) {
          st.sessionCleanupQueue = st.sessionCleanupQueue.filter(entry => String(entry.sessionId) !== String(sessionId))
        }
      })
    }
    return result
  }

  /** Retry physical deletion of sessions left behind by a failed edit/clear. */
  async function retrySessionCleanups() {
    await ensureStateLoaded()
    const queue = Array.isArray(state.sessionCleanupQueue) ? [...state.sessionCleanupQueue] : []
    if (queue.length === 0) return
    for (const entry of queue) {
      try {
        const result = await deleteSessionRecord(entry.sessionId)
        if (result.fileDeleted) {
          try { await ctx.workspaceRegistry.unarchiveSession(entry.sessionId) } catch { /* ignore */ }
          await withState(st => {
            st.sessionCleanupQueue = (st.sessionCleanupQueue ?? []).filter(item => String(item.sessionId) !== String(entry.sessionId))
          })
        } else {
          await withState(st => {
            const target = (st.sessionCleanupQueue ?? []).find(item => String(item.sessionId) === String(entry.sessionId))
            if (target !== undefined) {
              target.attempts = Number(target.attempts ?? 0) + 1
              target.lastError = result.pending?.lastError ?? result.warning ?? 'session file could not be deleted'
            }
          })
        }
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: session cleanup retry failed for ${entry.sessionId}: ${String(error)}`)
      }
    }
  }

  /** Move a task record from its old session-id key to a replacement session. */
  async function rebindTaskSession(oldSessionId, newSessionId, mutate = undefined) {
    await withState(st => {
      for (const record of Object.values(st.workspaces)) {
        const current = record.tasks?.[String(oldSessionId)]
        if (current === undefined) continue
        delete record.tasks[String(oldSessionId)]
        current.sessionId = String(newSessionId)
        current.currentSessionId = String(newSessionId)
        record.tasks[String(newSessionId)] = current
        mutate?.(current)
        return
      }
    })
  }

  /** Undo a temporary task/session rebind if a conversation replacement never reached prompt acceptance. */
  async function rollbackTaskSession(oldSessionId, newSessionId, restored = undefined) {
    await withState(st => {
      for (const record of Object.values(st.workspaces)) {
        const current = record.tasks?.[String(newSessionId)]
        if (current === undefined) continue
        delete record.tasks[String(newSessionId)]
        current.sessionId = String(oldSessionId)
        current.currentSessionId = String(oldSessionId)
        record.tasks[String(oldSessionId)] = current
        restored?.(current)
        return
      }
    })
  }

  /**
   * List files affected after a message so the edit confirmation can name them.
   * Uses the host's per-turn workspace change summaries plus the current
   * working-tree status (files are never reverted by an edit).
   */
  async function previewEditMessage(input) {
    await ensureStateLoaded()
    const sessionId = String(input.sessionId ?? '')
    const messageId = String(input.messageId ?? '')
    if (sessionId === '' || messageId === '') throw cleanupError('invalid_request', 'sessionId 和 messageId 必填', 400)
    const events = await readSessionEvents(sessionId)
    const target = findUserMessageEvent(events, messageId)
    if (target === undefined) throw cleanupError('message_not_found', '找不到这条用户消息，可能已经被替换或删除', 404)
    editableTextOfUserMessage(target)
    const files = new Map()
    const changes = ctx.get('workspaceChanges')
    for (const event of events) {
      if (Number(event?.seq) <= Number(target.seq)) continue
      if (event?.type !== 'workspace/changes') continue
      let summary
      try { summary = changes?.summary?.(sessionId, Number(event.seq)) } catch { summary = undefined }
      if (summary === undefined && Array.isArray(event?.data?.files)) summary = event.data
      for (const file of summary?.files ?? []) {
        const display = typeof file?.display === 'string' && file.display !== '' ? file.display : String(file?.path ?? '')
        if (display === '') continue
        files.set(display, { path: typeof file?.path === 'string' ? file.path : display, display, added: file?.added ?? 0, deleted: file?.deleted ?? 0 })
      }
    }
    const found = findTask(sessionId)
    const header = await sessionHeader(sessionId)
    const directory = found?.task?.worktreePath && existsSync(found.task.worktreePath) ? found.task.worktreePath : header?.cwd
    if (typeof directory === 'string' && existsSync(directory)) {
      const status = await git(directory, ['status', '--porcelain'])
      if (status.ok) {
        for (const line of status.out.split(/\r?\n/)) {
          if (line === '') continue
          const raw = line.slice(3)
          const display = raw.includes(' -> ') ? raw.split(' -> ').pop() : raw
          if (display !== '' && !files.has(display)) files.set(display, { path: display, display, added: 0, deleted: 0 })
        }
      }
    }
    return { ok: true, files: [...files.values()].slice(0, 50), total: files.size }
  }

  /** Serialize conversation replacement beside completion/archive for the same task. */
  async function editMessageAndResend(input) {
    await ensureStateLoaded()
    const taskId = findTask(String(input.sessionId ?? ''))?.task.taskId
    if (taskId === undefined) return editMessageAndResendCore(input)
    return withTaskChain(String(taskId), () => editMessageAndResendCore(input))
  }

  /** Edit a user message, fork a clean suffix, prompt it, then physically delete the old session. */
  async function editMessageAndResendCore(input) {
    await ensureStateLoaded()
    const oldSessionId = String(input.sessionId ?? '')
    const messageId = String(input.messageId ?? '')
    const text = String(input.text ?? '').trim()
    if (oldSessionId === '' || messageId === '') throw cleanupError('invalid_request', 'sessionId 和 messageId 必填', 400)
    if (text === '') throw cleanupError('empty_message', '消息内容不能为空', 400)
    await assertSessionIdle(oldSessionId)
    const found = findTask(oldSessionId)
    if (found !== undefined) {
      if (found.task.phase === 'archived' || found.task.phase === 'archiving' || found.task.merge?.state === 'merged') {
        throw cleanupError('not_editable', '已合并或已归档的任务不能编辑消息', 409)
      }
    }
    const events = await readSessionEvents(oldSessionId)
    const target = findUserMessageEvent(events, messageId)
    if (target === undefined) throw cleanupError('message_not_found', '找不到这条用户消息，可能已经被替换或删除', 404)
    editableTextOfUserMessage(target)
    const boundary = forkBoundaryBefore(events, target.seq)
    const controller = ctx.get('sessionController')
    if (controller?.fork === undefined) throw cleanupError('session_controller_unavailable', '会话服务不可用', 503)
    let newSessionId
    suppressedAutoPrepare.add('*')
    try {
      if (boundary !== undefined) {
        const forked = await controller.fork({ sessionId: oldSessionId, atSeq: boundary, allowMigration: false })
        newSessionId = String(forked.sessionId)
      } else {
        const header = await sessionHeader(oldSessionId)
        const ws = found !== undefined ? ctx.workspaceRegistry.get(found.record.workspaceId) : (header?.cwd ? workspaceForPath(header.cwd) : undefined)
        const created = await controller.create({
          ...(ws !== undefined ? { workspaceId: String(ws.id) } : (header?.cwd ? { cwd: header.cwd } : {})),
          sessionId: `session-${randomUUID()}`,
          ...(header?.agentPreset ? { agentPreset: header.agentPreset } : {}),
        })
        newSessionId = String(created.sessionId)
      }
      if (found !== undefined) {
        await rebindTaskSession(oldSessionId, newSessionId)
      }
    } finally {
      suppressedAutoPrepare.delete('*')
    }
    let promptAccepted = false
    try {
      if (controller?.prompt === undefined) throw cleanupError('session_controller_unavailable', '会话服务不可用', 503)
      const accepted = await controller.prompt({
        requestId: randomUUID(),
        sessionId: newSessionId,
        mode: 'queue',
        content: [{ type: 'text', text }],
      }, AbortSignal.timeout(30_000))
      promptAccepted = accepted?.accepted === true
      if (!promptAccepted) throw cleanupError('prompt_rejected', '发送编辑后的消息失败', 502)
    } catch (error) {
      if (found !== undefined) {
        await rollbackTaskSession(oldSessionId, newSessionId, task => {
          task.phase = found.task.phase
          task.completedAt = found.task.completedAt ?? null
        })
      }
      await removeReplacedSession(newSessionId, null, 'edit')
      if (error?.code?.startsWith?.('workspace-calendar/')) throw error
      throw cleanupError('prompt_rejected', `发送编辑后的消息失败：${error instanceof Error ? error.message : String(error)}`, 502)
    }
    if (found !== undefined) {
      await withState(st => {
        const targetTask = st.workspaces[String(found.record.workspaceId)]?.tasks?.[newSessionId]
        if (targetTask !== undefined) {
          targetTask.phase = 'active'
          targetTask.completedAt = null
        }
      })
    }
    const deleteResult = await removeReplacedSession(oldSessionId, found?.task.taskId ?? null, 'edit')
    return { ok: true, sessionId: newSessionId, oldSessionDeleted: deleteResult.fileDeleted === true, cleanupPending: deleteResult.fileDeleted !== true }
  }

  /** Serialize conversation replacement beside completion/archive for the same task. */
  async function clearChat(input) {
    await ensureStateLoaded()
    const taskId = findTask(String(input.sessionId ?? ''))?.task.taskId
    if (taskId === undefined) return clearChatCore(input)
    return withTaskChain(String(taskId), () => clearChatCore(input))
  }

  /** Clear a conversation by creating a blank session and physically deleting the old one. */
  async function clearChatCore(input) {
    await ensureStateLoaded()
    const oldSessionId = String(input.sessionId ?? '')
    if (oldSessionId === '') throw cleanupError('invalid_request', 'sessionId is required', 400)
    await assertSessionIdle(oldSessionId)
    const found = findTask(oldSessionId)
    if (found !== undefined) {
      if (found.task.phase === 'archived' || found.task.phase === 'archiving' || found.task.merge?.state === 'merged') {
        throw cleanupError('not_editable', '已合并或已归档的任务不能清空聊天', 409)
      }
    }
    const controller = ctx.get('sessionController')
    if (controller?.create === undefined) throw cleanupError('session_controller_unavailable', '会话服务不可用', 503)
    const header = await sessionHeader(oldSessionId)
    const ws = found !== undefined ? ctx.workspaceRegistry.get(found.record.workspaceId) : (header?.cwd ? workspaceForPath(header.cwd) : undefined)
    const nextSessionId = `session-${randomUUID()}`
    suppressedAutoPrepare.add('*')
    try {
      const created = await controller.create({
        ...(ws !== undefined ? { workspaceId: String(ws.id) } : (header?.cwd ? { cwd: header.cwd } : {})),
        sessionId: nextSessionId,
        ...(header?.agentPreset ? { agentPreset: header.agentPreset } : {}),
      })
      if (found !== undefined) {
        await rebindTaskSession(oldSessionId, nextSessionId, task => { task.prepare = null })
      }
      if (String(created.sessionId) !== nextSessionId) {
        throw cleanupError('create_failed', '会话服务返回了未预期的会话 id', 502)
      }
    } catch (error) {
      suppressedAutoPrepare.delete('*')
      if (found !== undefined) await rollbackTaskSession(oldSessionId, nextSessionId)
      throw error
    } finally {
      suppressedAutoPrepare.delete('*')
    }
    const deleteResult = await removeReplacedSession(oldSessionId, found?.task.taskId ?? null, 'clear')
    return { ok: true, sessionId: nextSessionId, oldSessionDeleted: deleteResult.fileDeleted === true, cleanupPending: deleteResult.fileDeleted !== true }
  }

  /** Validate a TODO date as a real local calendar day (YYYY-MM-DD). */
  function normalizeTodoDate(value) {
    const date = String(value ?? '').trim()
    if (!TODO_DATE_PATTERN.test(date)) throw cleanupError('validation_failed', '日期必须是 YYYY-MM-DD', 400)
    const [year, month, day] = date.split('-').map(Number)
    const probe = new Date(Date.UTC(year, month - 1, day))
    if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
      throw cleanupError('validation_failed', '日期不是有效的日历日', 400)
    }
    return date
  }

  /** Validate and normalize a calendar TODO (date is a pure local calendar date). */
  function normalizeTodoFields(input) {
    const title = String(input?.title ?? '').trim()
    const description = String(input?.description ?? '')
    const date = normalizeTodoDate(input?.date)
    if (title === '' || title.length > TODO_TITLE_MAX) throw cleanupError('validation_failed', `TODO 名称必须为 1–${TODO_TITLE_MAX} 个字符`, 400)
    if (description.length > TODO_DESC_MAX) throw cleanupError('validation_failed', `TODO 描述不能超过 ${TODO_DESC_MAX} 个字符`, 400)
    return { title, description, date }
  }

  /**
   * Resolve an optional TODO → workspace association. Cloud copies keep only
   * the stable workspaceKey and title; the local workspaceId is re-resolved on
   * the reading device.
   */
  function normalizeTodoWorkspaceLink(input, currentLink = null) {
    if (input === undefined) return currentLink ?? null
    if (input === null || input === '') return null
    const raw = typeof input === 'string' ? { workspaceId: input, workspaceKey: input } : input
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
    const rawId = typeof raw.workspaceId === 'string' ? raw.workspaceId.trim() : ''
    const rawKey = typeof raw.workspaceKey === 'string' ? raw.workspaceKey.trim() : ''
    const rawTitle = typeof raw.title === 'string' ? raw.title.trim() : ''
    let record = rawId === '' ? undefined : state.workspaces[rawId]
    if (record === undefined && rawKey !== '') {
      record = Object.values(state.workspaces).find(item => item?.workspaceKey === rawKey)
    }
    if (record !== undefined) {
      const workspace = ctx.workspaceRegistry.get(record.workspaceId)
      return {
        workspaceId: String(record.workspaceId),
        workspaceKey: typeof record.workspaceKey === 'string' && record.workspaceKey !== '' ? record.workspaceKey : null,
        title: workspace?.title ?? record.title ?? rawTitle,
      }
    }
    const workspace = rawId === '' ? undefined : ctx.workspaceRegistry.get(rawId)
    if (workspace !== undefined) {
      const workspaceRecord = ensureWorkspaceRecord(state, workspace, false)
      return {
        workspaceId: String(workspace.id),
        workspaceKey: typeof workspaceRecord.workspaceKey === 'string' && workspaceRecord.workspaceKey !== ''
          ? workspaceRecord.workspaceKey
          : (rawKey === '' ? null : rawKey),
        title: workspace.title,
      }
    }
    if (rawKey === '') return null
    return { workspaceId: null, workspaceKey: rawKey, title: rawTitle }
  }

  /** Save a new TODO or update an existing one with a revision check. */
  async function saveTodo(input) {
    await ensureStateLoaded()
    const fields = normalizeTodoFields(input)
    const now = new Date().toISOString()
    const result = await withState(st => {
      const id = typeof input.id === 'string' && input.id !== '' ? input.id : randomUUID()
      let current = st.todos[id]
      const workspaceLink = normalizeTodoWorkspaceLink(input.workspaceLink, current?.workspaceLink ?? null)
      if (current !== undefined) {
        if (current.deletedAt) throw cleanupError('todo_deleted', 'TODO 已删除', 410)
        if (current.state === 'converted') throw cleanupError('todo_converted', '已转化的 TODO 只读', 409)
        if (input.revision !== undefined && Number(input.revision) !== Number(current.revision)) {
          throw cleanupError('sync_conflict', 'TODO 已被其他设备更新，请刷新后再编辑', 409)
        }
        current = {
          ...current,
          ...fields,
          workspaceLink,
          revision: Number(current.revision ?? 1) + 1,
          updatedAt: now,
          dirty: true,
        }
      } else {
        current = {
          id,
          schemaVersion: 1,
          ...fields,
          workspaceLink,
          createdAt: now,
          updatedAt: now,
          revision: 1,
          state: 'open',
          archivedAt: null,
          convertedTo: null,
          deletedAt: null,
          dirty: true,
          syncedRevision: 0,
        }
      }
      st.todos[id] = current
      return current
    })
    scheduleTodoAutoSyncAfterWrite()
    return { ok: true, todo: result }
  }

  /**
   * Move an open TODO to another calendar date. Only the calendar record's date
   * changes; its workspace link, title, description and the workspace itself
   * are left untouched.
   */
  async function moveTodo(input) {
    await ensureStateLoaded()
    const id = String(input?.id ?? '')
    if (id === '') throw cleanupError('invalid_request', 'id is required', 400)
    const date = normalizeTodoDate(input?.date)
    const now = new Date().toISOString()
    const result = await withState(st => {
      const current = st.todos[id]
      if (current === undefined) throw cleanupError('todo_not_found', 'TODO 不存在', 404)
      if (current.deletedAt) throw cleanupError('todo_deleted', 'TODO 已删除', 410)
      if (current.state === 'converted') throw cleanupError('todo_converted', '已转化的 TODO 只读', 409)
      if (current.state === 'archived') throw cleanupError('todo_not_open', '已归档的 TODO 需恢复后再移动', 409)
      if (input.revision !== undefined && Number(input.revision) !== Number(current.revision)) {
        throw cleanupError('sync_conflict', 'TODO 已被其他设备更新，请刷新后再移动', 409)
      }
      if (current.date === date) return current
      const updated = {
        ...current,
        date,
        revision: Number(current.revision ?? 1) + 1,
        updatedAt: now,
        dirty: true,
      }
      st.todos[id] = updated
      return updated
    })
    scheduleTodoAutoSyncAfterWrite()
    return { ok: true, todo: result }
  }

  /** Hide a TODO from the active calendar without requiring a workspace. */
  async function archiveTodo(input) {
    await ensureStateLoaded()
    const id = String(input.id ?? '')
    if (id === '') throw cleanupError('invalid_request', 'id is required', 400)
    const result = await withState(st => {
      const current = st.todos[id]
      if (current === undefined) throw cleanupError('todo_not_found', 'TODO 不存在', 404)
      if (current.deletedAt) throw cleanupError('todo_deleted', 'TODO 已删除', 410)
      if (current.state === 'converted') throw cleanupError('todo_converted', '已转化的 TODO 不能再次归档', 409)
      if (current.state === 'archived') return current
      if (input.revision !== undefined && Number(input.revision) !== Number(current.revision)) {
        throw cleanupError('sync_conflict', 'TODO 已被其他设备更新，请刷新后再归档', 409)
      }
      const now = new Date().toISOString()
      current.state = 'archived'
      current.archivedAt = now
      current.updatedAt = now
      current.revision = Number(current.revision ?? 1) + 1
      current.dirty = true
      return current
    })
    scheduleTodoAutoSyncAfterWrite()
    return { ok: true, todo: result }
  }

  /** Restore an archived TODO so it appears in the active calendar again. */
  async function restoreTodo(input) {
    await ensureStateLoaded()
    const id = String(input.id ?? '')
    if (id === '') throw cleanupError('invalid_request', 'id is required', 400)
    const result = await withState(st => {
      const current = st.todos[id]
      if (current === undefined) throw cleanupError('todo_not_found', 'TODO 不存在', 404)
      if (current.deletedAt) throw cleanupError('todo_deleted', 'TODO 已删除', 410)
      if (current.state === 'converted') throw cleanupError('todo_converted', '已转化的 TODO 不能恢复', 409)
      if (current.state === 'open') return current
      if (input.revision !== undefined && Number(input.revision) !== Number(current.revision)) {
        throw cleanupError('sync_conflict', 'TODO 已被其他设备更新，请刷新后再恢复', 409)
      }
      const now = new Date().toISOString()
      current.state = 'open'
      current.archivedAt = null
      current.updatedAt = now
      current.revision = Number(current.revision ?? 1) + 1
      current.dirty = true
      return current
    })
    scheduleTodoAutoSyncAfterWrite()
    return { ok: true, todo: result }
  }

  /** Tombstone a TODO. The tombstone is synchronized to other devices; converted workspaces are never touched. */
  async function deleteTodo(input) {
    await ensureStateLoaded()
    const id = String(input.id ?? '')
    if (id === '') throw cleanupError('invalid_request', 'id is required', 400)
    const result = await withState(st => {
      const current = st.todos[id]
      if (current === undefined) throw cleanupError('todo_not_found', 'TODO 不存在', 404)
      if (current.deletedAt) return current
      if (input.revision !== undefined && Number(input.revision) !== Number(current.revision)) {
        throw cleanupError('sync_conflict', 'TODO 已被其他设备更新，请刷新后再删除', 409)
      }
      current.deletedAt = new Date().toISOString()
      current.updatedAt = current.deletedAt
      current.revision = Number(current.revision ?? 1) + 1
      current.dirty = true
      return current
    })
    scheduleTodoAutoSyncAfterWrite()
    return { ok: true, todo: result }
  }

  /** Convert an open TODO to a regular or managed workspace only after workspace creation succeeds. */
  async function convertTodo(input) {
    await ensureStateLoaded()
    const id = String(input.id ?? '')
    const kind = input.kind === 'managed' ? 'managed' : input.kind === 'regular' ? 'regular' : ''
    const rawPath = String(input.path ?? '').trim()
    if (id === '' || kind === '' || rawPath === '') throw cleanupError('invalid_request', 'id、kind 和 path 必填', 400)
    const conversionId = String(input.conversionId ?? input.requestId ?? '').trim()
    if (conversionId === '') throw cleanupError('invalid_request', 'conversionId is required', 400)
    const todo = state.todos[id]
    if (todo === undefined) throw cleanupError('todo_not_found', 'TODO 不存在', 404)
    if (todo.deletedAt) throw cleanupError('todo_deleted', 'TODO 已删除', 410)
    if (todo.state === 'converted') {
      if (todo.convertedTo?.conversionId === conversionId) {
        return {
          ok: true,
          workspaceId: todo.convertedTo.workspaceId ?? null,
          workspaceKey: todo.convertedTo.workspaceKey ?? null,
          kind: todo.convertedTo.kind ?? null,
          todo,
          replayed: true,
        }
      }
      throw cleanupError('todo_not_open', 'TODO 已经转化过了', 409)
    }
    if (todo.state === 'archived') throw cleanupError('todo_not_open', '已归档的 TODO 需先恢复后再转化', 409)
    if (todo.state !== 'open') throw cleanupError('todo_not_open', 'TODO 已经转化过了', 409)
    if (input.revision !== undefined && Number(input.revision) !== Number(todo.revision)) {
      throw cleanupError('sync_conflict', 'TODO 已被其他设备更新，请刷新后再转化', 409)
    }
    const directory = path.resolve(rawPath)
    // A prior attempt may have created/registered the workspace before the TODO
    // write failed. conversionId/sourceTodoId make retry reuse it, never create
    // a second workspace for the same conversion.
    const priorRecord = Object.values(state.workspaces).find(record =>
      record.conversion?.conversionId === conversionId || record.conversion?.todoId === id)
    let workspace = priorRecord === undefined ? undefined : ctx.workspaceRegistry.get(priorRecord.workspaceId)
    if (workspace === undefined && priorRecord !== undefined) {
      workspace = ctx.workspaceRegistry.list().find(item => pathKey(item.path) === pathKey(directory))
    }
    let gitInfo = null
    if (workspace === undefined) {
      let stat
      try { stat = await fs.stat(directory) } catch { throw cleanupError('workspace_create_failed', `目录不存在：${directory}`, 400) }
      if (!stat.isDirectory()) throw cleanupError('workspace_create_failed', `路径不是目录：${directory}`, 400)
      gitInfo = await workspaceGitInfo(directory, { fresh: true })
      if (!gitInfo.hasGit) {
        if (input.initialize !== true) throw cleanupError('not_git_repo', '该目录尚未初始化 Git；确认后可初始化并转化为工作区', 409)
        await initializeRepository(directory)
      }
      workspace = await ctx.workspaceRegistry.create(directory, todo.title)
    }
    const workspaceId = String(workspace.id)
    await withState(st => {
      const record = ensureWorkspaceRecord(st, workspace, kind === 'managed')
      record.taskBranches = true
      if (kind === 'managed') record.managed = true
      record.conversion = {
        ...(record.conversion ?? {}),
        todoId: id,
        conversionId,
        at: record.conversion?.at ?? new Date().toISOString(),
      }
    })
    if (kind === 'managed') {
      const existingRecord = state.workspaces[workspaceId]
      if (existingRecord?.managed !== true || existingRecord?.gitStatus !== 'ok') {
        const promoteResult = await promoteWorkspace(workspaceId, { create: true, origin: 'created' })
        if (promoteResult?.error) throw cleanupError('workspace_create_failed', `大肥鱼工作区创建失败：${promoteResult.error}`, 502)
      }
    }
    const record = state.workspaces[workspaceId]
    const remote = record?.remoteUrl ?? gitInfo?.remoteUrl ?? null
    const remoteInfo = remote === null ? undefined : parseRemoteInfo(remote)
    const converted = await withState(st => {
      const current = st.todos[id]
      if (current === undefined) return null
      current.state = 'converted'
      current.workspaceLink = {
        workspaceId,
        workspaceKey: record?.workspaceKey ?? null,
        title: record?.title ?? current.title,
      }
      current.convertedTo = {
        kind,
        workspaceId,
        workspaceKey: record?.workspaceKey ?? null,
        date: todo.date,
        conversionId,
        ...(remoteInfo === undefined ? {} : { remote: { provider: remoteInfo.kind, repository: remoteInfo.fullName, url: remoteInfo.webUrl } }),
      }
      current.updatedAt = new Date().toISOString()
      current.revision = Number(current.revision ?? 1) + 1
      current.dirty = true
      return current
    })
    scheduleTodoAutoSyncAfterWrite()
    return { ok: true, workspaceId, workspaceKey: record?.workspaceKey ?? null, kind, todo: converted }
  }

  /** GitHub Contents API helpers for the dedicated cloud calendar repository. */
  function todoCloudPayload(todo) {
    const { dirty: _dirty, syncedRevision: _syncedRevision, resolvedWorkspaceId: _resolvedWorkspaceId, ...payload } = todo
    if (payload.workspaceLink !== null && typeof payload.workspaceLink === 'object' && !Array.isArray(payload.workspaceLink)) {
      const { workspaceId: _workspaceId, ...link } = payload.workspaceLink
      payload.workspaceLink = link
    }
    return payload
  }

  function todoContentEqual(left, right) {
    const project = value => JSON.stringify({
      title: value?.title,
      description: value?.description,
      date: value?.date,
      state: value?.state,
      archivedAt: value?.archivedAt ?? null,
      workspaceLink: value?.workspaceLink === null || typeof value?.workspaceLink !== 'object'
        ? null
        : {
          workspaceKey: value.workspaceLink.workspaceKey ?? null,
          title: value.workspaceLink.title ?? '',
        },
      deletedAt: value?.deletedAt ?? null,
      convertedTo: value?.convertedTo ?? null,
    })
    return project(left) === project(right)
  }

  /** Attach the local workspaceId for an associated workspace on this device. */
  function todoForClient(todo) {
    const link = todo?.workspaceLink
    if (link === null || link === undefined || typeof link !== 'object') return todo
    let resolvedWorkspaceId = null
    if (typeof link.workspaceKey === 'string' && link.workspaceKey !== '') {
      const record = Object.values(state.workspaces).find(item => item?.workspaceKey === link.workspaceKey)
      if (record !== undefined && ctx.workspaceRegistry.get(record.workspaceId) !== undefined) {
        resolvedWorkspaceId = String(record.workspaceId)
      }
    }
    if (resolvedWorkspaceId === null && typeof link.workspaceId === 'string' && link.workspaceId !== '' && ctx.workspaceRegistry.get(link.workspaceId) !== undefined) {
      resolvedWorkspaceId = link.workspaceId
    }
    return { ...todo, resolvedWorkspaceId }
  }

  async function ensureTodoCloudRepository() {
    const ownerInfo = await githubOwnerInfo()
    const owner = ownerInfo.owner
    const stored = state.todoSync?.repo
    const fullName = typeof stored === 'string' && stored.includes('/') ? stored : `${owner}/dsh-dafeiyu-calendar`
    const [repoOwner, repoName] = fullName.split('/')
    let repo = await githubRequest(`/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}`)
    let created = false
    if (repo.status === 404) {
      const createPath = ownerInfo.organization
        ? `/orgs/${encodeURIComponent(owner)}/repos`
        : '/user/repos'
      const made = await githubRequest(createPath, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: repoName, private: true, auto_init: true, description: 'Cloud calendar TODOs for 云·大肥鱼工作区' }),
      })
      if (!made.ok || made.body === undefined) throw cleanupError('calendar_sync_failed', `无法创建云日历仓库（${made.status}）`, 502)
      repo = made
      created = true
    } else if (!repo.ok || repo.body === undefined) {
      throw cleanupError('calendar_sync_failed', `无法读取云日历仓库（${repo.status}）`, 502)
    }
    const branch = repo.body.default_branch || 'main'
    const marker = await githubRequest(`/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/.dsh-calendar.json?ref=${encodeURIComponent(branch)}`)
    if (marker.status === 404) {
      if (!created) throw cleanupError('calendar_repo_unrecognized', '该仓库没有云日历标记，无法作为 TODO 同步仓库', 409)
      const content = Buffer.from(JSON.stringify({ plugin: PLUGIN_NAME, kind: 'dsh-calendar', schemaVersion: 1, createdAt: new Date().toISOString() }, null, 2) + '\n').toString('base64')
      const put = await githubRequest(`/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/contents/.dsh-calendar.json`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'Initialize 云·大肥鱼 calendar', content, branch }),
      })
      if (!put.ok) throw cleanupError('calendar_sync_failed', `无法初始化云日历仓库（${put.status}）`, 502)
    } else if (!marker.ok) {
      throw cleanupError('calendar_sync_failed', `无法读取云日历标记（${marker.status}）`, 502)
    } else {
      let parsedMarker
      try {
        parsedMarker = JSON.parse(Buffer.from(String(marker.body?.content ?? '').replace(/\s+/g, ''), 'base64').toString('utf8'))
      } catch {
        throw cleanupError('calendar_repo_unrecognized', '该仓库的云日历标记无效，已拒绝覆盖', 409)
      }
      if (parsedMarker?.kind !== 'dsh-calendar') throw cleanupError('calendar_repo_unrecognized', '该仓库的云日历标记无效，已拒绝覆盖', 409)
      if (parsedMarker?.schemaVersion !== 1) {
        throw cleanupError('calendar_schema_unsupported', `云日历仓库的 schemaVersion=${String(parsedMarker?.schemaVersion)} 不受支持，请升级插件`, 409)
      }
    }
    await withState(st => {
      st.todoSync = {
        ...(st.todoSync ?? {}),
        repo: `${repoOwner}/${repoName}`,
        conflicts: Array.isArray(st.todoSync?.conflicts) ? st.todoSync.conflicts : [],
      }
    })
    return { owner: repoOwner, repo: repoName, fullName: `${repoOwner}/${repoName}`, branch }
  }

  let calendarSyncInFlight = null
  /** Synchronize local TODOs with the dedicated private GitHub calendar repo. */
  function syncCalendarTodos() {
    if (calendarSyncInFlight !== null) return calendarSyncInFlight
    lastTodoAutoSyncAt = Date.now()
    calendarSyncInFlight = (async () => {
      await ensureStateLoaded()
      if (config.localCalendar === true) {
        throw cleanupError('local_calendar', '本地日历已开启，不进行云端 TODO 同步', 400)
      }
      const target = await ensureTodoCloudRepository()
      const dirResponse = await githubRequest(`/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/todos?ref=${encodeURIComponent(target.branch)}`)
      let entries = []
      if (dirResponse.status === 404) entries = []
      else if (!dirResponse.ok || !Array.isArray(dirResponse.body)) throw cleanupError('calendar_sync_failed', `无法读取 TODO 列表（${dirResponse.status}）`, 502)
      else entries = dirResponse.body.filter(entry => entry.type === 'file' && String(entry.name).endsWith('.json'))
      const remote = new Map()
      for (const entry of entries) {
        const pathPart = String(entry.path ?? `todos/${entry.name}`).split('/').map(encodeURIComponent).join('/')
        const file = await githubRequest(`/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/${pathPart}?ref=${encodeURIComponent(target.branch)}`)
        if (!file.ok || file.body === undefined) throw cleanupError('calendar_sync_failed', `无法读取云端 TODO ${entry.name}`, 502)
        let parsed
        try {
          parsed = JSON.parse(Buffer.from(String(file.body.content ?? '').replace(/\s+/g, ''), 'base64').toString('utf8'))
        } catch {
          throw cleanupError('calendar_sync_failed', `云端 TODO ${entry.name} 不是有效 JSON`, 502)
        }
        if (parsed === null || typeof parsed !== 'object' || typeof parsed.id !== 'string') continue
        if (parsed.schemaVersion !== 1) {
          throw cleanupError('calendar_schema_unsupported', `云端 TODO ${entry.name} 的 schemaVersion=${String(parsed.schemaVersion)} 不受支持，请升级插件`, 409)
        }
        remote.set(parsed.id, { todo: parsed, sha: file.body.sha ?? entry.sha })
      }
      const conflicts = []
      const adoptions = []
      const pushes = []
      const localSnapshot = JSON.parse(JSON.stringify(state.todos ?? {}))
      for (const [id, local] of Object.entries(localSnapshot)) {
        const remoteEntry = remote.get(id)
        if (remoteEntry === undefined) {
          pushes.push({ id, sha: undefined })
          continue
        }
        const rr = Number(remoteEntry.todo.revision ?? 0)
        if (local.dirty === true) {
          if (rr > Number(local.syncedRevision ?? 0)) {
            if (todoContentEqual(local, remoteEntry.todo)) {
              adoptions.push({ ...remoteEntry.todo, dirty: false, syncedRevision: rr })
            } else {
              conflicts.push(id)
            }
          } else {
            pushes.push({ id, sha: remoteEntry.sha })
          }
        } else if (rr > Number(local.syncedRevision ?? 0) || rr > Number(local.revision ?? 0)) {
          adoptions.push({ ...remoteEntry.todo, dirty: false, syncedRevision: rr })
        }
      }
      for (const [id, remoteEntry] of remote) {
        if (localSnapshot[id] !== undefined) continue
        const rr = Number(remoteEntry.todo.revision ?? 0)
        adoptions.push({ ...remoteEntry.todo, dirty: false, syncedRevision: rr })
      }
      await withState(st => {
        for (const todo of adoptions) st.todos[todo.id] = todo
        st.todoSync.conflicts = conflicts
        st.todoSync.repo = target.fullName
      })
      for (const push of pushes) {
        if (conflicts.includes(push.id)) continue
        const local = state.todos[push.id]
        if (local === undefined) continue
        const content = Buffer.from(`${JSON.stringify(todoCloudPayload(local), null, 2)}\n`).toString('base64')
        const response = await githubRequest(`/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/todos/${encodeURIComponent(local.id)}.json`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ message: `Update TODO ${local.id} (revision ${local.revision})`, content, branch: target.branch, ...(push.sha === undefined ? {} : { sha: push.sha }) }),
        })
        if (!response.ok) {
          if (response.status === 409 || response.status === 422) {
            await withState(st => { st.todoSync.conflicts = [...new Set([...(st.todoSync.conflicts ?? []), local.id])] })
            conflicts.push(local.id)
          } else {
            throw cleanupError('calendar_sync_failed', `写入云端 TODO 失败（${response.status}）`, 502)
          }
          continue
        }
        await withState(st => {
          const current = st.todos[local.id]
          if (current !== undefined && Number(current.revision) === Number(local.revision)) {
            current.dirty = false
            current.syncedRevision = current.revision
          }
        })
      }
      const uniqueConflicts = [...new Set(conflicts)]
      await withState(st => {
        st.todoSync = {
          ...(st.todoSync ?? {}),
          repo: target.fullName,
          lastSyncAt: new Date().toISOString(),
          error: uniqueConflicts.length > 0 ? '存在冲突，未覆盖任何一方' : null,
          conflicts: uniqueConflicts,
        }
      })
      return { ok: true, repo: target.fullName, pushed: pushes.length, adopted: adoptions.length, conflicts: uniqueConflicts, lastSyncAt: new Date().toISOString() }
    })().catch(async error => {
      const message = error instanceof Error ? error.message : String(error)
      ctx.logger.warn(`workspace-calendar: TODO sync failed: ${message}`)
      try {
        await ensureStateLoaded()
        await withState(st => {
          st.todoSync = { ...(st.todoSync ?? {}), error: message, lastErrorAt: new Date().toISOString() }
        })
      } catch (persistError) {
        ctx.logger.warn(`workspace-calendar: could not persist TODO sync error: ${String(persistError)}`)
      }
      throw error
    }).finally(() => {
      calendarSyncInFlight = null
    })
    return calendarSyncInFlight
  }

  /** Read one TODO file from the cloud calendar repository. */
  async function readCloudTodoFile(target, id) {
    const file = await githubRequest(`/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/todos/${encodeURIComponent(id)}.json?ref=${encodeURIComponent(target.branch)}`)
    if (file.status === 404) return { todo: null, sha: undefined }
    if (!file.ok || file.body === undefined) throw cleanupError('calendar_sync_failed', `无法读取云端 TODO ${id}（${file.status}）`, 502)
    let parsed
    try {
      parsed = JSON.parse(Buffer.from(String(file.body.content ?? '').replace(/\s+/g, ''), 'base64').toString('utf8'))
    } catch {
      throw cleanupError('calendar_sync_failed', `云端 TODO ${id} 不是有效 JSON`, 502)
    }
    if (parsed === null || typeof parsed !== 'object' || parsed.id !== id) throw cleanupError('calendar_sync_failed', `云端 TODO ${id} 的内容无效`, 502)
    if (parsed.schemaVersion !== 1) {
      throw cleanupError('calendar_schema_unsupported', `云端 TODO ${id} 的 schemaVersion=${String(parsed.schemaVersion)} 不受支持，请升级插件`, 409)
    }
    return { todo: parsed, sha: file.body.sha }
  }

  /** Apply the user's explicit choice for one conflicting TODO (never silent). */
  async function resolveTodoConflict(input) {
    await ensureStateLoaded()
    const id = String(input.id ?? '')
    const choice = String(input.choice ?? '')
    if (id === '' || !['overwrite', 'copy', 'discard'].includes(choice)) {
      throw cleanupError('invalid_request', 'id 和 choice（overwrite/copy/discard）必填', 400)
    }
    if (config.localCalendar === true) throw cleanupError('local_calendar', '本地日历模式下没有云端冲突', 400)
    if (!Array.isArray(state.todoSync?.conflicts) || !state.todoSync.conflicts.includes(id)) {
      throw cleanupError('not_conflict', '该 TODO 当前没有同步冲突', 409)
    }
    const local = state.todos[id]
    if (local === undefined) throw cleanupError('todo_not_found', 'TODO 不存在', 404)
    const target = await ensureTodoCloudRepository()
    const remote = await readCloudTodoFile(target, id)
    const remoteTodo = remote.todo
    const remoteRevision = Number(remoteTodo?.revision ?? 0)
    const now = new Date().toISOString()
    const clearConflict = (remainingConflicts) => {
      const left = [...new Set(remainingConflicts)].filter(item => item !== id)
      return {
        ...(state.todoSync ?? {}),
        repo: target.fullName,
        conflicts: left,
        error: left.length > 0 ? '存在冲突，未覆盖任何一方' : null,
      }
    }
    if (choice === 'discard') {
      if (remoteTodo === null) throw cleanupError('todo_conflict_missing_remote', '远端 TODO 已不存在，无法放弃本地版本', 409)
      await withState(st => {
        st.todos[id] = { ...remoteTodo, dirty: false, syncedRevision: remoteRevision }
        st.todoSync = clearConflict(st.todoSync?.conflicts ?? [])
      })
      return { ok: true, choice, todo: state.todos[id], conflicts: state.todoSync?.conflicts ?? [] }
    }
    if (choice === 'overwrite') {
      const revision = Math.max(Number(local.revision ?? 1), remoteRevision) + 1
      const updated = { ...todoCloudPayload(local), revision, updatedAt: now }
      const content = Buffer.from(`${JSON.stringify(updated, null, 2)}\n`).toString('base64')
      const response = await githubRequest(`/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/todos/${encodeURIComponent(id)}.json`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          message: `Resolve TODO conflict ${id} with local version (revision ${revision})`,
          content,
          branch: target.branch,
          ...(remote.sha === undefined ? {} : { sha: remote.sha }),
        }),
      })
      if (!response.ok) throw cleanupError('calendar_sync_failed', `覆盖云端 TODO 失败（${response.status}）`, 502)
      await withState(st => {
        const current = st.todos[id]
        if (current !== undefined) {
          current.revision = revision
          current.updatedAt = now
          current.dirty = false
          current.syncedRevision = revision
        }
        st.todoSync = clearConflict(st.todoSync?.conflicts ?? [])
      })
      return { ok: true, choice, todo: state.todos[id], conflicts: state.todoSync?.conflicts ?? [] }
    }
    // copy: keep the local intent as a new TODO; adopt the remote version on the original.
    if (remoteTodo === null) throw cleanupError('todo_conflict_missing_remote', '远端 TODO 已不存在，无法另存副本', 409)
    const copyId = randomUUID()
    const baseTitle = String(local.title ?? '').trim()
    const copyTitle = `${baseTitle} (副本)`.slice(0, TODO_TITLE_MAX)
    await withState(st => {
      st.todos[id] = { ...remoteTodo, dirty: false, syncedRevision: remoteRevision }
      st.todos[copyId] = {
        ...local,
        id: copyId,
        title: copyTitle,
        createdAt: now,
        updatedAt: now,
        revision: 1,
        dirty: true,
        syncedRevision: 0,
      }
      st.todoSync = clearConflict(st.todoSync?.conflicts ?? [])
    })
    let syncResult = null
    let syncError = null
    try {
      syncResult = await syncCalendarTodos()
    } catch (error) {
      syncError = error instanceof Error ? error.message : String(error)
      ctx.logger.warn(`workspace-calendar: push after TODO conflict copy failed: ${syncError}`)
    }
    return { ok: true, choice, copyId, todo: state.todos[copyId], conflicts: state.todoSync?.conflicts ?? [], syncError, syncResult }
  }

  let todoAutoSyncTimer = null
  let lastTodoAutoSyncAt = 0

  /**
   * Debounced task-side catch-up sync. Startup, polls (calendar open / reconnect)
   * and every local write call this; it only runs when local dirty work or a
   * configured calendar repo exists, and respects the TTL to avoid hammering.
   */
  function scheduleTodoAutoSync(delayMs = 250) {
    if (stopped || config.localCalendar === true || todoAutoSyncTimer !== null) return
    todoAutoSyncTimer = setTimeout(() => {
      todoAutoSyncTimer = null
      void (async () => {
        try {
          await ensureStateLoaded()
          if (stopped || config.localCalendar === true || calendarSyncInFlight !== null) return
          const hasRepo = typeof state.todoSync?.repo === 'string' && state.todoSync.repo !== ''
          const hasDirty = Object.values(state.todos ?? {}).some(todo => todo?.dirty === true)
          if (!hasRepo && !hasDirty) return
          if (Date.now() - lastTodoAutoSyncAt < TODO_AUTO_SYNC_INTERVAL_MS) return
          lastTodoAutoSyncAt = Date.now()
          await syncCalendarTodos()
        } catch (error) {
          ctx.logger.warn(`workspace-calendar: automatic TODO sync failed: ${String(error)}`)
        }
      })()
    }, Math.max(0, Number(delayMs) || 0))
    if (typeof todoAutoSyncTimer?.unref === 'function') todoAutoSyncTimer.unref()
  }

  /** Local writes bypass the regular poll interval and schedule an immediate sync. */
  function scheduleTodoAutoSyncAfterWrite() {
    lastTodoAutoSyncAt = 0
    scheduleTodoAutoSync(250)
  }

  /** Export the calendar TODOs as a portable JSON document. */
  function exportCalendarTodos() {
    const todos = Object.values(state.todos ?? {})
      .filter(todo => todo !== null && typeof todo === 'object' && !todo.deletedAt)
      .sort((left, right) => String(left.date ?? '').localeCompare(String(right.date ?? '')) || String(left.id ?? '').localeCompare(String(right.id ?? '')))
      .map(todo => todoCloudPayload(todo))
    return {
      version: 1,
      plugin: PLUGIN_NAME,
      kind: 'dsh-workspace-calendar-todos',
      exportedAt: new Date().toISOString(),
      todos,
    }
  }

  /** Merge TODO records from an exported calendar file into the local calendar. */
  async function importCalendarTodos(input) {
    await ensureStateLoaded()
    const source = Array.isArray(input)
      ? input
      : input !== null && typeof input === 'object' && Array.isArray(input.todos)
        ? input.todos
        : input !== null && typeof input === 'object' && typeof input.title === 'string'
          ? [input]
          : null
    if (source === null) throw cleanupError('invalid_request', '导入文件不是有效的日历导出文件', 400)
    if (source.length > 5000) throw cleanupError('invalid_request', '一次最多导入 5000 条 TODO', 400)
    const now = new Date().toISOString()
    let added = 0
    let updated = 0
    let skipped = 0
    await withState(st => {
      for (const raw of source) {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) { skipped += 1; continue }
        let fields
        try { fields = normalizeTodoFields(raw) } catch { skipped += 1; continue }
        const id = typeof raw.id === 'string' && raw.id.trim() !== '' ? raw.id : randomUUID()
        const current = st.todos[id]
        const workspaceLink = normalizeTodoWorkspaceLink(raw.workspaceLink, current?.workspaceLink ?? null)
        const rawState = raw.state === 'converted' ? 'converted' : raw.state === 'archived' ? 'archived' : 'open'
        if (current !== undefined && !current.deletedAt) {
          const currentAt = Date.parse(current.updatedAt ?? '') || 0
          const incomingAt = Date.parse(raw.updatedAt ?? '') || 0
          if (incomingAt > 0 && incomingAt < currentAt) { skipped += 1; continue }
          const state = rawState === 'converted' ? 'converted' : rawState === 'archived' ? 'archived' : (current.state === 'converted' ? 'converted' : 'open')
          st.todos[id] = {
            ...current,
            ...fields,
            state,
            archivedAt: state === 'archived'
              ? (typeof raw.archivedAt === 'string' && raw.archivedAt !== '' ? raw.archivedAt : (current.archivedAt ?? now))
              : null,
            workspaceLink,
            convertedTo: raw.convertedTo !== null && typeof raw.convertedTo === 'object'
              ? raw.convertedTo
              : (current.convertedTo ?? null),
            updatedAt: now,
            revision: Number(current.revision ?? 1) + 1,
            dirty: true,
          }
          updated += 1
          continue
        }
        st.todos[id] = {
          id,
          schemaVersion: 1,
          ...fields,
          workspaceLink,
          createdAt: typeof raw.createdAt === 'string' && raw.createdAt !== '' ? raw.createdAt : now,
          updatedAt: now,
          revision: 1,
          state: rawState,
          archivedAt: rawState === 'archived'
            ? (typeof raw.archivedAt === 'string' && raw.archivedAt !== '' ? raw.archivedAt : now)
            : null,
          convertedTo: raw.convertedTo !== null && typeof raw.convertedTo === 'object' ? raw.convertedTo : null,
          deletedAt: null,
          dirty: true,
          syncedRevision: 0,
        }
        added += 1
      }
    })
    scheduleTodoAutoSyncAfterWrite()
    return { ok: true, added, updated, skipped, total: Object.values(state.todos ?? {}).filter(todo => !todo.deletedAt).length }
  }

  /** Delete one archived task: session, worktree, local branch, and remote branch. */
  async function deleteTask(sessionId, options = {}) {
    await ensureStateLoaded()
    const scopedWorkspaceId = options.workspaceId === undefined || options.workspaceId === null || String(options.workspaceId) === ''
      ? undefined
      : String(options.workspaceId)
    const findScopedTask = () => {
      if (scopedWorkspaceId === undefined) return findTask(sessionId)
      const record = state.workspaces[scopedWorkspaceId]
      if (record === undefined) return undefined
      const task = findTaskInRecord(record, sessionId)
      return task === undefined ? undefined : { record, task }
    }
    const found = findScopedTask()
    if (found === undefined) throw cleanupError('unknown-task', `unknown task: ${sessionId}`, 404)
    const workspace = ctx.workspaceRegistry.get(found.record.workspaceId)
    if (workspace === undefined) throw cleanupError('unknown-workspace', `unknown workspace: ${found.record.workspaceId}`, 404)
    if (!taskEnabled(found.record)) throw cleanupError('not_task_workspace', 'workspace does not have task branches', 400)
    if (found.task.deletedAt) return { ok: true, sessionId: String(sessionId), alreadyDeleted: true }
    const taskKey = Object.keys(found.record.tasks ?? {}).find(key => found.record.tasks[key] === found.task) ?? String(sessionId)
    if (options.dryRun === true) {
      return inspectCleanup(workspace.id, sessionId, { skipRemoteCheck: options.skipRemoteCheck === true })
    }
    if (options.skipRemoteCheck !== true) {
      const info = await inspectCleanup(workspace.id, sessionId)
      if (!info.canDelete) {
        const blocker = info.blockers[0]
        throw cleanupError(blocker.code, blocker.message, blocker.code === 'unknown-task' ? 404 : 400)
      }
      if (info.requiresForce && options.force !== true) {
        const warning = info.warnings.find(item => item.code === 'worktree-dirty' || item.code === 'branch-unmerged')
        throw cleanupError(warning?.code ?? 'force-required', warning?.message ?? 'force is required', 400)
      }
    }
    return withWorkspaceCleanupLock(workspace.id, async () => {
      const currentInfo = await inspectCleanup(workspace.id, sessionId, { skipRemoteCheck: options.skipRemoteCheck === true })
      if (!currentInfo.canDelete) {
        const blocker = currentInfo.blockers[0]
        throw cleanupError(blocker.code, blocker.message, 400)
      }
      if (currentInfo.requiresForce && options.force !== true) {
        const warning = currentInfo.warnings.find(item => item.code === 'worktree-dirty' || item.code === 'branch-unmerged')
        throw cleanupError(warning?.code ?? 'force-required', warning?.message ?? 'force is required', 400)
      }
      try {
        await ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: could not stop task ${sessionId}: ${String(error)}`)
      }
      const worktreeResult = await removeTaskWorktree(workspace, currentInfo, options.force === true)
      const remoteResult = await deleteTaskRemoteBranch(workspace, currentInfo, options.remoteBranches)
      const localResult = await deleteTaskBranch(workspace, currentInfo, options.force === true)
      const sessionResult = await deleteSessionRecord(sessionId)
      const now = new Date().toISOString()
      await withState(st => {
        const target = st.workspaces[String(workspace.id)]?.tasks?.[String(taskKey)]
        if (target !== undefined) {
          target.deletedAt = now
          target.cleanup = {
            at: now,
            branch: currentInfo.task.branch,
            worktreePath: currentInfo.task.worktreePath,
            localBranchDeletedAt: localResult.deleted ? now : null,
            remoteBranchDeletedAt: remoteResult.deleted ? now : null,
            sessionDeletedAt: sessionResult.fileDeleted ? now : null,
            sessionFileDeleted: sessionResult.fileDeleted === true,
            remotePending: remoteResult.pending ?? null,
            sessionDeletePending: sessionResult.pending ?? null,
            warnings: currentInfo.warnings.map(item => item.code),
          }
        }
      })
      return {
        ok: true,
        sessionId: String(sessionId),
        branch: currentInfo.task.branch,
        deletedAt: now,
        worktreeRemoved: worktreeResult.removed === true,
        localBranchDeleted: localResult.deleted === true,
        remoteBranchDeleted: remoteResult.deleted === true,
        remotePending: remoteResult.pending !== undefined && remoteResult.pending !== null,
        sessionDeleted: sessionResult.fileDeleted === true,
        sessionFileDeleted: sessionResult.fileDeleted === true,
        sessionDeletePending: sessionResult.pending !== undefined && sessionResult.pending !== null,
        warnings: currentInfo.warnings.map(item => item.code),
      }
    })
  }

  /** Clean every archived task of one workspace. */
  async function cleanupWorkspace(workspaceId, options = {}) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw cleanupError('unknown-workspace', `unknown workspace: ${workspaceId}`, 404)
    const record = state.workspaces[String(workspace.id)]
    if (!taskEnabled(record)) throw cleanupError('not_task_workspace', 'workspace does not have task branches', 400)
    // Use the task records themselves, keyed by their current session id. The
    // registry's session id list can differ after an edit/clear, and two
    // workspace records can legitimately share a session id, so every delete
    // below is scoped to this workspace instead of the first global match.
    const candidates = Object.entries(record.tasks ?? {})
      .filter(([, task]) => task !== undefined && task !== null && !task.deletedAt && task.archivedAt !== undefined && task.archivedAt !== null)
      .map(([sessionId, task]) => ({ sessionId, task }))
    const tasks = []
    let deletable = 0
    let blocked = 0
    if (options.dryRun === true) {
      for (const candidate of candidates) {
        const task = candidate.task
        try {
          const info = await inspectCleanup(workspace.id, candidate.sessionId, { skipRemoteCheck: true })
          if (info.canDelete) deletable += 1
          else blocked += 1
          tasks.push({
            sessionId: String(candidate.sessionId),
            branch: task.branch ?? null,
            canDelete: info.canDelete,
            requiresForce: info.requiresForce,
            blockers: info.blockers,
            warnings: info.warnings,
          })
        } catch (error) {
          blocked += 1
          tasks.push({
            sessionId: String(candidate.sessionId),
            branch: task.branch ?? null,
            canDelete: false,
            error: String(error?.message ?? error),
          })
        }
      }
      return {
        ok: true,
        workspaceId: String(workspace.id),
        dryRun: true,
        summary: {
          total: candidates.length,
          deletable,
          blocked,
          deleted: 0,
          failed: 0,
          branchesDeleted: 0,
          sessionsDeleted: 0,
          remotePending: 0,
          sessionDeletePending: 0,
        },
        tasks,
      }
    }
    const remoteBranches = await remoteBranchNamesAt(workspace.path)
    for (const candidate of candidates) {
      const task = candidate.task
      try {
        const result = await deleteTask(candidate.sessionId, {
          workspaceId: String(workspace.id),
          force: options.force === true,
          skipRemoteCheck: true,
          remoteBranches,
        })
        tasks.push({ sessionId: String(candidate.sessionId), branch: task.branch ?? null, status: 'deleted', ...result })
      } catch (error) {
        tasks.push({
          sessionId: String(candidate.sessionId),
          branch: task.branch ?? null,
          status: 'failed',
          error: String(error?.message ?? error),
          code: error?.code ?? null,
        })
      }
    }
    const deleted = tasks.filter(item => item.status === 'deleted').length
    const failed = tasks.filter(item => item.status === 'failed').length
    return {
      ok: true,
      workspaceId: String(workspace.id),
      dryRun: false,
      summary: {
        total: candidates.length,
        deleted,
        failed,
        skipped: 0,
        branchesDeleted: tasks.filter(item => item.localBranchDeleted === true || item.remoteBranchDeleted === true).length,
        sessionsDeleted: tasks.filter(item => item.sessionDeleted === true).length,
        remotePending: tasks.filter(item => item.remotePending === true).length,
        sessionDeletePending: tasks.filter(item => item.sessionDeletePending === true).length,
      },
      tasks,
    }
  }

  /** Retry remote branch and session-file cleanup in the background. */
  async function retryPendingCleanups() {
    if (cleanupRetryRunning) return
    cleanupRetryRunning = true
    try {
      await ensureStateLoaded()
      const now = Date.now()
      for (const [workspaceId, record] of Object.entries(state.workspaces)) {
        if (!taskEnabled(record)) continue
        for (const [sessionId, task] of Object.entries(record.tasks ?? {})) {
          if (!task.deletedAt || task.cleanup === null || task.cleanup === undefined) continue
          const pendingRemote = task.cleanup.remotePending ?? null
          const pendingSession = task.cleanup.sessionDeletePending ?? null
          if (pendingRemote === null && pendingSession === null) continue
          const key = `${workspaceId}:${sessionId}`
          const nextAt = cleanupRetryAt.get(key) ?? 0
          if (now < nextAt) continue
          const directory = record.path
          if (directory === undefined || directory === null || !existsSync(directory)) {
            cleanupRetryAt.set(key, now + 6 * 60 * 60_000)
            continue
          }
          const remoteTaskId = `cleanup:${workspaceId}:${sessionId}:remote`
          const sessionTaskId = `cleanup:${workspaceId}:${sessionId}:session`
          let remoteDone = pendingRemote === null
          let remoteDeleted = false
          let sessionDone = pendingSession === null
          let sessionFileDeleted = false
          if (pendingRemote !== null) {
            if (cancelledCleanup.has(remoteTaskId)) {
              await withState(st => {
                const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                if (target?.cleanup) target.cleanup.remotePending = null
              })
              remoteDone = true
            } else {
              cleanupRunning.add(remoteTaskId)
              try {
                const defaultBranch = await detectDefaultBranch(directory)
                const refs = task.branch ? await collectBranchRefs(workspaceId, directory, task.branch, sessionId) : []
                if (refs.length > 0 || task.branch === defaultBranch) {
                  remoteDone = true
                } else {
                  const result = await deleteRemoteBranchAt(directory, task.branch)
                  if (result.deleted) {
                    remoteDone = true
                    remoteDeleted = true
                  } else if (cancelledCleanup.has(remoteTaskId)) {
                    remoteDone = true
                    await withState(st => {
                      const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                      if (target?.cleanup) target.cleanup.remotePending = null
                    })
                  } else {
                    const attempts = (pendingRemote.attempts ?? 0) + 1
                    await withState(st => {
                      const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                      if (target?.cleanup?.remotePending) {
                        target.cleanup.remotePending.attempts = attempts
                        target.cleanup.remotePending.lastError = result.error ?? 'remote branch deletion failed'
                        target.cleanup.remotePending.at = new Date().toISOString()
                      }
                    })
                  }
                }
              } finally {
                cleanupRunning.delete(remoteTaskId)
              }
            }
          }
          if (pendingSession !== null) {
            if (cancelledCleanup.has(sessionTaskId)) {
              await withState(st => {
                const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                if (target?.cleanup) target.cleanup.sessionDeletePending = null
              })
              sessionDone = true
            } else {
              cleanupRunning.add(sessionTaskId)
              try {
                const result = await deleteSessionRecord(sessionId)
                if (result.fileDeleted) {
                  sessionDone = true
                  sessionFileDeleted = true
                } else if (cancelledCleanup.has(sessionTaskId)) {
                  sessionDone = true
                  await withState(st => {
                    const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                    if (target?.cleanup) target.cleanup.sessionDeletePending = null
                  })
                } else if (result.pending !== null && result.pending !== undefined) {
                  await withState(st => {
                    const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                    if (target?.cleanup) {
                      target.cleanup.sessionDeletePending = {
                        ...result.pending,
                        attempts: (pendingSession.attempts ?? 0) + 1,
                      }
                    }
                  })
                } else {
                  sessionDone = true
                }
              } finally {
                cleanupRunning.delete(sessionTaskId)
              }
            }
          }
          await withState(st => {
            const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
            if (target === undefined || !target.cleanup) return
            if (remoteDone) {
              target.cleanup.remotePending = null
              if (remoteDeleted) target.cleanup.remoteBranchDeletedAt = new Date().toISOString()
            }
            if (sessionDone) {
              target.cleanup.sessionDeletePending = null
              target.cleanup.sessionFileDeleted = sessionFileDeleted
              target.cleanup.sessionDeletedAt = sessionFileDeleted ? new Date().toISOString() : null
            }
          })
          if (!remoteDone || !sessionDone) {
            const attempts = Math.max(
              pendingRemote?.attempts ?? 0,
              pendingSession?.attempts ?? 0,
            ) + 1
            const steps = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000]
            const delay = steps[Math.min(Math.max(attempts - 1, 0), steps.length - 1)]
            cleanupRetryAt.set(key, now + delay)
          } else {
            cleanupRetryAt.delete(key)
          }
          cancelledCleanup.delete(remoteTaskId)
          cancelledCleanup.delete(sessionTaskId)
        }
      }
    } finally {
      cleanupRetryRunning = false
    }
  }

  /** Archive every task of a workspace and record its archive time. */
  async function archiveWorkspace(workspaceId) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    const now = new Date().toISOString()
    const failures = []
    for (const sessionId of workspace.sessionIds) {
      const existing = state.workspaces[String(workspace.id)]?.tasks?.[String(sessionId)]
      if (existing?.deletedAt) continue
      try {
        await ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
      } catch (error) {
        if (error?.name !== 'WorkspaceUnknownSessionError') {
          failures.push({ sessionId: String(sessionId), error: String(error) })
        }
      }
    }
    await withState(st => {
      const record = ensureWorkspaceRecord(st, workspace, false)
      record.archivedAt = now
      for (const task of Object.values(record.tasks ?? {})) {
        if (task.deletedAt) continue
        if (task.archivedAt === undefined || task.archivedAt === null) task.archivedAt = now
      }
    })
    let pushed
    const token = await resolveGitTokenForDirectory(workspace.path)
    if (autoPush && token !== '') {
      try { pushed = await syncWorkspace(workspaceId) } catch (error) { pushed = { error: String(error) } }
    }
    return { workspaceId: String(workspace.id), archivedAt: now, failures, pushed }
  }

  /** Restore every archived task of a workspace and clear its archive time. */
  async function unarchiveWorkspace(workspaceId) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    if (state.workspaces[String(workspace.id)]?.lifecycle === 'archived') {
      throw cleanupError('workspace_archived', '该工作区已经完成归档清理，不能恢复', 409)
    }
    const failures = []
    for (const sessionId of workspace.sessionIds) {
      const existing = state.workspaces[String(workspace.id)]?.tasks?.[String(sessionId)]
      if (existing?.deletedAt) continue
      try {
        await ctx.workspaceRegistry.unarchiveSession(sessionId)
      } catch (error) {
        failures.push({ sessionId: String(sessionId), error: String(error) })
      }
    }
    await withState(st => {
      const record = st.workspaces[String(workspace.id)]
      if (record !== undefined) {
        record.archivedAt = null
        for (const task of Object.values(record.tasks ?? {})) {
          if (!task.deletedAt) task.archivedAt = null
        }
      }
    })
    return { workspaceId: String(workspace.id), archivedAt: null, failures }
  }

  /** Build the Client-facing workspace state. */
  async function statePayload() {
    await ensureStateLoaded()
    void refreshPendingReviews().catch(error => ctx.logger.warn(`workspace-calendar: review refresh scheduling failed: ${String(error)}`))
    scheduleTodoAutoSync()
    const workspaces = ctx.workspaceRegistry.list()
    const snapshots = await ctx.sessionPersistence.list()
    const headers = new Map(snapshots.map(snapshot => [String(snapshot.header.id), snapshot.header]))
    const archived = new Set(ctx.workspaceRegistry.archivedSessionIds.map(String))
    const vscodeInstalled = await checkVscode()
    const githubTokenConfigured = (await resolveGithubToken()) !== ''
    const gitlabTokenConfigured = (await resolveGitlabToken()) !== ''
    const items = await Promise.all(workspaces.map(async workspace => {
      const id = String(workspace.id)
      const record = state.workspaces[id]
      const managed = record?.managed === true
      const taskCapable = taskEnabled(record)
      const gitInfo = await workspaceGitInfo(workspace.path)
      const branches = taskCapable && existsSync(workspace.path) ? await listBranches(workspace.path) : []
      const tasks = workspace.sessionIds.map(sessionId => {
        const sid = String(sessionId)
        const header = headers.get(sid)
        const task = taskCapable ? record?.tasks?.[sid] : undefined
        if (task?.deletedAt) return null
        return {
          taskId: task?.taskId ?? sid,
          sessionId: sid,
          currentSessionId: task?.currentSessionId ?? sid,
          title: task?.mainTask === true ? mainTaskTitle(workspace) : (typeof task?.title === 'string' ? task.title : null),
          mainTask: task?.mainTask === true,
          createdAt: header !== undefined ? new Date(header.createdAt).toISOString() : (task?.createdAt ?? null),
          cwd: header?.cwd ?? null,
          branch: task?.branch ?? null,
          worktreePath: task?.worktreePath ?? null,
          phase: task?.phase ?? 'active',
          baseBranch: task?.baseBranch ?? null,
          completedAt: task?.completedAt ?? null,
          review: task?.review ?? null,
          reviewError: task?.reviewError ?? null,
          reviewLastAttemptAt: task?.reviewLastAttemptAt ?? null,
          merge: task?.merge ?? { state: 'unmerged' },
          archived: archived.has(sid),
          archivedAt: task?.archivedAt ?? null,
          archive: task?.archive ?? null,
          prepare: task?.prepare ?? null,
          error: task?.error ?? null,
        }
      }).filter(Boolean).sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
      const taskRecords = Object.values(record?.tasks ?? {})
      const cleanup = {
        pendingRemote: taskRecords.filter(task => task.cleanup?.remotePending).length,
        pendingSession: taskRecords.filter(task => task.cleanup?.sessionDeletePending).length,
      }
      const reviewRemote = parseRemoteInfo(gitInfo.remoteUrl ?? record?.remoteUrl)
      const autoReviewAvailable = managed && taskCapable && (
        (reviewRemote?.kind === 'github' && githubTokenConfigured)
        || (reviewRemote?.kind === 'gitlab' && gitlabTokenConfigured)
      )
      return {
        workspaceId: id,
        workspaceKey: record?.workspaceKey ?? null,
        title: workspace.title,
        path: workspace.path,
        createdAt: workspace.createdAt,
        color: Number.isInteger(record?.color) ? record.color : 0,
        managed,
        taskBranches: record?.taskBranches === true || managed,
        autoReviewEnabled: managed && record?.autoReviewEnabled === true,
        autoReviewAvailable,
        autoReviewProvider: reviewRemote?.kind === 'github' || reviewRemote?.kind === 'gitlab' ? reviewRemote.kind : null,
        visibility: record?.visibility === 'hidden' ? 'hidden' : 'visible',
        lifecycle: record?.lifecycle ?? 'active',
        archivedAt: record?.archivedAt ?? null,
        defaultArchiveAt: addDays(workspace.createdAt, defaultArchiveDays),
        pathMissing: !existsSync(workspace.path),
        git: {
          exists: gitInfo.exists,
          empty: gitInfo.empty,
          hasGit: gitInfo.hasGit,
          root: gitInfo.root,
          remoteUrl: gitInfo.remoteUrl,
          remoteHost: gitInfo.remoteHost,
          repoFullName: gitInfo.repoFullName,
          repoName: gitInfo.repoName,
          branch: gitInfo.branch,
        },
        repo: {
          repoName: record?.repoName ?? gitInfo.repoName ?? slugify(workspace.title),
          remoteUrl: managed ? (record?.remoteUrl ?? gitInfo.remoteUrl) : gitInfo.remoteUrl,
          remoteHost: managed ? (record?.remoteHost ?? gitInfo.remoteHost) : gitInfo.remoteHost,
          repoFullName: managed ? (record?.repoFullName ?? gitInfo.repoFullName) : gitInfo.repoFullName,
          createdByPlugin: managed ? record?.createdByPlugin === true : false,
          markerOrigin: managed ? (record?.markerOrigin ?? null) : null,
          status: managed ? (record?.gitStatus ?? 'pending') : 'unmanaged',
          error: managed ? (record?.gitError ?? null) : null,
        },
        branches,
        tasks,
        cleanup,
        background: backgroundTaskPayload(id),
      }
    }))
    return {
      ok: true,
      now: new Date().toISOString(),
      config: {
        workRoot,
        proxy,
        defaultArchiveDays,
        githubConfigured: githubTokenConfigured,
        gitlabConfigured: gitlabTokenConfigured,
        githubOwner,
        githubPrivate: config.githubPrivate !== false,
        autoPush,
        localCalendar: config.localCalendar === true,
        vscodeCommand,
      },
      vscodeInstalled,
      workspaces: items,
      todos: Object.values(state.todos ?? {})
        .sort((left, right) => String(left.date).localeCompare(String(right.date)))
        .map(todoForClient),
      todoSync: {
        repo: state.todoSync?.repo ?? null,
        lastSyncAt: state.todoSync?.lastSyncAt ?? null,
        error: state.todoSync?.error ?? null,
        lastErrorAt: state.todoSync?.lastErrorAt ?? null,
        conflicts: Array.isArray(state.todoSync?.conflicts) ? state.todoSync.conflicts : [],
      },
      sessionCleanup: Array.isArray(state.sessionCleanupQueue) ? state.sessionCleanupQueue.map(entry => ({
        sessionId: entry.sessionId,
        taskId: entry.taskId ?? null,
        reason: entry.reason ?? null,
        attempts: entry.attempts ?? 0,
        lastError: entry.lastError ?? null,
      })) : [],
    }
  }

  /** Build the GIT map payload: workspace Git facts plus GitHub repositories. */
  async function gitmapPayload(refresh) {
    await ensureStateLoaded()
    if (refresh !== true && gitmapCache.data !== null && Date.now() - gitmapCache.at < GITMAP_CACHE_TTL_MS) return gitmapCache.data
    const workspaces = ctx.workspaceRegistry.list()
    const items = await Promise.all(workspaces.map(async workspace => {
      const id = String(workspace.id)
      const record = state.workspaces[id]
      const managed = record?.managed === true
      const gitInfo = await workspaceGitInfo(workspace.path)
      const repoFullName = managed ? (record?.repoFullName ?? gitInfo.repoFullName) : gitInfo.repoFullName
      const repoName = managed ? (record?.repoName ?? gitInfo.repoName) : gitInfo.repoName
      const remoteUrl = managed ? (record?.remoteUrl ?? gitInfo.remoteUrl) : gitInfo.remoteUrl
      const remoteHost = managed ? (record?.remoteHost ?? gitInfo.remoteHost) : gitInfo.remoteHost
      const remoteInfo = parseRemoteInfo(remoteUrl)
      return {
        workspaceId: id,
        title: workspace.title,
        path: workspace.path,
        createdAt: workspace.createdAt,
        archivedAt: record?.archivedAt ?? null,
        managed,
        color: Number.isInteger(record?.color) ? record.color : 0,
        exists: gitInfo.exists,
        empty: gitInfo.empty,
        hasGit: gitInfo.hasGit,
        root: gitInfo.root,
        remoteUrl,
        webUrl: remoteInfo?.webUrl ?? remoteUrl,
        remoteHost,
        repoFullName,
        repoName,
        branch: gitInfo.branch,
        createdByPlugin: managed ? record?.createdByPlugin === true : false,
        markerOrigin: managed ? (record?.markerOrigin ?? null) : null,
        gitStatus: managed ? (record?.gitStatus ?? 'pending') : 'unmanaged',
        gitError: managed ? (record?.gitError ?? null) : null,
        git: {
          exists: gitInfo.exists,
          empty: gitInfo.empty,
          hasGit: gitInfo.hasGit,
          root: gitInfo.root,
          remoteUrl,
          remoteHost,
          repoFullName,
          repoName,
          branch: gitInfo.branch,
        },
        taskCount: workspace.sessionIds.filter(sessionId => !record?.tasks?.[String(sessionId)]?.deletedAt).length,
      }
    }))
    const summary = {
      workspaces: items.length,
      managed: items.filter(item => item.managed).length,
      githubCloud: items.filter(item => item.remoteHost === 'github').length,
      gitlabCloud: items.filter(item => item.remoteHost === 'gitlab').length,
      otherCloud: items.filter(item => item.remoteHost === 'other').length,
      localGit: items.filter(item => item.hasGit && item.remoteHost === null).length,
      noGit: items.filter(item => !item.hasGit && item.exists).length,
      missing: items.filter(item => !item.exists).length,
      pluginRepos: 0,
      orphanRepos: 0,
      linkedRepos: 0,
    }
    let reposError = null
    const token = await resolveGithubToken()
    if (token === '') {
      reposError = 'GitHub token is not configured'
    } else if (repoSummaryCache.at === 0 || Date.now() - repoSummaryCache.at > REPO_CACHE_TTL_MS || refresh === true) {
      // Refresh the remote counts off the request path; the GIT map uses the
      // local records until the background refresh completes.
      void refreshRepoSummary()
    }
    const pluginNames = new Set()
    const orphanNames = new Set()
    const linkedNames = new Set()
    for (const item of items) if (typeof item.repoFullName === 'string' && item.repoFullName !== '') linkedNames.add(item.repoFullName)
    for (const record of Object.values(state.workspaces)) {
      if (typeof record.repoFullName !== 'string' || record.repoFullName === '') continue
      const createdByPlugin = record.createdByPlugin === true || record.markerOrigin === 'created'
      if (createdByPlugin) pluginNames.add(record.repoFullName)
      if (ctx.workspaceRegistry.get(record.workspaceId) === undefined && (createdByPlugin || record.markerOrigin !== null)) {
        orphanNames.add(record.repoFullName)
      }
    }
    if (repoSummaryCache.at > 0) {
      summary.pluginRepos = repoSummaryCache.pluginRepos
      summary.orphanRepos = repoSummaryCache.orphanRepos
      summary.linkedRepos = repoSummaryCache.linkedRepos
    } else {
      summary.pluginRepos = pluginNames.size
      summary.orphanRepos = orphanNames.size
      summary.linkedRepos = linkedNames.size
    }
    const payload = {
      ok: true,
      now: new Date().toISOString(),
      config: {
        githubConfigured: token !== '',
        githubOwner,
        githubPrivate: config.githubPrivate !== false,
        autoPush,
      },
      summary,
      workspaces: items,
      repos: [],
      reposError,
    }
    gitmapCache.at = Date.now()
    gitmapCache.data = payload
    return payload
  }

  /** Return the GitHub repository catalog for the directory flow. */
  async function reposPayload(refresh) {
    await ensureStateLoaded()
    const token = await resolveGithubToken()
    if (token === '') {
      return { ok: true, configured: false, owner: githubOwner, repos: [], error: 'GitHub token is not configured' }
    }
    try {
      const { owner, organization } = await githubOwnerInfo()
      const knownFullNames = new Set()
      for (const record of Object.values(state.workspaces)) if (typeof record.repoFullName === 'string' && record.repoFullName !== '') knownFullNames.add(record.repoFullName)
      const repos = await listGithubRepos(owner, organization, refresh, knownFullNames)
      return { ok: true, configured: true, owner, repos, error: null }
    } catch (error) {
      return { ok: true, configured: true, owner: githubOwner, repos: [], error: String(error?.message ?? error) }
    }
  }

  /** Current resolved configuration, safe to show in the config form. */
  async function publicConfig() {
    const credentials = ctx.get('credentials')
    let githubTokenSet = false
    let gitlabTokenSet = false
    if (credentials !== undefined) {
      try {
        const info = await credentials.describeRecord('workspace-calendar/github-token')
        githubTokenSet = info?.configured === true
      } catch { /* the fallback below still answers */ }
      try {
        const info = await credentials.describeRecord('workspace-calendar/gitlab-token')
        gitlabTokenSet = info?.configured === true
      } catch { /* the fallback below still answers */ }
    }
    if (!githubTokenSet) githubTokenSet = (await resolveGithubToken()) !== ''
    if (!gitlabTokenSet) gitlabTokenSet = (await resolveGitlabToken()) !== ''
    return {
      workRoot: config.workRoot ?? '',
      proxy,
      githubOwner,
      githubPrivate: config.githubPrivate !== false,
      defaultArchiveDays,
      autoPush,
      prepareGate: config.prepareGate !== false,
      localCalendar: config.localCalendar === true,
      vscodeCommand,
      githubTokenSet,
      gitlabTokenSet,
    }
  }

  /** Read or update the plugin configuration. The token lives in the credential store. */
  async function handleConfig(req, res) {
    try {
      if (req.method === 'GET') {
        await migrateConfigToken()
        const config = await publicConfig()
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ ok: true, config, githubConfigured: config.githubTokenSet, gitlabConfigured: config.gitlabTokenSet, migration: configMigration }))
        return
      }
      if (req.method !== 'POST') {
        res.writeHead(405, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ ok: false, error: { message: 'method not allowed' } }))
        return
      }
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const input = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
      const credentials = ctx.get('credentials')
      const newToken = typeof input.githubToken === 'string' ? input.githubToken.trim() : ''
      if (newToken !== '' && credentials !== undefined) {
        await credentials.modifyRecord('workspace-calendar/github-token', async () => ({ kind: 'api-key', key: newToken }))
      }
      if (input.clearGithubToken === true && credentials !== undefined) {
        await credentials.deleteRecord('workspace-calendar/github-token')
      }
      const newGitlabToken = typeof input.gitlabToken === 'string' ? input.gitlabToken.trim() : ''
      if (newGitlabToken !== '' && credentials !== undefined) {
        await credentials.modifyRecord('workspace-calendar/gitlab-token', async () => ({ kind: 'api-key', key: newGitlabToken }))
      }
      if (input.clearGitlabToken === true && credentials !== undefined) {
        await credentials.deleteRecord('workspace-calendar/gitlab-token')
      }
      const patch = normalizeConfigPatch(input)
      if (Object.keys(patch).length > 0) {
        const editor = ctx.get('configEditor')
        const entry = ctx.fiber.entry
        if (editor === undefined || entry === undefined) {
          throw new Error('Configuration cannot be saved in this profile')
        }
        await editor.edit(entry, current => ({ ...(current ?? {}), ...patch, githubToken: '', gitlabToken: '' }))
      }
      const config = await publicConfig()
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: true, config, githubConfigured: config.githubTokenSet, gitlabConfigured: config.gitlabTokenSet }))
    } catch (error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: { message: String(error?.message ?? error) } }))
    }
  }

  /** Export the non-secret plugin configuration. */
  async function handleExport(req, res) {
    try {
      const config = await publicConfig()
      const exported = {
        version: 1,
        plugin: PLUGIN_NAME,
        exportedAt: new Date().toISOString(),
        config: {
          workRoot: config.workRoot,
          proxy: config.proxy,
          githubOwner: config.githubOwner,
          githubPrivate: config.githubPrivate,
          defaultArchiveDays: config.defaultArchiveDays,
          autoPush: config.autoPush,
          prepareGate: config.prepareGate,
          localCalendar: config.localCalendar === true,
          vscodeCommand: config.vscodeCommand,
        },
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(exported))
    } catch (error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: { message: String(error?.message ?? error) } }))
    }
  }

  /** Import the non-secret plugin configuration; the token is never imported. */
  async function handleImport(req, res) {
    try {
      if (req.method !== 'POST') {
        res.writeHead(405, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ ok: false, error: { message: 'method not allowed' } }))
        return
      }
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const input = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
      const source = input !== null && typeof input === 'object' && input.config !== null && typeof input.config === 'object'
        ? input.config
        : input
      const patch = normalizeConfigPatch(source)
      if (Object.keys(patch).length > 0) {
        const editor = ctx.get('configEditor')
        const entry = ctx.fiber.entry
        if (editor === undefined || entry === undefined) {
          throw new Error('Configuration cannot be saved in this profile')
        }
        await editor.edit(entry, current => ({ ...(current ?? {}), ...patch, githubToken: '', gitlabToken: '' }))
      }
      const config = await publicConfig()
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: true, config, githubConfigured: config.githubTokenSet, gitlabConfigured: config.gitlabTokenSet }))
    } catch (error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: { message: String(error?.message ?? error) } }))
    }
  }

  /** Read one Client diagnostic body. */
  async function handleClientError(req, res) {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const message = Buffer.concat(chunks).toString('utf8').slice(0, 8000) || 'unknown client error'
    clientError = { message, at: new Date().toISOString() }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ ok: true, clientError }))
  }

  /**
   * A `resource` route is GET/HEAD-only by contract, so any mutation sent
   * through it is rejected with 405 before our code runs. `handler` routes
   * accept every method and write to the Node response, so adapt them here
   * to the Fetch Request/Response shape handleApi already uses.
   */
  async function toFetchRequest(req) {
    const method = String(req.method ?? 'GET').toUpperCase()
    const url = new URL(req.url ?? '/', 'http://localhost')
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers ?? {})) {
      if (value === undefined) continue
      if (Array.isArray(value)) {
        for (const item of value) headers.append(name, String(item))
      } else {
        headers.set(name, String(value))
      }
    }
    let body
    if (method !== 'GET' && method !== 'HEAD') {
      const chunks = []
      for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
      body = chunks.length === 0 ? undefined : Buffer.concat(chunks)
    }
    return new Request(url.href, { method, headers, body })
  }

  /** Write a Fetch Response back onto the Node webServer response. */
  async function sendFetchResponse(res, response) {
    if (res.headersSent) { res.end(); return }
    const headers = {}
    response.headers.forEach((value, name) => { headers[name] = value })
    res.writeHead(response.status, headers)
    if (response.body === null) { res.end(); return }
    res.end(Buffer.from(await response.arrayBuffer()))
  }

  /** Node webServer handler for one API action. It accepts GET and POST alike. */
  function actionHandler(action) {
    return async (req, res) => {
      try {
        const request = await toFetchRequest(req)
        const response = await handleApi(action, request)
        await sendFetchResponse(res, response)
      } catch (error) {
        if (res.headersSent) { try { res.end() } catch { /* socket already gone */ } ; return }
        const message = `请求 ${String(req.method ?? 'GET')} ${String(req.url ?? '')} 失败：${error instanceof Error ? error.message : String(error)}`
        res.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ ok: false, error: { code: 'workspace-calendar/request-adapter', message } }))
      }
    }
  }

  /** Handle one Client API request. */
  async function handleApi(action, request) {
    try {
      const url = new URL(request.url)
      const query = url.searchParams
      let payload = {}
      if (request.method === 'POST' && action !== 'client-error') {
        try {
          const raw = await request.text()
          payload = raw === '' ? {} : JSON.parse(raw)
        } catch {
          payload = {}
        }
      }
      switch (action) {
        case 'health':
          return json({ ok: true, now: new Date().toISOString(), clientError })
        case 'debug': {
          const clientModules = ctx.get('clientModules')
          return json({
            ok: true,
            clientError,
            migration: configMigration,
            preparation: {
              inFlight: [...preparationMeta.entries()].map(([sessionId, meta]) => ({
                sessionId,
                workspaceId: meta.workspaceId,
                status: meta.status,
                startedAt: meta.startedAt,
              })),
              retryAt: Object.fromEntries(preparationRetryAt),
            },
            graph: clientModules?.graph?.(),
            clientPath: clientModules?.clientPath?.(PLUGIN_NAME),
          })
        }
        case 'client-error': {
          const message = (await request.text()).slice(0, 8000) || 'unknown client error'
          clientError = { message, at: new Date().toISOString() }
          return json({ ok: true, clientError })
        }
        case 'state':
          return json(await statePayload())
        case 'gitmap':
          return json(await gitmapPayload(query.get('refresh') === '1'))
        case 'repos':
          return json(await reposPayload(query.get('refresh') === '1'))
        case 'search': {
          const q = query.get('q') ?? ''
          const token = await resolveGithubToken()
          if (token === '') {
            return json({ ok: true, configured: false, owner: githubOwner, repos: [], error: 'GitHub token is not configured' })
          }
          try {
            const { owner, organization } = await githubOwnerInfo()
            const repos = await searchGithubRepos(q, owner, organization)
            return json({ ok: true, configured: true, owner, repos, error: null })
          } catch (error) {
            return json({ ok: true, configured: true, owner: githubOwner, repos: [], error: String(error?.message ?? error) })
          }
        }
        case 'inspect': {
          const target = query.get('path')
          if (target === null) throw new Error('path is required')
          return json(await inspectPath({ path: target }))
        }
        case 'prepare': {
          const target = query.get('path')
          if (target === null) throw new Error('path is required')
          return json(await prepareIntent({
            path: target,
            mode: query.get('mode') ?? 'cloud',
            create: query.get('create') === '1',
            localOnly: query.get('localOnly') === '1',
            repoUrl: query.get('repoUrl') ?? '',
            repoFullName: query.get('repoFullName') ?? '',
            repoName: query.get('repoName') ?? '',
            origin: query.get('origin') ?? 'adopted',
          }))
        }
        case 'promote': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          return json(await promoteWorkspace(workspaceId, {
            create: query.get('create') === '1',
            localOnly: query.get('localOnly') === '1',
            repoUrl: query.get('repoUrl') ?? '',
            repoFullName: query.get('repoFullName') ?? '',
            repoName: query.get('repoName') ?? '',
            origin: query.get('origin') ?? 'adopted',
          }))
        }
        case 'demote': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          return json(await demoteWorkspace(workspaceId, { deleteRepo: query.get('deleteRepo') !== '0' }))
        }
        case 'link': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          const repoUrl = query.get('repoUrl')
          if (repoUrl === null || repoUrl === '') throw new Error('repoUrl is required')
          return json(await linkWorkspace(workspaceId, {
            url: repoUrl,
            fullName: query.get('repoFullName') ?? '',
            name: query.get('repoName') ?? '',
            origin: query.get('origin') ?? 'adopted',
          }))
        }
        case 'ensure': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          await ensureWorkspaceRepository(workspaceId)
          return json(await statePayload())
        }
        case 'open': {
          const sessionId = query.get('sessionId') ?? undefined
          const workspaceId = query.get('workspaceId') ?? undefined
          if (sessionId === undefined && workspaceId === undefined) throw new Error('sessionId or workspaceId is required')
          const result = await openTarget(sessionId, workspaceId)
          return json({ ok: true, ...result, vscodeInstalled: true })
        }
        case 'branch': {
          const sessionId = query.get('sessionId')
          const branch = query.get('branch')
          if (sessionId === null || branch === null) throw new Error('sessionId and branch are required')
          const worktree = await assignBranch(sessionId, branch)
          return json({ ok: true, sessionId, branch, worktree })
        }
        case 'archive': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          const result = await archiveWorkspace(workspaceId)
          return json({ ok: true, ...result })
        }
        case 'restore': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          const result = await unarchiveWorkspace(workspaceId)
          return json({ ok: true, ...result })
        }
        case 'sync': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          return json({ ok: true, ...(await syncWorkspace(workspaceId)) })
        }
        case 'sync-start': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null || workspaceId === '') throw new Error('workspaceId is required')
          return json(await startSyncTask(workspaceId))
        }
        case 'background-cancel': {
          const taskId = query.get('taskId')
          if (taskId === null || taskId === '') throw new Error('taskId is required')
          return json(await cancelBackgroundTask(taskId))
        }
        case 'prepare-retry': {
          const sessionId = query.get('sessionId')
          if (sessionId === null || sessionId === '') throw new Error('sessionId is required')
          return json(await retryPreparation(sessionId))
        }
        case 'task-delete': {
          const sessionId = query.get('sessionId')
          if (sessionId === null || sessionId === '') throw new Error('sessionId is required')
          return json(await deleteTask(sessionId, {
            dryRun: query.get('dryRun') === '1',
            force: query.get('force') === '1',
          }))
        }
        case 'session-delete': {
          const sessionId = query.get('sessionId')
          if (sessionId === null || sessionId === '') throw new Error('sessionId is required')
          return json({ ok: true, sessionId, ...(await deleteSessionRecord(sessionId)) })
        }
        case 'cleanup': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null || workspaceId === '') throw new Error('workspaceId is required')
          const scope = query.get('scope') ?? 'archived'
          if (scope !== 'archived') throw new Error(`unsupported cleanup scope: ${scope}`)
          return json(await cleanupWorkspace(workspaceId, {
            dryRun: query.get('dryRun') === '1',
            force: query.get('force') === '1',
          }))
        }
        case 'open-directory': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null || workspaceId === '') throw cleanupError('invalid_request', 'workspaceId is required', 400)
          return json(await openWorkspaceDirectory(workspaceId))
        }
        case 'work-root-info':
          return json(await workRootInfo())
        case 'open-work-root':
          return json(await openWorkRoot())
        case 'enable-task-branches': {
          const workspaceId = String(payload.workspaceId ?? '')
          if (workspaceId === '') throw cleanupError('invalid_request', 'workspaceId is required', 400)
          return json(await enableTaskBranches(workspaceId, { initialize: payload.initialize === true }))
        }
        case 'complete-task': {
          const sessionId = String(payload.sessionId ?? query.get('sessionId') ?? '')
          if (sessionId === '') throw cleanupError('invalid_request', 'sessionId is required', 400)
          const dryRun = payload.dryRun === true || query.get('dryRun') === '1'
          const input = {
            dryRun,
            confirmDirty: payload.confirmDirty === true || query.get('confirmDirty') === '1',
            commitPlanToken: payload.commitPlanToken,
            requestId: String(payload.requestId ?? query.get('requestId') ?? ''),
          }
          if (dryRun) return json(await completeTask(sessionId, input))
          return json(await withRequestId('complete-task', input, () => completeTask(sessionId, input), { required: true }))
        }
        case 'archive-task-final': {
          const sessionId = String(payload.sessionId ?? '')
          if (sessionId === '') throw cleanupError('invalid_request', 'sessionId is required', 400)
          const input = {
            discardUnmerged: payload.discardUnmerged === true,
            requestId: String(payload.requestId ?? ''),
          }
          return json(await withRequestId('archive-task-final', input, () => archiveTaskFinal(sessionId, input), { required: true }))
        }
        case 'preview-archive-task': {
          const sessionId = String(payload.sessionId ?? query.get('sessionId') ?? '')
          if (sessionId === '') throw cleanupError('invalid_request', 'sessionId is required', 400)
          return json(await previewArchiveTask(sessionId))
        }
        case 'archive-workspace-final': {
          const workspaceId = String(payload.workspaceId ?? '')
          if (workspaceId === '') throw cleanupError('invalid_request', 'workspaceId is required', 400)
          const input = {
            discardBranches: payload.discardBranches === true,
            requestId: String(payload.requestId ?? ''),
          }
          return json(await withRequestId('archive-workspace-final', input, () => archiveWorkspaceFinal(workspaceId, input), { required: true }))
        }
        case 'preview-archive-workspace': {
          const workspaceId = String(payload.workspaceId ?? query.get('workspaceId') ?? '')
          if (workspaceId === '') throw cleanupError('invalid_request', 'workspaceId is required', 400)
          return json(await previewWorkspaceArchive(workspaceId))
        }
        case 'set-auto-review': {
          const workspaceId = String(payload.workspaceId ?? query.get('workspaceId') ?? '')
          if (workspaceId === '') throw cleanupError('invalid_request', 'workspaceId is required', 400)
          if (typeof payload.enabled !== 'boolean') throw cleanupError('invalid_request', 'enabled must be a boolean', 400)
          const input = { workspaceId, enabled: payload.enabled, requestId: String(payload.requestId ?? '') }
          return json(await withRequestId('set-auto-review', input, () => setWorkspaceAutoReview(workspaceId, input.enabled)))
        }
        case 'refresh-review': {
          const found = payload.taskId !== undefined ? findTaskById(payload.taskId) : findTask(String(payload.sessionId ?? ''))
          if (found === undefined) throw cleanupError('unknown_task', 'unknown task', 404)
          if (found.task.review === null || found.task.review === undefined) {
            return json({ ok: true, review: null })
          }
          const updated = await refreshReviewRecord(found.task.review)
          await withState(st => {
            for (const record of Object.values(st.workspaces)) {
              for (const task of Object.values(record.tasks ?? {})) {
                if (String(task.taskId) !== String(found.task.taskId)) continue
                task.review = updated
                if (updated.state === 'merged') {
                  task.merge = { state: 'merged', detectedBy: 'provider', at: new Date().toISOString() }
                }
              }
            }
          })
          return json({ ok: true, review: updated })
        }
        case 'edit-message':
          return json(await withRequestId('edit-message', payload, () => editMessageAndResend(payload), { required: true }))
        case 'edit-message-preview':
          return json(await previewEditMessage(payload))
        case 'clear-chat':
          return json(await withRequestId('clear-chat', payload, () => clearChat(payload), { required: true }))
        case 'retry-review':
          return json(await withRequestId('retry-review', payload, () => retryReviewRequest(String(payload.sessionId ?? payload.taskId ?? ''))))
        case 'todo-save':
          return json(await withRequestId('todo-save', payload, () => saveTodo(payload)))
        case 'todo-move':
          return json(await withRequestId('todo-move', payload, () => moveTodo(payload)))
        case 'todo-delete':
          return json(await withRequestId('todo-delete', payload, () => deleteTodo(payload)))
        case 'todo-archive':
          return json(await withRequestId('todo-archive', payload, () => archiveTodo(payload)))
        case 'todo-restore':
          return json(await withRequestId('todo-restore', payload, () => restoreTodo(payload)))
        case 'todo-convert':
          return json(await withRequestId('todo-convert', payload, () => convertTodo(payload), { required: true }))
        case 'todo-sync':
          return json(await withRequestId('todo-sync', payload, () => syncCalendarTodos()))
        case 'todo-resolve-conflict':
          return json(await withRequestId('todo-resolve-conflict', payload, () => resolveTodoConflict(payload)))
        case 'todo-export':
          await ensureStateLoaded()
          return json(exportCalendarTodos())
        case 'todo-import':
          return json(await withRequestId('todo-import', payload, () => importCalendarTodos(payload)))
        default:
          return errorJson(new Error(`unknown action: ${action}`), 404)
      }
    } catch (error) {
      const status = error?.status ?? (error?.code === 'vscode-not-installed' || error?.code === 'github-not-configured' ? 400 : 500)
      return errorJson(error, status)
    }
  }

  /** Move legacy plaintext GitHub/GitLab config tokens into the credential store and clear them. */
  async function migrateConfigToken() {
    const credentials = ctx.get('credentials')
    if (credentials === undefined) return
    const tokens = [
      { field: 'githubToken', record: 'workspace-calendar/github-token', value: String(config.githubToken ?? '').trim() },
      { field: 'gitlabToken', record: 'workspace-calendar/gitlab-token', value: String(config.gitlabToken ?? '').trim() },
    ].filter(item => item.value !== '')
    if (tokens.length === 0) return
    configMigration = { at: new Date().toISOString(), status: 'started', hasConfigToken: true, fields: tokens.map(item => item.field) }
    try {
      for (const token of tokens) {
        const record = await credentials.readRecord(token.record)
        const stored = record !== undefined && record.kind === 'api-key' && typeof record.key === 'string' ? record.key : ''
        if (stored === '') {
          await credentials.modifyRecord(token.record, async () => ({ kind: 'api-key', key: token.value }))
        }
      }
      const editor = ctx.get('configEditor')
      const entry = ctx.fiber.entry
      if (editor !== undefined && entry !== undefined) {
        let cleared = false
        let attempts = 0
        const emptyTokens = Object.fromEntries(tokens.map(item => [item.field, '']))
        for (let attempt = 0; attempt < 6; attempt += 1) {
          attempts = attempt + 1
          try {
            await editor.edit(entry, current => ({ ...(current ?? {}), ...emptyTokens }))
            cleared = true
            break
          } catch (error) {
            if (!/HMR transactions cannot be nested/i.test(String(error)) || attempt === 5) throw error
            await new Promise(resolve => setTimeout(resolve, 1500))
          }
        }
        configMigration = { ...configMigration, status: cleared ? 'ok' : 'pending', attempts }
      } else {
        configMigration = { ...configMigration, status: 'unavailable', editor: editor !== undefined, entry: entry !== undefined }
      }
    } catch (error) {
      configMigration = { ...configMigration, status: 'error', message: String(error?.message ?? error) }
      ctx.logger.warn(`workspace-calendar: config token migration failed: ${String(error)}`)
    }
  }

  /** Start timers, listeners, and routes. */
  async function start() {
    await ensureStateLoaded()
    void pruneLegacyWorktrees().catch(error => {
      ctx.logger.warn(`workspace-calendar: legacy worktree cleanup failed: ${String(error)}`)
    })
    ctx.effect(() => {
      const timer = setInterval(() => { void tick() }, 4_000)
      void tick()
      return () => { clearInterval(timer) }
    }, 'workspace-calendar: poll')
    ctx.effect(() => ctx.on('agent/created', ({ agent }) => {
      // Creation listeners are serial and awaited by session.create: enqueue the
      // repository/worktree preparation and return immediately.
      try {
        if (agent === undefined || agent === null) return
        void prepareSession(agent).catch(error => {
          ctx.logger.warn(`workspace-calendar: agent/created handler failed: ${String(error)}`)
        })
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: agent/created handler failed: ${String(error)}`)
      }
    }), 'workspace-calendar: agent/created')
    ctx.effect(() => ctx.on('session/created', session => {
      // session/created is synchronous and not awaited; start repository and
      // worktree preparation before the agent exists so the first turn can
      // enter the worktree without blocking session creation.
      try {
        if (session === undefined || session === null) return
        const header = session.header
        if (header === undefined || header === null || header.origin === 'subagent') return
        if (workspaceForPath(header.cwd) === undefined) return
        void prepareSession(session).catch(error => {
          ctx.logger.warn(`workspace-calendar: session/created prewarm failed: ${String(error)}`)
        })
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: session/created prewarm failed: ${String(error)}`)
      }
    }), 'workspace-calendar: session/created prewarm')
    if (config.prepareGate !== false) {
      ctx.effect(() => ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
        const agent = context?.agent
        if (agent !== undefined) await waitForPreparationGate(agent)
        return next()
      }, { prepend: true }), 'workspace-calendar: preparation gate')
    }
    ctx.effect(() => ctx.on('workspace/session-archived', async ({ sessionId }) => {
      await ensureStateLoaded()
      await withState(st => {
        for (const record of Object.values(st.workspaces)) {
          const task = record.tasks?.[String(sessionId)]
          if (task !== undefined && (task.archivedAt === undefined || task.archivedAt === null)) {
            task.archivedAt = new Date().toISOString()
          }
        }
      })
    }), 'workspace-calendar: archive observer')
    ctx.effect(() => ctx.on('workspace/session-unarchiving', async ({ sessionId }) => {
      await ensureStateLoaded()
      await withState(st => {
        for (const record of Object.values(st.workspaces)) {
          const task = record.tasks?.[String(sessionId)]
          if (task !== undefined) task.archivedAt = null
        }
      })
    }), 'workspace-calendar: unarchive observer')
    for (const action of ['health', 'state', 'ensure', 'open', 'open-directory', 'work-root-info', 'open-work-root', 'branch', 'archive', 'restore', 'sync', 'sync-start', 'background-cancel', 'prepare-retry', 'debug', 'gitmap', 'repos', 'search', 'inspect', 'prepare', 'promote', 'demote', 'link', 'task-delete', 'session-delete', 'cleanup', 'enable-task-branches', 'set-auto-review', 'complete-task', 'preview-archive-task', 'archive-task-final', 'preview-archive-workspace', 'archive-workspace-final', 'refresh-review', 'retry-review', 'edit-message', 'edit-message-preview', 'clear-chat', 'todo-save', 'todo-move', 'todo-delete', 'todo-archive', 'todo-restore', 'todo-convert', 'todo-sync', 'todo-resolve-conflict', 'todo-export', 'todo-import']) {
      ctx.effect(() => ctx.webServer.register({
        kind: 'exact',
        path: `${ROUTE_PREFIX}/${action}`,
        handler: actionHandler(action),
      }), `workspace-calendar: ${action} route`)
    }
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/client-error`,
      handler: handleClientError,
    }), 'workspace-calendar: client-error route')
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/config`,
      handler: handleConfig,
    }), 'workspace-calendar: config route')
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/config/export`,
      handler: handleExport,
    }), 'workspace-calendar: config export route')
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/config/import`,
      handler: handleImport,
    }), 'workspace-calendar: config import route')
    scheduleTodoAutoSync(500)
  }

  /** Stop the runtime. */
  function stop() {
    stopped = true
    if (todoAutoSyncTimer !== null) {
      clearTimeout(todoAutoSyncTimer)
      todoAutoSyncTimer = null
    }
  }

  return { start, stop, statePayload }
}

/** Host plugin entry point. */
export function apply(ctx, config) {
  const resolved = Config(config ?? {})
  const runtime = createRuntime(ctx, resolved)
  ctx.effect(() => {
    void runtime.start().catch(error => {
      ctx.logger.error(`workspace-calendar: start failed: ${String(error)}`)
    })
    return () => { runtime.stop() }
  }, 'workspace-calendar: runtime')
}
