/**
 * Small slot components (panel icons and the VS Code row action).
 *
 * Chunk of the workspace calendar Client half. Registered as a package-local
 * module by the module system and loaded from client.js.
 */
(function () {
  const PLUGIN_NAME = 'dsh-dafeiyu-workspace'

  window.__ModuleLoader__.load({
    id: PLUGIN_NAME,
    chunk: 'client.slots.js',
    deps: ['./client.runtime.js'],
    factory(require) {
      const runtime = require('./client.runtime.js')
      const {
        React, h, stateStore, useStore, api, refreshState, vscodeMissingStore, notify, showError,
        CalendarIcon, VscodeIcon, GitMapIcon, IconButton, TextButton, Spinner,
      } = runtime

      /* ------------------------------------------------------------------ */
      /* Slot components                                                    */
      /* ------------------------------------------------------------------ */

      function CalendarPanelIcon({ size = 16 }) {
        return h(CalendarIcon, { size })
      }

      function GitMapPanelIcon({ size = 16 }) {
        return h(GitMapIcon, { size })
      }

      function VscodeRowButton(props) {
        const { sessionId, displayTitle, openVscode, t } = props
        return h(IconButton, {
          label: `${t('task.vscode')}: ${displayTitle ?? sessionId}`,
          onClick: () => {
            void openVscode({ sessionId }).then(() => notify(t('toast.vscodeOpened'))).catch(error => {
              if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message })
              else showError(error, `${t('toast.vscodeFailed')}: `)
            })
          },
        }, h(VscodeIcon, { size: 15 }))
      }

      /** Explicit initialization for a new task chat: no checkout happens until this is clicked. */
      function InitializeTaskButton(props) {
        const { t, sessionId } = props
        const snapshot = useStore(stateStore)
        const [busy, setBusy] = React.useState(false)
        React.useEffect(() => { void refreshState() }, [sessionId])
        let task
        for (const workspace of snapshot.data?.workspaces ?? []) {
          for (const item of workspace.tasks ?? []) {
            if (String(item.sessionId) === String(sessionId) || String(item.currentSessionId) === String(sessionId)) {
              task = item
              break
            }
          }
          if (task !== undefined) break
        }
        if (task === undefined) return null
        const status = task.prepare?.status
        if (status === 'idle' || status === 'failed' || status === 'cancelled') {
          const label = status === 'idle' ? t('task.initialize') : t('task.initializeRetry')
          return h(TextButton, {
            tone: 'primary',
            className: 'wc-init-btn',
            disabled: busy,
            title: task.prepare?.error ?? label,
            onClick: () => {
              if (busy) return
              setBusy(true)
              void api('prepare-retry', { sessionId }).then(() => {
                notify(t('toast.initializeStarted'))
                void refreshState()
              }).catch(error => {
                showError(error, `${t('toast.initializeFailed')}: `)
              }).finally(() => {
                setBusy(false)
              })
            },
          }, busy ? h(Spinner, { size: 12 }) : null, busy ? t('task.initializing') : label)
        }
        if (status === 'queued' || status === 'running') {
          return h('span', { className: 'wc-init-status' }, h(Spinner, { size: 12 }), t('task.preparing'))
        }
        return null
      }

      return {
        CalendarPanelIcon,
        GitMapPanelIcon,
        VscodeRowButton,
        InitializeTaskButton,
      }
    },
  })
})()
