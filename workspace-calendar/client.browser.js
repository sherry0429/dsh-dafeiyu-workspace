/**
 * Workspace browser components: the workspace list, its dialogs and the cloud directory flow.
 *
 * Chunk of the workspace calendar Client half. Registered as a package-local
 * module by the module system and loaded from client.js.
 */
(function () {
  const PLUGIN_NAME = 'dsh-dafeiyu-workspace'

  window.__ModuleLoader__.load({
    id: PLUGIN_NAME,
    chunk: 'client.browser.js',
    deps: ['./client.runtime.js'],
    factory(require) {
      const runtime = require('./client.runtime.js')
      const {
        React, h, stateStore, temporaryRestoreStore, selectionStore, vscodeMissingStore, flowIntentStore, notify,
        showError, api, reportClientDiagnostic, useStore, CalendarIcon, FolderIcon, FishIcon, ChevronIcon,
        VscodeIcon, BranchIcon, PlusIcon, MoreIcon, CloseIcon, RefreshIcon, ArchiveIcon, TrashIcon, EditIcon,
        GitMapIcon, CloudIcon, LinkIcon, IconButton, TextButton, Spinner, Modal, Toast,
        VscodeMissing, TaskDeleteDialog, CleanupDialog, CloudDeleteDialog, EmptyState, Portal,
        isMainTask, mainTaskDisplayTitle,
      } = runtime

      /* ------------------------------------------------------------------ */
      /* Workspace browser                                                  */
      /* ------------------------------------------------------------------ */

      /** Client-side mirror of the host slug used for repository names. */
      function sanitizeRepoName(value) {
        const slug = Array.from(String(value ?? '')
          .normalize('NFKC')
          .toLowerCase()
          .replace(/[^\p{L}\p{N}._-]+/gu, '-')
          .replace(/^-+|-+$/g, ''))
          .slice(0, 48)
          .join('')
        return slug || 'workspace'
      }

      /**
       * Whether a workspace row is shown as archived: either the workspace
       * itself is archived, or it is the archived-task group in the archived
       * tab. Both hide the new-task "+" and keep only directory/cleanup actions.
       */
      function isArchivedWorkspaceView(workspaceArchived, taskMode) {
        return workspaceArchived === true || taskMode === 'archived'
      }

      /** Derive a sensible default repository name from a selected directory. */
      function repoNameFromPath(value) {
        const normalized = String(value ?? '').replace(/[\\/]+$/, '')
        const index = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'))
        const base = index === -1 ? normalized : normalized.slice(index + 1)
        return sanitizeRepoName(base)
      }

      /** Main-branch tasks always lead; running and recent tasks follow. */
      function compareWorkspaceTasks(left, right) {
        if (left.mainTask !== right.mainTask) return left.mainTask ? -1 : 1
        if (left.running !== right.running) return left.running ? -1 : 1
        return right.updatedMs - left.updatedMs
      }

      /**
       * The directory-flow occupant. It offers a regular or cloud workspace and,
       * for a cloud workspace without Git, links an existing cloud repository.
       * The same component serves the sidebar, the new-session hero, the reusable
       * workspace picker, and the GIT map's standalone recovery flow.
       */
      function CloudDirectoryFlow(props) {
        try {
          return CloudDirectoryFlowInner(props)
        } catch (error) {
          reportClientDiagnostic(`cloud-flow-render-error: ${String(error?.stack ?? error)}`)
          return h('div', { className: 'wc-banner wc-banner-error' }, String(error?.message ?? error))
        }
      }

      function CloudDirectoryFlowInner(props) {
        const {
          t, open, busy, onPicked, onCancel, onError,
          pickDirectory, inspectPath, prepareIntent, cloudRepos, createWorkspace, promoteWorkspace,
          standalone = false, presetRepo = null, onCreated, onClose,
        } = props
        const [step, setStep] = React.useState('type')
        const [mode, setMode] = React.useState('cloud')
        const [pathValue, setPathValue] = React.useState('')
        const [inspection, setInspection] = React.useState(null)
        const [repos, setRepos] = React.useState({ status: 'idle', items: [], error: null })
        const [repoQuery, setRepoQuery] = React.useState('')
        const [selectedRepo, setSelectedRepo] = React.useState(null)
        const [manualUrl, setManualUrl] = React.useState('')
        const [choice, setChoice] = React.useState('create')
        const [repoName, setRepoName] = React.useState('')
        const [localBusy, setLocalBusy] = React.useState(false)
        const [error, setError] = React.useState(null)
        const working = localBusy || busy === true

        React.useEffect(() => {
          if (!open) return
          setError(null)
          setPathValue('')
          setInspection(null)
          setRepos({ status: 'idle', items: [], error: null })
          setRepoQuery('')
          setManualUrl('')
          setRepoName('')
          setSelectedRepo(presetRepo ?? null)
          if (presetRepo !== null && presetRepo !== undefined) {
            setMode('cloud')
            setChoice('repo')
            setStep('pick')
          } else {
            setMode('cloud')
            setChoice('create')
            setStep('type')
          }
        }, [open, presetRepo])

        React.useEffect(() => {
          if (step !== 'repos' || repos.status !== 'idle') return
          setRepos({ status: 'loading', items: [], error: null })
          void cloudRepos().then(result => {
            setRepos({ status: 'ready', items: result?.repos ?? [], error: result?.error ?? null })
          }).catch(cause => {
            setRepos({ status: 'ready', items: [], error: cause instanceof Error ? cause.message : String(cause) })
          })
        }, [step, repos.status, cloudRepos])

        if (!open) return null

        const close = () => {
          setError(null)
          if (standalone) onClose?.()
          else onCancel?.()
        }

        const pick = async (nextMode) => {
          setError(null)
          setLocalBusy(true)
          try {
            const picked = await pickDirectory()
            if (picked === null || picked === undefined || picked === '') {
              setStep('type')
              return
            }
            setPathValue(picked)
            if (nextMode === 'normal') {
              await finish({ mode: 'normal', path: picked }, picked)
              return
            }
            const info = await inspectPath({ path: picked })
            setInspection(info)
            setRepoName(repoNameFromPath(info?.path ?? picked))
            if (presetRepo !== null && presetRepo !== undefined) {
              setSelectedRepo(presetRepo)
              setChoice(info?.hasGit === true && info?.remoteUrl ? 'adopt' : 'repo')
            } else if (info?.hasGit === true && info?.remoteUrl) {
              setChoice('adopt')
            } else if (info?.hasGit === true) {
              setChoice('create')
            } else {
              setChoice('create')
            }
            setStep('inspect')
          } catch (cause) {
            const message = cause instanceof Error ? cause.message : String(cause)
            setError(message)
            onError?.(message)
            setStep('type')
          } finally {
            setLocalBusy(false)
          }
        }

        const finish = async (intent, target) => {
          setError(null)
          setLocalBusy(true)
          try {
            if (intent.mode === 'normal') {
              flowIntentStore.set(intent)
              if (standalone) {
                await prepareIntent(intent)
                const workspace = await createWorkspace({ path: target })
                onCreated?.(workspace)
                onClose?.()
              } else {
                await prepareIntent(intent)
                onPicked(target)
              }
              return
            }
            flowIntentStore.set(intent)
            if (standalone) {
              await prepareIntent(intent)
              const workspace = await createWorkspace({ path: target })
              await promoteWorkspace(workspace.workspaceId, intent)
              onCreated?.(workspace)
              onClose?.()
            } else {
              await prepareIntent(intent)
              onPicked(target)
            }
          } catch (cause) {
            const message = cause instanceof Error ? cause.message : String(cause)
            setError(message)
            onError?.(message)
          } finally {
            setLocalBusy(false)
          }
        }

        const confirm = async () => {
          if (inspection === null) return
          const base = { mode: 'cloud', path: pathValue }
          const name = repoName.trim()
          const requireName = () => {
            if (name !== '') return true
            setError(t('flow.repoNameRequired'))
            return false
          }
          const repoIntent = repo => ({
            ...base,
            create: false,
            localOnly: false,
            repoUrl: repo.cloneUrl ?? repo.url ?? '',
            repoFullName: repo.fullName ?? '',
            repoName: repo.name ?? '',
            origin: repo.createdByPlugin === true ? 'created' : 'adopted',
          })
          if (inspection.hasGit === true) {
            if (choice === 'adopt' && inspection.remoteUrl) {
              await finish({ ...base, create: false, localOnly: false, repoUrl: inspection.remoteUrl, origin: 'adopted' }, pathValue)
            } else if (choice === 'local') {
              if (!requireName()) return
              await finish({ ...base, create: false, localOnly: true, origin: 'adopted', repoName: name }, pathValue)
            } else if (choice === 'repo' && selectedRepo !== null) {
              await finish(repoIntent(selectedRepo), pathValue)
            } else {
              if (!requireName()) return
              await finish({ ...base, create: true, localOnly: false, origin: 'created', repoName: name }, pathValue)
            }
            return
          }
          if (choice === 'repo') {
            if (selectedRepo === null) {
              setStep('repos')
              return
            }
            await finish(repoIntent(selectedRepo), pathValue)
            return
          }
          if (choice === 'manual') {
            if (manualUrl.trim() === '') {
              setError(t('modal.linkRepoManual'))
              return
            }
            await finish({ ...base, create: false, localOnly: false, repoUrl: manualUrl.trim(), origin: 'adopted' }, pathValue)
            return
          }
          if (choice === 'local') {
            if (!requireName()) return
            await finish({ ...base, create: false, localOnly: true, origin: 'adopted', repoName: name }, pathValue)
            return
          }
          if (!requireName()) return
          await finish({ ...base, create: true, localOnly: false, origin: 'created', repoName: name }, pathValue)
        }

        const filteredRepos = repos.items.filter(repo => {
          const query = repoQuery.trim().toLowerCase()
          if (query === '') return true
          return `${repo.fullName} ${repo.name}`.toLowerCase().includes(query)
        })
        const needsRepoName = choice === 'create' || choice === 'local'

        const option = (value, label, description) => h('button', {
          key: value,
          type: 'button',
          className: `wc-flow-option ${choice === value ? 'wc-flow-option-active' : ''}`,
          disabled: working,
          onClick: () => { setChoice(value); setError(null) },
        },
          h('span', { className: 'wc-flow-option-title' }, label),
          description ? h('span', { className: 'wc-flow-option-desc' }, description) : null,
        )

        const stepType = h('div', { className: 'wc-flow-step' },
          h('div', { className: 'wc-flow-step-title' }, t('flow.subtitle')),
          h('div', { className: 'wc-flow-options' },
            h('button', {
              type: 'button',
              className: `wc-flow-card ${mode === 'normal' ? 'wc-flow-card-active' : ''}`,
              disabled: working,
              onClick: () => setMode('normal'),
            },
              h('span', { className: 'wc-flow-card-icon' }, h(FolderIcon, { size: 20 })),
              h('span', { className: 'wc-flow-card-title' }, t('flow.normal')),
              h('span', { className: 'wc-flow-card-desc' }, t('flow.normalDesc')),
            ),
            h('button', {
              type: 'button',
              className: `wc-flow-card ${mode === 'cloud' ? 'wc-flow-card-active' : ''}`,
              disabled: working,
              onClick: () => setMode('cloud'),
            },
              h('span', { className: 'wc-flow-card-icon' }, h(CloudIcon, { size: 20 })),
              h('span', { className: 'wc-flow-card-title' }, t('flow.cloud')),
              h('span', { className: 'wc-flow-card-desc' }, t('flow.cloudDesc')),
            ),
          ),
        )

        const stepPick = h('div', { className: 'wc-flow-step' },
          h('div', { className: 'wc-flow-step-title' }, mode === 'normal' ? t('flow.normal') : t('flow.cloud')),
          h('div', { className: 'wc-flow-note' }, t('flow.choose')),
          h(TextButton, { tone: 'primary', disabled: working, onClick: () => { void pick(mode) } },
            h(FolderIcon, { size: 14 }), working ? t('flow.picking') : t('flow.choose')),
        )

        const inspectionView = inspection === null ? null : h('div', { className: 'wc-flow-inspect' },
          h('div', { className: 'wc-flow-kv' }, h('span', null, t('flow.inspectTitle')), h('span', { className: 'wc-flow-path' }, pathValue)),
          h('div', { className: 'wc-flow-kv' }, h('span', null, inspection.hasGit ? t('flow.hasGit') : t('flow.noGit')), h('span', null, inspection.empty ? t('flow.empty') : t('flow.nonEmpty'))),
          inspection.remoteUrl ? h('div', { className: 'wc-flow-kv' }, h('span', null, t('calendar.drawer.repo')), h('span', { className: 'wc-flow-path' }, inspection.remoteUrl)) : h('div', { className: 'wc-flow-note' }, t('flow.noRemote')),
        )

        const stepInspect = h('div', { className: 'wc-flow-step' },
          inspectionView,
          inspection?.hasGit === true
            ? h('div', { className: 'wc-flow-options' },
              inspection.remoteUrl
                ? option('adopt', t('flow.useExisting'), inspection.remoteUrl)
                : h(React.Fragment, null,
                  selectedRepo ? option('repo', t('flow.useExisting'), `${selectedRepo.fullName ?? selectedRepo.name ?? ''}`) : null,
                  option('create', t('flow.createNew')),
                  option('local', t('flow.localOnly')),
                ),
            )
            : h('div', { className: 'wc-flow-options' },
              h('div', { className: 'wc-flow-section-title' }, t('flow.linkTitle')),
              h('div', { className: 'wc-flow-note' }, t('flow.linkDesc')),
              option('repo', t('flow.useExisting'), selectedRepo ? `${selectedRepo.fullName ?? selectedRepo.name ?? ''}` : t('flow.linkTitle')),
              option('manual', t('flow.manual')),
              option('create', t('flow.createNew')),
              option('local', t('flow.localOnly')),
            ),
          needsRepoName
            ? h('label', { className: 'wc-flow-field' },
              h('span', null, choice === 'local' ? t('flow.localRepoName') : t('flow.cloudRepoName')),
              h('input', {
                className: 'wc-input',
                value: repoName,
                placeholder: t('flow.repoNamePlaceholder'),
                'aria-label': choice === 'local' ? t('flow.localRepoName') : t('flow.cloudRepoName'),
                onChange: event => { setRepoName(event.target.value); setError(null) },
                onKeyDown: event => {
                  if (event.key !== 'Enter' || working || repoName.trim() === '') return
                  event.preventDefault()
                  void confirm()
                },
              }),
              h('span', { className: 'wc-flow-note' }, t('flow.repoNameHint')),
            )
            : null,
        )

        const stepRepos = h('div', { className: 'wc-flow-step' },
          h('div', { className: 'wc-flow-step-title' }, t('flow.linkTitle')),
          h('input', {
            className: 'wc-input',
            type: 'search',
            value: repoQuery,
            placeholder: t('flow.repoSearch'),
            onChange: event => setRepoQuery(event.target.value),
          }),
          repos.status === 'loading' ? h('div', { className: 'wc-flow-note' }, t('flow.reposLoading')) : null,
          repos.error ? h('div', { className: 'wc-flow-error' }, t('flow.reposError', { message: repos.error })) : null,
          repos.status === 'ready' && filteredRepos.length === 0 ? h('div', { className: 'wc-flow-note' }, t('flow.reposEmpty')) : null,
          h('div', { className: 'wc-flow-repos' },
            filteredRepos.slice(0, 60).map(repo => h('button', {
              key: repo.fullName,
              type: 'button',
              className: `wc-flow-repo ${selectedRepo?.fullName === repo.fullName ? 'wc-flow-repo-active' : ''}`,
              onClick: () => { setSelectedRepo(repo); setChoice('repo'); setStep('inspect'); setError(null) },
            },
              h('span', { className: 'wc-flow-repo-name' }, repo.fullName),
              repo.private ? h('span', { className: 'wc-badge wc-badge-archived' }, t('gitmap.repo.private')) : null,
              repo.createdByPlugin ? h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.repo.plugin')) : null,
            )),
          ),
        )

        const stepManual = h('div', { className: 'wc-flow-step' },
          h('div', { className: 'wc-flow-step-title' }, t('flow.manual')),
          h('input', {
            className: 'wc-input',
            value: manualUrl,
            placeholder: 'https://github.com/owner/repo.git',
            onChange: event => setManualUrl(event.target.value),
          }),
        )

        const body = step === 'type' ? stepType
          : step === 'pick' ? stepPick
            : step === 'repos' ? stepRepos
              : step === 'manual' ? stepManual
                : stepInspect

        const footer = h(React.Fragment, null,
          h(TextButton, { onClick: close, disabled: working }, t('flow.cancel')),
          step !== 'type' && step !== 'pick' ? h(TextButton, { onClick: () => { setStep('type'); setError(null) }, disabled: working }, t('flow.back')) : null,
          step === 'type'
            ? h(TextButton, { tone: 'primary', disabled: working, onClick: () => setStep('pick') }, t('flow.next'))
            : step === 'pick'
              ? h(TextButton, { tone: 'primary', disabled: working, onClick: () => { void pick(mode) } }, t('flow.next'))
              : step === 'repos'
                ? h(TextButton, { tone: 'primary', disabled: working || selectedRepo === null, onClick: () => { setStep('inspect') } }, t('flow.next'))
                : step === 'manual'
                  ? h(TextButton, { tone: 'primary', disabled: working || manualUrl.trim() === '', onClick: () => { setChoice('manual'); setStep('inspect') } }, t('flow.next'))
                  : h(TextButton, { tone: 'primary', disabled: working || (needsRepoName && repoName.trim() === ''), onClick: () => { void confirm() } },
                    working ? h(Spinner, { size: 12 }) : null,
                    working ? t('flow.preparing') : t('flow.confirm')),
        )

        return h(Portal, null,
          h('div', { className: 'wc-modal-backdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget && !working) close() } },
            h('div', { className: 'wc-modal wc-flow-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('flow.title') },
              h('div', { className: 'wc-modal-head' },
                h('div', null,
                  h('div', { className: 'wc-modal-title' }, t('flow.title')),
                  h('div', { className: 'wc-modal-desc' }, mode === 'normal' ? t('flow.normalDesc') : t('flow.cloudDesc')),
                ),
                h(IconButton, { label: t('flow.cancel'), onClick: close, disabled: working }, h(CloseIcon, { size: 14 })),
              ),
              h('div', { className: 'wc-modal-body' },
                working ? h('div', { className: 'wc-flow-working' }, h(Spinner, { size: 16 }), h('span', null, standalone ? t('flow.creating') : t('flow.preparing'))) : null,
                body,
                error ? h('div', { className: 'wc-flow-error' }, error) : null,
              ),
              h('div', { className: 'wc-modal-foot' }, footer),
            ),
          ),
        )
      }

      function LinkRepoModal({ t, open, workspace, repos, loading, error, busy, onConfirm, onClose }) {
        const [query, setQuery] = React.useState('')
        const [manual, setManual] = React.useState('')
        const [selected, setSelected] = React.useState(null)
        React.useEffect(() => {
          if (!open) return
          setQuery('')
          setManual('')
          setSelected(null)
        }, [open])
        if (!open) return null
        const filtered = (repos ?? []).filter(repo => {
          const value = query.trim().toLowerCase()
          if (value === '') return true
          return `${repo.fullName} ${repo.name}`.toLowerCase().includes(value)
        })
        const confirm = () => {
          if (manual.trim() !== '') {
            onConfirm({ url: manual.trim(), fullName: '', name: '', origin: 'adopted' })
            return
          }
          if (selected !== null) {
            onConfirm({
              url: selected.cloneUrl,
              fullName: selected.fullName,
              name: selected.name,
              origin: selected.createdByPlugin === true ? 'created' : 'adopted',
            })
          }
        }
        const canConfirm = !busy && (manual.trim() !== '' || selected !== null)
        const linkHasGit = workspace?.git?.hasGit ?? workspace?.hasGit
        const linkEmpty = workspace?.git?.empty ?? workspace?.empty
        return h(Portal, null,
          h('div', { className: 'wc-modal-backdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget && !busy) onClose?.() } },
            h('div', { className: 'wc-modal wc-flow-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('modal.linkRepo') },
              h('div', { className: 'wc-modal-head' },
                h('div', null,
                  h('div', { className: 'wc-modal-title' }, t('modal.linkRepo')),
                  h('div', { className: 'wc-modal-desc' }, t('modal.linkRepoDesc', { name: workspace?.title ?? '' })),
                ),
                h(IconButton, { label: t('modal.close'), onClick: onClose, disabled: busy }, h(CloseIcon, { size: 14 })),
              ),
              h('div', { className: 'wc-modal-body' },
                linkHasGit === true && linkEmpty === false ? h('div', { className: 'wc-banner' }, t('modal.linkRepoWarn')) : null,              h('input', {
                  className: 'wc-input', type: 'search', value: query,
                  placeholder: t('flow.repoSearch'),
                  onChange: event => setQuery(event.target.value),
                }),
                loading ? h('div', { className: 'wc-flow-note' }, t('flow.reposLoading')) : null,
                error ? h('div', { className: 'wc-flow-error' }, t('flow.reposError', { message: error })) : null,
                !loading && filtered.length === 0 ? h('div', { className: 'wc-flow-note' }, t('modal.linkRepoNone')) : null,
                h('div', { className: 'wc-flow-repos' },
                  filtered.slice(0, 80).map(repo => h('button', {
                    key: repo.fullName,
                    type: 'button',
                    className: `wc-flow-repo ${selected?.fullName === repo.fullName ? 'wc-flow-repo-active' : ''}`,
                    onClick: () => { setSelected(repo); setManual('') },
                  },
                    h('span', { className: 'wc-flow-repo-name' }, repo.fullName),
                    repo.private ? h('span', { className: 'wc-badge wc-badge-archived' }, t('gitmap.repo.private')) : null,
                    repo.createdByPlugin ? h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.repo.plugin')) : null,
                  )),
                ),
                h('div', { className: 'wc-flow-section-title' }, t('modal.linkRepoManual')),
                h('input', {
                  className: 'wc-input', value: manual,
                  placeholder: 'https://github.com/owner/repo.git',
                  onChange: event => { setManual(event.target.value); setSelected(null) },
                }),
              ),
              h('div', { className: 'wc-modal-foot' },
                h(TextButton, { onClick: onClose, disabled: busy }, t('modal.cancel')),
                h(TextButton, { tone: 'primary', disabled: !canConfirm, onClick: confirm },
                  busy ? h(Spinner, { size: 12 }) : null,
                  busy ? t('modal.linkRepoBusy') : t('modal.linkRepoConfirm')),
              ),
            ),
          ),
        )
      }

      /** Position a workspace menu in the viewport, flipping it above the trigger when needed. */
      function fixedMenuStyle(rect) {
        const width = Math.min(200, Math.max(170, window.innerWidth - 24))
        const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
        const style = { left: `${left}px`, width: `${width}px` }
        const spaceBelow = window.innerHeight - rect.bottom
        const spaceAbove = rect.top
        if (spaceBelow < 280 && spaceAbove > spaceBelow) style.bottom = `${window.innerHeight - rect.top + 4}px`
        else style.top = `${rect.bottom + 4}px`
        return style
      }

      function WorkspaceBrowser(props) {
        try {
          return WorkspaceBrowserInner(props)
        } catch (error) {
          reportClientDiagnostic(`browser-render-error: renderSlot=${typeof props.renderSlot}; keys=${Object.keys(props).join(',')}; ${String(error?.stack ?? error)}`)
          return h('div', { className: 'wc-browser' },
            h('div', { className: 'wc-banner wc-banner-error' }, `${String(error?.message ?? error)}`),
          )
        }
      }

      function WorkspaceBrowserInner(props) {
        const {
          wide, expandSidebar, useWorkspaces, useSessions, useSessionStatus, usePanelInfo, useContextMenu,
          renderSlot, renderFactorySlot,
          useSectionScroller, useDirectoryFlow, t,
          openTask, startSession, createWorkspace, renameWorkspace, deleteWorkspace,
          openVscode, selectCalendar, selectGitmap, refresh,
          promoteWorkspace, demoteWorkspace, linkWorkspace, cloudRepos,
          deleteTask, cleanupWorkspace, deleteCloudWorkspace, taskDeleteInfo,
          pickDirectory, inspectPath, prepareIntent, retryPrepare,
          enableTaskBranches, retryReview,
        } = props
        // A replacing occupant of a single slot does not own the shipped entry's
        // child-slot declarations, so the renderer may not provide renderSlot.
        // Fall back to direct rendering for the parts this plugin owns.
        const renderSlotSafe = typeof renderSlot === 'function' ? renderSlot : () => null
        const contextMenu = typeof useContextMenu === 'function' ? useContextMenu() : undefined
        const sessionTriggerProps = (sessionId, displayTitle) => {
          const trigger = contextMenu?.getTriggerProps?.({ kind: 'session', value: { sessionId, displayTitle } })
          return trigger ?? {}
        }
        const workspaceSnapshot = useWorkspaces(snapshot => snapshot)
        const sessionList = useSessions(snapshot => snapshot)
        const sessionStatus = typeof useSessionStatus === 'function' ? useSessionStatus(snapshot => snapshot) : undefined
        const activePanel = usePanelInfo(info => info.activePanelId)
        const calendar = useStore(stateStore)
        const selection = useStore(selectionStore)
        const flowAvailable = useDirectoryFlow(occupied => occupied)
        const [query, setQuery] = React.useState('')
        const [browserTab, setBrowserTab] = React.useState('unarchived')
        const [expanded, setExpanded] = React.useState({})
        const [flow, setFlow] = React.useState({ open: false, busy: false })
        const [menu, setMenu] = React.useState(null)
        const [modal, setModal] = React.useState(null)
        const [branchTarget, setBranchTarget] = React.useState(null)
        const [linkTarget, setLinkTarget] = React.useState(null)
        const [linkRepos, setLinkRepos] = React.useState({ loading: false, items: [], error: null })
        const [busy, setBusy] = React.useState(null)
        const [draft, setDraft] = React.useState('')
        const [promoteDraft, setPromoteDraft] = React.useState('')
        const sectionScroller = useSectionScroller?.()
        const hostById = React.useMemo(() => {
          const map = new Map()
          for (const item of calendar.data?.workspaces ?? []) map.set(item.workspaceId, item)
          return map
        }, [calendar.data])
        const temporaryRestored = useStore(temporaryRestoreStore)
        const archivedSet = React.useMemo(() => {
          const set = new Set(workspaceSnapshot.archivedSessionIds)
          // A task temporarily restored only for viewing still belongs in the
          // archived list, so it does not appear to move when the user opens it.
          if (temporaryRestored !== null) set.add(temporaryRestored)
          return set
        }, [workspaceSnapshot.archivedSessionIds, temporaryRestored])
        const currentSessionId = React.useMemo(() => {
          return Object.values(sessionList.byId).find(session => (session.retainedBy?.mainView ?? 0) > 0)?.id
        }, [sessionList.byId])
        React.useEffect(() => {
          if (currentSessionId === undefined) return
          const workspace = workspaceSnapshot.items.find(item => item.sessionIds.includes(currentSessionId))
          if (workspace === undefined) return
          setExpanded(current => current[workspace.workspaceId] ? current : { ...current, [workspace.workspaceId]: true })
        }, [currentSessionId, workspaceSnapshot.items])
        React.useEffect(() => {
          if (modal?.kind === 'rename') { setDraft(modal.title); setPromoteDraft('') }
          else if (modal?.kind === 'branch') { setDraft(modal.branch ?? ''); setPromoteDraft('') }
          else if (modal?.kind === 'promote') { setDraft(''); setPromoteDraft(sanitizeRepoName(modal.title)) }
          else { setDraft(''); setPromoteDraft('') }
        }, [modal])

        const deleteAlertRef = React.useRef(new Set())
        const deleteSeenRef = React.useRef(new Map())
        React.useEffect(() => {
          const seen = deleteSeenRef.current
          const next = new Map()
          let changed = false
          for (const item of calendar.data?.workspaces ?? []) {
            for (const task of item.background ?? []) {
              if (task.kind !== 'task-delete' && task.kind !== 'workspace-cleanup') continue
              next.set(task.id, task)
              const previous = seen.get(task.id)
              const finished = task.status === 'done' || task.status === 'failed'
              const startedByUs = deleteAlertRef.current.has(task.id)
              if (finished && ((previous !== undefined && previous.status !== task.status) || (previous === undefined && startedByUs))) {
                changed = true
                deleteAlertRef.current.delete(task.id)
                if (task.kind === 'workspace-cleanup') {
                  const summary = task.result?.summary ?? {}
                  if (task.status === 'failed') {
                    notify(t('toast.cleanupFailed', { message: task.error ?? t('common.unknown') }), 'error')
                  } else if ((summary.failed ?? 0) > 0) {
                    notify(t('toast.cleanupPartial', { n: summary.failed }), 'error')
                  } else {
                    notify(t('toast.cleanupDone', { n: summary.deleted ?? 0 }))
                  }
                } else if (task.status === 'failed') {
                  notify(t('toast.taskDeleteFailed', { message: task.error ?? t('common.unknown') }), 'error')
                } else {
                  const pending = []
                  const result = task.result
                  if (result?.remotePending && result?.remoteDeferred !== true) pending.push(t('toast.remoteCleanupPending'))
                  if (result?.sessionDeletePending) pending.push(t('toast.sessionDeletePending'))
                  if (pending.length > 0) notify(t('toast.taskDeletePartial', { message: pending.join(' / ') }), 'error')
                  else notify(t('toast.taskDeleted'))
                }
              }
            }
          }
          deleteSeenRef.current = next
          if (changed) void refresh()
        }, [calendar.data])

        const workspaces = workspaceSnapshot.items
        const normalizedQuery = query.trim().toLowerCase()
        const filtered = workspaces.filter(workspace => {
          if (normalizedQuery === '') return true
          if (workspace.title.toLowerCase().includes(normalizedQuery)) return true
          if (workspace.path.toLowerCase().includes(normalizedQuery)) return true
          return workspace.sessionIds.some(sessionId => {
            const summary = sessionList.byId[sessionId]
            return (summary?.displayTitle ?? '').toLowerCase().includes(normalizedQuery)
          })
        })
        const isWorkspaceArchived = workspace => {
          const host = hostById.get(workspace.workspaceId)
          return host?.archivedAt !== undefined && host?.archivedAt !== null
        }
        const archivedTaskIds = workspace => {
          const host = hostById.get(workspace.workspaceId)
          const sessionIds = host?.tasks?.map(task => task.sessionId) ?? workspace.sessionIds
          return sessionIds.filter(sessionId => archivedSet.has(sessionId))
        }
        const unarchivedFiltered = filtered.filter(workspace => !isWorkspaceArchived(workspace))
        // An archived workspace only represents archived work while it still
        // owns at least one archived task. Once cleanup removes them all, the
        // workspace itself should disappear from the archived list.
        const archivedFiltered = filtered.filter(workspace => isWorkspaceArchived(workspace) && archivedTaskIds(workspace).length > 0)
        const archivedTaskGroups = unarchivedFiltered.flatMap(workspace => {
          const archived = archivedTaskIds(workspace)
          return archived.length === 0 ? [] : [{ workspace, tasks: archived }]
        })
        const visibleWorkspaceCount = workspaces.filter(workspace => !isWorkspaceArchived(workspace) || archivedTaskIds(workspace).length > 0).length

        const openWorkspaceModal = (kind, workspaceId, title) => setModal({ kind, workspaceId, title })
        const openTaskDeleteModal = (sessionId, title, workspaceId) => setModal({ kind: 'deleteTask', workspaceId, sessionId, title })
        const openCleanupModal = (workspaceId, title) => setModal({ kind: 'cleanup', workspaceId, title })
        const openCloudDeleteModal = (workspaceId, title, taskCount) => setModal({ kind: 'deleteCloudWorkspace', workspaceId, title, taskCount })
        const runAction = async (key, operation) => {
          setBusy(key)
          try { await operation() } finally { setBusy(current => current === key ? null : current) }
        }
        const openDirectory = workspaceId => {
          void api('open-directory', { workspaceId }).then(() => notify(t('toast.directoryOpened'))).catch(error => {
            notify(t('toast.directoryOpenFailed', { message: error instanceof Error ? error.message : String(error) }), 'error')
          })
        }
        const runEnableTaskBranches = async workspaceId => {
          await runAction(`taskBranches:${workspaceId}`, async () => {
            const go = async initialize => {
              try {
                await enableTaskBranches(workspaceId, { initialize })
                notify(t('workspace.taskBranchesEnabled'))
                void refresh()
              } catch (error) {
                if (!initialize && String(error?.code ?? '').endsWith('not_git_repo') && window.confirm(t('workspace.enableTaskBranchesInit'))) {
                  await go(true)
                  return
                }
                showError(error)
              }
            }
            await go(false)
          })
        }
        const runRetryReview = async sessionId => {
          await runAction(`retryReview:${sessionId}`, async () => {
            try {
              const result = await retryReview(sessionId)
              if (result?.reviewError) notify(t('task.reviewRetryFailedToast', { message: result.reviewError }), 'error')
              else notify(t('task.reviewRetriedToast'))
              await refresh()
            } catch (error) { showError(error) }
          })
        }
        const handleAdd = () => {
          if (!flowAvailable) {
            notify(t('browser.add'), 'error')
            return
          }
          setFlow({ open: true, busy: false })
        }
        const flowOwner = {
          open: flow.open,
          busy: flow.busy,
          onPicked: path => {
            setFlow({ open: true, busy: true })
            const intent = flowIntentStore.getSnapshot()
            void createWorkspace({ path }).then(async workspace => {
              try {
                if (intent !== null && intent.mode === 'cloud') {
                  await api('promote', {
                    workspaceId: workspace.workspaceId,
                    create: intent.create ? '1' : undefined,
                    localOnly: intent.localOnly ? '1' : undefined,
                    repoUrl: intent.repoUrl ?? undefined,
                    repoFullName: intent.repoFullName ?? undefined,
                    repoName: intent.repoName ?? undefined,
                    origin: intent.origin ?? undefined,
                  })
                } else {
                  await api('ensure', { workspaceId: workspace.workspaceId })
                }
              } catch (error) { showError(error, `${t('toast.addFailed')}: `) }
              flowIntentStore.set(null)
              setFlow({ open: false, busy: false })
              notify(t('toast.added'))
              void refresh()
            }).catch(error => {
              flowIntentStore.set(null)
              setFlow({ open: false, busy: false })
              showError(error, `${t('toast.addFailed')}: `)
            })
          },
          onCancel: () => setFlow({ open: false, busy: false }),
          onError: message => {
            setFlow({ open: false, busy: false })
            notify(`${t('toast.addFailed')}: ${message}`, 'error')
          },
        }

        const runPromote = async (workspaceId, intent) => {
          await runAction(`promote:${workspaceId}`, async () => {
            try {
              const result = await promoteWorkspace(workspaceId, intent)
              setModal(null)
              notify(t('toast.promoted'))
              if (result?.error) notify(`${t('toast.promoteFailed', { message: result.error })}`, 'error')
              void refresh()
            } catch (error) { showError(error, `${t('toast.promoteFailed')}: `) }
          })
        }

        const runDemote = async workspaceId => {
          await runAction(`demote:${workspaceId}`, async () => {
            try {
              const result = await demoteWorkspace(workspaceId, { deleteRepo: true })
              setModal(null)
              if (result?.deleteError) notify(t('toast.repoDeleteFailed', { message: result.deleteError }), 'error')
              else notify(t('toast.demoted'))
              void refresh()
            } catch (error) { showError(error, `${t('toast.demoteFailed')}: `) }
          })
        }

        const openLink = workspace => {
          const host = hostById.get(workspace.workspaceId)
          setLinkTarget(host ?? workspace)
          setLinkRepos({ loading: true, items: [], error: null })
          void cloudRepos().then(result => {
            setLinkRepos({ loading: false, items: result?.repos ?? [], error: result?.error ?? null })
          }).catch(error => {
            setLinkRepos({ loading: false, items: [], error: error instanceof Error ? error.message : String(error) })
          })
        }

        const runLink = async repo => {
          if (linkTarget === null) return
          await runAction(`link:${linkTarget.workspaceId}`, async () => {
            try {
              await linkWorkspace(linkTarget.workspaceId, repo)
              setLinkTarget(null)
              notify(t('toast.linked'))
              void refresh()
            } catch (error) { showError(error, `${t('toast.linkFailed')}: `) }
          })
        }

        const modalHost = modal === null ? undefined : hostById.get(modal.workspaceId)
        const modalRemote = modalHost?.git?.remoteUrl

        const handleVscode = async params => {
          try {
            await openVscode(params)
            notify(t('toast.vscodeOpened'))
          } catch (error) {
            if (error?.code === 'vscode-not-installed') {
              vscodeMissingStore.set({ open: true, message: error.message })
            } else {
              showError(error, `${t('toast.vscodeFailed')}: `)
            }
          }
        }

        const renderTask = (workspace, sessionId, hostTask) => {
          const summary = sessionList.byId[sessionId]
          const title = hostTask?.title || summary?.displayTitle || summary?.title || t('task.untitled')
          const mainTask = isMainTask(hostTask, title)
          const displayTitle = mainTask ? mainTaskDisplayTitle(title) : title
          const archived = archivedSet.has(sessionId)
          const managed = hostById.get(workspace.workspaceId)?.managed === true
          const trackedTask = hostTask?.taskId !== undefined && hostTask?.taskId !== null
          const taskPhase = hostTask?.phase ?? 'active'
          const review = hostTask?.review ?? null
          const reviewLabel = review === null || review === undefined
            ? null
            : review.state === 'open' ? t('task.reviewOpen')
              : review.state === 'merged' ? t('task.reviewMerged')
                : review.state === 'closed' ? t('task.reviewClosed')
                  : t('task.reviewUnknown')
          const reviewBadge = trackedTask && taskPhase === 'completed'
            ? (review !== null && review !== undefined
                ? h('a', {
                  className: `wc-badge wc-badge-review wc-badge-review-${review.state ?? 'unknown'}`,
                  href: review.url ?? undefined, target: '_blank', rel: 'noreferrer',
                  onClick: event => event.stopPropagation(),
                  title: t('task.reviewOpenLink'),
                }, reviewLabel)
                : hostTask?.reviewError
                  ? h('button', {
                    type: 'button',
                    className: 'wc-badge wc-badge-review',
                    title: hostTask.reviewError,
                    onClick: event => { event.stopPropagation(); void runRetryReview(sessionId) },
                  }, t('task.reviewRetryCreate'))
                  : h('span', { className: 'wc-badge wc-badge-review' }, t('task.reviewPending')))
            : null
          const prepare = hostTask?.prepare
          const preparing = prepare?.status === 'queued' || prepare?.status === 'running'
          const prepareLabel = preparing
            ? t('task.prepare')
            : prepare?.status === 'failed'
              ? t('task.prepareFailed')
              : prepare?.status === 'cancelled'
                ? t('task.prepareCancelled')
                : null
          const status = sessionStatus?.get(sessionId)
          const running = status?.running === true || (status?.running === undefined && summary?.running === true)
          const completedUnread = status?.completionUnread === true
          const pending = status?.pendingInteraction !== undefined && status?.pendingInteraction !== null
          const statusDot = archived
            ? null
            : pending
              ? h('span', { className: 'wc-dot wc-dot-pending', title: t('task.statusPending') })
              : running
                ? h('span', { className: 'wc-dot wc-dot-running', title: t('task.statusRunning') })
                : completedUnread
                  ? h('span', { className: 'wc-dot wc-dot-done', title: t('task.statusDone') })
                  : null
          const leading = mainTask
            ? h('span', { className: 'wc-task-leading wc-task-main-leading' },
              h('span', {
                className: 'wc-task-main-badge',
                title: t('task.mainTask'),
                'aria-label': t('task.mainTask'),
              }, 'M'),
              statusDot,
            )
            : archived
              ? null
              : statusDot ?? renderSlotSafe('sidebar.session.row.leading', { sessionId })
          return h('div', {
            key: sessionId,
            ...sessionTriggerProps(sessionId, displayTitle),
            className: `wc-task ${archived ? 'wc-task-archived' : ''} ${mainTask ? 'wc-task-main' : ''}`,
            role: 'treeitem',
            'aria-selected': currentSessionId === sessionId,
            onClick: () => { void openTask(sessionId, archived) },
          },
            h('span', { className: 'wc-task-leading' }, leading),
            h('span', { className: 'wc-task-title' }, displayTitle),
            h('span', { className: 'wc-task-trailing' },
              prepareLabel !== null
                ? h('span', {
                  className: `wc-badge ${prepare?.status === 'failed' ? 'wc-badge-error' : preparing ? 'wc-badge-prep' : 'wc-badge-archived'}`,
                  title: prepare?.error ?? prepareLabel,
                }, prepareLabel)
                : null,
              reviewBadge,
              renderSlotSafe('sidebar.session.row.trailing', { sessionId }),
            ),
            h('span', { className: 'wc-task-actions', onClick: event => { event.stopPropagation() } },
              renderFactorySlot('contextMenu.button', {
                target: { kind: 'session', value: { sessionId, displayTitle } },
                label: t('task.menu'),
                className: 'wc-icon-btn',
              }),
              (!archived || !managed) && typeof renderSlot === 'function'
                ? renderSlot('sidebar.workspaces.session.row.action', { sessionId, displayTitle })
                : null,
              archived && managed
                ? h(IconButton, {
                  label: t('task.delete'),
                  onClick: () => openTaskDeleteModal(sessionId, displayTitle, workspace.workspaceId),
                }, h(TrashIcon, { size: 15 }))
                : null,
            ),
            h('span', { className: 'wc-task-hover' }, renderSlotSafe('sidebar.session.row.hover', { sessionId })),
          )
        }

        const renderWorkspace = (workspace, taskMode = 'unarchived') => {
          const host = hostById.get(workspace.workspaceId)
          const expandedHere = expanded[workspace.workspaceId] ?? false
          const workspaceArchived = host?.archivedAt !== undefined && host?.archivedAt !== null
          const rawTasks = (host?.tasks ?? workspace.sessionIds.map(sessionId => ({
            sessionId,
            createdAt: null,
            branch: null,
            archived: archivedSet.has(sessionId),
          }))).filter(task => {
            const archived = archivedSet.has(task.sessionId)
            if (taskMode === 'all') return true
            if (taskMode === 'archived') return archived
            return !archived
          })
          // Running tasks stay pinned at the top; the rest follow the latest
          // activity time, matching the shipped browser instead of creation time.
          const tasks = rawTasks.map(task => {
            const summary = sessionList.byId[task.sessionId]
            const status = sessionStatus?.get(task.sessionId)
            const running = status?.running === true || (status?.running === undefined && summary?.running === true)
            const updatedAt = summary?.updatedAt ?? task.updatedAt ?? task.createdAt ?? null
            const updatedMs = typeof updatedAt === 'number' ? updatedAt : (Date.parse(updatedAt) || 0)
            const title = task.title ?? summary?.displayTitle ?? summary?.title ?? ''
            const mainTask = isMainTask(task, title)
            return { ...task, title, mainTask, running, updatedMs }
          }).sort(compareWorkspaceTasks)
          const archived = workspaceArchived
          // The archived tab also lists unarchived workspaces that still own
          // archived tasks. Treat those rows as archived too: no new-task "+"
          // and only the directory/cleanup menu actions.
          const archivedView = isArchivedWorkspaceView(workspaceArchived, taskMode)
          return h('div', { key: workspace.workspaceId, className: 'wc-workspace' },
            h('div', {
              className: `wc-workspace-row ${expandedHere ? 'wc-workspace-open' : ''} ${host?.managed === true ? 'wc-workspace-row-managed' : ''}`,
              role: 'treeitem',
              'aria-expanded': expandedHere,
              onClick: () => setExpanded(current => ({ ...current, [workspace.workspaceId]: !expandedHere })),
            },
              h(IconButton, {
                label: expandedHere ? t('workspace.collapse') : t('workspace.expand'),
                onClick: () => setExpanded(current => ({ ...current, [workspace.workspaceId]: !expandedHere })),
              }, h(ChevronIcon, { size: 14, open: expandedHere })),
              h('span', {
                className: 'wc-folder',
                role: 'img',
                'aria-label': host?.managed === true ? t('browser.managed') : t('browser.regular'),
                title: host?.managed === true ? t('browser.managed') : t('browser.regular'),
              }, host?.managed === true ? h(FishIcon, { size: 15 }) : h(FolderIcon, { size: 15 })),
              h('span', { className: 'wc-workspace-title' }, workspace.title),
              archived ? h('span', { className: 'wc-badge wc-badge-archived' }, t('workspace.archived')) : null,
              host?.pathMissing ? h('span', { className: 'wc-badge wc-badge-error' }, t('workspace.missing')) : null,
              h('span', { className: 'wc-workspace-actions', onClick: event => { event.stopPropagation() } },
                archivedView
                  ? null
                  : h(IconButton, {
                    label: t('workspace.newTask'),
                    onClick: () => startSession(workspace.workspaceId),
                  }, h(PlusIcon, { size: 15 })),
                h(IconButton, {
                  label: t('workspace.menu'),
                  onClick: event => {
                    event.stopPropagation()
                    if (menu?.workspaceId === workspace.workspaceId) { setMenu(null); return }
                    const rect = event.currentTarget.getBoundingClientRect()
                    setMenu({
                      workspaceId: workspace.workspaceId,
                      rect: { right: rect.right, bottom: rect.bottom, top: rect.top },
                    })
                  },
                }, h(MoreIcon, { size: 15 })),
              ),
            ),
            menu?.workspaceId === workspace.workspaceId ? h(Portal, null,
              h('div', { className: 'wc-menu-backdrop', onClick: () => setMenu(null) }),
              h('div', { className: 'wc-menu wc-menu-fixed', style: fixedMenuStyle(menu.rect), role: 'menu', onClick: event => event.stopPropagation() },
                h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openDirectory(workspace.workspaceId) } },
                  h(FolderIcon, { size: 14 }), t('workspace.openDirectory')),
                archivedView
                  ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openCleanupModal(workspace.workspaceId, workspace.title) } },
                    h(ArchiveIcon, { size: 14 }), t('browser.cleanupArchived'))
                  : h(React.Fragment, null,
                    host?.managed !== true && host?.taskBranches !== true
                      ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); void runEnableTaskBranches(workspace.workspaceId) } },
                        h(BranchIcon, { size: 14 }), t('workspace.enableTaskBranches'))
                      : null,
                    h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openWorkspaceModal('rename', workspace.workspaceId, workspace.title) } },
                      h(EditIcon, { size: 14 }), t('workspace.rename')),
                    h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); void handleVscode({ workspaceId: workspace.workspaceId }) } },
                      h(VscodeIcon, { size: 14 }), t('workspace.vscode')),
                    host?.managed === true
                      ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openWorkspaceModal('demote', workspace.workspaceId, workspace.title) } },
                        h(CloudIcon, { size: 14 }), t('browser.demote'))
                      : h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openWorkspaceModal('promote', workspace.workspaceId, workspace.title) } },
                        h(CloudIcon, { size: 14 }), t('browser.promote')),
                    host?.git?.remoteUrl === null || host?.git?.remoteUrl === undefined
                      ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openLink(workspace) } },
                        h(LinkIcon, { size: 14 }), t('browser.linkRepo'))
                      : null,
                    host?.managed === true && (host?.tasks ?? []).some(task => task.archivedAt !== undefined && task.archivedAt !== null)
                      ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openCleanupModal(workspace.workspaceId, workspace.title) } },
                        h(ArchiveIcon, { size: 14 }), t('browser.cleanupArchived'))
                      : null,
                    h('button', {
                      type: 'button', className: 'wc-menu-item wc-menu-danger',
                      onClick: () => {
                        setMenu(null)
                        if (host?.managed === true) openCloudDeleteModal(workspace.workspaceId, workspace.title, host.tasks?.length ?? 0)
                        else openWorkspaceModal('delete', workspace.workspaceId, workspace.title)
                      },
                    },
                      h(TrashIcon, { size: 14 }), t('workspace.delete')),
                  ),
              ),
            ) : null,
            expandedHere ? h('div', { className: 'wc-tasks', role: 'group' },
              tasks.length === 0
                ? h('div', { className: 'wc-tasks-empty' }, t('calendar.drawer.noTasks'))
                : tasks.map(task => renderTask(workspace, task.sessionId, task)),
            ) : null,
          )
        }

        if (!wide) {
          return h('div', { className: 'wc-rail' },
            h(IconButton, { label: t('browser.rail.calendar'), onClick: () => selectCalendar(null), className: 'wc-rail-btn' }, h(CalendarIcon, { size: 20 })),
            h(IconButton, { label: t('browser.rail.gitmap'), onClick: () => selectGitmap(null), className: 'wc-rail-btn' }, h(GitMapIcon, { size: 20 })),
            h(IconButton, { label: t('browser.rail.add'), onClick: () => { expandSidebar(); handleAdd() }, className: 'wc-rail-btn' }, h(PlusIcon, { size: 20 })),
            h(IconButton, { label: t('browser.rail.expand'), onClick: () => expandSidebar(), className: 'wc-rail-btn' }, h(FolderIcon, { size: 20 })),
          )
        }

        return h('div', { className: 'wc-browser' },
          h('div', { className: 'wc-browser-head' },
            h('div', { className: 'wc-browser-head-row' },
              h('div', { className: 'wc-browser-title' }, t('browser.title')),
              h('span', { className: 'wc-browser-count' }, visibleWorkspaceCount),
              h('span', { className: 'wc-spacer' }),
              h(IconButton, { label: t('browser.calendar'), onClick: () => selectCalendar(null) }, h(CalendarIcon, { size: 15 })),
              h(IconButton, { label: t('browser.gitmap'), onClick: () => selectGitmap(null) }, h(GitMapIcon, { size: 15 })),
              h(IconButton, { label: t('browser.add'), onClick: handleAdd, disabled: !flowAvailable }, h(PlusIcon, { size: 15 })),
              h(IconButton, { label: t('common.refresh'), onClick: () => { void refresh(); notify(t('toast.refreshed')) } }, h(RefreshIcon, { size: 15 })),
            ),
            h('input', {
              className: 'wc-search',
              type: 'search',
              value: query,
              placeholder: t('browser.search'),
              'aria-label': t('browser.search'),
              onChange: event => setQuery(event.target.value),
            }),
            h('div', { className: 'wc-browser-tabs', role: 'tablist', 'aria-label': t('browser.title') },
              h('button', {
                type: 'button',
                role: 'tab',
                'aria-selected': browserTab === 'unarchived',
                className: `wc-browser-tab wc-browser-tab-unarchived ${browserTab === 'unarchived' ? 'wc-browser-tab-active' : ''}`,
                onClick: () => setBrowserTab('unarchived'),
              }, t('browser.unarchived')),
              h('button', {
                type: 'button',
                role: 'tab',
                'aria-selected': browserTab === 'archived',
                className: `wc-browser-tab wc-browser-tab-archived ${browserTab === 'archived' ? 'wc-browser-tab-active' : ''}`,
                onClick: () => setBrowserTab('archived'),
              }, t('browser.archived')),
            ),
            calendar.error ? h('div', { className: 'wc-banner wc-banner-error' }, `${t('common.error')}: ${calendar.error}`) : null,
            !flowAvailable ? h('div', { className: 'wc-banner' }, t('browser.noPicker')) : null,
          ),
          h('div', { className: 'wc-browser-scroll', ref: sectionScroller?.bindScrollerRef },
            filtered.length === 0
              ? h(EmptyState, { t, onAdd: flowAvailable ? handleAdd : undefined })
              : browserTab === 'unarchived'
                ? h('div', { className: 'wc-browser-section' },
                  unarchivedFiltered.length === 0
                    ? h('div', { className: 'wc-browser-section-empty' }, t('browser.noUnarchived'))
                    : unarchivedFiltered.map(workspace => renderWorkspace(workspace, 'unarchived')),
                )
                : h(React.Fragment, null,
                  archivedFiltered.length > 0
                    ? h('div', { className: 'wc-browser-section' },
                      archivedFiltered.map(workspace => renderWorkspace(workspace, 'all')),
                    )
                    : null,
                  archivedTaskGroups.length > 0
                    ? h('div', { className: 'wc-browser-section' },
                      archivedTaskGroups.map(group => renderWorkspace(group.workspace, 'archived')),
                    )
                    : null,
                  archivedFiltered.length === 0 && archivedTaskGroups.length === 0
                    ? h('div', { className: 'wc-browser-section-empty' }, t('browser.noArchived'))
                    : null,
                ),
            h(CloudDirectoryFlow, {
              t,
              ...flowOwner,
              pickDirectory,
              inspectPath,
              prepareIntent,
              cloudRepos,
              createWorkspace,
              promoteWorkspace,
              standalone: false,
            }),
          ),
          h(Toast, { t }),
          h(VscodeMissing, { t }),
          h(Modal, {
            open: modal?.kind === 'rename',
            title: t('modal.renameWorkspace'),
            onClose: () => setModal(null),
            footer: h(React.Fragment, null,
              h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
              h(TextButton, {
                tone: 'primary',
                disabled: draft.trim() === '' || busy === 'rename',
                onClick: () => {
                  const workspaceId = modal.workspaceId
                  const title = draft.trim()
                  void runAction('rename', async () => {
                    try { await renameWorkspace(workspaceId, title); setModal(null); notify(t('toast.renamed')) } catch (error) { showError(error) }
                  })
                },
              }, t('common.save')),
            ),
          }, h('input', {
            className: 'wc-input', value: draft, autoFocus: true, 'aria-label': t('modal.workspaceName'),
            onChange: event => setDraft(event.target.value),
            onKeyDown: event => {
              if (event.key !== 'Enter' || draft.trim() === '') return
              const workspaceId = modal.workspaceId
              const title = draft.trim()
              void runAction('rename', async () => {
                try { await renameWorkspace(workspaceId, title); setModal(null); notify(t('toast.renamed')) } catch (error) { showError(error) }
              })
            },
          })),
          h(Modal, {
            open: modal?.kind === 'delete',
            title: t('modal.deleteWorkspace'),
            description: t('modal.deleteDesc', { name: modal?.title ?? '' }),
            onClose: () => setModal(null),
            footer: h(React.Fragment, null,
              h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
              h(TextButton, {
                tone: 'danger',
                disabled: busy === 'delete',
                onClick: () => {
                  const workspaceId = modal.workspaceId
                  void runAction('delete', async () => {
                    try { await deleteWorkspace(workspaceId); setModal(null); notify(t('toast.deleted')) } catch (error) { showError(error) }
                  })
                },
              }, t('common.delete')),
            ),
          }),
          h(TaskDeleteDialog, {
            t,
            open: modal?.kind === 'deleteTask',
            workspaceId: modal?.workspaceId,
            sessionId: modal?.sessionId,
            title: modal?.title,
            taskDeleteInfo,
            deleteTask,
            onClose: () => setModal(null),
            onDeleted: result => {
              setModal(null)
              if (result?.background === true) {
                if (typeof result.taskId === 'string') deleteAlertRef.current.add(result.taskId)
                notify(t('toast.taskDeleteStarted'))
                void refresh()
                return
              }
              const pending = []
              if (result?.remotePending) pending.push(t('toast.remoteCleanupPending'))
              if (result?.sessionDeletePending) pending.push(t('toast.sessionDeletePending'))
              if (pending.length > 0) notify(t('toast.taskDeletePartial', { message: pending.join(' / ') }), 'error')
              else notify(t('toast.taskDeleted'))
              void refresh()
            },
          }),
          h(CleanupDialog, {
            t,
            open: modal?.kind === 'cleanup',
            workspaceId: modal?.workspaceId,
            title: modal?.title,
            cleanupWorkspace,
            onClose: () => setModal(null),
            onDone: result => {
              setModal(null)
              if (result?.background === true) {
                if (typeof result.taskId === 'string') deleteAlertRef.current.add(result.taskId)
                notify(t('toast.cleanupStarted'))
                void refresh()
                return
              }
              const summary = result?.summary ?? {}
              if ((summary.failed ?? 0) > 0) notify(t('toast.cleanupPartial', { n: summary.failed }), 'error')
              else notify(t('toast.cleanupDone', { n: summary.deleted ?? 0 }))
              void refresh()
            },
          }),
          h(CloudDeleteDialog, {
            t,
            open: modal?.kind === 'deleteCloudWorkspace',
            workspaceId: modal?.workspaceId,
            title: modal?.title,
            taskCount: modal?.taskCount,
            deleteCloudWorkspace,
            onClose: () => setModal(null),
            onDone: () => {
              setModal(null)
              notify(t('toast.workspaceDeleted'))
              void refresh()
            },
          }),
          h(Modal, {
            open: modal?.kind === 'promote',
            title: t('modal.promoteWorkspace'),
            description: t('modal.promoteDesc', { name: modal?.title ?? '' }),
            onClose: () => setModal(null),
            footer: h(React.Fragment, null,
              h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
              modalRemote
                ? h(TextButton, {
                  tone: 'primary',
                  disabled: busy === `promote:${modal?.workspaceId}`,
                  onClick: () => { void runPromote(modal.workspaceId, { create: false, localOnly: false, origin: 'adopted', repoUrl: modalRemote }) },
                },
                  busy === `promote:${modal?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
                  busy === `promote:${modal?.workspaceId}` ? t('modal.promoting') : t('modal.promoteAdopt'))
                : null,
              !modalRemote && calendar.data?.config?.githubConfigured
                ? h(TextButton, {
                  tone: 'primary',
                  disabled: busy === `promote:${modal?.workspaceId}` || promoteDraft.trim() === '',
                  onClick: () => { void runPromote(modal.workspaceId, { create: true, origin: 'created', repoName: promoteDraft.trim() }) },
                },
                  busy === `promote:${modal?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
                  busy === `promote:${modal?.workspaceId}` ? t('modal.promoting') : t('modal.promoteCreate'))
                : null,
              !modalRemote
                ? h(TextButton, {
                  tone: calendar.data?.config?.githubConfigured ? 'default' : 'primary',
                  disabled: busy === `promote:${modal?.workspaceId}` || promoteDraft.trim() === '',
                  onClick: () => { void runPromote(modal.workspaceId, { create: false, localOnly: true, origin: 'adopted', repoName: promoteDraft.trim() }) },
                },
                  busy === `promote:${modal?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
                  busy === `promote:${modal?.workspaceId}` ? t('modal.promoting') : t('modal.promoteLocal'))
                : null,
            ),
          }, h(React.Fragment, null,
            !modalRemote
              ? h('label', { className: 'wc-flow-field' },
                h('span', null, t('modal.promoteRepoName')),
                h('input', {
                  className: 'wc-input',
                  value: promoteDraft,
                  placeholder: t('flow.repoNamePlaceholder'),
                  'aria-label': t('modal.promoteRepoName'),
                  onChange: event => setPromoteDraft(event.target.value),
                }),
                h('span', { className: 'wc-modal-note' }, t('modal.promoteRepoNameHint')),
              )
              : null,
            !modalRemote && !calendar.data?.config?.githubConfigured ? h('div', { className: 'wc-modal-note' }, t('modal.promoteNoToken')) : null,
          )),
          h(Modal, {
            open: modal?.kind === 'demote',
            title: t('modal.demoteWorkspace'),
            description: t('modal.demoteDesc', { name: modal?.title ?? '' }),
            onClose: () => setModal(null),
            footer: h(React.Fragment, null,
              h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
              h(TextButton, {
                tone: 'danger',
                disabled: busy === `demote:${modal?.workspaceId}`,
                onClick: () => { void runDemote(modal.workspaceId) },
              }, t('modal.confirm')),
            ),
          }),
          h(LinkRepoModal, {
            t,
            open: linkTarget !== null,
            workspace: linkTarget,
            repos: linkRepos.items,
            loading: linkRepos.loading,
            error: linkRepos.error,
            busy: linkTarget !== null && busy === `link:${linkTarget.workspaceId}`,
            onConfirm: repo => { void runLink(repo) },
            onClose: () => setLinkTarget(null),
          }),
          h(Modal, {
            open: branchTarget !== null,
            title: t('task.branch'),
            description: branchTarget?.displayTitle ?? '',
            onClose: () => setBranchTarget(null),
            footer: h(React.Fragment, null,
              h(TextButton, { onClick: () => setBranchTarget(null) }, t('modal.cancel')),
              h(TextButton, {
                tone: 'primary',
                disabled: draft.trim() === '' || busy === 'branch',
                onClick: () => {
                  const target = branchTarget
                  const branch = draft.trim()
                  void runAction('branch', async () => {
                    try {
                      await props.assignBranch(target.sessionId, branch)
                      setBranchTarget(null)
                      notify(t('toast.branchUpdated'))
                      void refresh()
                    } catch (error) { showError(error, `${t('toast.branchFailed')}: `) }
                  })
                },
              }, t('task.branchApply')),
            ),
          }, h('input', {
            className: 'wc-input', value: draft, autoFocus: true, list: 'wc-branches',
            placeholder: t('task.branchPlaceholder'), 'aria-label': t('task.branch'),
            onChange: event => setDraft(event.target.value),
            onKeyDown: event => {
              if (event.key !== 'Enter' || draft.trim() === '') return
              const target = branchTarget
              const branch = draft.trim()
              void runAction('branch', async () => {
                try {
                  await props.assignBranch(target.sessionId, branch)
                  setBranchTarget(null)
                  notify(t('toast.branchUpdated'))
                  void refresh()
                } catch (error) { showError(error, `${t('toast.branchFailed')}: `) }
              })
            },
          }), h('datalist', { id: 'wc-branches' },
            ((hostById.get(workspaces.find(item => item.sessionIds.includes(branchTarget?.sessionId))?.workspaceId)?.branches) ?? []).map(branch => h('option', { key: branch, value: branch })),
          )),
        )
      }

      return {
        CloudDirectoryFlow,
        CloudDirectoryFlowInner,
        LinkRepoModal,
        fixedMenuStyle,
        isArchivedWorkspaceView,
        isMainTask,
        mainTaskDisplayTitle,
        compareWorkspaceTasks,
        WorkspaceBrowser,
        WorkspaceBrowserInner,
      }
    },
  })
})()
