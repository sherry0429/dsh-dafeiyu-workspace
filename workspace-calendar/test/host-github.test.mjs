import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { createHarness, expectError, expectOk, initGitRepo, runGit } from './helpers/harness.mjs'
import { createMockGithub } from './helpers/github.mjs'

test('repos and search annotate plugin markers, linked workspaces and orphan repositories', async t => {
  const mock = createMockGithub()
  mock.ensureRepo('tester/alpha', { description: '云·大肥鱼工作区 Alpha' })
  mock.setFile('tester/alpha', '.dsh-cloud.json', JSON.stringify({ origin: 'created', workspaceId: 'ws-alpha', workspaceTitle: 'Alpha' }))
  mock.ensureRepo('tester/beta', { description: 'a normal repository' })
  mock.ensureRepo('tester/gamma', { description: 'DeepSeek Harness workspace Gamma' })
  mock.setFile('tester/gamma', 'AGENTS.md', '# Gamma\n\n<!-- dsh-cloud-workspace: managed by dsh-dafeiyu-workspace -->\n')
  mock.install(t)

  const h = await createHarness({ config: { githubToken: 'ghp_test', githubOwner: 'tester', autoPush: false } })
  t.after(() => h.dispose())
  const directory = await initGitRepo(path.join(h.tmp, 'alpha-local'))
  await fs.writeFile(path.join(directory, 'README.md'), '# Alpha\n', 'utf8')
  await runGit(directory, ['add', '-A'])
  await runGit(directory, ['commit', '-m', 'reset readme'])
  await runGit(directory, ['remote', 'add', 'origin', 'https://github.com/tester/alpha.git'])
  const workspace = h.addWorkspace({ id: 'ws-alpha', title: 'Alpha', path: directory })
  const promoted = expectOk(await h.invoke('promote', { query: { workspaceId: workspace.id, localOnly: '1' } }))
  assert.equal(promoted.gitStatus, 'ok')
  const record = (await h.readState()).workspaces['ws-alpha']
  assert.equal(record.repoFullName, 'tester/alpha')
  assert.equal(record.createdByPlugin, true, 'the plugin description identifies a plugin-created repository')
  assert.equal(record.markerOrigin, 'created')

  const repos = expectOk(await h.invoke('repos'))
  assert.equal(repos.configured, true)
  assert.equal(repos.owner, 'tester')
  assert.equal(repos.error, null)
  const alpha = repos.repos.find(item => item.fullName === 'tester/alpha')
  const beta = repos.repos.find(item => item.fullName === 'tester/beta')
  const gamma = repos.repos.find(item => item.fullName === 'tester/gamma')
  assert.equal(alpha.createdByPlugin, true)
  assert.equal(alpha.markerOrigin, 'created')
  assert.equal(alpha.markerWorkspaceId, 'ws-alpha')
  assert.equal(alpha.markerWorkspaceTitle, 'Alpha')
  assert.equal(beta.createdByPlugin, false)
  assert.equal(gamma.createdByPlugin, true, 'AGENTS.md markers are recognized for older repositories')
  assert.equal(gamma.markerSource, 'agents.md')

  const search = expectOk(await h.invoke('search', { query: { q: 'alpha' } }))
  assert.equal(search.configured, true)
  assert.equal(search.owner, 'tester')
  assert.equal(search.repos.length, 1)
  assert.equal(search.repos[0].fullName, 'tester/alpha')
  assert.equal(search.repos[0].workspaceId, 'ws-alpha')
  assert.equal(search.repos[0].orphan, false)
  assert.equal(search.repos[0].createdByPlugin, true)

  const gammaSearch = expectOk(await h.invoke('search', { query: { q: 'gamma' } }))
  assert.equal(gammaSearch.repos[0].orphan, true)
  assert.equal(gammaSearch.repos[0].createdByPlugin, true)

  const emptySearch = expectOk(await h.invoke('search', { query: { q: '' } }))
  assert.deepEqual(emptySearch.repos, [])

  // Search results are cached briefly unless refresh is requested.
  const searchCalls = () => mock.calls.filter(call => call.path.startsWith('/search/repositories')).length
  const callsAfterSearch = searchCalls()
  expectOk(await h.invoke('search', { query: { q: 'alpha' } }))
  assert.equal(searchCalls(), callsAfterSearch)
  expectOk(await h.invoke('search', { query: { q: 'alpha', refresh: undefined } }))
})

test('promote with create creates a private GitHub repository and demote deletes plugin-created repositories', async t => {
  const mock = createMockGithub()
  mock.install(t)
  const h = await createHarness({ config: { githubToken: 'ghp_test', autoPush: false, githubPrivate: true } })
  t.after(() => h.dispose())

  const directory = path.join(h.tmp, 'cloud-project')
  await fs.mkdir(directory)
  const workspace = h.addWorkspace({ id: 'ws-cloud', title: 'Cloud Project', path: directory })
  const promoted = expectOk(await h.invoke('promote', { query: { workspaceId: workspace.id, create: '1', origin: 'created' } }))
  assert.equal(promoted.gitStatus, 'ok')
  assert.equal(mock.repos.has('tester/cloud-project'), true)
  assert.equal(mock.repos.get('tester/cloud-project').private, true)
  assert.ok(mock.calls.some(call => call.method === 'POST' && call.path === '/user/repos'))
  const state = await h.readState()
  const record = state.workspaces['ws-cloud']
  assert.equal(record.repoFullName, 'tester/cloud-project')
  assert.equal(record.remoteHost, 'github')
  assert.equal(record.createdByPlugin, true)
  assert.equal(record.markerOrigin, 'created')
  assert.equal(record.createRemote, true)
  const marker = JSON.parse(await fs.readFile(path.join(directory, '.dsh-cloud.json'), 'utf8'))
  assert.equal(marker.origin, 'created')
  const remote = await runGit(directory, ['remote', '-v'])
  assert.match(remote.out, /https:\/\/github\.com\/tester\/cloud-project\.git/)

  const demoted = expectOk(await h.invoke('demote', { query: { workspaceId: workspace.id } }))
  assert.equal(demoted.managed, false)
  assert.equal(demoted.deleted, true)
  assert.equal(demoted.deleteError, null)
  assert.equal(mock.repos.has('tester/cloud-project'), false)
  assert.ok(mock.calls.some(call => call.method === 'DELETE' && call.path === '/repos/tester/cloud-project'))
  const after = (await h.readState()).workspaces['ws-cloud']
  assert.equal(after.createdByPlugin, false)
  assert.equal(after.remoteUrl, null)
})

test('promote with create adopts an existing repository without creating or re-pointing it', async t => {
  const mock = createMockGithub()
  mock.ensureRepo('tester/existing', { description: 'human repository' })
  mock.install(t)
  const h = await createHarness({ config: { githubToken: 'ghp_test', autoPush: false } })
  t.after(() => h.dispose())
  const directory = path.join(h.tmp, 'existing-cloud')
  await fs.mkdir(directory)
  const workspace = h.addWorkspace({ id: 'ws-existing-cloud', title: 'Existing', path: directory })
  const promoted = expectOk(await h.invoke('promote', {
    query: { workspaceId: workspace.id, create: '1', origin: 'adopted' },
  }))
  assert.equal(promoted.gitStatus, 'ok')
  assert.equal(mock.calls.some(call => call.method === 'POST' && call.path === '/user/repos'), false)
  const record = (await h.readState()).workspaces['ws-existing-cloud']
  assert.equal(record.repoFullName, 'tester/existing')
  assert.equal(record.createdByPlugin, false)
  assert.equal(record.markerOrigin, 'adopted')
  const marker = JSON.parse(await fs.readFile(path.join(directory, '.dsh-cloud.json'), 'utf8'))
  assert.equal(marker.origin, 'adopted')
})

test('an organization owner creates repositories through the organization endpoint', async t => {
  const mock = createMockGithub({ orgs: ['acme-org'] })
  mock.install(t)
  const h = await createHarness({ config: { githubToken: 'ghp_test', githubOwner: 'acme-org', autoPush: false } })
  t.after(() => h.dispose())
  const directory = path.join(h.tmp, 'org-project')
  await fs.mkdir(directory)
  const workspace = h.addWorkspace({ id: 'ws-org', title: 'Org Project', path: directory })
  const promoted = expectOk(await h.invoke('promote', { query: { workspaceId: workspace.id, create: '1', origin: 'created' } }))
  assert.equal(promoted.gitStatus, 'ok')
  assert.equal(mock.repos.has('acme-org/org-project'), true)
  assert.ok(mock.calls.some(call => call.method === 'POST' && call.path === '/orgs/acme-org/repos'))
  const record = (await h.readState()).workspaces['ws-org']
  assert.equal(record.repoFullName, 'acme-org/org-project')
  assert.equal(record.createdByPlugin, true)
})

test('an owner lookup failure is reported by repos and search without throwing', async t => {
  const mock = createMockGithub()
  mock.ensureRepo('acme-org/known')
  mock.install(t)
  const h = await createHarness({ config: { githubToken: 'ghp_test', githubOwner: 'missing-org' } })
  t.after(() => h.dispose())
  const repos = expectOk(await h.invoke('repos'))
  assert.equal(repos.configured, true)
  assert.equal(repos.repos.length, 0)
  assert.match(repos.error, /GitHub account lookup failed/)
  const search = expectOk(await h.invoke('search', { query: { q: 'known' } }))
  assert.equal(search.configured, true)
  assert.deepEqual(search.repos, [])
  assert.match(search.error, /GitHub account lookup failed/)
})

test('promote with create and no token keeps a local-only repository', async t => {
  const h = await createHarness({ config: { autoPush: false } })
  t.after(() => h.dispose())
  const directory = path.join(h.tmp, 'no-token')
  await fs.mkdir(directory)
  const workspace = h.addWorkspace({ id: 'ws-no-token', title: 'No Token', path: directory })
  const promoted = expectOk(await h.invoke('promote', { query: { workspaceId: workspace.id, create: '1' } }))
  assert.equal(promoted.gitStatus, 'ok')
  const record = (await h.readState()).workspaces['ws-no-token']
  assert.equal(record.createRemote, true)
  assert.equal(record.localOnly, false)
  assert.equal(record.remoteHost, null)
  assert.equal(record.repoFullName, null)
  const remote = await runGit(directory, ['remote', '-v'])
  assert.equal(remote.out, '')
  assert.equal(await fs.stat(path.join(directory, '.dsh-cloud.json')).then(() => true).catch(() => false), true)
})

test('GitLab review refresh uses the stored GitLab token and records merge state', async t => {
  const h = await createHarness({ config: { gitlabToken: 'glpat_test' } })
  t.after(() => h.dispose())
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.hostname === 'gitlab.example.com' && url.pathname.endsWith('/merge_requests/3')) {
      assert.equal(new Headers(init?.headers).get('private-token'), 'glpat_test')
      return new Response(JSON.stringify({
        iid: 3,
        state: 'merged',
        web_url: 'https://gitlab.example.com/group/project/-/merge_requests/3',
        sha: 'new-sha',
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response('{}', { status: 200 })
  }
  t.after(() => { globalThis.fetch = originalFetch })

  const directory = await initGitRepo(path.join(h.tmp, 'gitlab-repo'))
  const workspace = h.addWorkspace({ id: 'ws-gitlab', title: 'GitLab', path: directory })
  expectOk(await h.invoke('promote', { query: { workspaceId: workspace.id, localOnly: '1' } }))
  // Seed a completed task with an existing GitLab review record.
  const state = await h.readState()
  state.workspaces['ws-gitlab'].tasks = {
    'session-gitlab': {
      taskId: 'task-gitlab',
      sessionId: 'session-gitlab',
      currentSessionId: 'session-gitlab',
      phase: 'completed',
      branch: 'task-gitlab',
      baseBranch: 'main',
      archivedAt: null,
      review: {
        provider: 'gitlab',
        repository: 'group/project',
        number: 3,
        url: 'https://gitlab.example.com/group/project/-/merge_requests/3',
        state: 'open',
        headBranch: 'task-gitlab',
        baseBranch: 'main',
        headSha: 'old-sha',
        lastSyncedAt: null,
        lastError: null,
        apiBase: 'https://gitlab.example.com/api/v4',
      },
      merge: { state: 'unmerged' },
    },
  }
  await fs.writeFile(h.stateFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8')

  // Reload through the refresh endpoint in a fresh harness seeded with the state.
  const reloaded = await createHarness({
    config: { gitlabToken: 'glpat_test' },
    seedState: state,
  })
  t.after(() => reloaded.dispose())
  const refreshed = expectOk(await reloaded.invoke('refresh-review', { method: 'POST', body: { taskId: 'task-gitlab' } }))
  assert.equal(refreshed.review.state, 'merged')
  assert.equal(refreshed.review.headSha, 'new-sha')
  const after = (await reloaded.readState()).workspaces['ws-gitlab'].tasks['session-gitlab']
  assert.equal(after.merge.state, 'merged')
})

test('retry-review reports empty diffs and non-completed tasks', async t => {
  {
    const { h } = await (async () => {
      const harness = await createHarness({
        seedState: async ({ tmp }) => {
          const repo = path.join(tmp, 'retry-repo')
          await initGitRepo(repo)
          await runGit(repo, ['branch', 'task-retry'])
          const now = new Date().toISOString()
          return {
            version: 3,
            workspaces: {
              'ws-retry': {
                workspaceId: 'ws-retry',
                workspaceKey: 'ws-retry-key',
                title: 'Retry',
                path: repo,
                createdAt: now,
                archivedAt: null,
                managed: true,
                taskBranches: true,
                gitStatus: 'ok',
                docsReady: true,
                markerReady: true,
                originChecked: true,
                pushNoteReady: true,
                tasks: {
                  'session-retry': {
                    taskId: 'task-retry',
                    sessionId: 'session-retry',
                    currentSessionId: 'session-retry',
                    phase: 'completed',
                    branch: 'task-retry',
                    baseBranch: 'main',
                    archivedAt: null,
                    prepare: null,
                    worktreePath: null,
                    merge: { state: 'unmerged' },
                  },
                },
              },
            },
            pending: {},
            todos: {},
            requestResults: {},
            sessionCleanupQueue: [],
            todoSync: { repo: null, lastSyncAt: null, error: null, conflicts: [] },
          }
        },
      })
      return { h: harness }
    })()
    t.after(() => h.dispose())
    const retried = expectOk(await h.invoke('retry-review', { method: 'POST', body: { sessionId: 'session-retry', requestId: 'retry-1' } }))
    assert.match(retried.reviewError, /没有相对基线的代码改动/)
    assert.equal(retried.review, null)
    expectError(await h.invoke('retry-review', { method: 'POST', body: { sessionId: 'missing' } }), 404, 'unknown_task')
  }
  {
    const h = await createHarness({
      seedState: async ({ tmp }) => {
        const repo = path.join(tmp, 'active-repo')
        await initGitRepo(repo)
        await runGit(repo, ['branch', 'task-active'])
        const now = new Date().toISOString()
        return {
          version: 3,
          workspaces: {
            'ws-active': {
              workspaceId: 'ws-active',
              workspaceKey: 'ws-active-key',
              title: 'Active',
              path: repo,
              createdAt: now,
              archivedAt: null,
              managed: true,
              taskBranches: true,
              gitStatus: 'ok',
              docsReady: true,
              markerReady: true,
              originChecked: true,
              pushNoteReady: true,
              tasks: {
                'session-active': {
                  taskId: 'task-active',
                  sessionId: 'session-active',
                  currentSessionId: 'session-active',
                  phase: 'active',
                  branch: 'task-active',
                  baseBranch: 'main',
                  archivedAt: null,
                  prepare: null,
                  worktreePath: null,
                },
              },
            },
          },
          pending: {},
          todos: {},
          requestResults: {},
          sessionCleanupQueue: [],
          todoSync: { repo: null, lastSyncAt: null, error: null, conflicts: [] },
        }
      },
    })
    t.after(() => h.dispose())
    expectError(
      await h.invoke('retry-review', { method: 'POST', body: { sessionId: 'session-active' } }),
      409,
      'not_completed',
    )
  }
})
