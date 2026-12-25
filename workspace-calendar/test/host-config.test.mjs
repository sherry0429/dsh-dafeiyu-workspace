import test from 'node:test'
import assert from 'node:assert/strict'
import { createHarness, expectOk, expectError, loadPlugin } from './helpers/harness.mjs'

test('Config schema declares safe defaults for every setting', async () => {
  const plugin = await loadPlugin()
  const defaults = plugin.Config({})
  assert.deepEqual(defaults, {
    workRoot: '',
    proxy: '',
    githubToken: '',
    gitlabToken: '',
    githubOwner: '',
    githubPrivate: true,
    defaultArchiveDays: 90,
    autoPush: true,
    vscodeCommand: 'code',
    prepareGate: true,
    localCalendar: true,
  })
  const overridden = plugin.Config({ githubPrivate: false, defaultArchiveDays: 7, localCalendar: false, prepareGate: false })
  assert.equal(overridden.githubPrivate, false)
  assert.equal(overridden.defaultArchiveDays, 7)
  assert.equal(overridden.localCalendar, false)
  assert.equal(overridden.prepareGate, false)
})

test('health, state, debug and client-error diagnostics respond', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const health = await h.invoke('health')
  assert.equal(health.status, 200)
  assert.equal(health.body.ok, true)
  assert.ok(Number.isFinite(Date.parse(health.body.now)))

  const state = await h.invoke('state')
  assert.equal(state.status, 200)
  assert.equal(state.body.ok, true)
  assert.deepEqual(state.body.workspaces, [])
  assert.deepEqual(state.body.todos, [])
  assert.equal(state.body.config.workRoot, h.workRoot)
  assert.equal(state.body.config.localCalendar, true)
  assert.equal(state.body.config.githubConfigured, false)

  const clientError = await h.invoke('client-error', {
    method: 'POST',
    body: 'client exploded',
  })
  assert.equal(clientError.status, 200)
  assert.equal(clientError.body.clientError.message, 'client exploded')

  const debug = await h.invoke('debug')
  assert.equal(debug.status, 200)
  assert.equal(debug.body.clientError.message, 'client exploded')
  assert.ok(Array.isArray(debug.body.preparation.inFlight))

  const message = await h.invoke('client-error', { method: 'POST', body: 'client exploded' })
  assert.equal(message.status, 200)
})

test('actions validate required parameters', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const preview = await h.invoke('preview')
  expectError(preview, 500, 'sessionId is required')
  const archive = await h.invoke('archive')
  expectError(archive, 500, 'workspaceId is required')
  const prepare = await h.invoke('prepare')
  expectError(prepare, 500, 'path is required')
  const branch = await h.invoke('branch')
  expectError(branch, 500, 'sessionId and branch are required')
  const cleanup = await h.invoke('cleanup', { query: { workspaceId: 'x', scope: 'bogus' } })
  expectError(cleanup, 500, 'unsupported cleanup scope')
})

test('configuration endpoints expose non-secret settings only', async t => {
  const h = await createHarness({ config: { githubToken: 'ghp_plain_config', gitlabToken: 'glpat_plain_config', defaultArchiveDays: 30, autoPush: true } })
  t.after(() => h.dispose())

  const config = await h.invoke('config')
  assert.equal(config.status, 200)
  assert.equal(config.body.ok, true)
  assert.equal(config.body.config.defaultArchiveDays, 30)
  assert.equal(config.body.config.autoPush, true)
  assert.equal(config.body.config.githubToken, undefined)
  assert.equal(config.body.config.gitlabToken, undefined)
  assert.equal(config.body.githubConfigured, true)
  assert.equal(config.body.gitlabConfigured, true)

  const exported = await h.invoke('config/export')
  assert.equal(exported.status, 200)
  assert.equal(exported.body.version, 1)
  assert.equal(exported.body.plugin, 'dsh-dafeiyu-workspace')
  assert.equal(exported.body.config.defaultArchiveDays, 30)
  assert.equal(exported.body.config.githubToken, undefined)
  assert.equal(exported.body.config.gitlabToken, undefined)

  const rejected = await h.invoke('config', { method: 'PUT' })
  expectError(rejected, 405, 'method not allowed')
})

test('saving configuration writes through configEditor and stores tokens as credentials', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const saved = await h.invoke('config', {
    method: 'POST',
    body: {
      workRoot: '  C:/work  ',
      defaultArchiveDays: 45,
      autoPush: true,
      prepareGate: false,
      localCalendar: false,
      githubOwner: '  octocat  ',
      githubPrivate: false,
      vscodeCommand: '  code-insiders  ',
      githubToken: '  ghp_secret  ',
      gitlabToken: '  glpat_secret  ',
    },
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.ok, true)
  assert.equal(saved.body.githubConfigured, true)
  assert.equal(saved.body.gitlabConfigured, true)

  assert.equal(h.configEdits.length, 1)
  const patch = h.configEdits[0].next
  assert.equal(patch.workRoot, 'C:/work')
  assert.equal(patch.githubOwner, 'octocat')
  assert.equal(patch.vscodeCommand, 'code-insiders')
  assert.equal(patch.defaultArchiveDays, 45)
  assert.equal(patch.githubPrivate, false)
  assert.equal(patch.autoPush, true)
  assert.equal(patch.prepareGate, false)
  assert.equal(patch.localCalendar, false)
  assert.equal(patch.githubToken, '')
  assert.equal(patch.gitlabToken, '')

  assert.equal(h.credentialRecords.get('workspace-calendar/github-token').key, 'ghp_secret')
  assert.equal(h.credentialRecords.get('workspace-calendar/gitlab-token').key, 'glpat_secret')

  const cleared = await h.invoke('config', {
    method: 'POST',
    body: { clearGithubToken: true, clearGitlabToken: true },
  })
  assert.equal(cleared.status, 200)
  assert.equal(cleared.body.githubConfigured, false)
  assert.equal(cleared.body.gitlabConfigured, false)
  assert.equal(h.credentialRecords.has('workspace-calendar/github-token'), false)
  assert.equal(h.configEdits.length, 1, 'clearing tokens without config fields must not edit config')
})

test('invalid configuration patches are rejected with 400', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const zero = await h.invoke('config', { method: 'POST', body: { defaultArchiveDays: 0 } })
  expectError(zero, 400, 'defaultArchiveDays')
  const tooLarge = await h.invoke('config', { method: 'POST', body: { defaultArchiveDays: 3651 } })
  expectError(tooLarge, 400, 'defaultArchiveDays')
  const notANumber = await h.invoke('config', { method: 'POST', body: { defaultArchiveDays: 'abc' } })
  expectError(notANumber, 400, 'defaultArchiveDays')
  const notObject = await h.invoke('config', { method: 'POST', body: '[]' })
  expectError(notObject, 400, 'configuration update must be an object')
  assert.equal(h.configEdits.length, 0)
})

test('configuration import applies non-secret fields and ignores tokens', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const imported = await h.invoke('config/import', {
    method: 'POST',
    body: {
      config: {
        workRoot: 'D:/work',
        defaultArchiveDays: 12.6,
        autoPush: true,
        prepareGate: false,
        localCalendar: false,
        githubPrivate: false,
        githubToken: 'ghp_ignored',
      },
    },
  })
  assert.equal(imported.status, 200)
  assert.equal(imported.body.ok, true)
  assert.equal(h.configEdits.length, 1)
  const patch = h.configEdits[0].next
  assert.equal(patch.workRoot, 'D:/work')
  assert.equal(patch.defaultArchiveDays, 13)
  assert.equal(patch.autoPush, true)
  assert.equal(patch.prepareGate, false)
  assert.equal(patch.localCalendar, false)
  assert.equal(patch.githubPrivate, false)
  assert.equal(patch.githubToken, '')
  assert.equal(h.credentialRecords.size, 0)

  const methodNotAllowed = await h.invoke('config/import', { method: 'GET' })
  expectError(methodNotAllowed, 405, 'method not allowed')
})

test('configuration imported without the config wrapper is also accepted', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const imported = await h.invoke('config/import', {
    method: 'POST',
    body: { defaultArchiveDays: 7, vscodeCommand: '' },
  })
  assert.equal(imported.status, 200)
  assert.equal(h.configEdits[0].next.defaultArchiveDays, 7)
  assert.equal(h.configEdits[0].next.vscodeCommand, 'code')
})

test('plaintext tokens in old configuration migrate into the credential store', async t => {
  const h = await createHarness({ config: { githubToken: 'ghp_legacy', gitlabToken: 'glpat_legacy' } })
  t.after(() => h.dispose())

  const config = await h.invoke('config')
  assert.equal(config.status, 200)
  assert.equal(config.body.ok, true)
  assert.equal(h.credentialRecords.get('workspace-calendar/github-token').key, 'ghp_legacy')
  assert.equal(h.credentialRecords.get('workspace-calendar/gitlab-token').key, 'glpat_legacy')
  assert.equal(config.body.migration?.status, 'ok')
  assert.deepEqual(config.body.migration?.fields, ['githubToken', 'gitlabToken'])
  assert.equal(h.configEdits[0].next.githubToken, '')
  assert.equal(h.configEdits[0].next.gitlabToken, '')
})

test('work-root-info reports usage and open-work-root creates the directory', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const info = await h.invoke('work-root-info')
  assert.equal(info.status, 200)
  assert.equal(info.body.path, h.workRoot)
  assert.equal(info.body.exists, true)
  assert.equal(info.body.sizeBytes, 0)

  const opened = await h.invoke('open-work-root')
  assert.equal(opened.status, 200)
  assert.equal(opened.body.opened, true)
  assert.equal(opened.body.path, h.workRoot)
})

test('debug exposes preparation and client module diagnostics when present', async t => {
  const h = await createHarness({
    services: {
      clientModules: {
        graph: () => ({ nodes: [] }),
        clientPath: name => `/client/${name}.js`,
      },
    },
  })
  t.after(() => h.dispose())

  const debug = await h.invoke('debug')
  assert.equal(debug.status, 200)
  assert.deepEqual(debug.body.graph, { nodes: [] })
  assert.equal(debug.body.clientPath, '/client/dsh-dafeiyu-workspace.js')
  assert.deepEqual(debug.body.preparation.retryAt, {})
})
