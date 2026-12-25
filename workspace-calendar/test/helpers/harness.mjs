/**
 * Shared test harness for dsh-dafeiyu-workspace.
 *
 * The host half of the plugin is a plain ES module that expects the DSH
 * services through `ctx`. These helpers build a small fake host: a workspace
 * registry, session persistence backed by real files, an in-memory credential
 * store, a config editor, an event bus, and the web-server route table.
 *
 * Real Git repositories and worktrees are created in a throwaway directory so
 * repository, branch, worktree, marker and cleanup behaviour is exercised for
 * real instead of being mocked.
 */
import { promises as fs, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'

const execFileAsync = promisify(execFile)
const here = path.dirname(fileURLToPath(import.meta.url))
export const pluginDir = path.resolve(here, '..', '..')
const pluginEntry = path.join(pluginDir, 'index.js')

const ROUTE_PREFIX = '/api/workspace-calendar'

/* -------------------------------------------------------------------------- */
/* Loading the plugin                                                          */
/* -------------------------------------------------------------------------- */

let pluginPromise

/**
 * index.js resolves `@deepseek-ai/schemastery` from the live DSH installation,
 * which is packaged inside app.asar and therefore not readable by plain Node.
 * Write a tiny package that implements the subset the plugin uses (object,
 * string, boolean, natural + default/min/max) and point DSH_INSTALL_DIR at it.
 * Repository/Git behaviour is unaffected by this stand-in.
 */
function writeSchemasteryShim(fixtureDir) {
  const shimDir = path.join(fixtureDir, 'node_modules', '@deepseek-ai', 'schemastery')
  mkdirSync(shimDir, { recursive: true })
  writeFileSync(path.join(shimDir, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/schemastery',
    version: '0.0.0-test',
    main: 'index.cjs',
  }), 'utf8')
  writeFileSync(path.join(shimDir, 'index.cjs'), `
function chain(defaultValue) {
  function schema(value) { return value === undefined ? defaultValue : value }
  schema.default = value => chain(value)
  schema.min = () => schema
  schema.max = () => schema
  return schema
}
function object(shape) {
  function schema(input) {
    const source = input !== null && typeof input === 'object' ? input : {}
    const output = {}
    for (const [key, field] of Object.entries(shape)) {
      output[key] = field(Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined)
    }
    return output
  }
  schema.type = 'object'
  return schema
}
const z = {
  object,
  string: () => chain(''),
  boolean: () => chain(false),
  natural: () => chain(1),
}
module.exports = z
module.exports.default = z
`, 'utf8')
  return fixtureDir
}

export function loadPlugin() {
  if (pluginPromise === undefined) {
    pluginPromise = (async () => {
      const fixtureDir = path.join(os.tmpdir(), 'dsh-wc-test-fixtures', 'dsh')
      writeSchemasteryShim(fixtureDir)
      const previous = process.env.DSH_INSTALL_DIR
      process.env.DSH_INSTALL_DIR = fixtureDir
      try {
        return await import(pathToFileURL(pluginEntry).href)
      } finally {
        if (previous === undefined) delete process.env.DSH_INSTALL_DIR
        else process.env.DSH_INSTALL_DIR = previous
      }
    })()
  }
  return pluginPromise
}

/* -------------------------------------------------------------------------- */
/* Git helpers                                                                 */
/* -------------------------------------------------------------------------- */

export async function runGit(cwd, args) {
  const { stdout, stderr } = await execFileAsync('git', args, {
    cwd,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'never',
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  })
  return { out: String(stdout ?? '').trim(), err: String(stderr ?? '').trim() }
}

export async function gitStatus(cwd) {
  try {
    const { out } = await runGit(cwd, ['status', '--porcelain'])
    return out
  } catch (error) {
    return `ERROR: ${String(error?.message ?? error)}`
  }
}

export async function initGitRepo(directory, options = {}) {
  const branch = options.branch ?? 'main'
  await fs.mkdir(directory, { recursive: true })
  await runGit(directory, ['init', '-b', branch])
  await runGit(directory, ['config', 'user.name', 'Test User'])
  await runGit(directory, ['config', 'user.email', 'test@example.com'])
  const files = options.files ?? { 'README.md': `# ${path.basename(directory)}\n` }
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(directory, name)
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, content, 'utf8')
  }
  await runGit(directory, ['add', '-A'])
  if (options.commit !== false) {
    await runGit(directory, ['commit', '-m', 'Initial commit'])
  }
  return directory
}

export async function addWorktree(repoDirectory, worktreeDirectory, branch) {
  await fs.mkdir(path.dirname(worktreeDirectory), { recursive: true })
  await runGit(repoDirectory, ['worktree', 'add', '-b', branch, worktreeDirectory])
  return worktreeDirectory
}

/* -------------------------------------------------------------------------- */
/* Fake requests and responses                                                 */
/* -------------------------------------------------------------------------- */

function makeRequest({ method, url, body }) {
  const chunks = body === undefined
    ? []
    : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8')]
  return {
    method,
    url,
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
}

function makeResponse() {
  let status = 200
  let started = false
  let ended = false
  const headers = {}
  const chunks = []
  return {
    get statusCode() { return status },
    get headersSent() { return started || ended },
    writeHead(code, values = {}) {
      status = code
      started = true
      Object.assign(headers, values)
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) chunks.push(Buffer.from(chunk))
      ended = true
    },
    get headers() { return headers },
    get raw() { return Buffer.concat(chunks).toString('utf8') },
    json() {
      const text = Buffer.concat(chunks).toString('utf8')
      return text === '' ? undefined : JSON.parse(text)
    },
  }
}

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export async function waitFor(predicate, options = {}) {
  const timeout = options.timeout ?? 8_000
  const interval = options.interval ?? 50
  const startedAt = Date.now()
  let lastError
  while (Date.now() - startedAt < timeout) {
    try {
      const value = await predicate()
      if (value) return value
    } catch (error) {
      lastError = error
    }
    await sleep(interval)
  }
  throw new Error(`waitFor timed out after ${timeout}ms${lastError === undefined ? '' : `: ${String(lastError?.message ?? lastError)}`}`)
}

/* -------------------------------------------------------------------------- */
/* Harness                                                                     */
/* -------------------------------------------------------------------------- */

export async function createHarness(options = {}) {
  const plugin = await loadPlugin()
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-wc-test-'))
  const dshHome = path.join(tmp, 'dsh-home')
  const workRoot = options.workRoot ?? path.join(tmp, 'work-root')
  const stateFile = path.join(dshHome, 'workspace-calendar', 'state.v3.json')
  await fs.mkdir(path.dirname(stateFile), { recursive: true })
  await fs.mkdir(workRoot, { recursive: true })
  const seedState = typeof options.seedState === 'function'
    ? await options.seedState({ tmp, workRoot, dshHome })
    : options.seedState
  if (seedState !== undefined) {
    await fs.writeFile(stateFile, `${JSON.stringify(seedState, null, 2)}\n`, 'utf8')
  }

  const previousDshHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome

  const workspaces = []
  const archivedSessionIds = new Set()
  const sessions = new Map()
  const agentRecords = new Map()
  const events = new Map()
  const routes = new Map()
  const disposers = []
  const warnings = []
  const errors = []
  const configEdits = []
  const credentialRecords = new Map()
  const workingDirectories = new Map()
  const liveSessions = new Map()
  const queryEvents = options.queryEvents ?? new Map()
  let workspaceCounter = 0

  const registry = {
    get archivedSessionIds() { return [...archivedSessionIds] },
    list() { return workspaces },
    get(id) { return workspaces.find(item => String(item.id) === String(id)) },
    async create(directory, title) {
      workspaceCounter += 1
      let canonical = directory
      try { canonical = await fs.realpath(directory) } catch { /* keep the resolved path */ }
      const workspace = {
        id: options.workspaceIdPrefix ? `${options.workspaceIdPrefix}${workspaceCounter}` : `ws-${workspaceCounter}`,
        title: title ?? path.basename(canonical),
        path: canonical,
        createdAt: new Date().toISOString(),
        sessionIds: [],
      }
      workspace.detachSession = async sessionId => {
        const index = workspace.sessionIds.map(String).indexOf(String(sessionId))
        if (index >= 0) workspace.sessionIds.splice(index, 1)
      }
      workspaces.push(workspace)
      return workspace
    },
    async delete(id) {
      const index = workspaces.findIndex(item => String(item.id) === String(id))
      if (index >= 0) workspaces.splice(index, 1)
    },
    async archiveSession(sessionId) {
      archivedSessionIds.add(String(sessionId))
    },
    async unarchiveSession(sessionId) {
      archivedSessionIds.delete(String(sessionId))
    },
    async detachSession(sessionId) {
      for (const workspace of workspaces) {
        const index = workspace.sessionIds.map(String).indexOf(String(sessionId))
        if (index >= 0) workspace.sessionIds.splice(index, 1)
      }
    },
  }

  function addWorkspace(workspace) {
    let canonical = workspace.path
    try { canonical = realpathSync.native(workspace.path) } catch { /* keep the supplied path */ }
    const record = {
      id: workspace.id ?? `ws-${workspaces.length + 1}`,
      title: workspace.title ?? path.basename(canonical),
      path: canonical,
      createdAt: workspace.createdAt ?? new Date().toISOString(),
      sessionIds: [...(workspace.sessionIds ?? [])],
    }
    record.detachSession = async sessionId => {
      const index = record.sessionIds.map(String).indexOf(String(sessionId))
      if (index >= 0) record.sessionIds.splice(index, 1)
    }
    workspaces.push(record)
    return record
  }

  function makeSessionObject(sessionId, entry) {
    return {
      id: sessionId,
      header: entry.header,
      snapshotEvents: () => entry.events ?? [],
      liveEntryFor: () => ({ sessionId }),
      detachEntered: () => {},
    }
  }

  function addSession(workspaceId, input = {}) {
    const workspace = registry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    const sessionId = input.id ?? `session-${randomUUID()}`
    const file = path.join(tmp, 'sessions', `${sessionId}.jsonl`)
    const header = {
      id: sessionId,
      cwd: input.cwd ?? workspace.path,
      createdAt: input.createdAt ?? Date.now(),
      origin: input.origin ?? 'user',
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.agentPreset === undefined ? {} : { agentPreset: input.agentPreset }),
    }
    const entry = { header, file, events: input.events ?? [], fileWritten: input.writeFile !== false }
    if (entry.fileWritten) {
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, `${JSON.stringify({ type: 'header', id: sessionId })}\n`, 'utf8')
    }
    sessions.set(sessionId, entry)
    if (!workspace.sessionIds.map(String).includes(sessionId)) workspace.sessionIds.push(sessionId)
    liveSessions.set(sessionId, makeSessionObject(sessionId, entry))
    if (input.agent === true) addAgent(sessionId, input.agentOptions)
    return { id: sessionId, header, file }
  }

  function addAgent(sessionId, extra = {}) {
    const entry = sessions.get(sessionId)
    const header = extra.header ?? entry?.header ?? {
      id: sessionId,
      cwd: extra.cwd ?? tmp,
      createdAt: Date.now(),
      origin: 'user',
    }
    const events = extra.events ?? entry?.events ?? []
    const agent = {
      id: sessionId,
      session: {
        id: sessionId,
        header,
        snapshotEvents: () => events,
        requestHeader: () => extra.requestHeader ?? { config: { provider: 'test-provider', model: 'test-model' } },
      },
      options: extra.options ?? { provider: 'test-provider', model: 'test-model' },
      ...extra,
    }
    agentRecords.set(sessionId, agent)
    return agent
  }

  const seedSessions = options.seedSessions ?? {}
  if (options.seedRegistry !== false && seedState?.workspaces !== undefined) {
    for (const record of Object.values(seedState.workspaces)) {
      const taskSessionIds = Object.keys(record?.tasks ?? {})
      if (workspaces.some(item => String(item.id) === String(record.workspaceId))) continue
      addWorkspace({
        id: record.workspaceId,
        title: record.title,
        path: record.path,
        createdAt: record.createdAt,
        sessionIds: taskSessionIds,
      })
      for (const sessionId of taskSessionIds) {
        if (sessions.has(sessionId)) continue
        const task = record.tasks[sessionId]
        if (task?.archivedAt !== undefined && task?.archivedAt !== null) archivedSessionIds.add(sessionId)
        addSession(record.workspaceId, {
          id: sessionId,
          createdAt: task?.createdAt !== undefined ? Date.parse(task.createdAt) : undefined,
          ...(seedSessions[sessionId] ?? {}),
        })
      }
    }
  }

  const sessionPersistence = {
    async list() {
      return [...sessions.entries()].map(([id, entry]) => ({ id, header: entry.header }))
    },
    async stat(sessionId) {
      if (Array.isArray(options.statErrorFor) && options.statErrorFor.map(String).includes(String(sessionId))) {
        throw new Error('disk unavailable')
      }
      const entry = sessions.get(String(sessionId))
      if (entry === undefined) {
        const error = new Error(`session not found: ${sessionId}`)
        error.name = 'SessionNotFoundError'
        throw error
      }
      return { header: entry.header }
    },
    locate(input) {
      const entry = sessions.get(String(input?.id ?? ''))
      if (entry === undefined || entry.fileWritten !== true) return { path: null }
      return { path: entry.file }
    },
  }

  const agents = {
    get: sessionId => agentRecords.get(String(sessionId)),
    list: () => [...agentRecords.values()],
  }

  const sessionsService = {
    get: sessionId => liveSessions.get(String(sessionId)),
    list: () => liveSessions,
  }

  const credentials = {
    async readRecord(id) {
      return credentialRecords.get(id)
    },
    async modifyRecord(id, updater) {
      const next = await updater(credentialRecords.get(id))
      credentialRecords.set(id, next)
      return next
    },
    async deleteRecord(id) {
      credentialRecords.delete(id)
      return true
    },
    async describeRecord(id) {
      const record = credentialRecords.get(id)
      return { configured: record !== undefined && typeof record.key === 'string' && record.key !== '' }
    },
  }

  const baseConfig = { ...(options.config ?? {}) }
  const configEditor = {
    async edit(entry, updater) {
      const next = await updater({ ...baseConfig })
      configEdits.push({ entry, next })
      Object.assign(baseConfig, next)
      return next
    },
  }

  const defaultController = {
    async state() { return { running: false, pendingInput: [] } },
  }
  const sessionController = options.sessionController === undefined
    ? defaultController
    : options.sessionController

  const services = {
    credentials,
    configEditor,
    agents,
    sessions: sessionsService,
    sessionPersistence,
    workspaceRegistry: registry,
    sessionController,
    workingDirectory: {
      get(session) { return workingDirectories.get(String(session?.id ?? session)) },
      async set(agent, directory) { workingDirectories.set(String(agent?.id ?? agent), directory) },
    },
    sessionQuery: {
      async readSession(sessionId) { return { events: queryEvents.get(String(sessionId)) ?? [] } },
    },
    workspaceChanges: {
      summary(sessionId, seq) {
        const events = queryEvents.get(String(sessionId)) ?? []
        const event = events.find(item => item?.type === 'workspace/changes' && Number(item.seq) === Number(seq))
        return event?.data
      },
    },
    desktopFiles: {
      async canOpen() { return true },
      async open(input) { return { opened: true, path: input.path } },
    },
    ...(options.services ?? {}),
  }

  const logger = {
    warn: (...args) => { warnings.push(args.map(String).join(' ')) },
    error: (...args) => { errors.push(args.map(String).join(' ')) },
    info: () => {},
    debug: () => {},
  }

  const ctx = {
    logger,
    fiber: { entry: { id: 'workspace-calendar' } },
    workspaceRegistry: registry,
    sessionPersistence,
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => { routes.delete(route.path) }
      },
    },
    get(name) { return services[name] },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    on(name, handler, options) {
      const list = events.get(name) ?? []
      list.push({ handler, prepend: options?.prepend === true })
      events.set(name, list)
      return () => {
        const current = events.get(name) ?? []
        events.set(name, current.filter(item => item.handler !== handler))
      }
    },
    emit(name, payload) {
      const list = events.get(name) ?? []
      const ordered = list.some(item => item.prepend) ? [...list].reverse() : list
      return Promise.all(ordered.map(item => item.handler(payload)))
    },
  }

  const config = {
    workRoot,
    proxy: '',
    githubToken: '',
    gitlabToken: '',
    githubOwner: '',
    githubPrivate: true,
    defaultArchiveDays: 90,
    autoPush: false,
    vscodeCommand: 'code',
    prepareGate: true,
    localCalendar: true,
    ...(options.config ?? {}),
  }

  plugin.apply(ctx, config)

  await waitFor(() => routes.has(`${ROUTE_PREFIX}/health`) && routes.has(`${ROUTE_PREFIX}/state`), {
    timeout: options.startupTimeout ?? 8_000,
  })

  async function invoke(name, request = {}) {
    const routePath = name.startsWith('/') ? name : `${ROUTE_PREFIX}/${name}`
    const route = routes.get(routePath)
    if (route === undefined) throw new Error(`route not registered: ${routePath}`)
    const method = (request.method ?? 'GET').toUpperCase()
    const query = request.query === undefined
      ? ''
      : `?${new URLSearchParams(Object.entries(request.query)
        .filter(([, value]) => value !== undefined && value !== null)
        .map(([key, value]) => [key, String(value)])).toString()}`
    const url = `${routePath}${query}`
    if (route.path.startsWith(`${ROUTE_PREFIX}/config`) || route.path === `${ROUTE_PREFIX}/client-error`) {
      const req = makeRequest({ method, url, body: request.body })
      const res = makeResponse()
      await route.handler(req, res)
      return { status: res.statusCode, body: res.json(), headers: res.headers, raw: res.raw }
    }
    const req = makeRequest({ method, url, body: request.body })
    const res = makeResponse()
    await route.handler(req, res)
    return { status: res.statusCode, body: res.json(), headers: res.headers, raw: res.raw }
  }

  async function api(action, query, body) {
    const method = body === undefined ? 'GET' : 'POST'
    const response = await invoke(action, { method, query, body })
    return response
  }

  async function readState() {
    try {
      return JSON.parse(await fs.readFile(stateFile, 'utf8'))
    } catch (error) {
      if (error?.code === 'ENOENT') return undefined
      throw error
    }
  }

  async function dispose() {
    for (const disposeFn of disposers.reverse()) {
      try { disposeFn() } catch { /* best effort */ }
    }
    await sleep(15)
    if (process.env.DSH_HOME === dshHome) {
      if (previousDshHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previousDshHome
    }
    if (options.keepTmp !== true) {
      await fs.rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {})
    }
  }

  return {
    tmp,
    dshHome,
    workRoot,
    stateFile,
    ctx,
    config,
    services,
    registry,
    sessions,
    agents,
    routes,
    events,
    disposers,
    warnings,
    errors,
    configEdits,
    credentialRecords,
    workingDirectories,
    liveSessions,
    invoke,
    api,
    readState,
    addWorkspace,
    addSession,
    addAgent,
    dispose,
    getState: readState,
  }
}

/** Parse a response body returned by the harness. */
export function expectOk(response) {
  if (response.status !== 200 || response.body?.ok !== true) {
    throw new Error(`expected 200 ok, got ${response.status}: ${response.raw}`)
  }
  return response.body
}

/** Assert an error response with a stable workspace-calendar error code. */
export function expectError(response, status, codeSubstring) {
  if (response.status !== status) {
    throw new Error(`expected HTTP ${status}, got ${response.status}: ${response.raw}`)
  }
  const code = String(response.body?.error?.code ?? '')
  const message = String(response.body?.error?.message ?? '')
  if (codeSubstring !== undefined && !code.includes(codeSubstring) && !message.includes(codeSubstring)) {
    throw new Error(`expected error code/message containing ${codeSubstring}, got ${code || message}: ${response.raw}`)
  }
  return response.body.error
}
