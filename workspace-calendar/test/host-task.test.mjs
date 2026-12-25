import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { addWorktree, createHarness, expectError, expectOk, gitStatus, initGitRepo, runGit, waitFor } from './helpers/harness.mjs'

const SESSION_ID = 'session-task-1'
const TASK_ID = 'task-1'

async function writeFile(directory, name, content = `content ${Date.now()}\n`) {
  await fs.writeFile(path.join(directory, name), content, 'utf8')
}

/**
 * Build a harness whose plugin state already contains a managed workspace
 * with one task, a real Git repository and a real (optionally dirty/ahead)
 * task worktree. Seeding lets the task tests exercise complete/delete/cleanup
 * with exact worktree shapes without waiting for an AI agent to start.
 */
async function seedTaskHarness(options = {}) {
  const env = {}
  const h = await createHarness({
    config: { prepareGate: true, ...(options.config ?? {}) },
    keepTmp: options.keepTmp,
    statErrorFor: options.statErrorFor,
    seedState: async ({ tmp, workRoot, dshHome }) => {
      env.tmp = tmp
      env.workRoot = workRoot
      env.dshHome = dshHome
      env.repo = path.join(tmp, 'repo')
      env.worktree = path.join(workRoot, 'runtime', 'task-ws', TASK_ID)
      await initGitRepo(env.repo)
      await addWorktree(env.repo, env.worktree, options.branch ?? 'task-demo')
      if (options.commitAhead === true) {
        await writeFile(env.worktree, 'committed.txt')
        await runGit(env.worktree, ['add', 'committed.txt'])
        await runGit(env.worktree, ['commit', '-m', 'task change'])
      }
      if (options.dirty === true) await writeFile(env.worktree, 'dirty.txt')
      if (options.second === true) {
        env.worktree2 = path.join(workRoot, 'runtime', 'task-ws', 'task-2')
        await addWorktree(env.repo, env.worktree2, 'task-demo-2')
        if (options.commitAhead === true) {
          await writeFile(env.worktree2, 'committed-2.txt')
          await runGit(env.worktree2, ['add', 'committed-2.txt'])
          await runGit(env.worktree2, ['commit', '-m', 'second task change'])
        }
      }
      const now = new Date().toISOString()
      const prepare = options.prepare ?? {
        status: 'ready',
        startedAt: now,
        finishedAt: now,
        error: null,
        attempts: 0,
        retryAt: null,
      }
      const task = {
        taskId: TASK_ID,
        sessionId: SESSION_ID,
        currentSessionId: SESSION_ID,
        title: null,
        mainTask: false,
        branch: options.branch ?? 'task-demo',
        worktreePath: env.worktree,
        phase: options.phase ?? 'active',
        baseBranch: 'main',
        completedAt: null,
        createdAt: now,
        archivedAt: options.archived === true ? now : null,
        deletedAt: options.deleted === true ? now : null,
        cleanup: options.cleanup ?? null,
        prepare,
        branchNaming: 'summary',
        error: null,
        goal: options.goal ?? 'Demo goal',
        autoBranch: false,
        review: options.review ?? null,
        merge: options.merge ?? { state: 'unmerged' },
      }
      const tasks = { [SESSION_ID]: task }
      if (options.second === true) {
        tasks['session-task-2'] = {
          ...task,
          taskId: 'task-2',
          sessionId: 'session-task-2',
          currentSessionId: 'session-task-2',
          branch: 'task-demo-2',
          worktreePath: env.worktree2,
        }
      }
      return {
        version: 3,
        workspaces: {
          'task-ws': {
            workspaceId: 'task-ws',
            workspaceKey: 'task-ws-key',
            title: 'Task WS',
            path: env.repo,
            createdAt: now,
            archivedAt: null,
            managed: true,
            taskBranches: true,
            visibility: 'visible',
            lifecycle: 'active',
            autoReviewEnabled: false,
            repoName: 'task-ws',
            remoteUrl: null,
            remoteHost: null,
            repoFullName: null,
            createdByPlugin: false,
            markerOrigin: 'adopted',
            createRemote: false,
            localOnly: true,
            linkUrl: null,
            linkFullName: null,
            gitStatus: 'ok',
            gitError: null,
            docsReady: true,
            markerReady: true,
            originChecked: true,
            pushNoteReady: true,
            color: 0,
            tasks,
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
  return { h, env }
}

test('session/created prepares a task that waits for initialization, then prepare-retry creates and enters its worktree', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const repo = await initGitRepo(path.join(h.tmp, 'prepare-repo'))
  const workspace = h.addWorkspace({ id: 'ws-prepare', title: 'Prepare', path: repo })
  const session = h.addSession(workspace.id, { id: 'session-prepare', agent: true })
  expectOk(await h.invoke('promote', { query: { workspaceId: workspace.id, localOnly: '1' } }))

  await h.ctx.emit('session/created', { id: session.id, header: session.header })
  const idle = await waitFor(async () => {
    const state = await h.readState()
    return state.workspaces['ws-prepare']?.tasks?.[session.id]?.prepare?.status === 'idle'
      ? state.workspaces['ws-prepare'].tasks[session.id]
      : undefined
  })
  assert.equal(idle.prepare.status, 'idle')
  assert.equal(idle.worktreePath, null)
  assert.equal(idle.branch, 'task-prepare')

  const retried = expectOk(await h.invoke('prepare-retry', { query: { sessionId: session.id } }))
  assert.equal(retried.queued, true)
  const prepared = await waitFor(async () => {
    const state = await h.readState()
    const task = state.workspaces['ws-prepare']?.tasks?.[session.id]
    return task?.prepare?.status === 'ready' && typeof task.worktreePath === 'string' && (await fs.stat(task.worktreePath).catch(() => null))
      ? task
      : undefined
  }, { timeout: 15_000 })

  assert.ok(prepared.worktreePath.startsWith(path.join(h.workRoot, 'runtime')))
  assert.equal(h.workingDirectories.get(session.id), prepared.worktreePath)
  const branch = await runGit(prepared.worktreePath, ['branch', '--show-current'])
  assert.equal(branch.out, 'task-prepare')
  const head = await runGit(prepared.worktreePath, ['rev-parse', 'HEAD'])
  assert.ok(head.out.length >= 40)
  expectError(await h.invoke('prepare-retry', { query: { sessionId: 'missing' } }), 404, 'unknown-task')
})

test('assigning a branch updates the task, creates a worktree and switches a live agent', async t => {
  const { h, env } = await seedTaskHarness()
  t.after(() => h.dispose())
  h.addAgent(SESSION_ID)
  h.workingDirectories.set(SESSION_ID, env.worktree)

  const assigned = expectOk(await h.invoke('branch', {
    query: { sessionId: SESSION_ID, branch: 'feature/renamed' },
  }))
  assert.equal(assigned.ok, true)
  assert.equal(assigned.sessionId, SESSION_ID)
  assert.equal(assigned.branch, 'feature/renamed')
  assert.ok(typeof assigned.worktree === 'string' && assigned.worktree.length > 0)
  assert.notEqual(assigned.worktree, env.worktree)
  assert.equal(h.workingDirectories.get(SESSION_ID), assigned.worktree)
  const state = expectOk(await h.invoke('state'))
  const taskView = state.workspaces.find(item => item.workspaceId === 'task-ws').tasks.find(item => item.sessionId === SESSION_ID)
  assert.equal(taskView.branch, 'feature/renamed')
  assert.equal(taskView.worktreePath, assigned.worktree)
  const persisted = (await h.readState()).workspaces['task-ws'].tasks[SESSION_ID]
  assert.equal(persisted.branch, 'feature/renamed')
  assert.equal(persisted.autoBranch, false)
  assert.equal((await runGit(assigned.worktree, ['branch', '--show-current'])).out, 'feature/renamed')

  expectError(await h.invoke('branch', { query: { sessionId: SESSION_ID, branch: 'not a branch' } }), 500, 'invalid branch name')
  expectError(await h.invoke('branch', { query: { sessionId: SESSION_ID, branch: '' } }), 500, 'branch name must not be empty')
  expectError(await h.invoke('branch', { query: { sessionId: 'missing', branch: 'x' } }), 500, 'unknown task')
})

test('complete-task previews, refuses dirty work without confirmation and commits with a plan token', async t => {
  const { h, env } = await seedTaskHarness()
  t.after(() => h.dispose())

  const preview = expectOk(await h.invoke('complete-task', {
    method: 'POST',
    body: { sessionId: SESSION_ID, dryRun: true },
  }))
  assert.equal(preview.dryRun, true)
  assert.equal(preview.dirty, false)
  assert.equal(preview.changed, false)
  assert.equal(preview.baseBranch, 'main')
  assert.ok(typeof preview.commitPlanToken === 'string' && preview.commitPlanToken.length > 0)

  await writeFile(env.worktree, 'new-file.txt', 'hello\n')
  const dirtyPreview = expectOk(await h.invoke('complete-task', {
    method: 'POST',
    body: { sessionId: SESSION_ID, dryRun: true },
  }))
  assert.equal(dirtyPreview.dirty, true)
  assert.deepEqual(dirtyPreview.files, ['new-file.txt'])
  assert.equal(dirtyPreview.changed, false)

  const missingRequestId = await h.invoke('complete-task', { method: 'POST', body: { sessionId: SESSION_ID } })
  expectError(missingRequestId, 400, 'complete-task requires requestId')

  const refused = await h.invoke('complete-task', {
    method: 'POST',
    body: { sessionId: SESSION_ID, requestId: 'complete-dirty-refused' },
  })
  expectError(refused, 409, 'dirty_worktree')
  assert.notEqual(await gitStatus(env.worktree), '')

  const needsPreview = await h.invoke('complete-task', {
    method: 'POST',
    body: { sessionId: SESSION_ID, requestId: 'complete-without-token', confirmDirty: true },
  })
  expectError(needsPreview, 409, 'stale_preflight')

  const completed = expectOk(await h.invoke('complete-task', {
    method: 'POST',
    body: {
      sessionId: SESSION_ID,
      requestId: 'complete-ok',
      confirmDirty: true,
      commitPlanToken: dirtyPreview.commitPlanToken,
    },
  }))
  assert.equal(completed.phase, 'completed')
  assert.equal(completed.committed, true)
  assert.equal(completed.changed, true)
  assert.equal(completed.worktreeRemoved, true)
  assert.equal(await fs.stat(env.worktree).catch(() => null), null)

  const state = await h.readState()
  const task = state.workspaces['task-ws'].tasks[SESSION_ID]
  assert.equal(task.phase, 'completed')
  assert.equal(task.worktreePath, null)
  assert.equal(task.prepare, null)
  assert.ok(Number.isFinite(Date.parse(task.completedAt)))
  const log = await runGit(env.repo, ['log', '--format=%s', 'task-demo', '-1'])
  assert.equal(log.out, 'chore(task): Demo goal')
  const status = await runGit(env.worktree ?? env.repo, ['status', '--porcelain']).catch(() => null)
  assert.equal(status, null)

  // Same requestId replays the persisted success instead of re-running.
  const replay = expectOk(await h.invoke('complete-task', {
    method: 'POST',
    body: { sessionId: SESSION_ID, requestId: 'complete-ok', confirmDirty: true },
  }))
  assert.deepEqual(replay, completed)

  const again = expectOk(await h.invoke('complete-task', {
    method: 'POST',
    body: { sessionId: SESSION_ID, requestId: 'complete-again' },
  }))
  assert.equal(again.alreadyCompleted, true)
  assert.equal(again.phase, 'completed')
  expectError(
    await h.invoke('complete-task', { method: 'POST', body: { sessionId: 'missing', dryRun: true } }),
    404,
    'unknown_task',
  )
})

test('complete-task rejects archived tasks and worktrees checked out on another branch', async t => {
  {
    const { h } = await seedTaskHarness({ phase: 'archived', archived: true })
    t.after(() => h.dispose())
    expectError(
      await h.invoke('complete-task', { method: 'POST', body: { sessionId: SESSION_ID, dryRun: true } }),
      400,
      'task_archived',
    )
  }
  {
    const { h, env } = await seedTaskHarness({ branch: 'task-on-branch' })
    t.after(() => h.dispose())
    await runGit(env.worktree, ['switch', '-c', 'other-branch'])
    expectError(
      await h.invoke('complete-task', { method: 'POST', body: { sessionId: SESSION_ID, dryRun: true } }),
      409,
      'wrong_branch',
    )
  }
})

test('task-delete previews, queues background cleanup and removes session, branch and worktree', async t => {
  const { h, env } = await seedTaskHarness({ archived: true, commitAhead: true })
  t.after(() => h.dispose())
  const sessionFile = h.sessions.get(SESSION_ID).file
  const realWorktree = await fs.realpath(env.worktree)

  const preview = expectOk(await h.invoke('task-delete', { query: { sessionId: SESSION_ID, dryRun: '1' } }))
  assert.equal(preview.canDelete, true)
  assert.equal(preview.dryRun, true)
  assert.equal(preview.branch.name, 'task-demo')
  assert.equal(preview.branch.existsLocal, true)
  assert.equal(preview.branch.mergedIntoDefault, false)
  assert.equal(preview.worktree.exists, true)
  assert.equal(preview.requiresForce, true)
  assert.ok(preview.warnings.some(item => item.code === 'branch-unmerged'))
  assert.ok(typeof preview.deletePreview.token === 'string')

  const forced = await h.invoke('task-delete', {
    query: { sessionId: SESSION_ID, previewToken: preview.deletePreview.token },
  })
  expectError(forced, 400, 'branch-unmerged')

  const started = expectOk(await h.invoke('task-delete', {
    query: { sessionId: SESSION_ID, force: '1', previewToken: preview.deletePreview.token },
  }))
  assert.equal(started.background, true)
  assert.equal(started.queued, true)
  assert.ok(started.taskId.startsWith('task-delete:'))

  const state = await waitFor(async () => {
    const current = await h.readState()
    const task = current.workspaces['task-ws'].tasks[SESSION_ID]
    return task?.deletedAt ? current : undefined
  }, { timeout: 15_000 })
  const task = state.workspaces['task-ws'].tasks[SESSION_ID]
  assert.equal(task.cleanup.localBranchDeletedAt !== null, true)
  const normalize = value => value.toLowerCase().replaceAll('\\', '/')
  assert.equal(normalize(task.cleanup.worktreePath), normalize(realWorktree))
  assert.equal(task.cleanup.sessionFileDeleted, true)
  assert.equal(await fs.stat(env.worktree).catch(() => null), null)
  assert.equal(await fs.stat(sessionFile).catch(() => null), null)
  const branches = await runGit(env.repo, ['branch', '--list', 'task-demo'])
  assert.equal(branches.out, '')
  const shown = expectOk(await h.invoke('state'))
  assert.equal(shown.workspaces.find(item => item.workspaceId === 'task-ws').tasks.length, 0)

  const already = expectOk(await h.invoke('task-delete', { query: { sessionId: SESSION_ID } }))
  assert.equal(already.alreadyDeleted, true)
  expectError(await h.invoke('task-delete', { query: { sessionId: 'missing', dryRun: '1' } }), 404, 'unknown-task')
})

test('task-delete refuses unarchived tasks and dirty worktrees without force', async t => {
  const { h } = await seedTaskHarness()
  t.after(() => h.dispose())
  const dryRun = expectOk(await h.invoke('task-delete', { query: { sessionId: SESSION_ID, dryRun: '1' } }))
  assert.equal(dryRun.canDelete, false)
  assert.ok(dryRun.blockers.some(item => item.code === 'task-not-archived'))
  expectError(await h.invoke('task-delete', { query: { sessionId: SESSION_ID } }), 400, 'task-not-archived')

  const dirty = await seedTaskHarness({ archived: true, dirty: true })
  t.after(() => dirty.h.dispose())
  const dirtyPreview = expectOk(await dirty.h.invoke('task-delete', { query: { sessionId: SESSION_ID, dryRun: '1' } }))
  assert.equal(dirtyPreview.requiresForce, true)
  assert.ok(dirtyPreview.warnings.some(item => item.code === 'worktree-dirty'))
  expectError(await dirty.h.invoke('task-delete', { query: { sessionId: SESSION_ID } }), 400, 'worktree-dirty')
  const forced = expectOk(await dirty.h.invoke('task-delete', { query: { sessionId: SESSION_ID, force: '1' } }))
  assert.equal(forced.background, true)
})

test('cleanup removes all archived tasks of a workspace with preview and force', async t => {
  const secondSession = 'session-task-2'
  const { h, env } = await seedTaskHarness({ archived: true, commitAhead: true, second: true })
  t.after(() => h.dispose())

  const preview = expectOk(await h.invoke('cleanup', { query: { workspaceId: 'task-ws', dryRun: '1' } }))
  assert.equal(preview.dryRun, true)
  assert.equal(preview.summary.total, 2)
  assert.equal(preview.summary.deletable, 2)
  assert.equal(preview.summary.blocked, 0)

  const started = expectOk(await h.invoke('cleanup', { query: { workspaceId: 'task-ws', force: '1' } }))
  assert.equal(started.background, true)
  assert.equal(started.queued, true)
  assert.ok(started.taskId.startsWith('workspace-cleanup:'))
  const after = await waitFor(async () => {
    const current = await h.readState()
    const tasks = current.workspaces['task-ws'].tasks
    return [SESSION_ID, secondSession].every(sessionId => tasks[sessionId]?.deletedAt) ? current : undefined
  }, { timeout: 15_000 })
  for (const sessionId of [SESSION_ID, secondSession]) {
    assert.ok(after.workspaces['task-ws'].tasks[sessionId].deletedAt)
  }
  assert.equal(await fs.stat(env.worktree2).catch(() => null), null)
  assert.equal((await runGit(env.repo, ['branch', '--list', 'task-demo'])).out, '')
  assert.equal((await runGit(env.repo, ['branch', '--list', 'task-demo-2'])).out, '')
})

test('sync works against a real bare remote and updates workspace git status', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const bare = path.join(h.tmp, 'origin.git')
  await runGit(h.tmp, ['init', '--bare', bare])
  const repo = await initGitRepo(path.join(h.tmp, 'sync-repo'))
  await runGit(repo, ['remote', 'add', 'origin', bare])
  const workspace = h.addWorkspace({ id: 'ws-sync', title: 'Sync', path: repo })
  expectOk(await h.invoke('promote', { query: { workspaceId: workspace.id, localOnly: '1' } }))
  await runGit(repo, ['checkout', '-b', 'feature/sync'])
  await writeFile(repo, 'sync.txt')
  await runGit(repo, ['add', 'sync.txt'])
  await runGit(repo, ['commit', '-m', 'sync change'])

  const synced = expectOk(await h.invoke('sync', { query: { workspaceId: workspace.id } }))
  assert.equal(synced.cancelled, false)
  assert.equal(synced.branches.length >= 2, true)
  assert.equal(synced.branches.every(item => item.ok === true), true)
  const heads = await runGit(bare, ['branch', '--list'])
  assert.match(heads.out, /main/)
  assert.match(heads.out, /feature\/sync/)
  const state = await h.readState()
  assert.equal(state.workspaces['ws-sync'].gitStatus, 'ok')
  assert.equal(state.workspaces['ws-sync'].gitError, null)

  expectError(await h.invoke('sync', { query: { workspaceId: 'missing' } }), 500, 'unknown workspace')
})

test('background tasks can be listed, cancelled and pruned', async t => {
  const { h } = await seedTaskHarness({
    archived: true,
    deleted: true,
    cleanup: {
      at: new Date().toISOString(),
      branch: 'task-demo',
      worktreePath: null,
      localBranchDeletedAt: null,
      remoteBranchDeletedAt: null,
      sessionDeletedAt: null,
      sessionFileDeleted: false,
      remotePending: null,
      sessionDeletePending: { at: new Date().toISOString(), attempts: 0, lastError: null, filePath: 'unavailable.jsonl' },
      warnings: [],
    },
    statErrorFor: [SESSION_ID],
  })
  t.after(() => h.dispose())

  const listed = expectOk(await h.invoke('state'))
  const background = listed.workspaces[0].background
  assert.ok(background.some(item => item.kind === 'session-cleanup' && item.id === `cleanup:task-ws:${SESSION_ID}:session`))

  const cancelled = expectOk(await h.invoke('background-cancel', {
    query: { taskId: `cleanup:task-ws:${SESSION_ID}:session` },
  }))
  assert.equal(cancelled.cancelled, true)
  const state = await h.readState()
  assert.equal(state.workspaces['task-ws'].tasks[SESSION_ID].cleanup.sessionDeletePending, null)

  const prepareCancelled = expectOk(await h.invoke('background-cancel', {
    query: { taskId: `prepare:task-ws:${SESSION_ID}` },
  }))
  assert.equal(prepareCancelled.cancelled, true)
  const after = await h.readState()
  assert.equal(after.workspaces['task-ws'].tasks[SESSION_ID].prepare.status, 'cancelled')

  expectError(await h.invoke('background-cancel', { query: { taskId: 'not-a-task' } }), 404, 'unknown-background-task')
  expectError(await h.invoke('background-cancel'), 500, 'taskId is required')
})

test('session-delete removes a session file and emits the removal event', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const directory = await initGitRepo(path.join(h.tmp, 'session-repo'))
  const workspace = h.addWorkspace({ id: 'ws-session', title: 'Session', path: directory })
  const session = h.addSession(workspace.id, { id: 'session-to-delete' })
  const removed = []
  h.ctx.on('api-session/removed', sessionId => { removed.push(sessionId) })

  const result = expectOk(await h.invoke('session-delete', { query: { sessionId: session.id } }))
  assert.equal(result.live, true)
  assert.equal(result.fileDeleted, true)
  assert.equal(await fs.stat(session.file).catch(() => null), null)
  assert.deepEqual(removed, [session.id])
  expectError(await h.invoke('session-delete'), 500, 'sessionId is required')
})

test('retry-review refreshes a completed task review and records merged state', async t => {
  const { h } = await seedTaskHarness({
    phase: 'completed',
    review: {
      provider: 'github',
      repository: 'acme/demo',
      number: 7,
      url: 'https://github.com/acme/demo/pull/7',
      state: 'open',
      headBranch: 'task-demo',
      baseBranch: 'main',
      headSha: 'abc',
      lastSyncedAt: null,
      lastError: null,
    },
    config: { githubToken: 'ghp_test' },
  })
  t.after(() => h.dispose())
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({
    number: 7,
    state: 'closed',
    merged: true,
    merged_at: new Date().toISOString(),
    html_url: 'https://github.com/acme/demo/pull/7',
    head: { sha: 'def' },
  }), { status: 200, headers: { 'content-type': 'application/json' } })
  t.after(() => { globalThis.fetch = originalFetch })

  const refreshed = expectOk(await h.invoke('refresh-review', { method: 'POST', body: { sessionId: SESSION_ID } }))
  assert.equal(refreshed.review.state, 'merged')
  assert.equal(refreshed.review.headSha, 'def')
  const state = await h.readState()
  assert.equal(state.workspaces['task-ws'].tasks[SESSION_ID].merge.state, 'merged')
  expectError(await h.invoke('refresh-review', { method: 'POST', body: { sessionId: 'missing' } }), 404, 'unknown_task')
})

test('the preparation gate blocks cancelled tasks and allows ready worktrees', async t => {
  const { h, env } = await seedTaskHarness({
    keepTmp: true,
    prepare: { status: 'cancelled', startedAt: null, finishedAt: new Date().toISOString(), error: null, attempts: 0, retryAt: null },
  })
  t.after(async () => {
    await fs.rm(h.tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {})
  })
  const handlers = h.events.get('system-prompt/assemble') ?? []
  assert.ok(handlers.length >= 1)
  const gate = handlers[0].handler
  const agent = h.addAgent(SESSION_ID)
  let nextCalled = 0
  const next = async () => { nextCalled += 1; return 'assembled' }

  await assert.rejects(
    () => gate({}, { agent }, next),
    error => String(error?.message ?? error).includes('worktree') && String(error?.code ?? '').includes('worktree_not_ready'),
  )
  assert.equal(nextCalled, 0)

  // Turn the same task ready and let the gate verify/apply the working directory.
  const state = await h.readState()
  state.workspaces['task-ws'].tasks[SESSION_ID].prepare = {
    status: 'ready', startedAt: null, finishedAt: new Date().toISOString(), error: null, attempts: 0, retryAt: null,
  }
  state.workspaces['task-ws'].tasks[SESSION_ID].worktreePath = env.worktree
  await fs.writeFile(h.stateFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8')

  // Reload the runtime state by using a fresh harness with this seeded state.
  await h.dispose()
  const ready = await createHarness({ seedState: state, prepareGate: true })
  t.after(() => ready.dispose())
  const readyAgent = ready.addAgent(SESSION_ID)
  const readyGate = (ready.events.get('system-prompt/assemble') ?? [])[0].handler
  let readyNext = 0
  const value = await readyGate({}, { agent: readyAgent }, async () => { readyNext += 1; return 'ok' })
  assert.equal(value, 'ok')
  assert.equal(readyNext, 1)
  assert.equal(ready.workingDirectories.get(SESSION_ID), env.worktree)
})

test('clear-chat replaces the session, deletes the old one and can roll back on rejection', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const directory = await initGitRepo(path.join(h.tmp, 'chat-repo'))
  const workspace = h.addWorkspace({ id: 'ws-chat', title: 'Chat', path: directory })
  const old = h.addSession(workspace.id, { id: 'session-old-chat' })
  const created = []
  h.services.sessionController = {
    async state() { return { running: false, pendingInput: [] } },
    async create(request) {
      created.push(request)
      const sessionId = request.sessionId ?? `session-${randomUUID()}`
      h.addSession(request.workspaceId ?? workspace.id, { id: sessionId, cwd: request.cwd })
      return { sessionId }
    },
  }

  const cleared = expectOk(await h.invoke('clear-chat', {
    method: 'POST',
    body: { sessionId: old.id, requestId: 'clear-1' },
  }))
  assert.notEqual(cleared.sessionId, old.id)
  assert.equal(cleared.oldSessionDeleted, true)
  assert.equal(created.length, 1)
  assert.equal(created[0].workspaceId, workspace.id)
  assert.equal(await fs.stat(old.file).catch(() => null), null)
  assert.equal(workspace.sessionIds.includes(old.id), false)
  assert.equal(workspace.sessionIds.includes(cleared.sessionId), true)

  expectError(
    await h.invoke('clear-chat', { method: 'POST', body: { sessionId: old.id } }),
    400,
    'clear-chat requires requestId',
  )
  expectError(await h.invoke('clear-chat', { method: 'POST', body: { sessionId: '', requestId: 'x' } }), 400, 'sessionId is required')
})

test('edit-message previews, verifies and replaces the conversation after editing a user message', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const directory = await initGitRepo(path.join(h.tmp, 'edit-repo'))
  const workspace = h.addWorkspace({ id: 'ws-edit', title: 'Edit', path: directory })
  const old = h.addSession(workspace.id, { id: 'session-old-edit' })
  const events = [
    { type: 'user/message', seq: 1, data: { id: 'msg-1', content: [{ type: 'text', text: 'first' }] } },
    { type: 'turn/end', seq: 2, data: {} },
    { type: 'user/message', seq: 3, data: { id: 'msg-2', content: [{ type: 'text', text: 'second' }] } },
    { type: 'workspace/changes', seq: 4, data: { files: [{ path: 'src/a.js', display: 'src/a.js', added: 2, deleted: 1 }] } },
    { type: 'turn/end', seq: 5, data: {} },
  ]
  h.services.sessionQuery = { async readSession(sessionId) { return { events: sessionId === old.id ? events : [] } } }
  h.services.workspaceChanges = { summary: (sessionId, seq) => events.find(event => event.seq === seq)?.data }
  await writeFile(directory, 'uncommitted.txt')
  const preview = expectOk(await h.invoke('edit-message-preview', { method: 'POST', body: { sessionId: old.id, messageId: 'msg-2' } }))
  assert.equal(preview.files.some(file => file.display === 'src/a.js'), true)
  assert.equal(preview.files.some(file => file.display === 'uncommitted.txt'), true)

  const prompts = []
  h.services.sessionController = {
    async state() { return { running: false, pendingInput: [] } },
    async fork(request) {
      assert.equal(request.sessionId, old.id)
      assert.equal(request.atSeq, 2)
      h.addSession(workspace.id, { id: 'session-forked' })
      return { sessionId: 'session-forked' }
    },
    async prompt(request, signal) {
      assert.ok(signal === undefined || typeof signal.aborted === 'boolean')
      prompts.push(request)
      return { accepted: true }
    },
  }

  const edited = expectOk(await h.invoke('edit-message', {
    method: 'POST',
    body: { sessionId: old.id, messageId: 'msg-2', text: '  edited text  ', requestId: 'edit-1' },
  }))
  assert.equal(edited.sessionId, 'session-forked')
  assert.equal(edited.oldSessionDeleted, true)
  assert.equal(prompts.length, 1)
  assert.deepEqual(prompts[0].content, [{ type: 'text', text: 'edited text' }])
  assert.equal(await fs.stat(old.file).catch(() => null), null)

  expectError(
    await h.invoke('edit-message', { method: 'POST', body: { sessionId: 'session-forked', messageId: 'msg-2', text: 'x', requestId: 'edit-2' } }),
    404,
    'message_not_found',
  )
  expectError(
    await h.invoke('edit-message', { method: 'POST', body: { sessionId: 'session-forked', messageId: 'x', text: '', requestId: 'edit-3' } }),
    400,
    'empty_message',
  )
  expectError(
    await h.invoke('edit-message-preview', { method: 'POST', body: { sessionId: old.id, messageId: '' } }),
    400,
    'sessionId 和 messageId 必填',
  )
})

test('edit-message rejects non-text attachments and previews are bounded to 50 files', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const directory = await initGitRepo(path.join(h.tmp, 'attach-repo'))
  const workspace = h.addWorkspace({ id: 'ws-attach', title: 'Attach', path: directory })
  const session = h.addSession(workspace.id, { id: 'session-attach' })
  const events = [
    { type: 'user/message', seq: 1, data: { id: 'msg-a', content: [{ type: 'image', url: 'x.png' }] } },
    { type: 'turn/end', seq: 2, data: {} },
  ]
  h.services.sessionQuery = { async readSession() { return { events } } }
  expectError(
    await h.invoke('edit-message-preview', { method: 'POST', body: { sessionId: session.id, messageId: 'msg-a' } }),
    400,
    'unsupported_message',
  )
  const many = Array.from({ length: 60 }, (_, index) => ({ type: 'user/message', seq: index * 2 + 1, data: { id: `m-${index}`, content: [{ type: 'text', text: `message ${index}` }] } }))
  const changes = Array.from({ length: 60 }, (_, index) => ({ type: 'workspace/changes', seq: index * 2 + 2, data: { files: [{ path: `f${index}.txt`, display: `f${index}.txt`, added: 1, deleted: 0 }] } }))
  h.services.sessionQuery = { async readSession() { return { events: [...many, ...changes].sort((a, b) => a.seq - b.seq) } } }
  const preview = expectOk(await h.invoke('edit-message-preview', { method: 'POST', body: { sessionId: session.id, messageId: 'm-0' } }))
  assert.equal(preview.files.length, 50)
  assert.equal(preview.total, 60)
})

test('workspace archive and preview markers keep task archive state consistent', async t => {
  const { h } = await seedTaskHarness({ archived: true })
  t.after(() => h.dispose())
  const before = (await h.readState()).workspaces['task-ws'].tasks[SESSION_ID].archivedAt
  const preview = expectOk(await h.invoke('preview', { query: { sessionId: SESSION_ID, preview: '1' } }))
  assert.deepEqual(preview.previewingSessionIds, [SESSION_ID])
  await h.ctx.emit('workspace/session-unarchiving', { sessionId: SESSION_ID })
  assert.equal((await h.readState()).workspaces['task-ws'].tasks[SESSION_ID].archivedAt, before)

  expectOk(await h.invoke('preview', { query: { sessionId: SESSION_ID, preview: '0' } }))
  await h.ctx.emit('workspace/session-unarchiving', { sessionId: SESSION_ID })
  assert.equal((await h.readState()).workspaces['task-ws'].tasks[SESSION_ID].archivedAt, null)

  await h.ctx.emit('workspace/session-archived', { sessionId: SESSION_ID })
  const archivedAt = (await h.readState()).workspaces['task-ws'].tasks[SESSION_ID].archivedAt
  assert.ok(Number.isFinite(Date.parse(archivedAt)))
})
