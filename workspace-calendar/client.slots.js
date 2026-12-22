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

      /** Measure the central chat column relative to the shell overlay layer. */
      function useChatPaneRect(active) {
        const [rect, setRect] = React.useState(null)
        React.useLayoutEffect(() => {
          if (!active || typeof document === 'undefined') {
            setRect(null)
            return undefined
          }
          const layer = document.querySelector('[data-shell-overlay]')
          const frame = layer?.parentElement
          const center = frame?.children?.[1]
          if (frame === undefined || frame === null || center === undefined) {
            setRect(null)
            return undefined
          }
          const update = () => {
            const frameRect = frame.getBoundingClientRect()
            const centerRect = center.getBoundingClientRect()
            const next = {
              left: centerRect.left - frameRect.left,
              top: centerRect.top - frameRect.top,
              width: centerRect.width,
              height: centerRect.height,
            }
            setRect(current => {
              if (current !== null
                && current.left === next.left
                && current.top === next.top
                && current.width === next.width
                && current.height === next.height) return current
              return next
            })
          }
          update()
          const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null
          observer?.observe(frame)
          observer?.observe(center)
          window.addEventListener('resize', update)
          return () => {
            observer?.disconnect()
            window.removeEventListener('resize', update)
          }
        }, [active])
        return rect
      }

      /**
       * Cover the current task chat until the task has been initialized. Merely
       * opening a new task chat never checks out a branch; the overlay is the
       * single explicit place to start initialization.
       */
      function TaskInitOverlay(props) {
        const { t, currentSessionStore } = props
        const snapshot = useStore(stateStore)
        const sessionId = useStore(currentSessionStore)
        const [busy, setBusy] = React.useState(false)
        React.useEffect(() => {
          if (sessionId !== undefined && sessionId !== null && sessionId !== '') void refreshState()
        }, [sessionId])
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
        const status = task?.prepare?.status
        const initializing = status === 'queued' || status === 'running'
        const visible = status === 'idle' || initializing || status === 'failed' || status === 'cancelled'
        const rect = useChatPaneRect(visible)
        if (!visible) return null
        const retry = status === 'failed' || status === 'cancelled'
        const label = retry ? t('task.initializeRetry') : t('task.initialize')
        const style = rect === null
          ? { position: 'absolute', inset: 0 }
          : { position: 'absolute', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` }
        const start = () => {
          if (busy || initializing || sessionId === undefined || sessionId === null) return
          setBusy(true)
          void api('prepare-retry', { sessionId }).then(() => {
            notify(t('toast.initializeStarted'))
            void refreshState()
          }).catch(error => {
            showError(error, `${t('toast.initializeFailed')}: `)
          }).finally(() => {
            setBusy(false)
          })
        }
        return h('div', {
          className: 'wc-init-mask',
          style,
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('task.initTitle'),
        },
          h('div', { className: 'wc-init-mask-card' },
            h('div', { className: 'wc-init-mask-title' }, t('task.initTitle')),
            h('div', { className: 'wc-init-mask-desc' }, t('task.initDesc')),
            task.prepare?.error ? h('div', { className: 'wc-init-mask-error' }, task.prepare.error) : null,
            initializing
              ? h('div', { className: 'wc-init-mask-status' }, h(Spinner, { size: 16 }), h('span', null, t('task.initializing')))
              : h(TextButton, { tone: 'primary', disabled: busy, onClick: start },
                busy ? h(Spinner, { size: 12 }) : null,
                busy ? t('task.initializing') : label),
          ),
        )
      }

      return {
        CalendarPanelIcon,
        GitMapPanelIcon,
        VscodeRowButton,
        TaskInitOverlay,
      }
    },
  })
})()
