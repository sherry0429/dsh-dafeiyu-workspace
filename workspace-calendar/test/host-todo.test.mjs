import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { createHarness, expectError, expectOk, initGitRepo, runGit, sleep } from './helpers/harness.mjs'
import { createMockGithub } from './helpers/github.mjs'

const DATE = '2026-03-01'

async function save(h, input) {
  return h.invoke('todo-save', { method: 'POST', body: { date: DATE, title: 'Todo', ...input } })
}

async function createTodo(h, input = {}) {
  return expectOk(await save(h, input)).todo
}

async function exportTodos(h) {
  const response = await h.invoke('todo-export')
  assert.equal(response.status, 200)
  return response.body
}

test('todo-save validates names, descriptions, dates and real calendar days', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const cases = [
    [{ title: '', date: DATE }, 'TODO 名称必须为 1–120 个字符'],
    [{ title: 'x'.repeat(121), date: DATE }, 'TODO 名称必须为 1–120 个字符'],
    [{ title: 'ok', date: '2026-3-1' }, '日期必须是 YYYY-MM-DD'],
    [{ title: 'ok', date: '2026-02-30' }, '日期不是有效的日历日'],
    [{ title: 'ok', date: '2027-02-29' }, '日期不是有效的日历日'],
    [{ title: 'ok', date: DATE, description: 'x'.repeat(4001) }, 'TODO 描述不能超过 4000 个字符'],
  ]
  for (const [body, message] of cases) {
    const response = await save(h, body)
    expectError(response, 400, 'validation_failed')
    assert.match(response.body.error.message, new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
  assert.deepEqual((await h.readState())?.todos ?? {}, {})

  const leapDay = expectOk(await save(h, { title: 'Leap day', date: '2028-02-29', description: 'valid' }))
  assert.equal(leapDay.todo.date, '2028-02-29')
  assert.equal(leapDay.todo.state, 'open')
  assert.equal(leapDay.todo.revision, 1)
  assert.equal(leapDay.todo.dirty, true)
  assert.equal(leapDay.todo.syncedRevision, 0)
  assert.equal(leapDay.todo.workspaceLink, null)
  assert.equal(leapDay.todo.deletedAt, null)
  assert.equal(leapDay.todo.archivedAt, null)
  assert.equal(leapDay.todo.convertedTo, null)
  assert.equal(leapDay.todo.schemaVersion, 1)
  assert.ok(Number.isFinite(Date.parse(leapDay.todo.createdAt)))
  assert.equal(leapDay.todo.createdAt, leapDay.todo.updatedAt)
})

test('todo-save creates, updates with revision checks and replays request ids', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())

  const created = await createTodo(h, { title: 'Original', description: 'first', requestId: 'todo-create-1' })
  const replay = expectOk(await h.invoke('todo-save', {
    method: 'POST',
    body: { id: created.id, revision: 1, title: 'Ignored replay', date: '2026-04-01', requestId: 'todo-create-1' },
  }))
  assert.deepEqual(replay.todo, created)

  const stale = await save(h, { id: created.id, revision: 99, title: 'Stale', date: DATE })
  expectError(stale, 409, 'sync_conflict')

  const updated = expectOk(await save(h, {
    id: created.id,
    revision: 1,
    title: 'Updated',
    description: 'second',
    date: '2026-03-02',
    requestId: 'todo-update-1',
  })).todo
  assert.equal(updated.id, created.id)
  assert.equal(updated.title, 'Updated')
  assert.equal(updated.description, 'second')
  assert.equal(updated.date, '2026-03-02')
  assert.equal(updated.revision, 2)
  assert.equal(updated.dirty, true)
  assert.ok(updated.updatedAt >= created.updatedAt)
  assert.equal(updated.createdAt, created.createdAt)

  // Omitting revision is allowed and still increments the record revision.
  const noRevision = expectOk(await save(h, { id: created.id, title: 'No revision', date: DATE })).todo
  assert.equal(noRevision.revision, 3)
  assert.equal(noRevision.title, 'No revision')

  const listed = expectOk(await h.invoke('state')).todos
  assert.equal(listed.length, 1)
  assert.equal(listed[0].id, created.id)
  assert.equal(listed[0].resolvedWorkspaceId, undefined)
})

test('todo-move changes only the date and enforces state, revision and date validation', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const todo = await createTodo(h, { title: 'Move me', date: '2026-03-01' })

  const moved = expectOk(await h.invoke('todo-move', {
    method: 'POST',
    body: { id: todo.id, date: '2026-03-05', revision: 1, requestId: 'move-1' },
  })).todo
  assert.equal(moved.date, '2026-03-05')
  assert.equal(moved.revision, 2)
  assert.equal(moved.title, 'Move me')
  assert.equal(moved.workspaceLink, null)

  const sameDay = expectOk(await h.invoke('todo-move', {
    method: 'POST',
    body: { id: todo.id, date: '2026-03-05', revision: 2 },
  })).todo
  assert.equal(sameDay.revision, 2, 'moving to the same day is a no-op')

  expectError(await h.invoke('todo-move', { method: 'POST', body: { id: todo.id, date: '2026-13-01' } }), 400, 'validation_failed')
  expectError(await h.invoke('todo-move', { method: 'POST', body: { id: '', date: DATE } }), 400, 'invalid_request')
  expectError(await h.invoke('todo-move', { method: 'POST', body: { id: 'missing', date: DATE } }), 404, 'todo_not_found')
  expectError(await h.invoke('todo-move', { method: 'POST', body: { id: todo.id, date: '2026-03-06', revision: 1 } }), 409, 'sync_conflict')

  await h.invoke('todo-archive', { method: 'POST', body: { id: todo.id } })
  expectError(await h.invoke('todo-move', { method: 'POST', body: { id: todo.id, date: '2026-03-07' } }), 409, 'todo_not_open')
})

test('archive, restore and delete state transitions are enforced without touching workspaces', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const todo = await createTodo(h, { title: 'Lifecycle' })

  expectError(await h.invoke('todo-archive', { method: 'POST', body: { id: todo.id, revision: 2 } }), 409, 'sync_conflict')
  const archived = expectOk(await h.invoke('todo-archive', { method: 'POST', body: { id: todo.id, revision: 1 } })).todo
  assert.equal(archived.state, 'archived')
  assert.equal(archived.revision, 2)
  assert.ok(Number.isFinite(Date.parse(archived.archivedAt)))
  const archivedAgain = expectOk(await h.invoke('todo-archive', { method: 'POST', body: { id: todo.id } })).todo
  assert.equal(archivedAgain.revision, 2)

  const restored = expectOk(await h.invoke('todo-restore', { method: 'POST', body: { id: todo.id, revision: 2 } })).todo
  assert.equal(restored.state, 'open')
  assert.equal(restored.archivedAt, null)
  assert.equal(restored.revision, 3)
  const restoredAgain = expectOk(await h.invoke('todo-restore', { method: 'POST', body: { id: todo.id } })).todo
  assert.equal(restoredAgain.revision, 3)

  const deleted = expectOk(await h.invoke('todo-delete', { method: 'POST', body: { id: todo.id, revision: 3 } })).todo
  assert.ok(Number.isFinite(Date.parse(deleted.deletedAt)))
  assert.equal(deleted.revision, 4)
  const deletedAgain = expectOk(await h.invoke('todo-delete', { method: 'POST', body: { id: todo.id } })).todo
  assert.equal(deletedAgain.revision, 4)

  expectError(await save(h, { id: todo.id, revision: 4, title: 'Dead', date: DATE }), 410, 'todo_deleted')
  expectError(await h.invoke('todo-move', { method: 'POST', body: { id: todo.id, date: DATE } }), 410, 'todo_deleted')
  expectError(await h.invoke('todo-archive', { method: 'POST', body: { id: todo.id } }), 410, 'todo_deleted')
  expectError(await h.invoke('todo-restore', { method: 'POST', body: { id: todo.id } }), 410, 'todo_deleted')
  expectError(await h.invoke('todo-delete', { method: 'POST', body: { id: 'missing' } }), 404, 'todo_not_found')
  expectError(await h.invoke('todo-archive', { method: 'POST', body: { id: '' } }), 400, 'invalid_request')
})

test('todo export is sorted, excludes tombstones and strips cloud-only fields', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const keep = await createTodo(h, { title: 'Keep', date: '2026-03-02' })
  const archived = await createTodo(h, { title: 'Archived', date: '2026-03-01' })
  const deleted = await createTodo(h, { title: 'Deleted', date: '2026-03-03' })
  expectOk(await h.invoke('todo-archive', { method: 'POST', body: { id: archived.id } }))
  expectOk(await h.invoke('todo-delete', { method: 'POST', body: { id: deleted.id } }))

  const exported = await exportTodos(h)
  assert.equal(exported.version, 1)
  assert.equal(exported.plugin, 'dsh-dafeiyu-workspace')
  assert.equal(exported.kind, 'dsh-workspace-calendar-todos')
  assert.ok(Number.isFinite(Date.parse(exported.exportedAt)))
  assert.deepEqual(exported.todos.map(item => item.id), [archived.id, keep.id])
  for (const item of exported.todos) {
    assert.equal(item.dirty, undefined)
    assert.equal(item.syncedRevision, undefined)
    assert.equal(item.resolvedWorkspaceId, undefined)
  }
  assert.equal(exported.todos[0].state, 'archived')
  assert.equal(exported.todos[1].state, 'open')
})

test('todo import merges records, keeps tombstones absent and reports counts', async t => {
  const source = await createHarness()
  t.after(() => source.dispose())
  const keep = await createTodo(source, { title: 'Keep', date: '2026-03-02' })
  const archived = await createTodo(source, { title: 'Archived', date: '2026-03-01' })
  expectOk(await source.invoke('todo-archive', { method: 'POST', body: { id: archived.id } }))
  const deleted = await createTodo(source, { title: 'Deleted', date: '2026-03-03' })
  expectOk(await source.invoke('todo-delete', { method: 'POST', body: { id: deleted.id } }))
  const exported = await exportTodos(source)

  const target = await createHarness()
  t.after(() => target.dispose())
  const first = expectOk(await target.invoke('todo-import', { method: 'POST', body: exported }))
  assert.deepEqual({ added: first.added, updated: first.updated, skipped: first.skipped, total: first.total }, { added: 2, updated: 0, skipped: 0, total: 2 })
  const state = await target.readState()
  assert.equal(state.todos[keep.id].title, 'Keep')
  assert.equal(state.todos[archived.id].state, 'archived')
  assert.equal(state.todos[deleted.id], undefined)

  await sleep(5)
  const second = expectOk(await target.invoke('todo-import', { method: 'POST', body: exported }))
  assert.equal(second.skipped, 2, 'older records must not overwrite a newer local record')
  assert.equal(second.added, 0)
  assert.equal(second.updated, 0)

  const newer = { ...exported.todos.find(item => item.id === keep.id), title: 'Newer title', updatedAt: new Date(Date.now() + 60_000).toISOString(), date: '2026-03-08', state: 'archived', archivedAt: new Date().toISOString() }
  const third = expectOk(await target.invoke('todo-import', { method: 'POST', body: [newer] }))
  assert.equal(third.updated, 1)
  const updatedState = await target.readState()
  assert.equal(updatedState.todos[keep.id].title, 'Newer title')
  assert.equal(updatedState.todos[keep.id].state, 'archived')
  assert.equal(updatedState.todos[keep.id].archivedAt, newer.archivedAt)

  const mixed = expectOk(await target.invoke('todo-import', {
    method: 'POST',
    body: { todos: [{ title: '', date: DATE }, { title: 'Good', date: DATE }, null, 'bad'] },
  }))
  assert.equal(mixed.added, 1)
  assert.equal(mixed.skipped, 3)
  assert.equal(mixed.total, 3)

  expectError(await target.invoke('todo-import', { method: 'POST', body: { todos: 'not-an-array' } }), 400, 'invalid_request')
  const tooMany = Array.from({ length: 5001 }, () => ({ title: 'x', date: DATE }))
  expectError(await target.invoke('todo-import', { method: 'POST', body: tooMany }), 400, '5000')
  const empty = expectOk(await target.invoke('todo-import', { method: 'POST', body: [{}] }))
  assert.equal(empty.skipped, 1)
})

test('todo workspace links resolve live workspaces by id or stable key', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const directory = await initGitRepo(path.join(h.tmp, 'todo-linked'))
  const workspace = h.addWorkspace({ id: 'ws-todo-link', title: 'Linked WS', path: directory })
  expectOk(await h.invoke('promote', { query: { workspaceId: workspace.id, localOnly: '1' } }))
  const record = (await h.readState()).workspaces['ws-todo-link']
  assert.ok(record.workspaceKey)

  let todo = await createTodo(h, { title: 'Linked', workspaceLink: { workspaceId: workspace.id } })
  assert.equal(todo.workspaceLink.workspaceId, workspace.id)
  assert.equal(todo.workspaceLink.workspaceKey, record.workspaceKey)
  assert.equal(todo.workspaceLink.title, 'Linked WS')
  let listed = expectOk(await h.invoke('state')).todos.find(item => item.id === todo.id)
  assert.equal(listed.resolvedWorkspaceId, workspace.id)
  const exportedLink = (await exportTodos(h)).todos.find(item => item.id === todo.id).workspaceLink
  assert.deepEqual(exportedLink, { workspaceKey: record.workspaceKey, title: 'Linked WS' }, 'local workspace ids are stripped from portable exports')

  // Omitting workspaceLink preserves the current association.
  todo = expectOk(await save(h, { id: todo.id, revision: todo.revision, title: 'Still linked', date: DATE })).todo
  assert.equal(todo.workspaceLink.workspaceId, workspace.id)

  todo = expectOk(await save(h, { id: todo.id, revision: todo.revision, title: 'Unlinked', date: DATE, workspaceLink: null })).todo
  assert.equal(todo.workspaceLink, null)
  listed = expectOk(await h.invoke('state')).todos.find(item => item.id === todo.id)
  assert.equal(listed.resolvedWorkspaceId, undefined)

  // The stable key is enough to re-resolve the live workspace on this device.
  todo = expectOk(await save(h, {
    id: todo.id,
    revision: todo.revision,
    title: 'Key linked',
    date: DATE,
    workspaceLink: { workspaceKey: record.workspaceKey, title: 'Stale title' },
  })).todo
  assert.equal(todo.workspaceLink.workspaceId, workspace.id)
  assert.equal(todo.workspaceLink.title, 'Linked WS')

  // A stale id with a live key resolves to the live record.
  todo = expectOk(await save(h, {
    id: todo.id,
    revision: todo.revision,
    title: 'Stale id',
    date: DATE,
    workspaceLink: { workspaceId: 'ws-stale', workspaceKey: record.workspaceKey },
  })).todo
  assert.equal(todo.workspaceLink.workspaceId, workspace.id)

  // An unknown key is preserved without a local workspace id.
  todo = expectOk(await save(h, {
    id: todo.id,
    revision: todo.revision,
    title: 'Remote-only link',
    date: DATE,
    workspaceLink: { workspaceKey: 'key-on-another-device', title: 'Remote WS' },
  })).todo
  assert.deepEqual(todo.workspaceLink, { workspaceId: null, workspaceKey: 'key-on-another-device', title: 'Remote WS' })
})

test('todo conversion to a regular workspace is idempotent and makes the TODO read-only', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const directory = path.join(h.tmp, 'convert-regular')
  await fs.mkdir(directory)
  const todo = await createTodo(h, { title: 'Convert regular', date: '2026-03-04' })

  expectError(
    await h.invoke('todo-convert', { method: 'POST', body: { id: todo.id, kind: 'regular', path: directory } }),
    400,
    'todo-convert requires requestId',
  )
  expectError(
    await h.invoke('todo-convert', { method: 'POST', body: { id: todo.id, kind: 'regular', path: directory, conversionId: 'c-1', requestId: 'conv-not-git' } }),
    409,
    'not_git_repo',
  )
  expectError(
    await h.invoke('todo-convert', { method: 'POST', body: { id: todo.id, kind: 'regular', path: path.join(h.tmp, 'missing'), conversionId: 'c-1', initialize: true, requestId: 'conv-missing-path' } }),
    400,
    'workspace_create_failed',
  )

  const converted = expectOk(await h.invoke('todo-convert', {
    method: 'POST',
    body: { id: todo.id, kind: 'regular', path: directory, conversionId: 'conv-regular-1', initialize: true, requestId: 'convert-1' },
  }))
  assert.equal(converted.kind, 'regular')
  assert.equal(converted.todo.state, 'converted')
  assert.equal(converted.todo.convertedTo.kind, 'regular')
  assert.equal(converted.todo.convertedTo.conversionId, 'conv-regular-1')
  assert.equal(converted.todo.workspaceLink.workspaceId, converted.workspaceId)
  assert.ok(typeof converted.workspaceId === 'string')
  const createdWorkspace = h.registry.get(converted.workspaceId)
  assert.equal(createdWorkspace.title, 'Convert regular')
  assert.equal(await fs.realpath(createdWorkspace.path), await fs.realpath(directory))
  const state = await h.readState()
  assert.equal(state.workspaces[converted.workspaceId].taskBranches, true)
  assert.equal(state.workspaces[converted.workspaceId].managed, false)
  assert.equal(state.workspaces[converted.workspaceId].conversion.todoId, todo.id)

  const replay = expectOk(await h.invoke('todo-convert', {
    method: 'POST',
    body: { id: todo.id, kind: 'managed', path: directory, conversionId: 'conv-regular-1', requestId: 'convert-replay' },
  }))
  assert.equal(replay.replayed, true)
  assert.equal(replay.workspaceId, converted.workspaceId)
  assert.equal(replay.kind, 'regular')

  expectError(
    await h.invoke('todo-convert', { method: 'POST', body: { id: todo.id, kind: 'regular', path: directory, conversionId: 'other-conversion', requestId: 'conv-other' } }),
    409,
    'todo_not_open',
  )
  expectError(await save(h, { id: todo.id, revision: 2, title: 'Edit', date: DATE }), 409, 'todo_converted')
  expectError(await h.invoke('todo-move', { method: 'POST', body: { id: todo.id, date: DATE } }), 409, 'todo_converted')
  expectError(await h.invoke('todo-archive', { method: 'POST', body: { id: todo.id } }), 409, 'todo_converted')
  expectError(await h.invoke('todo-restore', { method: 'POST', body: { id: todo.id } }), 409, 'todo_converted')
})

test('todo conversion to a managed cloud workspace initializes docs, marker and cloud state', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const directory = path.join(h.tmp, 'convert-managed')
  await fs.mkdir(directory)
  const todo = await createTodo(h, { title: 'Convert managed', date: '2026-03-05' })

  const converted = expectOk(await h.invoke('todo-convert', {
    method: 'POST',
    body: { id: todo.id, kind: 'managed', path: directory, conversionId: 'conv-managed-1', initialize: true, requestId: 'convert-managed' },
  }))
  assert.equal(converted.kind, 'managed')
  assert.equal(converted.todo.state, 'converted')
  const state = await h.readState()
  const record = state.workspaces[converted.workspaceId]
  assert.equal(record.managed, true)
  assert.equal(record.gitStatus, 'ok')
  assert.equal(record.markerOrigin, 'created')
  assert.equal(record.createRemote, true)
  const marker = JSON.parse(await fs.readFile(path.join(directory, '.dsh-cloud.json'), 'utf8'))
  assert.equal(marker.kind, 'dsh-cloud-workspace')
  assert.equal(marker.origin, 'created')
  assert.match(await fs.readFile(path.join(directory, 'README.md'), 'utf8'), /## Cloud workspace/)
  assert.equal((await runGit(directory, ['log', '--format=%s'])).out.includes('Update cloud workspace metadata'), true)

  expectError(
    await h.invoke('todo-convert', { method: 'POST', body: { id: todo.id, kind: 'managed', path: directory, conversionId: 'other', requestId: 'conv-managed-other' } }),
    409,
    'todo_not_open',
  )
  expectError(
    await h.invoke('todo-convert', { method: 'POST', body: { id: 'missing', kind: 'regular', path: directory, conversionId: 'x', requestId: 'conv-unknown' } }),
    404,
    'todo_not_found',
  )
  expectError(
    await h.invoke('todo-convert', { method: 'POST', body: { id: todo.id, kind: 'bogus', path: directory, conversionId: 'x', requestId: 'conv-bogus-kind' } }),
    400,
    'invalid_request',
  )
})

test('archived TODOs must be restored before conversion', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const directory = path.join(h.tmp, 'convert-archived')
  await fs.mkdir(directory)
  const todo = await createTodo(h, { title: 'Archived conversion' })
  expectOk(await h.invoke('todo-archive', { method: 'POST', body: { id: todo.id } }))
  expectError(
    await h.invoke('todo-convert', { method: 'POST', body: { id: todo.id, kind: 'regular', path: directory, conversionId: 'c-arch', initialize: true, requestId: 'conv-archived' } }),
    409,
    'todo_not_open',
  )
  expectOk(await h.invoke('todo-restore', { method: 'POST', body: { id: todo.id } }))
  const converted = expectOk(await h.invoke('todo-convert', {
    method: 'POST',
    body: { id: todo.id, kind: 'regular', path: directory, conversionId: 'c-arch', initialize: true, requestId: 'conv-restored' },
  }))
  assert.equal(converted.kind, 'regular')
})

test('local-calendar mode rejects cloud sync and conflict resolution but exports locally', async t => {
  const h = await createHarness()
  t.after(() => h.dispose())
  const todo = await createTodo(h, { title: 'Local only' })
  expectError(await h.invoke('todo-sync', { method: 'POST', body: { requestId: 'sync-local' } }), 400, 'local_calendar')
  expectError(
    await h.invoke('todo-resolve-conflict', { method: 'POST', body: { id: todo.id, choice: 'discard', requestId: 'resolve-local' } }),
    400,
    'local_calendar',
  )
  const exported = await exportTodos(h)
  assert.equal(exported.todos.length, 1)
  assert.equal(exported.todos[0].id, todo.id)
})

function remoteTodo(id, revision, title, date = '2026-03-10') {
  const now = new Date().toISOString()
  return {
    id,
    schemaVersion: 1,
    title,
    description: '',
    date,
    workspaceLink: null,
    createdAt: now,
    updatedAt: now,
    revision,
    state: 'open',
    archivedAt: null,
    convertedTo: null,
    deletedAt: null,
  }
}

function putRemoteTodo(mock, id, todo) {
  mock.setFile('tester/dsh-dafeiyu-calendar', `todos/${id}.json`, `${JSON.stringify(todo, null, 2)}\n`)
}

test('cloud TODO sync creates the calendar repository, pushes, adopts remote changes and detects conflicts', async t => {
  const mock = createMockGithub()
  mock.install(t)
  const h = await createHarness({ config: { localCalendar: false, githubToken: 'ghp_test' } })
  t.after(() => h.dispose())

  const todo = await createTodo(h, { title: 'Local first', date: '2026-03-02' })
  const first = expectOk(await h.invoke('todo-sync', { method: 'POST', body: { requestId: 'cloud-sync-1' } }))
  assert.equal(first.repo, 'tester/dsh-dafeiyu-calendar')
  assert.equal(first.pushed, 1)
  assert.equal(first.adopted, 0)
  assert.deepEqual(first.conflicts, [])
  assert.equal(mock.repos.has('tester/dsh-dafeiyu-calendar'), true)
  assert.match(mock.fileText('tester/dsh-dafeiyu-calendar', '.dsh-calendar.json'), /"kind": "dsh-calendar"/)
  const uploaded = JSON.parse(mock.fileText('tester/dsh-dafeiyu-calendar', `todos/${todo.id}.json`))
  assert.equal(uploaded.title, 'Local first')
  assert.equal(uploaded.revision, 1)
  assert.equal(uploaded.workspaceLink, null)
  let state = await h.readState()
  assert.equal(state.todos[todo.id].dirty, false)
  assert.equal(state.todos[todo.id].syncedRevision, 1)
  assert.equal(state.todoSync.repo, 'tester/dsh-dafeiyu-calendar')
  assert.equal(state.todoSync.error, null)
  assert.ok(Number.isFinite(Date.parse(state.todoSync.lastSyncAt)))

  const second = await save(h, { id: todo.id, revision: 1, title: 'Local second', date: '2026-03-03' })
  assert.equal(expectOk(second).todo.revision, 2)
  const pushed = expectOk(await h.invoke('todo-sync', { method: 'POST', body: { requestId: 'cloud-sync-2' } }))
  assert.equal(pushed.pushed, 1)
  assert.equal(JSON.parse(mock.fileText('tester/dsh-dafeiyu-calendar', `todos/${todo.id}.json`)).title, 'Local second')

  // A remote revision newer than the local sync point is adopted, not overwritten.
  putRemoteTodo(mock, todo.id, remoteTodo(todo.id, 5, 'Remote title'))
  const adopted = expectOk(await h.invoke('todo-sync', { method: 'POST', body: { requestId: 'cloud-sync-3' } }))
  assert.equal(adopted.adopted, 1)
  assert.equal(adopted.pushed, 0)
  state = await h.readState()
  assert.equal(state.todos[todo.id].title, 'Remote title')
  assert.equal(state.todos[todo.id].revision, 5)
  assert.equal(state.todos[todo.id].dirty, false)
  assert.equal(state.todos[todo.id].syncedRevision, 5)

  // TODOs that exist only remotely are adopted.
  putRemoteTodo(mock, 'remote-only-id', remoteTodo('remote-only-id', 1, 'Remote only', '2026-03-09'))
  const remoteOnly = expectOk(await h.invoke('todo-sync', { method: 'POST', body: { requestId: 'cloud-sync-4' } }))
  assert.equal(remoteOnly.adopted, 1)
  state = await h.readState()
  assert.equal(state.todos['remote-only-id'].title, 'Remote only')
  assert.equal(state.todos['remote-only-id'].dirty, false)

  // Both sides changed: never overwrite silently, surface a conflict instead.
  const conflictTodo = await createTodo(h, { title: 'Local conflict', date: '2026-03-11' })
  putRemoteTodo(mock, conflictTodo.id, remoteTodo(conflictTodo.id, 4, 'Remote conflict', '2026-03-11'))
  const conflicted = expectOk(await h.invoke('todo-sync', { method: 'POST', body: { requestId: 'cloud-sync-5' } }))
  assert.deepEqual(conflicted.conflicts, [conflictTodo.id])
  assert.equal(conflicted.pushed, 0)
  state = await h.readState()
  assert.equal(state.todos[conflictTodo.id].title, 'Local conflict')
  assert.equal(state.todos[conflictTodo.id].dirty, true)
  assert.deepEqual(state.todoSync.conflicts, [conflictTodo.id])
  assert.match(state.todoSync.error, /冲突/)
  assert.equal(JSON.parse(mock.fileText('tester/dsh-dafeiyu-calendar', `todos/${conflictTodo.id}.json`)).title, 'Remote conflict')

  const overwritten = expectOk(await h.invoke('todo-resolve-conflict', {
    method: 'POST',
    body: { id: conflictTodo.id, choice: 'overwrite', requestId: 'resolve-overwrite' },
  }))
  assert.equal(overwritten.todo.title, 'Local conflict')
  assert.equal(overwritten.todo.revision, 5)
  assert.equal(overwritten.todo.dirty, false)
  assert.equal(overwritten.todo.syncedRevision, 5)
  assert.deepEqual(overwritten.conflicts, [])
  const overwrittenRemote = JSON.parse(mock.fileText('tester/dsh-dafeiyu-calendar', `todos/${conflictTodo.id}.json`))
  assert.equal(overwrittenRemote.title, 'Local conflict')
  assert.equal(overwrittenRemote.revision, 5)
})

test('cloud TODO conflict resolution supports discard and copy without data loss', async t => {
  const mock = createMockGithub()
  mock.install(t)
  const h = await createHarness({ config: { localCalendar: false, githubToken: 'ghp_test' } })
  t.after(() => h.dispose())
  const conflictId = 'conflict-discard-copy'

  // Seed the cloud repository and a local TODO, then establish a first sync.
  mock.ensureRepo('tester/dsh-dafeiyu-calendar')
  const marker = JSON.stringify({ plugin: 'dsh-dafeiyu-workspace', kind: 'dsh-calendar', schemaVersion: 1 })
  mock.setFile('tester/dsh-dafeiyu-calendar', '.dsh-calendar.json', `${marker}\n`)
  putRemoteTodo(mock, conflictId, remoteTodo(conflictId, 1, 'Base'))
  await h.readState()
  // Adopt the remote base so the local record has a sync point.
  const initialState = await h.invoke('todo-sync', { method: 'POST', body: { requestId: 'seed-sync' } })
  assert.equal(expectOk(initialState).adopted, 1)
  let state = await h.readState()
  assert.equal(state.todos[conflictId].revision, 1)

  // Discard: local edits lose to a newer remote record.
  const edited = await save(h, { id: conflictId, revision: 1, title: 'Local edit', date: '2026-03-12' })
  assert.equal(expectOk(edited).todo.revision, 2)
  putRemoteTodo(mock, conflictId, remoteTodo(conflictId, 9, 'Remote wins', '2026-03-12'))
  const conflict = expectOk(await h.invoke('todo-sync', { method: 'POST', body: { requestId: 'discard-sync' } }))
  assert.deepEqual(conflict.conflicts, [conflictId])
  const discarded = expectOk(await h.invoke('todo-resolve-conflict', {
    method: 'POST',
    body: { id: conflictId, choice: 'discard', requestId: 'resolve-discard' },
  }))
  assert.equal(discarded.todo.title, 'Remote wins')
  assert.equal(discarded.todo.revision, 9)
  assert.equal(discarded.todo.dirty, false)
  assert.equal(discarded.todo.syncedRevision, 9)
  assert.deepEqual(discarded.conflicts, [])
  assert.equal(JSON.parse(mock.fileText('tester/dsh-dafeiyu-calendar', `todos/${conflictId}.json`)).title, 'Remote wins')

  // Copy: the local intent is preserved as a new TODO and the original adopts remote.
  const copySource = await save(h, { id: conflictId, revision: 9, title: 'Local copy intent', date: '2026-03-13' })
  assert.equal(expectOk(copySource).todo.revision, 10)
  putRemoteTodo(mock, conflictId, remoteTodo(conflictId, 12, 'Remote v3', '2026-03-13'))
  const conflictAgain = expectOk(await h.invoke('todo-sync', { method: 'POST', body: { requestId: 'copy-sync' } }))
  assert.deepEqual(conflictAgain.conflicts, [conflictId])
  const copied = expectOk(await h.invoke('todo-resolve-conflict', {
    method: 'POST',
    body: { id: conflictId, choice: 'copy', requestId: 'resolve-copy' },
  }))
  assert.equal(copied.choice, 'copy')
  assert.ok(typeof copied.copyId === 'string' && copied.copyId !== conflictId)
  assert.equal(copied.todo.title, 'Local copy intent (副本)')
  assert.equal(copied.todo.id, copied.copyId)
  assert.equal(copied.syncError, null)
  assert.equal(copied.syncResult.pushed, 1)
  state = await h.readState()
  assert.equal(state.todos[conflictId].title, 'Remote v3')
  assert.equal(state.todos[conflictId].revision, 12)
  assert.equal(state.todos[copied.copyId].title, 'Local copy intent (副本)')
  assert.equal(state.todos[copied.copyId].dirty, false)
  assert.equal(state.todos[copied.copyId].syncedRevision, 1)
  assert.equal(JSON.parse(mock.fileText('tester/dsh-dafeiyu-calendar', `todos/${copied.copyId}.json`)).title, 'Local copy intent (副本)')
  assert.deepEqual(state.todoSync.conflicts, [])

  expectError(
    await h.invoke('todo-resolve-conflict', { method: 'POST', body: { id: conflictId, choice: 'discard', requestId: 'resolve-no-conflict' } }),
    409,
    'not_conflict',
  )
  expectError(
    await h.invoke('todo-resolve-conflict', { method: 'POST', body: { id: conflictId, choice: 'bogus' } }),
    400,
    'invalid_request',
  )
})
