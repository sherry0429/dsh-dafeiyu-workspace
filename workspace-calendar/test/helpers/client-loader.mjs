/**
 * Loads the browser half of the plugin (client*.js) inside Node by emulating
 * the small `window.__ModuleLoader__` API the chunks use and by providing a
 * hook-less React stand-in. Every chunk's factory really runs, so syntax,
 * dependency wiring, locale dictionaries, styles and slot registrations are
 * exercised without a browser.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const pluginDirectory = path.resolve(here, '..', '..')

export const CLIENT_CHUNKS = [
  'client.runtime.js',
  'client.locale.js',
  'client.browser.js',
  'client.calendar.js',
  'client.gitmap.js',
  'client.config.js',
  'client.slots.js',
  'client.styles.js',
  'client.js',
]

function reactStub() {
  const React = {
    Fragment: Symbol.for('react.fragment'),
    createElement(tag, props, ...children) { return { tag, props, children } },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
    useRef(initial) { return { current: initial } },
    useMemo(factory) { return factory() },
    useCallback(callback) { return callback },
    useEffect() {},
    useLayoutEffect() {},
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
    createContext(value) { return { Provider: Symbol('provider'), _value: value } },
  }
  const ReactDOM = {
    createPortal(children, container) { return { tag: 'portal', children, container } },
  }
  return { React, ReactDOM }
}

/**
 * @param {{ fetchImpl?: (url: string, init?: object) => Promise<any> }} options
 */
export async function loadClientModules(options = {}) {
  const descriptors = new Map()
  const fetchCalls = []
  const defaultFetch = async (url, init) => {
    fetchCalls.push({ url: String(url), init })
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      async json() {
        return {
          ok: true,
          now: new Date().toISOString(),
          config: {},
          workspaces: [],
          todos: [],
          todoSync: { repo: null, lastSyncAt: null, error: null, conflicts: [] },
        }
      },
      async text() { return '' },
    }
  }
  const fetchImpl = options.fetchImpl ?? defaultFetch

  const styles = []
  const window = {
    __ModuleLoader__: {
      load(descriptor) {
        descriptors.set(descriptor.chunk ?? 'client.js', descriptor)
      },
    },
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {},
    open() {},
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} } },
  }
  const document = {
    createElement(tag) {
      if (tag === 'style') {
        const style = {
          tagName: 'STYLE',
          attributes: {},
          textContent: '',
          remove() { style.removed = true },
          setAttribute(name, value) { style.attributes[name] = value },
        }
        styles.push(style)
        return style
      }
      return { tagName: tag.toUpperCase(), style: {}, setAttribute() {}, appendChild() {}, remove() {} }
    },
    head: { appendChild() {}, removeChild() {} },
    body: { appendChild() {}, removeChild() {} },
    addEventListener() {},
    removeEventListener() {},
  }

  const { React, ReactDOM } = reactStub()
  const moduleCache = new Map()
  let requireImpl
  function resolveChunk(name) {
    const base = name.replace(/^\.\//, '')
    return base
  }
  function requireModule(name) {
    if (name === 'react') return React
    if (name === 'react-dom') return ReactDOM
    if (name.startsWith('./')) {
      const chunk = resolveChunk(name)
      if (moduleCache.has(chunk)) return moduleCache.get(chunk)
      const descriptor = descriptors.get(chunk)
      if (descriptor === undefined) throw new Error(`module chunk not loaded: ${chunk}`)
      if (typeof descriptor.factory !== 'function') throw new Error(`chunk has no factory: ${chunk}`)
      const exports = descriptor.factory(requireModule)
      moduleCache.set(chunk, exports)
      return exports
    }
    throw new Error(`unexpected module request: ${name}`)
  }
  requireImpl = requireModule

  const sandbox = {
    window,
    document,
    fetch: fetchImpl,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    URL,
    URLSearchParams,
    crypto: globalThis.crypto,
    AbortController,
    AbortSignal,
    TextEncoder,
    TextDecoder,
    structuredClone,
  }
  vm.createContext(sandbox)

  for (const chunk of CLIENT_CHUNKS) {
    const source = await fs.readFile(path.join(pluginDirectory, chunk), 'utf8')
    vm.runInContext(source, sandbox, { filename: chunk })
  }

  return {
    descriptors,
    moduleCache,
    require: requireImpl,
    window,
    document,
    styles,
    fetchCalls,
    sandbox,
    client: requireImpl('./client.js'),
    runtime: requireImpl('./client.runtime.js'),
    locale: requireImpl('./client.locale.js'),
    browser: requireImpl('./client.browser.js'),
    calendar: requireImpl('./client.calendar.js'),
    gitmap: requireImpl('./client.gitmap.js'),
    config: requireImpl('./client.config.js'),
    slots: requireImpl('./client.slots.js'),
    stylesModule: requireImpl('./client.styles.js'),
  }
}
