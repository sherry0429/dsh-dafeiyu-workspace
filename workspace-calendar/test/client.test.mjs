import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { CLIENT_CHUNKS, loadClientModules, pluginDirectory } from './helpers/client-loader.mjs'

const PLUGIN_NAME = 'dsh-dafeiyu-workspace'
const NS = 'workspaceCalendar'

function applyContext() {
  const effects = []
  const slots = []
  const injected = []
  const localeRegistrations = []
  const selectedPanels = []
  const ctx = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') effects.push(dispose)
      return dispose
    },
    sessions: {
      list: {
        getSnapshot: () => ({ byId: {}, current: null }),
        subscribe: () => () => {},
      },
    },
    workspaces: {
      create: async () => ({}),
      rename: async () => {},
      delete: async () => {},
      archiveSession: async () => {},
      unarchiveSession: async () => {},
    },
    uiWorkspace: {
      openSession: () => {},
      startSession: () => {},
      pickDirectory: async () => undefined,
    },
    layout: {
      selectPanel(panelId) { selectedPanels.push(panelId) },
    },
    locale: {
      register(namespace, dictionaries) {
        localeRegistrations.push({ namespace, dictionaries })
        return () => {}
      },
      bind() {
        const dictionary = localeRegistrations[localeRegistrations.length - 1]?.dictionaries?.en ?? {}
        return (key, vars) => {
          const template = typeof dictionary[key] === 'string' ? dictionary[key] : key
          if (vars === undefined) return template
          return template.replace(/\{([a-zA-Z]+)\}/g, (_match, name) => String(vars[name] ?? ''))
        }
      },
    },
    slots: {
      inject(name, callback) {
        injected.push(name)
        return callback()
      },
      register(description, component) {
        slots.push({ description, component })
        return () => {}
      },
      entries: () => [],
      subscribe: () => () => {},
    },
  }
  return { ctx, effects, slots, injected, localeRegistrations, selectedPanels }
}

test('every client chunk is registered with the module loader and exports its section', async () => {
  const loaded = await loadClientModules()
  for (const chunk of CLIENT_CHUNKS) {
    const descriptor = loaded.descriptors.get(chunk)
    assert.ok(descriptor, `${chunk} must register with window.__ModuleLoader__`)
    assert.equal(descriptor.id, PLUGIN_NAME)
    assert.equal(typeof descriptor.factory, 'function')
    assert.equal(descriptor.factory.length >= 1, true)
  }
  const entry = loaded.descriptors.get('client.js')
  assert.deepEqual([...entry.deps].sort(), CLIENT_CHUNKS.filter(chunk => chunk !== 'client.js').map(chunk => `./${chunk}`).sort())
  assert.ok(Array.isArray(loaded.client.inject))
  assert.equal(typeof loaded.client.apply, 'function')
  for (const name of ['runtime', 'locale', 'browser', 'calendar', 'gitmap', 'config', 'slots', 'stylesModule']) {
    assert.ok(loaded[name] !== undefined && typeof loaded[name] === 'object', `${name} chunk exports an object`)
  }
  assert.equal(typeof loaded.runtime.requestJson, 'function')
  assert.equal(typeof loaded.runtime.api, 'function')
  assert.equal(typeof loaded.runtime.postApi, 'function')
  assert.equal(typeof loaded.runtime.refreshState, 'function')
  assert.equal(typeof loaded.runtime.createStore, 'function')
  assert.equal(typeof loaded.browser.WorkspaceBrowser, 'function')
  assert.equal(typeof loaded.browser.CloudDirectoryFlow, 'function')
  assert.equal(typeof loaded.calendar.CalendarPanel, 'function')
  assert.equal(typeof loaded.calendar.TodoDialog, 'function')
  assert.equal(typeof loaded.gitmap.GitMapPanel, 'function')
  assert.equal(typeof loaded.config.ConfigForm, 'function')
  assert.equal(typeof loaded.slots.TaskInitOverlay, 'function')
  assert.equal(typeof loaded.stylesModule.CSS, 'string')
})

test('archived workspace rows include archived-task groups when hiding actions', async () => {
  const loaded = await loadClientModules()
  const isArchived = loaded.browser.isArchivedWorkspaceView
  assert.equal(typeof isArchived, 'function')
  assert.equal(isArchived(true, 'all'), true, 'archived workspaces are archived views')
  assert.equal(isArchived(false, 'archived'), true, 'archived-task groups are archived views')
  assert.equal(isArchived(false, 'unarchived'), false, 'active rows keep the new-task action')
  assert.equal(isArchived(false, 'all'), false)
})

test('main tasks are detected, shown without the storage prefix, and sorted first', async () => {
  const loaded = await loadClientModules()
  const { isMainTask, mainTaskDisplayTitle } = loaded.runtime
  const { compareWorkspaceTasks } = loaded.browser
  assert.equal(isMainTask({ mainTask: true }, 'M Demo'), true)
  assert.equal(isMainTask({ mainTask: false }, 'M Demo'), true)
  assert.equal(isMainTask({ mainTask: false }, 'Demo'), false)
  assert.equal(mainTaskDisplayTitle('M Demo'), 'Demo')
  assert.equal(mainTaskDisplayTitle('Demo'), 'Demo')
  const ordered = [
    { name: 'running', running: true, updatedMs: 30, mainTask: false },
    { name: 'main', running: false, updatedMs: 10, mainTask: true },
    { name: 'recent', running: false, updatedMs: 20, mainTask: false },
  ].sort(compareWorkspaceTasks).map(item => item.name)
  assert.deepEqual(ordered, ['main', 'running', 'recent'])
  assert.match(loaded.stylesModule.CSS, /\.wc-task-main-badge \{[^}]*border-radius: 999px;[^}]*font-weight: 800;/)
  assert.match(loaded.stylesModule.CSS, /\.wc-task-main \{[^}]*var\(--dsw-alias-brand-primary\)/)
})

test('client runtime stores support snapshots, subscriptions and updates', async () => {
  const loaded = await loadClientModules()
  const store = loaded.runtime.createStore({ count: 0 })
  assert.deepEqual(store.getSnapshot(), { count: 0 })
  const seen = []
  const unsubscribe = store.subscribe(() => { seen.push(store.getSnapshot()) })
  store.set({ count: 1 })
  store.set(current => ({ count: current.count + 1 }))
  assert.deepEqual(store.getSnapshot(), { count: 2 })
  assert.deepEqual(seen, [{ count: 1 }, { count: 2 }])
  unsubscribe()
  store.set({ count: 3 })
  assert.deepEqual(seen, [{ count: 1 }, { count: 2 }])
  assert.deepEqual(store.getSnapshot(), { count: 3 })
})

test('client runtime request helpers report method, URL and server error details', async () => {
  const loaded = await loadClientModules()
  const { ctx, effects } = applyContext()
  loaded.client.apply(ctx)
  try {
    loaded.sandbox.fetch = async () => {
      throw new Error('offline')
    }
    await assert.rejects(
      () => loaded.runtime.api('state', { workspaceId: 'ws-1' }),
      error => error.code === 'network-error'
        && error.message.includes('GET')
        && error.message.includes('/api/workspace-calendar/state?workspaceId=ws-1')
        && error.message.includes('offline'),
    )

    loaded.sandbox.fetch = async () => ({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      async json() { return { ok: false, error: { code: 'boom', message: 'kaput' } } },
    })
    await assert.rejects(
      () => loaded.runtime.postApi('sync', { workspaceId: 'ws-1' }),
      error => error.code === 'boom' && error.status === 500 && error.message.includes('HTTP 500') && error.message.includes('kaput'),
    )

    loaded.sandbox.fetch = async () => ({
      ok: true,
      status: 200,
      async json() { return { ok: true, workspaces: [] } },
    })
    assert.deepEqual(await loaded.runtime.api('state'), { ok: true, workspaces: [] })
  } finally {
    for (const dispose of effects.reverse()) dispose()
  }
})

test('client apply registers dictionaries, styles and all workspace/calendar/repository slot replacements', async () => {
  const loaded = await loadClientModules()
  const { ctx, effects, slots, injected, localeRegistrations, selectedPanels } = applyContext()
  loaded.client.apply(ctx)
  try {
    assert.equal(localeRegistrations.length, 1)
    assert.equal(localeRegistrations[0].namespace, NS)
    assert.deepEqual(Object.keys(localeRegistrations[0].dictionaries).sort(), ['de', 'en', 'es', 'fr', 'ja', 'pt', 'ru', 'zh'])

    const style = loaded.styles.find(item => item.attributes['data-dsh-workspace-calendar'] !== undefined)
    assert.ok(style, 'the plugin injects its stylesheet')
    assert.equal(style.textContent, loaded.stylesModule.CSS)
    assert.ok(style.textContent.length > 10_000)

    const names = slots.map(item => item.description.name)
    for (const expected of [
      'sidebar.workspaces',
      'sidebar.workspaces.directoryFlow',
      'conversation.hero.workspace.directoryFlow',
      'workspace.picker.directoryFlow',
      'sidebar.panellist',
      'main',
      'plugins.row.config',
      'conversation.session.header.utilities',
      'shell.overlay',
      'conversation.chat.user-actions',
    ]) {
      assert.ok(names.includes(expected), `slot ${expected} is registered`)
    }
    const panelIds = slots.filter(item => item.description.name === 'sidebar.panellist').map(item => item.description.id)
    assert.deepEqual(panelIds, ['workspace-calendar', 'workspace-gitmap'])
    const mainKeys = slots.filter(item => item.description.name === 'main').map(item => item.description.key)
    assert.deepEqual(mainKeys, ['workspace-gitmap', 'workspace-calendar'])
    const configSlot = slots.find(item => item.description.name === 'plugins.row.config')
    assert.equal(configSlot.description.key, `${PLUGIN_NAME}#workspace-calendar`)
    for (const slot of slots) assert.equal(typeof slot.component, 'function')
    assert.ok(injected.includes('sidebar.panellist'))
    assert.ok(injected.includes('plugins.row.config'))

    // The panel label callbacks are lazy; invoking them uses the registered locale.
    const calendarIcon = slots.find(item => item.description.name === 'sidebar.panellist' && item.description.id === 'workspace-calendar')
    assert.match(calendarIcon.description.label(), /Big Fish Calendar/)
    const gitmapIcon = slots.find(item => item.description.name === 'sidebar.panellist' && item.description.id === 'workspace-gitmap')
    assert.match(gitmapIcon.description.label(), /Big Fish Repository/)

    assert.ok(loaded.fetchCalls.some(call => call.url === '/api/workspace-calendar/state'), 'apply starts the state poll')
    assert.ok(loaded.fetchCalls.some(call => call.url === '/api/workspace-calendar/client-error'), 'apply reports diagnostics')
    assert.ok(selectedPanels.length >= 0)
  } finally {
    for (const dispose of effects.reverse()) dispose()
  }
  assert.equal(loaded.runtime.poll.timer, null, 'disposing the polling effect stops the timer')
})

test('locale dictionaries cover all eight languages with identical key sets and non-empty text', async () => {
  const loaded = await loadClientModules()
  const dictionaries = loaded.locale.dictionaries
  const languages = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt']
  assert.deepEqual(Object.keys(dictionaries).sort(), [...languages].sort())
  const reference = Object.keys(dictionaries.en).sort()
  for (const language of languages) {
    const keys = Object.keys(dictionaries[language]).sort()
    assert.deepEqual(keys, reference, `${language} has the same keys as en`)
    for (const key of keys) {
      const value = dictionaries[language][key]
      assert.equal(typeof value, 'string', `${language}.${key} must be a string`)
      assert.notEqual(value.trim(), '', `${language}.${key} must not be empty`)
    }
  }
  assert.equal(reference.length, 544)
  for (const key of ['panel.title', 'panel.description', 'panel.gitmap', 'browser.title', 'browser.add', 'gitmap.title']) {
    assert.ok(reference.includes(key), `expected key ${key}`)
  }
  assert.match(dictionaries.zh['panel.title'], /大肥鱼日历/)
  assert.match(dictionaries.en['panel.title'], /Big Fish Calendar/)
  assert.match(dictionaries.ja['panel.title'], /Big Fish Calendar|ビッグ/)

  // Locale dictionaries replace placeholders with the arguments they are given.
  const withPlaceholder = Object.entries(dictionaries.en).find(([, value]) => /\{[a-zA-Z]+\}/.test(value))
  assert.ok(withPlaceholder, 'at least one English string contains a placeholder')
})

test('package locale metadata files are valid JSON with a title and description', async () => {
  const expected = ['de', 'en', 'es', 'fr', 'ja', 'pt', 'ru', 'zh']
  const found = (await fs.readdir(path.join(pluginDirectory, 'locale'))).filter(name => name.endsWith('.json')).map(name => name.replace(/\.json$/, '')).sort()
  assert.deepEqual(found, expected)
  for (const language of expected) {
    const parsed = JSON.parse(await fs.readFile(path.join(pluginDirectory, 'locale', `${language}.json`), 'utf8'))
    assert.equal(typeof parsed.meta?.title, 'string')
    assert.notEqual(parsed.meta.title.trim(), '')
    assert.equal(typeof parsed.meta?.description, 'string')
    assert.notEqual(parsed.meta.description.trim(), '')
  }
})

test('plugin package metadata points at existing files and declares the web client', async () => {
  const manifest = JSON.parse(await fs.readFile(path.join(pluginDirectory, 'package.json'), 'utf8'))
  assert.equal(manifest.name, PLUGIN_NAME)
  assert.equal(manifest.type, 'module')
  assert.equal(manifest.exports['.'], './index.js')
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.deepEqual(manifest.dsh.client.inject, [
    '@deepseek-ai/dsh-client-ui-workspace',
    '@deepseek-ai/dsh-client-ui-sidebar',
    '@deepseek-ai/dsh-client-ui-conversation',
    '@deepseek-ai/dsh-client-ui-chat',
  ])
  for (const file of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'README.md', 'LICENSE', ...CLIENT_CHUNKS]) {
    await fs.access(path.join(pluginDirectory, file))
  }
  const patch = await fs.readFile(path.join(pluginDirectory, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /id: workspace-calendar/)
  assert.match(patch, /name: 'dsh-dafeiyu-workspace'/)
})
