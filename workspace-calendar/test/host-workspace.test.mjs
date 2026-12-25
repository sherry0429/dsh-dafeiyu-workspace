import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { addWorktree, createHarness, expectError, expectOk, gitStatus, initGitRepo, runGit, waitFor } from './helpers/harness.mjs'

test('inspect classifies missing paths, empty directories and Git remotes', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const missing = expectOk(await h.invoke('inspect', { query: { path: path.join(h.tmp, 'missing') } }))
  assert.equal(missing.exists, false)
  assert.equal(missing.directory, false)
  assert.equal(missing.hasGit, false)

  const emptyDirectory = path.join(h.tmp, 'empty')
  await fs.mkdir(emptyDirectory)
  const empty = expectOk(await h.invoke('inspect', { query: { path: emptyDirectory } }))
  assert.equal(empty.exists, true)
  assert.equal(empty.directory, true)
  assert.equal(empty.empty, true)
  assert.equal(empty.hasGit, false)

  const repository = await initGitRepo(path.join(h.tmp, 'repo'))
  await runGit(repository, ['remote', 'add', 'origin', 'https://github.com/acme/demo.git'])
  const gitRepo = expectOk(await h.invoke('inspect', { query: { path: repository } }))
  assert.equal(gitRepo.exists, true)
  assert.equal(gitRepo.empty, false)
  assert.equal(gitRepo.hasGit, true)
  assert.equal(gitRepo.remoteHost, 'github')
  assert.equal(gitRepo.repoFullName, 'acme/demo')
  assert.equal(gitRepo.branch, 'main')
  const normalize = value => value.toLowerCase().replaceAll('\\', '/')
  assert.equal(normalize(gitRepo.root), normalize(await fs.realpath(repository)))

  const file = path.join(h.tmp, 'plain.txt')
  await fs.writeFile(file, 'hello', 'utf8')
  const notADirectory = expectOk(await h.invoke('inspect', { query: { path: file } }))
  assert.equal(notADirectory.exists, true)
  assert.equal(notADirectory.directory, false)
  assert.equal(notADirectory.empty, false)
  assert.equal(notADirectory.hasGit, false)
})

test('prepare records a pending directory intent and validates the path', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  expectError(await h.invoke('prepare'), 500, 'path is required')

  const directory = path.join(h.tmp, 'intent')
  await fs.mkdir(directory)
  const prepared = expectOk(await h.invoke('prepare', {
    query: { path: directory, mode: 'cloud', create: '1', repoName: 'demo', origin: 'created' },
  }))
  assert.equal(prepared.intent.path, await fs.realpath(directory))
  assert.equal(prepared.intent.mode, 'cloud')
  assert.equal(prepared.intent.create, true)
  assert.equal(prepared.intent.origin, 'created')
  assert.equal(prepared.intent.repoName, 'demo')

  const state = await h.readState()
  assert.equal(Object.keys(state.pending).length, 1)
  const intent = Object.values(state.pending)[0]
  assert.equal(intent.mode, 'cloud')
  assert.equal(intent.create, true)

  const regular = expectOk(await h.invoke('prepare', { query: { path: directory, mode: 'normal' } }))
  assert.equal(regular.intent.mode, 'normal')
})

test('a pending cloud intent is promoted by the polling tick', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const directory = path.join(h.tmp, 'pending-workspace')
  await fs.mkdir(directory)
  h.addWorkspace({ id: 'ws-pending', title: 'Pending', path: directory })
  expectOk(await h.invoke('prepare', { query: { path: directory, mode: 'cloud', localOnly: '1' } }))

  const state = await waitFor(async () => {
    const current = await h.invoke('state')
    const workspace = current.body.workspaces.find(item => item.workspaceId === 'ws-pending')
    if (workspace?.managed === true && workspace.git.hasGit === true && workspace.repo.status === 'ok') return current.body
    return undefined
  }, { timeout: 45_000 })
  const workspace = state.workspaces.find(item => item.workspaceId === 'ws-pending')
  assert.equal(workspace.managed, true)
  assert.equal(workspace.git.hasGit, true)
  assert.equal(workspace.git.branch, 'main')
  assert.equal(workspace.repo.status, 'ok')
})

test('promote initializes a repository and writes committed cloud metadata', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const directory = path.join(h.tmp, 'project')
  await fs.mkdir(directory)
  const workspace = h.addWorkspace({ id: 'ws-1', title: 'Demo Project', path: directory, createdAt: '2026-01-02T03:04:05.000Z' })

  const promoted = expectOk(await h.invoke('promote', { query: { workspaceId: workspace.id, localOnly: '1' } }))
  assert.equal(promoted.managed, true)
  assert.equal(promoted.gitStatus, 'ok')
  assert.equal(promoted.error, null)

  const marker = JSON.parse(await fs.readFile(path.join(directory, '.dsh-cloud.json'), 'utf8'))
  assert.equal(marker.plugin, 'dsh-dafeiyu-workspace')
  assert.equal(marker.kind, 'dsh-cloud-workspace')
  assert.equal(marker.version, 2)
  assert.equal(marker.workspaceId, 'ws-1')
  assert.equal(marker.workspaceTitle, 'Demo Project')
  assert.equal(marker.origin, 'adopted')
  assert.equal(marker.createdAt, workspace.createdAt)
  assert.equal(marker.settings.autoReviewEnabled, true)
  assert.ok(typeof marker.workspaceKey === 'string' && marker.workspaceKey.length > 0)

  const readme = await fs.readFile(path.join(directory, 'README.md'), 'utf8')
  assert.match(readme, /^# Demo Project$/m)
  assert.match(readme, /## About this project/)
  assert.match(readme, /## Big Fish Calendar/)
  assert.match(readme, /## Cloud workspace/)
  const agents = await fs.readFile(path.join(directory, 'AGENTS.md'), 'utf8')
  assert.match(agents, /<!-- dsh-cloud-workspace: managed by dsh-dafeiyu-workspace -->/)
  assert.match(agents, /<!-- dsh-git-push-note -->/)
  assert.equal(await gitStatus(directory), '')
  const log = await runGit(directory, ['log', '--format=%s'])
  assert.match(log.out, /Update cloud workspace metadata/)
  assert.match(log.out, /Initial commit/)

  const state = await h.readState()
  const record = state.workspaces['ws-1']
  assert.equal(record.managed, true)
  assert.equal(record.gitStatus, 'ok')
  assert.equal(record.docsReady, true)
  assert.equal(record.markerReady, true)
  assert.equal(record.pushNoteReady, true)
  assert.equal(record.localOnly, true)
  assert.equal(record.createRemote, false)
})

test('promote respects existing Git repositories and never re-points an existing origin', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const directory = await initGitRepo(path.join(h.tmp, 'existing'), {
    files: { 'README.md': '# Existing\n\n## Tasks and branches\n\nCustom text.\n', 'src/app.js': 'export const x = 1\n' },
  })
  await runGit(directory, ['remote', 'add', 'origin', 'https://gitlab.com/group/sub/project.git'])
  const workspace = h.addWorkspace({ id: 'ws-existing', title: 'Existing', path: directory })
  const promoted = expectOk(await h.invoke('promote', { query: { workspaceId: workspace.id, localOnly: '1' } }))
  assert.equal(promoted.gitStatus, 'ok')
  const remote = await runGit(directory, ['remote', '-v'])
  assert.match(remote.out, /gitlab\.com\/group\/sub\/project\.git/)
  assert.equal((remote.out.match(/group\/sub\/project\.git/g) ?? []).length, 2, 'only the original fetch/push pair exists')
  const readme = await fs.readFile(path.join(directory, 'README.md'), 'utf8')
  assert.match(readme, /Custom text\./)
  assert.match(readme, /## About this project/)
  assert.match(readme, /## Cloud workspace/)
  const state = await h.readState()
  assert.equal(state.workspaces['ws-existing'].remoteHost, 'gitlab')
  assert.equal(state.workspaces['ws-existing'].repoFullName, 'group/sub/project')
})

test('link promotes a workspace to a GitHub repository and records its origin', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const directory = await initGitRepo(path.join(h.tmp, 'linked'))
  const workspace = h.addWorkspace({ id: 'ws-linked', title: 'Linked', path: directory })
  const linked = expectOk(await h.invoke('link', {
    query: {
      workspaceId: workspace.id,
      repoUrl: 'https://github.com/acme/linked-repo.git',
      repoFullName: 'acme/linked-repo',
      repoName: 'linked-repo',
      origin: 'created',
    },
  }))
  assert.equal(linked.managed, true)
  assert.equal(linked.gitStatus, 'ok')
  const remote = await runGit(directory, ['remote', '-v'])
  assert.match(remote.out, /https:\/\/github\.com\/acme\/linked-repo\.git/)
  const marker = JSON.parse(await fs.readFile(path.join(directory, '.dsh-cloud.json'), 'utf8'))
  assert.equal(marker.origin, 'created')
  const state = await h.readState()
  const record = state.workspaces['ws-linked']
  assert.equal(record.remoteHost, 'github')
  assert.equal(record.repoFullName, 'acme/linked-repo')
  assert.equal(record.createdByPlugin, false, 'linking an existing repository does not claim the plugin created it')
  assert.equal(record.markerOrigin, 'created')

  expectError(await h.invoke('link', { query: { workspaceId: workspace.id } }), 500, 'repoUrl is required')
  expectError(await h.invoke('link', { query: { workspaceId: 'nope', repoUrl: 'https://github.com/a/b.git' } }), 500, 'unknown workspace')
})

test('ensure is idempotent and does not create extra commits', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const directory = path.join(h.tmp, 'idempotent')
  await fs.mkdir(directory)
  const workspace = h.addWorkspace({ id: 'ws-idem', title: 'Idempotent', path: directory })
  expectOk(await h.invoke('promote', { query: { workspaceId: workspace.id, localOnly: '1' } }))
  // The first re-read normalizes the generated README whitespace. Subsequent
  // ensure passes must be a no-op.
  expectOk(await h.invoke('ensure', { query: { workspaceId: workspace.id } }))
  const before = await runGit(directory, ['rev-parse', 'HEAD'])
  const markerBefore = await fs.readFile(path.join(directory, '.dsh-cloud.json'), 'utf8')

  const ensured = expectOk(await h.invoke('ensure', { query: { workspaceId: workspace.id } }))
  assert.equal(ensured.workspaces[0].repo.status, 'ok')
  const after = await runGit(directory, ['rev-parse', 'HEAD'])
  assert.equal(after.out, before.out)
  assert.equal(await fs.readFile(path.join(directory, '.dsh-cloud.json'), 'utf8'), markerBefore)
  assert.equal(await gitStatus(directory), '')
})

test('demote removes cloud metadata, the origin and tracking state but keeps local Git', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const directory = await initGitRepo(path.join(h.tmp, 'demote'), {
    files: { 'README.md': '# Demote\n\n## Tasks and branches\n\nKeep me.\n' },
  })
  const workspace = h.addWorkspace({ id: 'ws-demote', title: 'Demote', path: directory })
  expectOk(await h.invoke('link', {
    query: { workspaceId: workspace.id, repoUrl: 'https://github.com/acme/demote.git', origin: 'adopted' },
  }))
  assert.match((await runGit(directory, ['remote', '-v'])).out, /acme\/demote/)

  const demoted = expectOk(await h.invoke('demote', { query: { workspaceId: workspace.id, deleteRepo: '0' } }))
  assert.equal(demoted.managed, false)
  assert.equal(demoted.deleted, false)
  assert.equal(await gitStatus(directory), '')
  await assert.rejects(fs.access(path.join(directory, '.dsh-cloud.json')))
  const remote = await runGit(directory, ['remote', '-v'])
  assert.equal(remote.out, '')
  const readme = await fs.readFile(path.join(directory, 'README.md'), 'utf8')
  assert.doesNotMatch(readme, /## Cloud workspace/)
  assert.match(readme, /Keep me\./)
  const agents = await fs.readFile(path.join(directory, 'AGENTS.md'), 'utf8')
  assert.doesNotMatch(agents, /dsh-cloud-workspace: managed by/)
  assert.match(agents, /dsh-git-push-note/)
  const state = await h.readState()
  const record = state.workspaces['ws-demote']
  assert.equal(record.managed, false)
  assert.equal(record.gitStatus, 'unmanaged')
  assert.equal(record.remoteUrl, null)
  assert.equal(record.createdByPlugin, false)
  assert.equal(record.markerOrigin, null)
  assert.equal(record.autoReviewEnabled, false)
  assert.equal(record.linkUrl, null)
  assert.equal(record.docsReady, false)
  // The second demote is a no-op for an already regular workspace.
  const again = expectOk(await h.invoke('demote', { query: { workspaceId: workspace.id } }))
  assert.equal(again.managed, false)
})

test('enable-task-branches requires explicit Git initialization for plain directories', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const plain = path.join(h.tmp, 'plain-workspace')
  await fs.mkdir(plain)
  const regular = h.addWorkspace({ id: 'ws-plain', title: 'Plain', path: plain })
  assert.equal(regular.sessionIds.length, 0)

  const rejected = await h.invoke('enable-task-branches', { method: 'POST', body: { workspaceId: 'ws-plain' } })
  expectError(rejected, 409, 'not_git_repo')
  await assert.rejects(fs.access(path.join(plain, '.git')))

  const enabled = expectOk(await h.invoke('enable-task-branches', { method: 'POST', body: { workspaceId: 'ws-plain', initialize: true } }))
  assert.equal(enabled.taskBranches, true)
  assert.equal(enabled.initialized, true)
  assert.equal((await runGit(plain, ['rev-parse', '--is-inside-work-tree'])).out, 'true')
  const state = await h.readState()
  assert.equal(state.workspaces['ws-plain'].taskBranches, true)
  assert.equal(state.workspaces['ws-plain'].managed, false)

  const gitRepository = await initGitRepo(path.join(h.tmp, 'task-repo'))
  h.addWorkspace({ id: 'ws-git', title: 'Git', path: gitRepository })
  const alreadyGit = expectOk(await h.invoke('enable-task-branches', { method: 'POST', body: { workspaceId: 'ws-git' } }))
  assert.equal(alreadyGit.initialized, false)
  assert.equal(alreadyGit.taskBranches, true)

  expectError(await h.invoke('enable-task-branches', { method: 'POST', body: { workspaceId: 'missing' } }), 404, 'workspace_missing')
  expectError(await h.invoke('enable-task-branches', { method: 'POST', body: {} }), 400, 'invalid_request')
})

test('archive and restore toggle workspace and session archive state', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const directory = await initGitRepo(path.join(h.tmp, 'archive-ws'))
  const workspace = h.addWorkspace({ id: 'ws-archive', title: 'Archive', path: directory })
  const first = h.addSession(workspace.id, { id: 'session-a1' })
  const second = h.addSession(workspace.id, { id: 'session-a2' })
  assert.ok(first.id && second.id)

  const archived = expectOk(await h.invoke('archive', { query: { workspaceId: workspace.id } }))
  assert.ok(Number.isFinite(Date.parse(archived.archivedAt)))
  assert.deepEqual(archived.failures, [])
  assert.deepEqual(h.registry.archivedSessionIds.sort(), ['session-a1', 'session-a2'])
  let state = await h.readState()
  assert.equal(state.workspaces['ws-archive'].archivedAt, archived.archivedAt)

  const restored = expectOk(await h.invoke('restore', { query: { workspaceId: workspace.id } }))
  assert.equal(restored.archivedAt, null)
  assert.deepEqual(restored.failures, [])
  assert.deepEqual(h.registry.archivedSessionIds, [])
  state = await h.readState()
  assert.equal(state.workspaces['ws-archive'].archivedAt, null)

  expectError(await h.invoke('archive', { query: { workspaceId: 'missing' } }), 500, 'unknown workspace')
  expectError(await h.invoke('restore', { query: { workspaceId: 'missing' } }), 500, 'unknown workspace')
})

test('state and gitmap report regular workspaces and missing-token repository state', async t => {
  const h = await createHarness({ config: { defaultArchiveDays: 10 } })
  t.after(() => h.dispose())

  const directory = await initGitRepo(path.join(h.tmp, 'regular'))
  await runGit(directory, ['remote', 'add', 'origin', 'https://github.com/acme/regular.git'])
  const createdAt = '2026-02-03T04:05:06.000Z'
  h.addWorkspace({ id: 'ws-regular', title: 'Regular', path: directory, createdAt })
  const missing = h.addWorkspace({ id: 'ws-missing', title: 'Missing', path: path.join(h.tmp, 'not-here'), createdAt })
  assert.ok(missing.id)
  const plain = path.join(h.tmp, 'plain')
  await fs.mkdir(plain)
  h.addWorkspace({ id: 'ws-plain', title: 'Plain', path: plain, createdAt })

  const state = expectOk(await h.invoke('state'))
  const regular = state.workspaces.find(item => item.workspaceId === 'ws-regular')
  assert.equal(regular.managed, false)
  assert.equal(regular.taskBranches, false)
  assert.equal(regular.repo.status, 'unmanaged')
  assert.equal(regular.git.remoteHost, 'github')
  assert.equal(regular.git.repoFullName, 'acme/regular')
  assert.equal(regular.pathMissing, false)
  assert.equal(regular.defaultArchiveAt, '2026-02-13T04:05:06.000Z')
  assert.equal(state.workspaces.find(item => item.workspaceId === 'ws-missing').pathMissing, true)
  assert.equal(state.workspaces.find(item => item.workspaceId === 'ws-missing').git.exists, false)
  assert.equal(state.vscodeInstalled === true || state.vscodeInstalled === false, true)
  assert.equal(state.config.githubConfigured, false)

  const gitmap = expectOk(await h.invoke('gitmap'))
  assert.equal(gitmap.summary.workspaces, 3)
  assert.equal(gitmap.summary.managed, 0)
  assert.equal(gitmap.summary.githubCloud, 1)
  assert.equal(gitmap.summary.localGit, 0)
  assert.equal(gitmap.summary.noGit, 1)
  assert.equal(gitmap.summary.missing, 1)
  assert.equal(gitmap.reposError, 'GitHub token is not configured')
  assert.deepEqual(gitmap.repos, [])

  const repos = expectOk(await h.invoke('repos'))
  assert.equal(repos.configured, false)
  assert.deepEqual(repos.repos, [])
  assert.match(repos.error, /token is not configured/i)

  const search = expectOk(await h.invoke('search', { query: { q: 'demo' } }))
  assert.equal(search.configured, false)
  assert.deepEqual(search.repos, [])
})

test('open-directory opens a registered workspace and validates missing targets', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const directory = await initGitRepo(path.join(h.tmp, 'open-me'))
  h.addWorkspace({ id: 'ws-open', title: 'Open', path: directory })

  const opened = await h.invoke('open-directory', { query: { workspaceId: 'ws-open' } })
  assert.equal(opened.status, 200)
  assert.equal(opened.body.ok, undefined)
  assert.equal(opened.body.opened, true)
  assert.equal(opened.body.workspaceId, 'ws-open')
  const normalize = value => value.toLowerCase().replaceAll('\\', '/')
  assert.equal(normalize(opened.body.path), normalize(await fs.realpath(directory)))

  expectError(await h.invoke('open-directory', { query: { workspaceId: 'missing' } }), 404, 'workspace_missing')
  expectError(await h.invoke('open-directory', { query: { workspaceId: '' } }), 400, 'invalid_request')

  h.addWorkspace({ id: 'ws-gone', title: 'Gone', path: path.join(h.tmp, 'gone') })
  expectError(await h.invoke('open-directory', { query: { workspaceId: 'ws-gone' } }), 404, 'path_missing')
})

test('open launches the configured VS Code command for workspaces and sessions', async t => {
  const launcherDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-wc-vscode-'))
  t.after(() => fs.rm(launcherDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {}))
  const fakeVscode = path.join(launcherDirectory, process.platform === 'win32' ? 'fake-code.cmd' : 'fake-code.sh')
  await fs.writeFile(fakeVscode, process.platform === 'win32' ? '@exit /b 0\r\n' : '#!/bin/sh\nexit 0\n', 'utf8')
  if (process.platform !== 'win32') await fs.chmod(fakeVscode, 0o755)
  const editor = await createHarness({ config: { vscodeCommand: fakeVscode } })
  t.after(() => editor.dispose())

  const directory = await initGitRepo(path.join(editor.tmp, 'open-editor'))
  const workspace = editor.addWorkspace({ id: 'ws-editor', title: 'Editor', path: directory })
  const session = editor.addSession(workspace.id, { id: 'session-editor' })

  const state = expectOk(await editor.invoke('state'))
  assert.equal(state.vscodeInstalled, true)

  const openedWorkspace = expectOk(await editor.invoke('open', { query: { workspaceId: workspace.id } }))
  assert.equal(openedWorkspace.workspaceId, workspace.id)
  assert.equal(openedWorkspace.vscodeInstalled, true)
  assert.equal(path.resolve(openedWorkspace.path), await fs.realpath(directory))

  const openedSession = expectOk(await editor.invoke('open', { query: { sessionId: session.id } }))
  assert.equal(openedSession.sessionId, session.id)
  assert.equal(openedSession.branch, null)
  assert.equal(path.resolve(openedSession.path), await fs.realpath(directory))

  expectError(await editor.invoke('open'), 500, 'sessionId or workspaceId is required')
  expectError(await editor.invoke('open', { query: { workspaceId: 'missing' } }), 500, 'unknown workspace')
  expectError(await editor.invoke('open', { query: { sessionId: 'missing' } }), 500, 'unknown task')
})

test('workspace cleanup tasks can be listed without blocking the control flow', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const directory = await initGitRepo(path.join(h.tmp, 'cleanup-preview'))
  const workspace = h.addWorkspace({ id: 'ws-clean', title: 'Cleanup', path: directory })
  await addWorktree(directory, path.join(h.tmp, 'cleanup-worktree'), 'task-preview')
  h.addSession(workspace.id, { id: 'session-clean' })
  expectOk(await h.invoke('enable-task-branches', { method: 'POST', body: { workspaceId: workspace.id } }))

  // A task-capable workspace without archived task records has no candidates.
  const preview = expectOk(await h.invoke('cleanup', { query: { workspaceId: 'ws-clean', dryRun: '1' } }))
  assert.equal(preview.dryRun, true)
  assert.equal(preview.summary.total, 0)
  expectError(await h.invoke('cleanup', { query: { workspaceId: 'missing' } }), 404, 'unknown-workspace')
  expectError(await h.invoke('cleanup', { query: { workspaceId: 'ws-clean', scope: 'all' } }), 500, 'unsupported cleanup scope')
})
