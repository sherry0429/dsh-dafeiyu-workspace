/* rev: diagnostics-2 */
/**
 * Git workspace calendar — Client entry point.
 *
 * The implementation is split into package-local chunks: locale (dictionary data),
 * runtime (shared stores/request helpers/primitives), browser, calendar, gitmap,
 * config, slots and styles. This file only loads them and wires the apply function.
 */
(function () {
  const PLUGIN_NAME = 'dsh-dafeiyu-workspace'

  window.__ModuleLoader__.load({
    id: PLUGIN_NAME,
    // Must list every chunk this factory require()s synchronously. The module
    // system downloads the whole list before it runs the factory.
    deps: [
      './client.runtime.js',
      './client.locale.js',
      './client.browser.js',
      './client.calendar.js',
      './client.gitmap.js',
      './client.config.js',
      './client.slots.js',
      './client.styles.js',
    ],
    factory(require) {
      const runtime = require('./client.runtime.js')
      const {
        NS, PANEL_ID, GITMAP_PANEL_ID, API, temporaryRestoreStore, selectionStore, showError,
        setRequestFailureFormatter, requestJson, api, postApi, reportClientDiagnostic, refreshState, startPolling,
        stopPolling, newRequestId,
      } = runtime

      const { dictionaries } = require('./client.locale.js')
      const {
        CloudDirectoryFlow,
        WorkspaceBrowser,
      } = require('./client.browser.js')
      const {
        ChatUserEditAction,
        ChatClearButton,
        CalendarPanel,
      } = require('./client.calendar.js')
      const {
        GitMapPanel,
      } = require('./client.gitmap.js')
      const {
        ConfigForm,
      } = require('./client.config.js')
      const {
        CalendarPanelIcon,
        GitMapPanelIcon,
        VscodeRowButton,
        TaskInitOverlay,
      } = require('./client.slots.js')
      const {
        CSS,
      } = require('./client.styles.js')

      reportClientDiagnostic('factory-ok')

      return {
        inject: ['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace', 'layout'],
        apply(ctx) {
          try {
          reportClientDiagnostic('apply-start')
          ctx.effect(() => ctx.locale.register(NS, dictionaries), 'workspace-calendar: dictionaries')
          const t = ctx.locale.bind(NS)
          setRequestFailureFormatter(({ method, url, detail }) => t('api.requestFailed', { method, url, detail }))

          ctx.effect(() => {
            const style = document.createElement('style')
            style.setAttribute('data-dsh-workspace-calendar', '')
            style.textContent = CSS
            document.head.appendChild(style)
            return () => { style.remove() }
          }, 'workspace-calendar: styles')

          const refresh = () => refreshState()

          // DSH cannot keep an archived Session open: its navigation watcher
          // clears the main view when the selected Session is archived. Restore
          // the Session only while it is being viewed, then archive it again when
          // the user moves on so the archive list stays intact.
          let temporaryRestoredSessionId = null
          let releasingTemporaryRestore = false
          let openingTemporaryRestore = false

          const currentMainSessionId = () => {
            const snapshot = ctx.sessions?.list?.getSnapshot()
            if (snapshot === undefined) return undefined
            return Object.values(snapshot.byId ?? {}).find(row => (row.retainedBy?.mainView ?? 0) > 0)?.id
          }

          // Read the Session currently shown in the conversation area. `current`
          // is available for blank new chats as well as retained viewer rows.
          const currentSessionStore = {
            getSnapshot: () => {
              try {
                const snapshot = ctx.sessions?.list?.getSnapshot?.()
                if (snapshot === undefined || snapshot === null) return null
                const main = Object.values(snapshot.byId ?? {}).find(row => (row.retainedBy?.mainView ?? 0) > 0)
                return main?.id ?? snapshot.current ?? null
              } catch { return null }
            },
            subscribe: listener => {
              try {
                if (typeof ctx.sessions?.list?.subscribe === 'function') return ctx.sessions.list.subscribe(listener)
              } catch { /* fall back to silent unsubscribe */ }
              return () => {}
            },
          }

          const releaseTemporaryRestore = async () => {
            if (temporaryRestoredSessionId === null || releasingTemporaryRestore) return
            releasingTemporaryRestore = true
            const sessionId = temporaryRestoredSessionId
            temporaryRestoredSessionId = null
            temporaryRestoreStore.set(null)
            try {
              await ctx.workspaces.archiveSession(sessionId)
            } catch (_error) {
              // A running task stays unarchived; it can be archived after it settles.
            } finally {
              releasingTemporaryRestore = false
            }
          }

          const openTask = async (sessionId, archived) => {
            if (archived) {
              if (temporaryRestoredSessionId !== null && temporaryRestoredSessionId !== sessionId) {
                await releaseTemporaryRestore()
              }
              if (temporaryRestoredSessionId !== sessionId) {
                openingTemporaryRestore = true
                temporaryRestoredSessionId = sessionId
                temporaryRestoreStore.set(sessionId)
                try {
                  await ctx.workspaces.unarchiveSession(sessionId)
                } catch (error) {
                  temporaryRestoredSessionId = null
                  temporaryRestoreStore.set(null)
                  showError(error)
                } finally {
                  openingTemporaryRestore = false
                }
              }
            } else if (temporaryRestoredSessionId !== null) {
              await releaseTemporaryRestore()
            }
            ctx.layout.selectPanel(null)
            ctx.uiWorkspace.openSession(sessionId)
          }

          const archiveTask = async sessionId => {
            if (temporaryRestoredSessionId === sessionId) {
              temporaryRestoredSessionId = null
              temporaryRestoreStore.set(null)
            }
            await ctx.workspaces.archiveSession(sessionId, { stopActivity: true })
          }

          const restoreTask = async sessionId => {
            if (temporaryRestoredSessionId === sessionId) {
              temporaryRestoredSessionId = null
              temporaryRestoreStore.set(null)
            }
            await ctx.workspaces.unarchiveSession(sessionId)
          }

          ctx.effect(() => {
            const sessions = ctx.sessions?.list
            if (sessions === undefined) return undefined
            return sessions.subscribe(() => {
              if (temporaryRestoredSessionId === null || openingTemporaryRestore) return
              if (currentMainSessionId() === temporaryRestoredSessionId) return
              void releaseTemporaryRestore()
            })
          }, 'workspace-calendar: temporary restore cleanup')
          const openVscode = async params => {
            const result = await api('open', params)
            return result
          }
          const assignBranch = async (sessionId, branch) => api('branch', { sessionId, branch })
          const archiveWorkspace = async workspaceId => api('archive', { workspaceId })
          const restoreWorkspace = async workspaceId => api('restore', { workspaceId })
          const syncWorkspace = async workspaceId => api('sync', { workspaceId })
          const syncStart = workspaceId => api('sync-start', { workspaceId })
          const cancelBackgroundTask = taskId => api('background-cancel', { taskId })
          const retryPrepare = sessionId => api('prepare-retry', { sessionId })
          const completeTask = (sessionId, options = {}) => postApi('complete-task', {
            sessionId,
            ...(options.dryRun === true ? { dryRun: true } : {}),
            ...(options.confirmDirty === true ? { confirmDirty: true } : {}),
            ...(typeof options.commitPlanToken === 'string' && options.commitPlanToken !== '' ? { commitPlanToken: options.commitPlanToken } : {}),
            ...(typeof options.requestId === 'string' && options.requestId !== '' ? { requestId: options.requestId } : {}),
          })
          const archiveTaskFinal = (sessionId, options = {}) => postApi('archive-task-final', {
            sessionId,
            ...(options.discardUnmerged === true ? { discardUnmerged: true } : {}),
            ...(typeof options.requestId === 'string' && options.requestId !== '' ? { requestId: options.requestId } : {}),
          })
          const archiveWorkspaceFinal = (workspaceId, options = {}) => postApi('archive-workspace-final', {
            workspaceId,
            ...(options.discardBranches === true ? { discardBranches: true } : {}),
            ...(typeof options.requestId === 'string' && options.requestId !== '' ? { requestId: options.requestId } : {}),
          })
          const previewArchiveTask = sessionId => postApi('preview-archive-task', { sessionId })
          const previewArchiveWorkspace = workspaceId => postApi('preview-archive-workspace', { workspaceId })
          const setWorkspaceAutoReview = (workspaceId, enabled) => postApi('set-auto-review', {
            workspaceId,
            enabled: enabled === true,
            requestId: newRequestId(),
          })
          const enableTaskBranches = (workspaceId, options = {}) => postApi('enable-task-branches', {
            workspaceId, initialize: options.initialize === true,
          })
          const todoSave = input => postApi('todo-save', input)
          const todoDelete = input => postApi('todo-delete', input)
          const todoSync = requestId => postApi('todo-sync', typeof requestId === 'string' && requestId !== '' ? { requestId } : {})
          const todoConvert = input => postApi('todo-convert', input)
          const todoResolveConflict = input => postApi('todo-resolve-conflict', {
            ...(input ?? {}),
            requestId: typeof input?.requestId === 'string' && input.requestId !== '' ? input.requestId : newRequestId(),
          })
          const retryReview = sessionId => postApi('retry-review', { sessionId, requestId: newRequestId() })
          const taskDeleteInfo = sessionId => api('task-delete', { sessionId, dryRun: '1' })
          const deleteTask = (sessionId, options = {}) => api('task-delete', {
            sessionId,
            force: options.force ? '1' : undefined,
          })
          const cleanupWorkspace = (workspaceId, options = {}) => api('cleanup', {
            workspaceId,
            scope: 'archived',
            force: options.force ? '1' : undefined,
            dryRun: options.dryRun ? '1' : undefined,
          })
          const deleteCloudWorkspace = async (workspaceId, mode) => {
            if (mode === 'revert') {
              await demoteWorkspace(workspaceId, { deleteRepo: false })
              await ctx.workspaces.delete(workspaceId)
              return { mode, deleted: true }
            }
            if (mode === 'cleanup') {
              const archive = await archiveWorkspace(workspaceId)
              if ((archive?.failures?.length ?? 0) > 0) {
                throw new Error(`archive failed for ${archive.failures.length} task(s)`)
              }
              const cleanup = await cleanupWorkspace(workspaceId, { force: true })
              if ((cleanup?.summary?.failed ?? 0) > 0) {
                throw new Error(`cleanup failed for ${cleanup.summary.failed} task(s)`)
              }
              await ctx.workspaces.delete(workspaceId)
              return { mode, deleted: true, cleanup }
            }
            throw new Error(`unknown workspace delete mode: ${mode}`)
          }
          const loadConfig = async () => {
            const result = await api('config')
            return result.config
          }
          const saveConfig = async values => {
            const body = await requestJson(`${API}/config`, {
              method: 'POST',
              headers: { 'content-type': 'application/json', accept: 'application/json' },
              body: JSON.stringify(values),
            })
            return body.config
          }
          const selectCalendar = workspaceId => {
            if (workspaceId !== undefined && workspaceId !== null) selectionStore.set({ workspaceId })
            ctx.layout.selectPanel(PANEL_ID)
          }
          const selectGitmap = workspaceId => {
            if (workspaceId !== undefined && workspaceId !== null) selectionStore.set({ workspaceId })
            ctx.layout.selectPanel(GITMAP_PANEL_ID)
          }
          const promoteWorkspace = (workspaceId, intent = {}) => api('promote', {
            workspaceId,
            create: intent.create ? '1' : undefined,
            localOnly: intent.localOnly ? '1' : undefined,
            repoUrl: intent.repoUrl,
            repoFullName: intent.repoFullName,
            repoName: intent.repoName,
            origin: intent.origin,
          })
          const demoteWorkspace = (workspaceId, options = {}) => api('demote', {
            workspaceId,
            deleteRepo: options.deleteRepo === false ? '0' : undefined,
          })
          const linkWorkspace = (workspaceId, repo) => api('link', {
            workspaceId,
            repoUrl: repo.cloneUrl ?? repo.url,
            repoFullName: repo.fullName,
            repoName: repo.name,
            origin: repo.origin ?? (repo.createdByPlugin === true ? 'created' : 'adopted'),
          })
          const cloudRepos = () => api('repos')
          const pickDirectory = () => ctx.uiWorkspace.pickDirectory()
          const inspectPath = input => api('inspect', { path: input.path })
          const prepareIntent = intent => api('prepare', {
            path: intent.path,
            mode: intent.mode,
            create: intent.create ? '1' : undefined,
            localOnly: intent.localOnly ? '1' : undefined,
            repoUrl: intent.repoUrl,
            repoFullName: intent.repoFullName,
            repoName: intent.repoName,
            origin: intent.origin,
          })

          const flowSource = {
            getSnapshot: () => ctx.slots.entries('sidebar.workspaces.directoryFlow').length > 0,
            subscribe: listener => ctx.slots.subscribe('sidebar.workspaces.directoryFlow', listener),
          }

          const browserInjected = () => ({
            openTask,
            startSession: workspaceId => { ctx.uiWorkspace.startSession(workspaceId) },
            createWorkspace: input => ctx.workspaces.create(input),
            renameWorkspace: (workspaceId, title) => ctx.workspaces.rename(workspaceId, title),
            deleteWorkspace: workspaceId => ctx.workspaces.delete(workspaceId),
            archiveWorkspace,
            restoreWorkspace,
            archiveTask,
            restoreTask,
            deleteTask,
            cleanupWorkspace,
            deleteCloudWorkspace,
            taskDeleteInfo,
            syncWorkspace,
            syncStart,
            openVscode,
            selectCalendar,
            selectGitmap,
            refresh,
            assignBranch,
            retryPrepare,
            completeTask,
            archiveTaskFinal,
            archiveWorkspaceFinal,
            previewArchiveTask,
            previewArchiveWorkspace,
            setWorkspaceAutoReview,
            retryReview,
            enableTaskBranches,
            promoteWorkspace,
            demoteWorkspace,
            linkWorkspace,
            cloudRepos,
            pickDirectory,
            inspectPath,
            prepareIntent,
            hooks: { directoryFlow: flowSource },
          })

          // Register this first so the runner's per-package priority counter has
          // moved on before the browser replaces the shipped occupant. The
          // dynamic runner assigns priorities from 0 downward; registering the
          // browser first would collide with the shipped occupant at 0.
          ctx.slots.inject('sidebar.workspaces.session.row.action', () => ctx.slots.register({
            name: 'sidebar.workspaces.session.row.action',
            id: 'workspace-calendar.vscode',
            order: 300,
            locale: NS,
            inject: () => ({ openVscode }),
          }, VscodeRowButton))

          // The shipped ui-workspace entry already declares the browser's child
          // slots (directoryFlow, session row action, leading/trailing/hover).
          // A replacing occupant must not declare them again: the slot core
          // rejects an already-declared child slot instead of transferring it.
          ctx.slots.inject('sidebar.workspaces', () => ctx.slots.register({
            name: 'sidebar.workspaces',
            priority: -1,
            locale: NS,
            inject: browserInjected,
          }, WorkspaceBrowser))

          // Replace the shipped directory picker occupant so the add-workspace
          // interaction offers a regular or a cloud workspace. The same occupant
          // serves the sidebar, the new-session hero, and the reusable picker.
          const directoryFlowInjected = () => ({
            pickDirectory,
            inspectPath,
            prepareIntent,
            cloudRepos,
            createWorkspace: input => ctx.workspaces.create(input),
            promoteWorkspace,
          })
          for (const slotName of ['sidebar.workspaces.directoryFlow', 'conversation.hero.workspace.directoryFlow', 'workspace.picker.directoryFlow']) {
            ctx.slots.inject(slotName, () => ctx.slots.register({
              name: slotName,
              priority: -1,
              locale: NS,
              inject: directoryFlowInjected,
            }, CloudDirectoryFlow))
          }

          ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 15,
            locale: NS,
            label: () => t('panel.title'),
          }, CalendarPanelIcon))

          ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist',
            id: GITMAP_PANEL_ID,
            order: 16,
            locale: NS,
            label: () => t('panel.gitmap'),
          }, GitMapPanelIcon))

          ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: GITMAP_PANEL_ID,
            locale: NS,
            inject: () => ({
              openVscode,
              startSession: workspaceId => { ctx.uiWorkspace.startSession(workspaceId) },
              pickDirectory,
              createWorkspace: input => ctx.workspaces.create(input),
              syncStart,
              cancelBackgroundTask,
              retryPrepare,
              refresh,
            }),
          }, GitMapPanel))

          ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            locale: NS,
            inject: () => ({
              openTask,
              openVscode,
              archiveWorkspace,
              restoreWorkspace,
              syncWorkspace,
              syncStart,
              assignBranch,
              retryPrepare,
              refresh,
              selectCalendar,
              startSession: workspaceId => { ctx.uiWorkspace.startSession(workspaceId) },
              archiveTask: async sessionId => { await ctx.workspaces.archiveSession(sessionId, { stopActivity: true }) },
              restoreTask: async sessionId => { await ctx.workspaces.unarchiveSession(sessionId) },
              deleteTask,
              taskDeleteInfo,
              pickDirectory,
              todoSave,
              todoDelete,
              todoSync,
              todoConvert,
              todoResolveConflict,
              retryReview,
              archiveTaskFinal,
              previewArchiveTask,
            }),
          }, CalendarPanel))

          // The Plugin Manager renders plugins.row.config only for rows whose
          // bundle registers a component for the exact `<package>#<row>` key.
          ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
            name: 'plugins.row.config',
            key: `${PLUGIN_NAME}#workspace-calendar`,
            locale: NS,
            inject: () => ({ loadConfig, saveConfig, refresh }),
          }, ConfigForm))

          ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
            name: 'conversation.session.header.utilities',
            id: 'workspace-calendar.clear-chat',
            order: 200,
            locale: NS,
            inject: () => ({
              openSession: sessionId => ctx.uiWorkspace.openSession(sessionId),
              refresh,
            }),
          }, ChatClearButton))

          ctx.slots.inject('shell.overlay', () => ctx.slots.register({
            name: 'shell.overlay',
            id: 'workspace-calendar.task-init-overlay',
            order: 50,
            locale: NS,
            inject: () => ({ currentSessionStore }),
          }, TaskInitOverlay))

          ctx.slots.inject('conversation.chat.user-actions', () => ctx.slots.register({
            name: 'conversation.chat.user-actions',
            id: 'workspace-calendar.edit-user-message',
            order: 200,
            locale: NS,
            inject: () => ({
              openSession: sessionId => ctx.uiWorkspace.openSession(sessionId),
              refresh,
            }),
          }, ChatUserEditAction))

          startPolling()
          ctx.effect(() => () => { stopPolling() }, 'workspace-calendar: polling')
          reportClientDiagnostic('apply-ok')
          } catch (error) {
            reportClientDiagnostic(`apply-error: ${String(error?.stack ?? error)}`)
            throw error
          }
        },
      }
    },
  })
})()
