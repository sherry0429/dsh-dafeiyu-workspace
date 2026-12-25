/**
 * Minimal in-memory GitHub REST stand-in used by the plugin tests.
 *
 * It supports just the endpoints the plugin calls: user lookup, repository
 * creation/listing/search, repository deletion, contents reads/writes and the
 * pull-request endpoints used by review refreshes. Responses use the real
 * Fetch Response class so response.text()/ok/status behave like production.
 */
import { createHash } from 'node:crypto'

function shaFor(value) {
  return createHash('sha1').update(value).digest('hex')
}

export function createMockGithub(options = {}) {
  const login = options.login ?? 'tester'
  const orgs = new Set(options.orgs ?? [])
  const repos = new Map()
  const files = new Map()
  const pulls = new Map()
  const calls = []
  let seq = 0

  const respond = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

  function repoView(fullName) {
    const repo = repos.get(fullName)
    if (repo === undefined) return undefined
    const [owner, name] = fullName.split('/')
    return {
      name,
      full_name: fullName,
      owner: { login: owner },
      description: repo.description ?? '',
      private: repo.private !== false,
      html_url: `https://github.com/${fullName}`,
      clone_url: `https://github.com/${fullName}.git`,
      default_branch: repo.defaultBranch ?? 'main',
      updated_at: repo.updatedAt ?? new Date().toISOString(),
      pushed_at: repo.pushedAt ?? new Date().toISOString(),
      size: repo.size ?? 1,
    }
  }

  function ensureRepo(fullName, extra = {}) {
    if (!repos.has(fullName)) {
      repos.set(fullName, {
        description: extra.description ?? '',
        private: extra.private !== false,
        defaultBranch: extra.defaultBranch ?? 'main',
        size: extra.size ?? 1,
        updatedAt: extra.updatedAt,
        pushedAt: extra.pushedAt,
      })
      files.set(fullName, new Map())
    }
    return repos.get(fullName)
  }

  function setFile(fullName, path, text, extra = {}) {
    ensureRepo(fullName)
    const content = typeof text === 'string' ? text : String(text)
    const sha = shaFor(`${fullName}:${path}:${content}:${seq += 1}`)
    files.get(fullName).set(path, { text: content, sha, ...extra })
    return sha
  }

  function fileView(fullName, path) {
    const entry = files.get(fullName)?.get(path)
    if (entry === undefined) return undefined
    return {
      name: path.split('/').at(-1),
      path,
      type: 'file',
      sha: entry.sha,
      size: Buffer.byteLength(entry.text, 'utf8'),
      content: Buffer.from(entry.text, 'utf8').toString('base64'),
      encoding: 'base64',
    }
  }

  function repoFiles(fullName) {
    return [...(files.get(fullName) ?? new Map()).entries()].map(([path, entry]) => ({
      name: path.split('/').at(-1),
      path,
      type: 'file',
      sha: entry.sha,
      size: Buffer.byteLength(entry.text, 'utf8'),
    }))
  }

  async function fetchImpl(input, init = {}) {
    const url = new URL(String(input))
    const method = String(init.method ?? 'GET').toUpperCase()
    const pathname = url.pathname.replace(/\/+$/, '') || '/'
    calls.push({ method, path: pathname + url.search, body: init.body })
    const segments = pathname.split('/').filter(Boolean)

    if (pathname === '/user' && method === 'GET') return respond(200, { login, type: 'User' })

    if (segments[0] === 'users' && segments.length === 2 && method === 'GET') {
      const owner = decodeURIComponent(segments[1])
      if (owner === login) return respond(200, { login, type: 'User' })
      if (orgs.has(owner)) return respond(200, { login: owner, type: 'Organization' })
      return respond(404, { message: 'Not Found' })
    }

    if (pathname === '/user/repos' && method === 'GET') {
      return respond(200, [...repos.keys()].filter(name => name.startsWith(`${login}/`)).map(repoView))
    }
    if (pathname === '/user/repos' && method === 'POST') {
      const body = JSON.parse(init.body ?? '{}')
      const fullName = `${login}/${body.name}`
      if (repos.has(fullName)) return respond(422, { message: 'name already exists' })
      ensureRepo(fullName, { description: body.description, private: body.private !== false })
      if (body.auto_init === true) setFile(fullName, 'README.md', `# ${body.name}\n`)
      return respond(201, repoView(fullName))
    }

    if (segments[0] === 'orgs' && segments[2] === 'repos') {
      const owner = decodeURIComponent(segments[1])
      if (method === 'POST') {
        const body = JSON.parse(init.body ?? '{}')
        const fullName = `${owner}/${body.name}`
        if (repos.has(fullName)) return respond(422, { message: 'name already exists' })
        ensureRepo(fullName, { description: body.description, private: body.private !== false })
        if (body.auto_init === true) setFile(fullName, 'README.md', `# ${body.name}\n`)
        return respond(201, repoView(fullName))
      }
      return respond(200, [...repos.keys()].filter(name => name.startsWith(`${owner}/`)).map(repoView))
    }
    if (segments[0] === 'users' && segments[2] === 'repos' && method === 'GET') {
      const owner = decodeURIComponent(segments[1])
      return respond(200, [...repos.keys()].filter(name => name.startsWith(`${owner}/`)).map(repoView))
    }

    if (pathname === '/search/repositories' && method === 'GET') {
      const query = String(url.searchParams.get('q') ?? '').toLowerCase()
      const repoOnly = /^repo:(\S+)$/.exec(query)
      const matches = [...repos.keys()].filter(fullName => repoOnly !== null
        ? fullName.toLowerCase() === repoOnly[1].toLowerCase()
        : fullName.toLowerCase().includes(query.split(' ')[0]))
      return respond(200, { total_count: matches.length, items: matches.map(repoView) })
    }

    if (segments[0] === 'repos' && segments.length >= 3) {
      const owner = decodeURIComponent(segments[1])
      const repoName = decodeURIComponent(segments[2])
      const fullName = `${owner}/${repoName}`
      const rest = segments.slice(3)

      if (rest.length === 0) {
        if (method === 'GET') {
          const view = repoView(fullName)
          return view === undefined ? respond(404, { message: 'Not Found' }) : respond(200, view)
        }
        if (method === 'DELETE') {
          if (!repos.has(fullName)) return respond(404, { message: 'Not Found' })
          repos.delete(fullName)
          files.delete(fullName)
          return respond(204, undefined)
        }
      }

      if (rest[0] === 'contents') {
        const filePath = rest.slice(1).map(decodeURIComponent).join('/')
        if (method === 'PUT') {
          const body = JSON.parse(init.body ?? '{}')
          const text = Buffer.from(String(body.content ?? ''), 'base64').toString('utf8')
          const existing = files.get(fullName)?.get(filePath)
          if (body.sha !== undefined && existing !== undefined && body.sha !== existing.sha) {
            return respond(409, { message: 'sha does not match' })
          }
          if (body.sha === undefined && existing !== undefined && filePath !== 'README.md' && !filePath.startsWith('.dsh-calendar.json')) {
            return respond(422, { message: 'sha is required for an existing file' })
          }
          const sha = setFile(fullName, filePath, text)
          return respond(200, { content: { sha, path: filePath }, commit: { sha: `commit-${seq}` } })
        }
        if (filePath === 'todos') {
          const entries = repoFiles(fullName).filter(entry => entry.path.startsWith('todos/'))
          return entries.length === 0 ? respond(404, { message: 'Not Found' }) : respond(200, entries)
        }
        const file = fileView(fullName, filePath)
        return file === undefined ? respond(404, { message: 'Not Found' }) : respond(200, file)
      }

      if (rest[0] === 'pulls') {
        const key = `${fullName}`
        if (rest.length === 1 && method === 'GET') {
          return respond(200, pulls.get(key) ?? [])
        }
        if (rest.length === 1 && method === 'POST') {
          const body = JSON.parse(init.body ?? '{}')
          const number = (pulls.get(key)?.length ?? 0) + 1
          const pr = {
            number,
            state: 'open',
            html_url: `https://github.com/${fullName}/pull/${number}`,
            head: { sha: 'head-sha', ref: body.head },
            base: { ref: body.base },
          }
          pulls.set(key, [...(pulls.get(key) ?? []), pr])
          return respond(201, pr)
        }
        if (rest.length === 2 && method === 'GET') {
          const found = (pulls.get(key) ?? []).find(pr => String(pr.number) === rest[1])
          return found === undefined ? respond(404, { message: 'Not Found' }) : respond(200, found)
        }
      }
    }

    return respond(404, { message: `Unhandled mock GitHub route: ${method} ${pathname}${url.search}` })
  }

  function install(t) {
    const previous = globalThis.fetch
    globalThis.fetch = fetchImpl
    t.after(() => { globalThis.fetch = previous })
  }

  return {
    login,
    repos,
    files,
    calls,
    ensureRepo,
    setFile,
    fileView,
    repoFiles,
    fetch: fetchImpl,
    install,
    fileText(fullName, path) {
      return files.get(fullName)?.get(path)?.text
    },
    repoFileCount(fullName) {
      return files.get(fullName)?.size ?? 0
    },
  }
}
