/**
 * GIT map panel: workspace Git facts, cloud repositories and recovery.
 *
 * Chunk of the workspace calendar Client half. Registered as a package-local
 * module by the module system and loaded from client.js.
 */
(function () {
  const PLUGIN_NAME = 'dsh-dafeiyu-workspace'

  window.__ModuleLoader__.load({
    id: PLUGIN_NAME,
    chunk: 'client.gitmap.js',
    deps: ['./client.runtime.js', './client.browser.js'],
    factory(require) {
      const runtime = require('./client.runtime.js')
      const {
        React, h, stateStore, gitmapSnapshotCache, vscodeMissingStore, notify, showError, api,
        reportClientDiagnostic, useStore, formatDateTime, VscodeIcon, PlusIcon, MoreIcon, RefreshIcon, SyncIcon,
        ExternalIcon, CloudIcon, LinkIcon, RecoverIcon, IconButton, TextButton, Spinner, Hint, FixedHint, Modal,
        Toast, VscodeMissing, cloudStatusOf, cloudStatusLabel,
      } = runtime
      const {
        CloudDirectoryFlow,
        LinkRepoModal,
      } = require('./client.browser.js')

      /* ------------------------------------------------------------------ */
      /* GIT map panel                                                      */
      /* ------------------------------------------------------------------ */

      function GitMapPanel(props) {
        try {
          return GitMapPanelInner(props)
        } catch (error) {
          reportClientDiagnostic(`gitmap-render-error: ${String(error?.stack ?? error)}`)
          return h('div', { className: 'wc-gitmap' },
            h('div', { className: 'wc-banner wc-banner-error' }, String(error?.message ?? error)),
          )
        }
      }

      function GitMapPanelInner(props) {
        const { t, useWorkspaces, useSessions, openVscode, startSession, pickDirectory, createWorkspace, syncStart, cancelBackgroundTask, retryPrepare } = props
        const [state, setState] = React.useState(() => gitmapSnapshotCache.data === null
          ? { status: 'loading', data: null, error: null }
          : { status: 'ready', data: gitmapSnapshotCache.data, error: null })
        const [filter, setFilter] = React.useState('managed')
        const [query, setQuery] = React.useState('')
        const [repoQuery, setRepoQuery] = React.useState('')
        const [repoResults, setRepoResults] = React.useState({ status: 'idle', items: [], error: null })
        const [activeCard, setActiveCard] = React.useState(null)
        const repoFilter = activeCard === 'orphanRepos' ? 'orphan' : null
        const [repoMenu, setRepoMenu] = React.useState(null)
        const [workspaceMenu, setWorkspaceMenu] = React.useState(null)
        const [busy, setBusy] = React.useState(null)
        const [linkTarget, setLinkTarget] = React.useState(null)
        const [linkRepos, setLinkRepos] = React.useState({ loading: false, items: [], error: null })
        const [repoLink, setRepoLink] = React.useState(null)
        const [repoLinkWorkspace, setRepoLinkWorkspace] = React.useState(null)
        const [flow, setFlow] = React.useState({ open: false, presetRepo: null })
        const [confirm, setConfirm] = React.useState(null)
        const [expandedWorkspace, setExpandedWorkspace] = React.useState(null)
        const [syncPending, setSyncPending] = React.useState({})
        const pluginState = useStore(stateStore)
        const backgroundById = React.useMemo(() => {
          const map = new Map()
          for (const item of pluginState.data?.workspaces ?? []) map.set(item.workspaceId, item.background ?? [])
          return map
        }, [pluginState.data])

        const load = React.useCallback(async (refresh = false) => {
          setState(current => ({ status: current.data === null ? 'loading' : 'ready', data: current.data, error: null }))
          try {
            const data = await api('gitmap', refresh ? { refresh: 1 } : {})
            gitmapSnapshotCache.data = data
            setState({ status: 'ready', data, error: null })
          } catch (error) {
            setState(current => ({ status: current.data === null ? 'error' : 'ready', data: current.data, error: error instanceof Error ? error.message : String(error) }))
          }
        }, [])

        React.useEffect(() => {
          void load()
          const timer = setInterval(() => { void load() }, 60_000)
          return () => clearInterval(timer)
        }, [load])

        React.useEffect(() => {
          const value = repoQuery.trim()
          if (value === '') {
            setRepoResults({ status: 'idle', items: [], error: null })
            return undefined
          }
          let cancelled = false
          const timer = setTimeout(() => {
            setRepoResults(current => ({ status: 'loading', items: current.items, error: null }))
            void api('search', { q: value }).then(result => {
              if (cancelled) return
              setRepoResults({ status: 'ready', items: result?.repos ?? [], error: result?.error ?? null })
            }).catch(error => {
              if (cancelled) return
              setRepoResults({ status: 'ready', items: [], error: error instanceof Error ? error.message : String(error) })
            })
          }, 450)
          return () => { cancelled = true; clearTimeout(timer) }
        }, [repoQuery])

        React.useEffect(() => {
          if (repoFilter === null) return undefined
          let cancelled = false
          setRepoResults({ status: 'loading', items: [], error: null })
          void api('repos').then(result => {
            if (cancelled) return
            const byFullName = new Map()
            for (const workspace of state.data?.workspaces ?? []) {
              if (typeof workspace.repoFullName === 'string' && workspace.repoFullName !== '') byFullName.set(workspace.repoFullName, workspace)
            }
            const filtered = (result?.repos ?? []).map(repo => {
              const linked = byFullName.get(repo.fullName)
              return { ...repo, workspaceId: linked?.workspaceId ?? null, workspaceTitle: linked?.title ?? null, orphan: linked === undefined }
            }).filter(repo => repoFilter === 'plugin'
              ? repo.createdByPlugin === true
              : repo.orphan && (repo.createdByPlugin || repo.markerOrigin !== null))
            setRepoResults({ status: 'ready', items: filtered, error: result?.error ?? null })
          }).catch(error => {
            if (cancelled) return
            setRepoResults({ status: 'ready', items: [], error: error instanceof Error ? error.message : String(error) })
          })
          return () => { cancelled = true }
        }, [repoFilter])

        const prepareIntent = input => api('prepare', {
          path: input.path,
          mode: input.mode,
          create: input.create ? '1' : undefined,
          localOnly: input.localOnly ? '1' : undefined,
          repoUrl: input.repoUrl,
          repoFullName: input.repoFullName,
          repoName: input.repoName,
          origin: input.origin,
        })

        const promote = async (workspaceId, intent) => {
          setBusy(`promote:${workspaceId}`)
          try {
            await api('promote', {
              workspaceId,
              create: intent.create ? '1' : undefined,
              localOnly: intent.localOnly ? '1' : undefined,
              repoUrl: intent.repoUrl,
              repoFullName: intent.repoFullName,
              repoName: intent.repoName,
              origin: intent.origin,
            })
            notify(t('toast.promoted'))
            await load(true)
          } catch (error) {
            showError(error, `${t('toast.promoteFailed')}: `)
          } finally {
            setBusy(null)
          }
        }

        const demote = async workspaceId => {
          setBusy(`demote:${workspaceId}`)
          try {
            const result = await api('demote', { workspaceId })
            if (result?.deleteError) notify(t('toast.repoDeleteFailed', { message: result.deleteError }), 'error')
            else notify(t('toast.demoted'))
            setConfirm(null)
            await load(true)
          } catch (error) {
            showError(error, `${t('toast.demoteFailed')}: `)
          } finally {
            setBusy(null)
          }
        }

        const link = async (workspaceId, repo) => {
          setBusy(`link:${workspaceId}`)
          try {
            await api('link', {
              workspaceId,
              repoUrl: repo.cloneUrl ?? repo.url,
              repoFullName: repo.fullName ?? '',
              repoName: repo.name ?? '',
              origin: repo.createdByPlugin === true ? 'created' : 'adopted',
            })
            notify(t('toast.linked'))
            setLinkTarget(null)
            setRepoLink(null)
            setRepoLinkWorkspace(null)
            await load(true)
          } catch (error) {
            showError(error, `${t('toast.linkFailed')}: `)
          } finally {
            setBusy(null)
          }
        }

        const sync = async workspaceId => {
          setSyncPending(current => ({ ...current, [workspaceId]: true }))
          window.setTimeout(() => {
            setSyncPending(current => {
              const next = { ...current }
              delete next[workspaceId]
              return next
            })
          }, 6_000)
          try {
            const result = await syncStart(workspaceId)
            notify(result?.alreadyRunning ? t('toast.syncAlreadyRunning') : t('toast.syncStarted'))
            await load(true)
          } catch (error) {
            setSyncPending(current => {
              const next = { ...current }
              delete next[workspaceId]
              return next
            })
            showError(error, `${t('toast.syncFailed')}: `)
          }
        }

        const openLink = workspace => {
          setLinkTarget(workspace)
          setLinkRepos({ loading: true, items: [], error: null })
          void api('repos').then(result => {
            setLinkRepos({ loading: false, items: result?.repos ?? [], error: result?.error ?? null })
          }).catch(error => {
            setLinkRepos({ loading: false, items: [], error: error instanceof Error ? error.message : String(error) })
          })
        }

        const data = state.data
        const workspaces = data?.workspaces ?? []
        const summary = data?.summary ?? {}
        const normalizedQuery = query.trim().toLowerCase()
        const workspaceMatches = item => {
          if (normalizedQuery === '') return true
          return `${item.title} ${item.path} ${item.repoFullName ?? ''}`.toLowerCase().includes(normalizedQuery)
        }
        const filteredWorkspaces = workspaces.filter(item => {
          if (!workspaceMatches(item)) return false
          const status = cloudStatusOf(item)
          if (filter === 'all') return true
          if (filter === 'managed') return item.managed === true
          if (filter === 'plugin') return item.createdByPlugin === true || item.markerOrigin === 'created'
          return status === filter
        })
        const linkCandidates = workspaces.filter(item => item.hasGit !== true || item.remoteUrl === null || item.remoteUrl === undefined)

        const selectCard = value => {
          if (activeCard === value) {
            setActiveCard(null)
            setRepoMenu(null)
            setWorkspaceMenu(null)
            if (value === 'orphanRepos') {
              setRepoQuery('')
              setRepoResults({ status: 'idle', items: [], error: null })
            } else {
              setFilter('managed')
            }
            return
          }
          setActiveCard(value)
          setRepoMenu(null)
          setWorkspaceMenu(null)
          setRepoQuery('')
          if (value === 'github' || value === 'gitlab' || value === 'local' || value === 'none') {
            setFilter(value)
            setRepoResults({ status: 'idle', items: [], error: null })
          } else if (value === 'pluginRepos') {
            setFilter('plugin')
            setRepoResults({ status: 'idle', items: [], error: null })
          } else if (value === 'orphanRepos') {
            setFilter('managed')
            setRepoResults({ status: 'loading', items: [], error: null })
          }
        }

        const summaryCard = (key, value, tone, tip, onClick, active) => h(FixedHint, {
          key,
          tip,
          className: `wc-gitmap-card wc-gitmap-card-${tone}`,
          label: t(`gitmap.summary.${key}`),
          onClick,
          active,
        },
          h('div', { className: 'wc-gitmap-card-value' }, String(value ?? 0)),
          h('div', { className: 'wc-gitmap-card-label' }, t(`gitmap.summary.${key}`)),
        )

        const backgroundLabel = task => task.kind === 'sync'
          ? t('gitmap.background.sync')
          : task.kind === 'prepare'
            ? t('gitmap.background.prepare')
            : task.kind === 'task-delete'
              ? t('gitmap.background.taskDelete')
              : task.kind === 'remote-cleanup'
                ? t('gitmap.background.remoteCleanup')
                : t('gitmap.background.sessionCleanup')

        const backgroundStatus = task => t(`gitmap.background.${task.status}`)

        const cancelBackground = task => {
          void cancelBackgroundTask(task.id).then(() => {
            notify(t('toast.backgroundCancelled'))
            setSyncPending(current => {
              const next = { ...current }
              delete next[task.workspaceId]
              return next
            })
            void load(true)
          }).catch(error => showError(error, `${t('toast.backgroundCancelFailed')}: `))
        }

        const retryBackground = task => {
          const sessionId = task.detail?.sessionId
          if (sessionId === undefined) return
          void retryPrepare(sessionId).then(() => {
            notify(t('toast.prepareRetryStarted'))
            void load(true)
          }).catch(error => showError(error, `${t('toast.prepareRetryFailed')}: `))
        }

        const backgroundTaskRow = task => {
          const total = task.progress?.total ?? 0
          const done = task.progress?.done ?? 0
          const percent = total > 0 ? Math.round((done / total) * 100) : 0
          const cancelable = task.cancelable === true && (task.status === 'queued' || task.status === 'running')
          return h('div', { key: task.id, className: 'wc-gitmap-sub-row' },
            h('div', { className: 'wc-gitmap-sub-main' },
              h('div', { className: 'wc-gitmap-sub-title' },
                backgroundLabel(task),
                h('span', { className: `wc-badge ${task.status === 'failed' ? 'wc-badge-error' : task.status === 'done' ? 'wc-badge-cloud' : task.status === 'running' ? 'wc-badge-prep' : 'wc-badge-archived'}` }, backgroundStatus(task)),
              ),
              task.detail?.branch ? h('div', { className: 'wc-gitmap-sub-detail' }, t('gitmap.background.branch', { branch: task.detail.branch })) : null,
              task.detail?.sessionId ? h('div', { className: 'wc-gitmap-sub-detail' }, t('gitmap.background.session', { id: task.detail.sessionId })) : null,
              task.kind === 'sync' ? h('div', { className: 'wc-progress' },
                h('div', { className: 'wc-progress-fill', style: { width: `${percent}%` } }),
              ) : null,
              task.kind === 'sync' ? h('div', { className: 'wc-modal-note' }, t('gitmap.background.progress', { done, total })) : null,
              task.nextRetryAt ? h('div', { className: 'wc-modal-note' }, t('gitmap.background.nextRetry', { time: formatDateTime(task.nextRetryAt) })) : null,
              task.error ? h('div', { className: 'wc-error' }, task.error) : null,
            ),
            task.kind === 'prepare' && (task.status === 'failed' || task.status === 'cancelled')
              ? h(TextButton, {
                tone: 'default',
                onClick: event => { event.stopPropagation(); retryBackground(task) },
              }, t('gitmap.background.retry'))
              : null,
            cancelable ? h(TextButton, {
              tone: 'default',
              onClick: event => { event.stopPropagation(); cancelBackground(task) },
            }, t('gitmap.background.cancel')) : null,
          )
        }

        const backgroundPanel = item => {
          const tasks = backgroundById.get(item.workspaceId) ?? []
          return h('div', { className: 'wc-gitmap-background', onClick: event => event.stopPropagation() },
            h('div', { className: 'wc-gitmap-sub-head' },
              t('gitmap.background.title'),
              h('span', { className: 'wc-gitmap-sub-count' }, String(tasks.length)),
            ),
            tasks.length === 0
              ? h('div', { className: 'wc-gitmap-sub-empty' }, t('gitmap.background.empty'))
              : tasks.map(backgroundTaskRow),
          )
        }

        const workspaceRow = item => {
          const status = cloudStatusOf(item)
          const managed = item.managed === true
          const workspaceBusy = typeof busy === 'string' && busy.endsWith(`:${item.workspaceId}`)
          const background = backgroundById.get(item.workspaceId) ?? []
          const backgroundActive = background.some(task => task.status === 'queued' || task.status === 'running')
          const syncing = backgroundActive || syncPending[item.workspaceId] === true
          const expanded = expandedWorkspace === item.workspaceId
          const repoUrl = item.webUrl ?? (item.repoFullName && item.remoteHost === 'github'
            ? `https://github.com/${item.repoFullName}`
            : item.remoteUrl)
          return h(React.Fragment, { key: item.workspaceId },
            h('div', {
              className: `wc-gitmap-row ${syncing ? 'wc-gitmap-row-busy' : ''} ${expanded ? 'wc-gitmap-row-expanded' : ''}`,
              role: 'button',
              tabIndex: 0,
              'aria-expanded': expanded,
              onClick: () => setExpandedWorkspace(current => current === item.workspaceId ? null : item.workspaceId),
              onKeyDown: event => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                setExpandedWorkspace(current => current === item.workspaceId ? null : item.workspaceId)
              },
            },
            h('div', { className: 'wc-gitmap-row-main' },
              h('div', { className: 'wc-gitmap-row-title' },
                item.title,
                managed ? h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.workspace.managed')) : h('span', { className: 'wc-badge wc-badge-regular' }, t('gitmap.workspace.regular')),
                h('span', { className: `wc-cloud-status wc-cloud-status-${status}` }, cloudStatusLabel(t, status)),
              ),
              h('div', { className: 'wc-gitmap-row-sub' }, item.path),
              h('div', { className: 'wc-gitmap-row-meta' },
                item.repoFullName ? h('span', { className: 'wc-gitmap-repo' }, item.repoFullName) : null,
                item.remoteHost === 'gitlab' ? h('span', { className: 'wc-badge wc-badge-gitlab' }, 'GitLab') : null,
                h('span', null, t('gitmap.workspace.tasks', { n: item.taskCount ?? 0 })),
                item.gitError ? h('span', { className: 'wc-error' }, item.gitError) : null,
              ),
            ),
            h('div', { className: 'wc-gitmap-row-actions' },
              h('span', { className: 'wc-gitmap-expand', 'aria-hidden': true }, expanded ? '▾' : '▸'),
              h(IconButton, {
                label: t('gitmap.workspace.menu'),
                disabled: workspaceBusy,
                onClick: event => {
                  event.stopPropagation()
                  setRepoMenu(null)
                  setWorkspaceMenu(workspaceMenu === item.workspaceId ? null : item.workspaceId)
                },
              }, workspaceBusy ? h(Spinner, { size: 14 }) : h(MoreIcon, { size: 15 })),
              workspaceMenu === item.workspaceId ? h(React.Fragment, null,
                h('div', { className: 'wc-menu-backdrop', onClick: event => { event.stopPropagation(); setWorkspaceMenu(null) } }),
                h('div', { className: 'wc-menu', role: 'menu', onClick: event => event.stopPropagation() },
                  managed
                    ? h('button', {
                      type: 'button',
                      className: 'wc-menu-item',
                      disabled: workspaceBusy,
                      onClick: () => { setWorkspaceMenu(null); void sync(item.workspaceId) },
                    }, h(SyncIcon, { size: 14 }), t('gitmap.workspace.sync'))
                    : h('button', {
                      type: 'button',
                      className: 'wc-menu-item',
                      disabled: workspaceBusy,
                      onClick: () => {
                        setWorkspaceMenu(null)
                        if (item.remoteUrl) void promote(item.workspaceId, { create: false, origin: 'adopted', repoUrl: item.remoteUrl })
                        else if (data?.config?.githubConfigured) void promote(item.workspaceId, { create: true, origin: 'created' })
                        else void promote(item.workspaceId, { create: false, localOnly: true, origin: 'adopted' })
                      },
                    }, h(CloudIcon, { size: 14 }), t('gitmap.workspace.promote')),
                  managed
                    ? h('button', {
                      type: 'button',
                      className: 'wc-menu-item',
                      disabled: workspaceBusy,
                      onClick: () => { setWorkspaceMenu(null); setConfirm({ workspaceId: item.workspaceId, title: item.title }) },
                    }, h(CloudIcon, { size: 14 }), t('gitmap.workspace.demote'))
                    : null,
                  item.hasGit !== true || !item.remoteUrl
                    ? h('button', {
                      type: 'button',
                      className: 'wc-menu-item',
                      title: t('gitmap.repo.linkTip'),
                      disabled: workspaceBusy,
                      onClick: () => { setWorkspaceMenu(null); openLink(item) },
                    }, h(LinkIcon, { size: 14 }), t('gitmap.workspace.link'))
                    : null,
                  repoUrl ? h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    disabled: workspaceBusy,
                    onClick: () => { setWorkspaceMenu(null); window.open(repoUrl, '_blank', 'noopener,noreferrer') },
                  }, h(ExternalIcon, { size: 14 }), t('gitmap.workspace.openRepo')) : null,
                  h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    disabled: workspaceBusy,
                    onClick: () => {
                      setWorkspaceMenu(null)
                      void openVscode({ workspaceId: item.workspaceId }).then(() => notify(t('toast.vscodeOpened'))).catch(error => {
                        if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message })
                        else showError(error, `${t('toast.vscodeFailed')}: `)
                      })
                    },
                  }, h(VscodeIcon, { size: 14 }), t('gitmap.openVscode')),
                ),
              ) : null,
            ),
          ),
            expanded ? backgroundPanel(item) : null,
          )
        }

        const repoRow = repo => h('div', { key: repo.fullName, className: 'wc-gitmap-row' },
          h('div', { className: 'wc-gitmap-row-main' },
            h('div', { className: 'wc-gitmap-row-title' },
              repo.fullName,
              repo.private ? h('span', { className: 'wc-badge wc-badge-archived' }, t('gitmap.repo.private')) : null,
              repo.createdByPlugin
                ? h(Hint, { text: t('gitmap.repo.pluginTip') }, h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.repo.plugin')))
                : null,
              repo.markerOrigin === 'adopted' ? h('span', { className: 'wc-badge wc-badge-regular' }, t('gitmap.repo.adopted')) : null,
            ),
            h('div', { className: 'wc-gitmap-row-sub' },
              repo.workspaceTitle
                ? t('gitmap.repo.linked', { name: repo.workspaceTitle })
                : h(Hint, { text: t('gitmap.repo.orphanTip') }, h('span', { className: 'wc-gitmap-orphan' }, t('gitmap.repo.orphan'))),
              repo.previousWorkspaceTitle && !repo.workspaceTitle ? ` · ${t('gitmap.repo.previous', { name: repo.previousWorkspaceTitle })}` : '',
            ),
            h('div', { className: 'wc-gitmap-row-meta' },
              repo.updatedAt ? h('span', null, t('gitmap.repo.updated', { time: formatDateTime(repo.updatedAt) })) : null,
            ),
          ),
          h('div', { className: 'wc-gitmap-row-actions' },
            h(IconButton, {
              label: t('gitmap.repo.menu'),
              onClick: event => {
                event.stopPropagation()
                setWorkspaceMenu(null)
                setRepoMenu(repoMenu?.fullName === repo.fullName ? null : repo)
              },
            }, h(MoreIcon, { size: 15 })),
            repoMenu?.fullName === repo.fullName ? h(React.Fragment, null,
              h('div', { className: 'wc-menu-backdrop', onClick: () => setRepoMenu(null) }),
              h('div', { className: 'wc-menu', role: 'menu', onClick: event => event.stopPropagation() },
                h('button', {
                  type: 'button',
                  className: 'wc-menu-item',
                  onClick: () => { setRepoMenu(null); window.open(repo.htmlUrl, '_blank', 'noopener,noreferrer') },
                }, h(ExternalIcon, { size: 14 }), t('gitmap.repo.open')),
                repo.orphan
                  ? h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    title: t('gitmap.repo.linkTip'),
                    onClick: () => { setRepoMenu(null); setRepoLink(repo) },
                  }, h(LinkIcon, { size: 14 }), t('gitmap.repo.link'))
                  : null,
                repo.orphan
                  ? h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    title: t('gitmap.repo.recoverTip'),
                    onClick: () => { setRepoMenu(null); setFlow({ open: true, presetRepo: repo }) },
                  }, h(RecoverIcon, { size: 14 }), t('gitmap.repo.recover'))
                  : null,
              ),
            ) : null,
          ),
        )

        const initialLoading = state.status === 'loading' && state.data === null
        return h('div', { className: 'wc-gitmap' },
          h('div', { className: 'wc-gitmap-head' },
            h('div', null,
              h('div', { className: 'wc-gitmap-title' }, t('gitmap.title')),
              h('div', { className: 'wc-gitmap-sub' }, t('gitmap.subtitle')),
            ),
            h('div', { className: 'wc-gitmap-controls' },
              h(TextButton, { tone: 'default', onClick: () => { void load(true); notify(t('toast.gitmapRefreshed')) } }, h(RefreshIcon, { size: 14 }), t('gitmap.refresh')),
              h(TextButton, { tone: 'primary', onClick: () => setFlow({ open: true, presetRepo: null }) }, h(PlusIcon, { size: 14 }), t('gitmap.addCloud')),
            ),
          ),
          initialLoading
            ? h('div', { className: 'wc-gitmap-loading', role: 'status', 'aria-live': 'polite' },
              h(Spinner, { size: 24 }),
              h('div', { className: 'wc-gitmap-loading-title' }, t('gitmap.loading')),
              h('div', { className: 'wc-gitmap-loading-hint' }, t('gitmap.loadingHint')),
            )
            : h(React.Fragment, null,
          state.error ? h('div', { className: 'wc-banner wc-banner-error' },
            `${t('gitmap.error', { message: state.error })} `,
            h('button', { type: 'button', className: 'wc-link', onClick: () => { void load(true) } }, t('gitmap.retry')),
          ) : null,
          h('div', { className: 'wc-gitmap-summary' },
            summaryCard('github', summary.githubCloud, 'github', undefined, () => selectCard('github'), activeCard === 'github'),
            summaryCard('gitlab', summary.gitlabCloud, 'gitlab', undefined, () => selectCard('gitlab'), activeCard === 'gitlab'),
            summaryCard('local', summary.localGit, 'local', undefined, () => selectCard('local'), activeCard === 'local'),
            summaryCard('none', summary.noGit, 'none', undefined, () => selectCard('none'), activeCard === 'none'),
            summaryCard('pluginRepos', summary.pluginRepos, 'plugin', t('gitmap.summary.pluginReposTip'), () => selectCard('pluginRepos'), activeCard === 'pluginRepos'),
            summaryCard('orphanRepos', summary.orphanRepos, 'orphan', t('gitmap.summary.orphanReposTip'), () => selectCard('orphanRepos'), activeCard === 'orphanRepos'),
          ),
          h('div', { className: 'wc-gitmap-toolbar' },
            h('div', { className: 'wc-calendar-filter', role: 'group', 'aria-label': t('gitmap.filter.label') },
              ['managed', 'github', 'gitlab', 'local', 'none', 'all'].map(value => h('button', {
                key: value, type: 'button',
                className: `wc-filter-btn ${filter === value ? 'wc-filter-btn-active' : ''}`,
                onClick: () => {
                  setFilter(value)
                  setActiveCard(null)
                  setRepoQuery('')
                  setRepoResults({ status: 'idle', items: [], error: null })
                  setRepoMenu(null)
                  setWorkspaceMenu(null)
                },
              }, t(`gitmap.filter.${value}`))),
            ),
            h('input', {
              className: 'wc-search wc-gitmap-search',
              type: 'search',
              value: query,
              placeholder: t('browser.search'),
              onChange: event => setQuery(event.target.value),
            }),
          ),
          data?.reposError ? h('div', { className: 'wc-banner' }, data.reposError === 'GitHub token is not configured' ? t('gitmap.repo.noToken') : t('gitmap.repo.catalogError', { message: data.reposError })) : null,
          h('div', { className: 'wc-gitmap-scroll' },
            activeCard === 'orphanRepos' ? null : h('div', { className: 'wc-gitmap-section' },
              h('div', { className: 'wc-gitmap-section-title' }, t('gitmap.tab.workspaces')),
              filteredWorkspaces.length === 0
                ? h('div', { className: 'wc-timeline-empty' }, t('gitmap.noWorkspaces'))
                : filteredWorkspaces.map(workspaceRow),
            ),
            h('div', { className: 'wc-gitmap-section' },
              h('div', { className: 'wc-gitmap-section-title' }, t('gitmap.tab.search')),
              h('div', { className: 'wc-gitmap-searchbar' },
                h('input', {
                  className: 'wc-search wc-gitmap-repo-search',
                  type: 'search',
                  value: repoQuery,
                  placeholder: t('gitmap.repo.searchPlaceholder'),
                  disabled: data?.config?.githubConfigured !== true,
                  onChange: event => {
                    setRepoQuery(event.target.value)
                    setActiveCard(null)
                    setRepoMenu(null)
                    setWorkspaceMenu(null)
                  },
                }),
                repoResults.status === 'loading'
                  ? h('span', { className: 'wc-gitmap-search-status' }, h(Spinner, { size: 14 }), t('gitmap.repo.searchLoading'))
                  : null,
              ),
              repoFilter !== null
                ? h('div', { className: 'wc-gitmap-filter-note' },
                  h('span', null, t('gitmap.repo.filterOrphan')),
                  h('button', { type: 'button', className: 'wc-link', onClick: () => selectCard('orphanRepos') }, t('gitmap.repo.filterClear')),
                )
                : null,
              data?.config?.githubConfigured !== true
                ? h('div', { className: 'wc-gitmap-hint' }, t('gitmap.repo.noToken'))
                : repoResults.status === 'idle'
                  ? h('div', { className: 'wc-gitmap-hint' }, t('gitmap.repo.searchHint'))
                  : null,
              repoResults.error
                ? h('div', { className: 'wc-banner wc-banner-error' }, t('gitmap.repo.searchError', { message: repoResults.error }))
                : null,
              repoResults.status === 'ready' && repoResults.error === null && repoResults.items.length === 0
                ? h('div', { className: 'wc-gitmap-hint' }, t('gitmap.repo.searchEmpty'))
                : null,
              repoResults.items.length > 0
                ? h('div', { className: 'wc-gitmap-results' }, repoResults.items.map(repoRow))
                : null,
            ),
          ),
            ),
          h(Modal, {
            open: confirm !== null,
            title: t('modal.demoteWorkspace'),
            description: t('modal.demoteDesc', { name: confirm?.title ?? '' }),
            onClose: () => setConfirm(null),
            footer: h(React.Fragment, null,
              h(TextButton, { onClick: () => setConfirm(null) }, t('modal.cancel')),
              h(TextButton, { tone: 'danger', disabled: busy === `demote:${confirm?.workspaceId}`, onClick: () => { void demote(confirm.workspaceId) } },
                busy === `demote:${confirm?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
                busy === `demote:${confirm?.workspaceId}` ? t('gitmap.workspace.demoting') : t('modal.confirm')),
            ),
          }),
          h(Modal, {
            open: repoLink !== null,
            title: t('gitmap.link.title'),
            description: t('gitmap.link.desc', { repo: repoLink?.fullName ?? '' }),
            onClose: () => { setRepoLink(null); setRepoLinkWorkspace(null) },
            footer: h(React.Fragment, null,
              h(TextButton, { onClick: () => { setRepoLink(null); setRepoLinkWorkspace(null) } }, t('modal.cancel')),
              h(TextButton, {
                tone: 'primary',
                disabled: repoLinkWorkspace === null || busy === `link:${repoLinkWorkspace?.workspaceId}`,
                onClick: () => { if (repoLinkWorkspace !== null) void link(repoLinkWorkspace.workspaceId, repoLink) },
              }, busy === `link:${repoLinkWorkspace?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
                busy === `link:${repoLinkWorkspace?.workspaceId}` ? t('modal.linkRepoBusy') : t('gitmap.link.confirm')),
            ),
          }, linkCandidates.length === 0
            ? h('div', { className: 'wc-flow-note' }, t('gitmap.link.empty'))
            : h('div', { className: 'wc-flow-repos' },
              linkCandidates.map(item => h('button', {
                key: item.workspaceId,
                type: 'button',
                className: `wc-flow-repo ${repoLinkWorkspace?.workspaceId === item.workspaceId ? 'wc-flow-repo-active' : ''}`,
                onClick: () => setRepoLinkWorkspace(item),
              },
                h('span', { className: 'wc-flow-repo-name' }, item.title),
                h('span', { className: 'wc-flow-repo-path' }, item.path),
              )),
            )),
          h(LinkRepoModal, {
            t,
            open: linkTarget !== null,
            workspace: linkTarget,
            repos: linkRepos.items,
            loading: linkRepos.loading,
            error: linkRepos.error,
            busy: linkTarget !== null && busy === `link:${linkTarget.workspaceId}`,
            onConfirm: repo => { if (linkTarget !== null) void link(linkTarget.workspaceId, repo) },
            onClose: () => setLinkTarget(null),
          }),
          h(CloudDirectoryFlow, {
            t,
            open: flow.open,
            busy: false,
            standalone: true,
            presetRepo: flow.presetRepo,
            onPicked: () => {},
            onCancel: () => setFlow({ open: false, presetRepo: null }),
            onError: message => notify(message, 'error'),
            pickDirectory,
            inspectPath: input => api('inspect', { path: input.path }),
            prepareIntent,
            cloudRepos: () => api('repos'),
            createWorkspace,
            promoteWorkspace: (workspaceId, intent) => api('promote', {
              workspaceId,
              create: intent.create ? '1' : undefined,
              localOnly: intent.localOnly ? '1' : undefined,
              repoUrl: intent.repoUrl,
              repoFullName: intent.repoFullName,
              repoName: intent.repoName,
              origin: intent.origin,
            }),
            onCreated: workspace => {
              void load(true)
              if (workspace?.workspaceId !== undefined && startSession !== undefined) startSession(workspace.workspaceId)
            },
            onClose: () => setFlow({ open: false, presetRepo: null }),
          }),
          h(Toast, { t }),
          h(VscodeMissing, { t }),
        )
      }

      return {
        GitMapPanel,
        GitMapPanelInner,
      }
    },
  })
})()
