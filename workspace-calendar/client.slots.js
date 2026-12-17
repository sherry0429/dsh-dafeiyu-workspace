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
        h, vscodeMissingStore, notify, showError, CalendarIcon, VscodeIcon, GitMapIcon, IconButton,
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

      return {
        CalendarPanelIcon,
        GitMapPanelIcon,
        VscodeRowButton,
      }
    },
  })
})()
