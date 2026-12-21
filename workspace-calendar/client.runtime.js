/**
 * Shared runtime for every workspace calendar Client chunk: stores, the request
 * helpers, formatting, icons and primitive UI.
 *
 * Chunk of the workspace calendar Client half. Registered as a package-local
 * module by the module system and loaded from client.js.
 */
(function () {
  const PLUGIN_NAME = 'dsh-dafeiyu-workspace'

  window.__ModuleLoader__.load({
    id: PLUGIN_NAME,
    chunk: 'client.runtime.js',
    deps: [],
    factory(require) {
      const React = require('react')
      const h = React.createElement
      let ReactDOM
      try { ReactDOM = require('react-dom') } catch (_ignored) { ReactDOM = undefined }
      const NS = 'workspaceCalendar'
      const PANEL_ID = 'workspace-calendar'
      const GITMAP_PANEL_ID = 'workspace-gitmap'
      const API = '/api/workspace-calendar'
      const STAR_URL = 'https://github.com/sherry0429/dsh-dafeiyu-workspace'
      reportClientDiagnostic('factory-start')

      /* ------------------------------------------------------------------ */
      /* Shared stores and API                                              */
      /* ------------------------------------------------------------------ */

      function createStore(initial) {
        let value = initial
        const listeners = new Set()
        return {
          getSnapshot: () => value,
          subscribe: listener => {
            listeners.add(listener)
            return () => { listeners.delete(listener) }
          },
          set: next => {
            value = typeof next === 'function' ? next(value) : next
            for (const listener of [...listeners]) listener()
          },
        }
      }

      const stateStore = createStore({ status: 'loading', data: null, error: null, updatedAt: 0 })
      const temporaryRestoreStore = createStore(null)
      const gitmapSnapshotCache = { data: null }
      const selectionStore = createStore({ workspaceId: null })
      const toastStore = createStore(null)
      const vscodeMissingStore = createStore({ open: false, message: '' })
      const flowIntentStore = createStore(null)
      const poll = { timer: null, inFlight: false }

      function notify(text, tone = 'success') {
        toastStore.set({ text, tone, seq: Date.now() + Math.random() })
      }

      function showError(error, prefix) {
        const message = error instanceof Error ? error.message : String(error)
        notify(prefix === undefined ? message : `${prefix}${message}`, 'error')
      }

      function syncResultMessage(t, result) {
        const branches = result?.branches ?? []
        const ok = branches.filter(item => item.ok).length
        if (ok > 0) return { text: t('toast.synced', { n: ok }), tone: 'success' }
        const failure = branches.find(item => !item.ok)
        return { text: t('toast.syncFailed', { message: failure?.error ?? t('common.unknown') }), tone: 'error' }
      }

      let requestFailureFormatter = null
      /** Let the apply scope localize HTTP failures once the locale service is bound. */
      function setRequestFailureFormatter(formatter) {
        requestFailureFormatter = typeof formatter === 'function' ? formatter : null
      }
      function requestFailMessage(method, url, detail) {
        if (requestFailureFormatter !== null) return requestFailureFormatter({ method, url, detail })
        return `Request ${method} ${url} failed: ${detail}`
      }
      /** Stable per logical write; reusing it while retrying makes the host replay the first result. */
      function newRequestId() {
        try {
          if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
        } catch { /* fall through to the non-crypto fallback */ }
        return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
      }
      /**
       * One fetch path for every plugin API call. A failed request always names
       * the method and URL it tried, so a bare "405" is never the whole story.
       */
      async function requestJson(url, init) {
        const method = String(init?.method ?? 'GET').toUpperCase()
        let response
        try {
          response = await fetch(url, init)
        } catch (error) {
          const wrapped = new Error(requestFailMessage(method, url, error instanceof Error ? error.message : String(error)))
          wrapped.code = 'network-error'
          wrapped.url = url
          throw wrapped
        }
        let body
        try { body = await response.json() } catch { body = undefined }
        if (!response.ok || body?.ok === false) {
          const detail = body?.error?.message
          const statusDetail = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`
          const error = new Error(requestFailMessage(method, url, detail === undefined || detail === null || detail === '' ? statusDetail : `${statusDetail} — ${String(detail)}`))
          error.code = body?.error?.code ?? `http-${response.status}`
          error.status = response.status
          error.url = url
          throw error
        }
        return body
      }

      async function api(action, params = {}) {
        const search = new URLSearchParams()
        for (const [key, value] of Object.entries(params)) {
          if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
        }
        return requestJson(`${API}/${action}${search.size > 0 ? `?${search.toString()}` : ''}`, {
          headers: { accept: 'application/json' },
          cache: 'no-store',
        })
      }

      async function postApi(action, payload = {}) {
        return requestJson(`${API}/${action}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          cache: 'no-store',
          body: JSON.stringify(payload ?? {}),
        })
      }

      function reportClientDiagnostic(message) {
        try {
          void fetch(`${API}/client-error`, { method: 'POST', body: String(message ?? '').slice(0, 8000), cache: 'no-store' })
        } catch (_ignored) { /* diagnostics only */ }
      }

      async function refreshState() {
        if (poll.inFlight) return
        poll.inFlight = true
        try {
          const data = await api('state')
          stateStore.set({ status: 'ready', data, error: null, updatedAt: Date.now() })
        } catch (error) {
          stateStore.set(current => ({
            status: current.data === null ? 'error' : 'ready',
            data: current.data,
            error: error instanceof Error ? error.message : String(error),
            updatedAt: Date.now(),
          }))
        } finally {
          poll.inFlight = false
        }
      }

      function startPolling() {
        if (poll.timer !== null) return
        void refreshState()
        poll.timer = setInterval(() => { void refreshState() }, 5_000)
      }

      function stopPolling() {
        if (poll.timer !== null) clearInterval(poll.timer)
        poll.timer = null
      }

      function useStore(store) {
        return React.useSyncExternalStore(store.subscribe, store.getSnapshot)
      }

      /* ------------------------------------------------------------------ */
      /* Formatting                                                         */
      /* ------------------------------------------------------------------ */

      function pad2(value) { return String(value).padStart(2, '0') }

      function formatDateTime(value) {
        if (value === undefined || value === null || value === '') return ''
        const date = new Date(value)
        if (Number.isNaN(date.getTime())) return String(value)
        return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
      }

      function formatDate(value) {
        if (value === undefined || value === null || value === '') return ''
        const date = new Date(value)
        if (Number.isNaN(date.getTime())) return String(value)
        return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
      }

      function daysInMonth(year, month) {
        return new Date(year, month + 1, 0).getDate()
      }

      function sameDay(a, b) {
        return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
      }

      /* ------------------------------------------------------------------ */
      /* Icons                                                              */
      /* ------------------------------------------------------------------ */

      function iconBase(children, props = {}) {
        return h('svg', {
          viewBox: '0 0 24 24',
          width: props.size ?? 16,
          height: props.size ?? 16,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          ...props,
        }, children)
      }

      function CalendarIcon(props) {
        return iconBase([
          h('rect', { key: 'a', x: 3, y: 5, width: 18, height: 16, rx: 3 }),
          h('path', { key: 'b', d: 'M8 3v4M16 3v4M3 10h18' }),
          h('path', { key: 'c', d: 'M8 14h3v3H8z' }),
        ], props)
      }

      function FolderIcon(props) {
        return iconBase([
          h('path', { key: 'a', d: 'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }),
        ], props)
      }

      function FishIcon(props) {
        return iconBase([
          h('path', { key: 'a', d: 'M2.8 12c2.9-4.2 6.4-5.7 9.8-4.4 2 .8 3.8 2.3 5.2 4.4-1.4 2.1-3.2 3.6-5.2 4.4-3.4 1.3-6.9-.2-9.8-4.4Z' }),
          h('path', { key: 'b', d: 'm17.8 12 3.4-3.4v6.8L17.8 12Z' }),
          h('circle', { key: 'c', cx: 7.8, cy: 11, r: .9, fill: 'currentColor', stroke: 'none' }),
        ], props)
      }

      function TodoListIcon(props) {
        return iconBase([
          h('rect', { key: 'a', x: 4, y: 4, width: 16, height: 16, rx: 3, strokeDasharray: '2.5 2.5' }),
          h('path', { key: 'b', d: 'M8 9h8M8 12h8M8 15h5' }),
        ], props)
      }

      function ChevronIcon(props) {
        const direction = props.direction ?? (props.open ? 'down' : 'right')
        const path = direction === 'left' ? 'M15 6l-6 6 6 6'
          : direction === 'up' ? 'M6 15l6-6 6 6'
            : direction === 'down' ? 'M6 9l6 6 6-6'
              : 'M9 6l6 6-6 6'
        return iconBase([h('path', { key: 'a', d: path })], props)
      }

      function VscodeIcon(props) {
        return h('svg', {
          viewBox: '0 0 24 24', width: props.size ?? 16, height: props.size ?? 16, fill: 'currentColor', 'aria-hidden': true,
        }, [
          h('path', {
            key: 'a',
            d: 'M17.5 2.5 9.8 10.2 5.6 7 3 8.3l4.4 3.7L3 15.7 5.6 17l4.2-3.2 7.7 7.7L22 20V4l-4.5-1.5zm0 4.1v10.8l-5.4-5.4 5.4-5.4z',
          }),
        ])
      }

      function BranchIcon(props) {
        return iconBase([
          h('circle', { key: 'a', cx: 6, cy: 5, r: 2 }),
          h('circle', { key: 'b', cx: 6, cy: 19, r: 2 }),
          h('circle', { key: 'c', cx: 18, cy: 8, r: 2 }),
          h('path', { key: 'd', d: 'M6 7v10M6 12a6 6 0 0 0 6-6h4' }),
        ], props)
      }

      function PlusIcon(props) {
        return iconBase([h('path', { key: 'a', d: 'M12 5v14M5 12h14' })], props)
      }

      function MoreIcon(props) {
        return h('svg', {
          viewBox: '0 0 24 24', width: props.size ?? 16, height: props.size ?? 16, fill: 'currentColor', 'aria-hidden': true,
        }, [
          h('circle', { key: 'a', cx: 5, cy: 12, r: 1.7 }),
          h('circle', { key: 'b', cx: 12, cy: 12, r: 1.7 }),
          h('circle', { key: 'c', cx: 19, cy: 12, r: 1.7 }),
        ])
      }

      function CloseIcon(props) {
        return iconBase([h('path', { key: 'a', d: 'M6 6l12 12M18 6 6 18' })], props)
      }

      function RefreshIcon(props) {
        return iconBase([
          h('path', { key: 'a', d: 'M20 11a8 8 0 1 0-2.3 5.7' }),
          h('path', { key: 'b', d: 'M20 5v6h-6' }),
        ], props)
      }

      function ArchiveIcon(props) {
        return iconBase([
          h('rect', { key: 'a', x: 3, y: 5, width: 18, height: 4, rx: 1 }),
          h('path', { key: 'b', d: 'M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M9 13h6' }),
        ], props)
      }

      function TrashIcon(props) {
        return iconBase([
          h('path', { key: 'a', d: 'M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6' }),
        ], props)
      }

      function EditIcon(props) {
        return iconBase([
          h('path', { key: 'a', d: 'M4 20h4L19 9l-4-4L4 16v4z' }),
          h('path', { key: 'b', d: 'M14 6l4 4' }),
        ], props)
      }

      function SyncIcon(props) {
        return iconBase([
          h('path', { key: 'a', d: 'M4 12a8 8 0 0 1 13.7-5.7M20 12a8 8 0 0 1-13.7 5.7' }),
          h('path', { key: 'b', d: 'M18 3v4h-4M6 21v-4h4' }),
        ], props)
      }

      function ExternalIcon(props) {
        return iconBase([
          h('path', { key: 'a', d: 'M14 4h6v6M20 4l-9 9' }),
          h('path', { key: 'b', d: 'M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5' }),
        ], props)
      }

      function CheckIcon(props) {
        return iconBase([h('path', { key: 'a', d: 'M5 12l5 5L20 7' })], props)
      }

      function GitMapIcon(props) {
        return iconBase([
          h('circle', { key: 'a', cx: 6, cy: 6, r: 2.4 }),
          h('circle', { key: 'b', cx: 18, cy: 7, r: 2.4 }),
          h('circle', { key: 'c', cx: 12, cy: 18, r: 2.4 }),
          h('path', { key: 'd', d: 'M8.2 7.2 15.6 7.8M7.2 8.3l3.9 7.6M16.4 9.2l-3.1 6.6' }),
        ], props)
      }

      function CloudIcon(props) {
        return iconBase([
          h('path', { key: 'a', d: 'M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.3 9.4 4.5 4.5 0 0 0 7 18z' }),
        ], props)
      }

      function LinkIcon(props) {
        return iconBase([
          h('path', { key: 'a', d: 'M10 13a4 4 0 0 0 5.7.4l3-3a4 4 0 1 0-5.7-5.7l-1.5 1.5' }),
          h('path', { key: 'b', d: 'M14 11a4 4 0 0 0-5.7-.4l-3 3a4 4 0 1 0 5.7 5.7l1.5-1.5' }),
        ], props)
      }

      function RecoverIcon(props) {
        return iconBase([
          h('path', { key: 'a', d: 'M4 12a8 8 0 1 0 2.3-5.7' }),
          h('path', { key: 'b', d: 'M4 5v6h6' }),
          h('path', { key: 'c', d: 'M12 8v4l3 2' }),
        ], props)
      }

      /* ------------------------------------------------------------------ */
      /* Primitive UI                                                       */
      /* ------------------------------------------------------------------ */

      function IconButton({ label, onClick, children, className = '', disabled = false, title }) {
        return h('button', {
          type: 'button',
          className: `wc-icon-btn ${className}`,
          'aria-label': label,
          title: title ?? label,
          disabled,
          onClick: event => { event.stopPropagation(); onClick?.(event) },
        }, children)
      }

      function TextButton({ children, onClick, tone = 'default', disabled = false, className = '', title }) {
        return h('button', {
          type: 'button',
          className: `wc-btn wc-btn-${tone} ${className}`,
          title,
          disabled,
          onClick: event => { event.stopPropagation(); onClick?.(event) },
        }, children)
      }

      function Spinner({ size = 14 }) {
        const dimension = `${size}px`
        return h('span', {
          className: 'wc-spinner',
          role: 'status',
          'aria-hidden': true,
          style: { width: dimension, height: dimension, borderWidth: size >= 24 ? '3px' : size <= 12 ? '1.5px' : '2px' },
        })
      }

      function Hint({ text, children, align = 'left', up = false }) {
        if (text === undefined || text === null || text === '') return children
        return h('span', { className: `wc-hint wc-hint-${align} ${up ? 'wc-hint-up' : ''}` },
          children,
          h('span', { className: 'wc-hint-bubble', role: 'tooltip' }, text),
        )
      }

      function FixedHint({ tip, className, label, children, onClick, active }) {
        const [position, setPosition] = React.useState(null)
        const ref = React.useRef(null)
        const show = () => {
          if (tip === undefined || tip === null || tip === '') return
          const rect = ref.current?.getBoundingClientRect()
          if (rect === undefined) return
          const width = Math.max(120, Math.min(260, window.innerWidth - 24))
          const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 12))
          setPosition({ left, top: rect.bottom + 6, width })
        }
        const hide = () => setPosition(null)
        const activate = event => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          onClick?.(event)
        }
        return h(React.Fragment, null,
          h('div', {
            ref,
            className: `${className} ${onClick ? 'wc-gitmap-card-clickable' : ''} ${active ? 'wc-gitmap-card-active' : ''}`,
            'aria-label': label,
            role: onClick ? 'button' : undefined,
            tabIndex: onClick ? 0 : undefined,
            onClick,
            onKeyDown: onClick ? activate : undefined,
            onMouseEnter: show,
            onMouseLeave: hide,
          }, children),
          position === null ? null : h(Portal, null,
            h('div', {
              className: 'wc-hint-bubble wc-hint-fixed',
              role: 'tooltip',
              style: { left: `${position.left}px`, top: `${position.top}px`, width: `${position.width}px` },
            }, tip),
          ),
        )
      }

      function Modal({ open, title, description, children, footer, onClose }) {
        React.useEffect(() => {
          if (!open) return
          const onKey = event => { if (event.key === 'Escape') onClose?.() }
          window.addEventListener('keydown', onKey)
          return () => window.removeEventListener('keydown', onKey)
        }, [open, onClose])
        if (!open) return null
        return h(Portal, null,
          h('div', { className: 'wc-modal-backdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget) onClose?.() } },
            h('div', { className: 'wc-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
              h('div', { className: 'wc-modal-head' },
                h('div', null,
                  h('div', { className: 'wc-modal-title' }, title),
                  description ? h('div', { className: 'wc-modal-desc' }, description) : null,
                ),
                h(IconButton, { label: 'Close', onClick: onClose }, h(CloseIcon, { size: 14 })),
              ),
              h('div', { className: 'wc-modal-body' }, children),
              footer ? h('div', { className: 'wc-modal-foot' }, footer) : null,
            ),
          ),
        )
      }

      function Toast({ t }) {
        const toast = useStore(toastStore)
        React.useEffect(() => {
          if (toast === null) return
          const timer = setTimeout(() => { toastStore.set(current => current?.seq === toast.seq ? null : current) }, 4_000)
          return () => clearTimeout(timer)
        }, [toast])
        if (toast === null) return null
        return h('div', { className: `wc-toast wc-toast-${toast.tone}`, role: 'status' }, toast.text)
      }

      function VscodeMissing({ t }) {
        const missing = useStore(vscodeMissingStore)
        return h(Modal, {
          open: missing.open,
          title: t('modal.vscodeMissing'),
          description: t('modal.vscodeMissingDesc'),
          onClose: () => vscodeMissingStore.set({ open: false, message: '' }),
          footer: h(TextButton, {
            tone: 'primary',
            onClick: () => { window.open('https://code.visualstudio.com/', '_blank', 'noopener,noreferrer') },
          }, t('modal.vscodeDownload')),
        }, missing.message ? h('div', { className: 'wc-modal-note' }, missing.message) : null)
      }

      function ArchiveTaskDialog({ t, open, sessionId, title, previewArchiveTask, archiveTaskFinal, onClose, onArchived }) {
        const [state, setState] = React.useState({ loading: false, info: null, error: null, discard: false, busy: false })
        React.useEffect(() => {
          if (!open || !sessionId) return
          let cancelled = false
          setState({ loading: true, info: null, error: null, discard: false, busy: false })
          void previewArchiveTask(sessionId).then(info => {
            if (!cancelled) setState(current => ({ ...current, loading: false, info }))
          }).catch(error => {
            if (!cancelled) setState(current => ({ ...current, loading: false, error: String(error?.message ?? error) }))
          })
          return () => { cancelled = true }
        }, [open, sessionId])
        const info = state.info
        const taskTitle = info?.task?.title || title || ''
        const blockers = info?.blockers ?? []
        const requiresDiscard = info?.requiresDiscardUnmerged === true
        const canConfirm = info !== null && blockers.length === 0 && (!requiresDiscard || state.discard) && state.busy !== true
        const confirm = () => {
          if (!canConfirm) return
          setState(current => ({ ...current, busy: true, error: null }))
          void archiveTaskFinal(sessionId, {
            discardUnmerged: requiresDiscard && state.discard,
            requestId: newRequestId(),
          }).then(result => {
            onArchived?.(result)
          }).catch(error => {
            setState(current => ({ ...current, busy: false, error: String(error?.message ?? error) }))
          })
        }
        const rows = []
        if (info !== null) {
          const branchName = info.branch?.name || '—'
          rows.push(info.branch?.existsLocal
            ? (info.branch.isDefault
              ? t('modal.archiveTaskDefaultBranch', { branch: branchName })
              : t('modal.archiveTaskBranch', { branch: branchName }))
            : t('modal.archiveTaskNoBranch', { branch: branchName }))
          rows.push(info.branch?.existsRemote === true
            ? t('modal.archiveTaskRemoteWillDelete', { branch: branchName })
            : info.branch?.existsRemote === false
              ? t('modal.archiveTaskRemoteNone', { branch: branchName })
              : t('modal.archiveTaskRemoteUnknown', { branch: branchName }))
          rows.push(t('modal.archiveTaskBase', { branch: info.baseBranch || '—' }))
          rows.push(info.worktree?.isMainWorktree
            ? t('modal.archiveTaskCanonicalWorktree', { path: info.worktree.path })
            : info.worktree?.exists
              ? t('modal.archiveTaskWorktree', { path: info.worktree.path })
            : t('modal.archiveTaskNoWorktree'))
        }
        return h(Modal, {
          open,
          title: t('modal.archiveTaskTitle'),
          description: t('modal.archiveTaskDesc', { name: taskTitle }),
          onClose: state.busy === true ? undefined : onClose,
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: onClose, disabled: state.busy === true }, t('modal.cancel')),
            h(TextButton, { tone: 'danger', onClick: confirm, disabled: !canConfirm },
              state.busy === true ? h(Spinner, { size: 12 }) : null,
              t('modal.archiveTaskConfirm')),
          ),
        },
          state.loading ? h('div', { className: 'wc-modal-note' }, t('modal.archiveTaskLoading')) : null,
          state.error ? h('div', { className: 'wc-banner wc-banner-error' }, state.error) : null,
          info !== null ? h(React.Fragment, null,
            h('div', { className: 'wc-modal-list' }, rows.map((text, index) => h('div', {
              key: index, className: 'wc-modal-list-row',
            }, h('span', { className: 'wc-modal-list-branch' }, text)))),
            h('div', { className: 'wc-modal-note' }, t('modal.archiveTaskKeep')),
            blockers.length > 0
              ? h('div', { className: 'wc-banner wc-banner-error' }, t('modal.archiveTaskBlocked', {
                message: blockers.map(item => item.message ?? item.code).join('; '),
              }))
              : null,
            requiresDiscard && blockers.length === 0
              ? h('div', { className: 'wc-modal-warning' }, t('modal.archiveTaskUnmerged', {
                n: info.branch?.aheadCount ?? 0,
                base: info.baseBranch || '',
              }))
              : null,
            requiresDiscard && blockers.length === 0
              ? h('label', { className: 'wc-checkbox' },
                h('input', {
                  type: 'checkbox', checked: state.discard,
                  onChange: event => setState(current => ({ ...current, discard: event.target.checked })),
                }),
                t('modal.archiveTaskForce'))
              : null,
            (info.warnings ?? []).filter(warning => !['branch-unmerged', 'worktree-dirty', 'branch-shared', 'worktree-shared'].includes(warning.code)).length > 0
              ? h('div', { className: 'wc-modal-warning' },
                (info.warnings ?? [])
                  .filter(warning => !['branch-unmerged', 'worktree-dirty', 'branch-shared', 'worktree-shared'].includes(warning.code))
                  .map((warning, index) => h('div', { key: index }, warning.message ?? warning.code)))
              : null,
          ) : null,
        )
      }

      function ArchiveWorkspaceDialog({ t, open, workspaceId, title, previewArchiveWorkspace, archiveWorkspaceFinal, onClose, onArchived }) {
        const [state, setState] = React.useState({ loading: false, info: null, error: null, discard: false, busy: false })
        React.useEffect(() => {
          if (!open || !workspaceId) return
          let cancelled = false
          setState({ loading: true, info: null, error: null, discard: false, busy: false })
          void previewArchiveWorkspace(workspaceId).then(info => {
            if (!cancelled) setState(current => ({ ...current, loading: false, info }))
          }).catch(error => {
            if (!cancelled) setState(current => ({ ...current, loading: false, error: String(error?.message ?? error) }))
          })
          return () => { cancelled = true }
        }, [open, workspaceId])
        const info = state.info
        const blockers = info?.blockers ?? []
        const requiresDiscard = info?.requiresDiscardBranches === true
        const canConfirm = info !== null && blockers.length === 0 && (!requiresDiscard || state.discard) && state.busy !== true
        const confirm = () => {
          if (!canConfirm) return
          setState(current => ({ ...current, busy: true, error: null }))
          void archiveWorkspaceFinal(workspaceId, {
            discardBranches: requiresDiscard && state.discard,
            requestId: newRequestId(),
          }).then(result => {
            onArchived?.(result)
          }).catch(error => {
            setState(current => ({ ...current, busy: false, error: String(error?.message ?? error) }))
          })
        }
        const userBranches = info?.userBranches ?? []
        const branches = info?.branchesToDelete ?? []
        const worktrees = info?.worktrees ?? []
        return h(Modal, {
          open,
          title: t('workspace.finalizeArchive'),
          description: t('modal.archiveWorkspaceDesc', { name: title ?? '' }),
          onClose: state.busy === true ? undefined : onClose,
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: onClose, disabled: state.busy === true }, t('modal.cancel')),
            h(TextButton, { tone: 'danger', onClick: confirm, disabled: !canConfirm },
              state.busy === true ? h(Spinner, { size: 12 }) : null,
              t('modal.archiveWorkspaceConfirm')),
          ),
        },
          state.loading ? h('div', { className: 'wc-modal-note' }, t('modal.archiveWorkspaceLoading')) : null,
          state.error ? h('div', { className: 'wc-banner wc-banner-error' }, state.error) : null,
          info !== null ? h(React.Fragment, null,
            h('div', { className: 'wc-modal-note' }, t('modal.archiveWorkspaceSummary', {
              archived: info.archivedTaskCount ?? 0,
              total: info.taskCount ?? 0,
              pending: info.pendingTasks?.length ?? 0,
            })),
            h('div', { className: 'wc-modal-list' },
              h('div', { className: 'wc-modal-list-row' }, h('span', { className: 'wc-modal-list-branch' },
                t('modal.archiveWorkspaceBase', { branch: info.baseBranch || '—' }))),
              h('div', { className: 'wc-modal-list-row' }, h('span', { className: 'wc-modal-list-branch' },
                t('modal.archiveWorkspaceBranches', { branches: branches.join(', ') || t('common.none') }))),
              h('div', { className: 'wc-modal-list-row' }, h('span', { className: 'wc-modal-list-branch' },
                t('modal.archiveWorkspaceWorktrees', { paths: worktrees.join(', ') || t('common.none') }))),
              h('div', { className: 'wc-modal-list-row' }, h('span', { className: 'wc-modal-list-branch' },
                t('modal.archiveWorkspaceUserBranches', { count: info.userBranchCount ?? 0, branches: userBranches.join(', ') || t('common.none') }))),
            ),
            (info.pendingTasks ?? []).length > 0
              ? h('div', { className: 'wc-modal-warning' },
                t('modal.archiveWorkspacePending', { tasks: (info.pendingTasks ?? []).map(task => `${task.branch || task.taskId} (${task.phase})`).join(', ') }))
              : null,
            blockers.length > 0
              ? h('div', { className: 'wc-banner wc-banner-error' }, t('modal.archiveWorkspaceBlocked', {
                message: blockers.map(item => item.message ?? item.code).join('; '),
              }))
              : null,
            requiresDiscard && blockers.length === 0
              ? h('label', { className: 'wc-checkbox' },
                h('input', {
                  type: 'checkbox', checked: state.discard,
                  onChange: event => setState(current => ({ ...current, discard: event.target.checked })),
                }),
                t('modal.archiveWorkspaceDiscard', { n: branches.length }))
              : null,
            (info.warnings ?? []).filter(warning => warning.code !== 'user-branches-kept').length > 0
              ? h('div', { className: 'wc-modal-warning' },
                (info.warnings ?? []).filter(warning => warning.code !== 'user-branches-kept').map((warning, index) => h('div', { key: index }, warning.message ?? warning.code)))
              : null,
          ) : null,
        )
      }

      function TaskDeleteDialog({ t, open, sessionId, title, taskDeleteInfo, deleteTask, onClose, onDeleted }) {
        const [state, setState] = React.useState({ loading: false, info: null, error: null, force: false, busy: false })
        React.useEffect(() => {
          if (!open || !sessionId) return
          let cancelled = false
          setState({ loading: true, info: null, error: null, force: false, busy: false })
          void taskDeleteInfo(sessionId).then(info => {
            if (!cancelled) setState(current => ({ ...current, loading: false, info }))
          }).catch(error => {
            if (!cancelled) setState(current => ({ ...current, loading: false, error: String(error?.message ?? error) }))
          })
          return () => { cancelled = true }
        }, [open, sessionId])
        const info = state.info
        const requiresForce = info?.requiresForce === true
        const canConfirm = info?.canDelete === true && (!requiresForce || state.force) && state.busy !== true
        const confirm = () => {
          if (!canConfirm) return
          setState(current => ({ ...current, busy: true, error: null }))
          void deleteTask(sessionId, { force: state.force }).then(result => {
            onDeleted?.(result)
          }).catch(error => {
            setState(current => ({ ...current, busy: false, error: String(error?.message ?? error) }))
          })
        }
        const warnings = []
        if (info?.branch?.mergedIntoDefault === false) {
          warnings.push(t('modal.deleteTaskUnmerged', { n: info.branch.aheadCount, branch: info.branch.defaultBranch }))
        }
        if (info?.worktree?.dirty === true) warnings.push(t('modal.deleteTaskDirty'))
        if ((info?.branch?.sharedBy?.length ?? 0) > 0) warnings.push(t('modal.deleteTaskShared'))
        if (info?.branch?.isDefault === true) warnings.push(t('modal.deleteTaskDefault'))
        if (info?.session?.fileDeleteSupported === false) warnings.push(t('modal.deleteTaskSessionUnsupported'))
        const blockers = info?.blockers ?? []
        return h(Modal, {
          open,
          title: t('modal.deleteTask'),
          description: t('modal.deleteTaskDesc', { name: title ?? '' }),
          onClose,
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: onClose, disabled: state.busy === true }, t('modal.cancel')),
            h(TextButton, { tone: 'danger', onClick: confirm, disabled: !canConfirm },
              state.busy === true ? h(Spinner, { size: 12 }) : null,
              t('modal.deleteTaskConfirm')),
          ),
        },
          state.loading ? h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskLoading')) : null,
          state.error ? h('div', { className: 'wc-banner wc-banner-error' }, state.error) : null,
          info ? h(React.Fragment, null,
            h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskSession', { id: info.task?.sessionId ?? sessionId })),
            h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskBranch', { branch: info.branch?.name || '—' })),
            h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskWorktree', { path: info.worktree?.path || '—' })),
            blockers.length > 0
              ? h('div', { className: 'wc-banner wc-banner-error' }, t('modal.deleteTaskBlocked', { message: blockers.map(item => item.message ?? item.code).join('; ') }))
              : null,
            warnings.length > 0
              ? h('div', { className: 'wc-modal-warning' }, warnings.map((line, index) => h('div', { key: index }, line)))
              : null,
            requiresForce
              ? h('label', { className: 'wc-checkbox' },
                h('input', { type: 'checkbox', checked: state.force, onChange: event => setState(current => ({ ...current, force: event.target.checked })) }),
                t('modal.deleteTaskForce'))
              : null,
          ) : null,
        )
      }

      function CleanupDialog({ t, open, workspaceId, title, cleanupWorkspace, onClose, onDone }) {
        const [state, setState] = React.useState({ loading: false, info: null, error: null, force: false, busy: false })
        React.useEffect(() => {
          if (!open || !workspaceId) return
          let cancelled = false
          setState({ loading: true, info: null, error: null, force: false, busy: false })
          void cleanupWorkspace(workspaceId, { dryRun: true }).then(info => {
            if (!cancelled) setState(current => ({ ...current, loading: false, info }))
          }).catch(error => {
            if (!cancelled) setState(current => ({ ...current, loading: false, error: String(error?.message ?? error) }))
          })
          return () => { cancelled = true }
        }, [open, workspaceId])
        const info = state.info
        const tasks = info?.tasks ?? []
        const summary = info?.summary ?? {}
        const forceNeeded = (summary.blocked ?? 0) > 0 || tasks.some(task => task.requiresForce === true)
        const canConfirm = info !== null && state.busy !== true
        const confirm = () => {
          if (!canConfirm) return
          setState(current => ({ ...current, busy: true, error: null }))
          void cleanupWorkspace(workspaceId, { force: state.force }).then(result => {
            onDone?.(result)
          }).catch(error => {
            setState(current => ({ ...current, busy: false, error: String(error?.message ?? error) }))
          })
        }
        return h(Modal, {
          open,
          title: t('modal.cleanupArchived'),
          description: t('modal.cleanupArchivedDesc', { name: title ?? '', n: summary.total ?? 0 }),
          onClose,
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: onClose, disabled: state.busy === true }, t('modal.cancel')),
            h(TextButton, { tone: 'danger', onClick: confirm, disabled: !canConfirm },
              state.busy === true ? h(Spinner, { size: 12 }) : null,
              t('modal.cleanupArchivedConfirm')),
          ),
        },
          state.loading ? h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskLoading')) : null,
          state.error ? h('div', { className: 'wc-banner wc-banner-error' }, state.error) : null,
          info ? h(React.Fragment, null,
            h('div', { className: 'wc-modal-note' }, t('modal.cleanupArchivedSummary', {
              total: summary.total ?? 0,
              deletable: summary.deletable ?? 0,
              blocked: summary.blocked ?? 0,
            })),
            h('div', { className: 'wc-modal-list' }, tasks.slice(0, 20).map(task => h('div', {
              key: task.sessionId,
              className: 'wc-modal-list-row',
            }, h('span', { className: 'wc-modal-list-branch' }, task.branch || task.sessionId), task.canDelete === false ? h('span', { className: 'wc-badge wc-badge-error' }, t('modal.cleanupArchivedBlocked')) : null))),
            forceNeeded
              ? h('label', { className: 'wc-checkbox' },
                h('input', { type: 'checkbox', checked: state.force, onChange: event => setState(current => ({ ...current, force: event.target.checked })) }),
                t('modal.cleanupArchivedForce'))
              : null,
          ) : null,
        )
      }

      function CloudDeleteDialog({ t, open, workspaceId, title, taskCount, deleteCloudWorkspace, onClose, onDone }) {
        const [state, setState] = React.useState({ busy: null, error: null })
        React.useEffect(() => {
          if (open) setState({ busy: null, error: null })
        }, [open, workspaceId])
        const run = mode => {
          setState({ busy: mode, error: null })
          void deleteCloudWorkspace(workspaceId, mode).then(result => {
            onDone?.(mode, result)
          }).catch(error => {
            setState({ busy: null, error: String(error?.message ?? error) })
          })
        }
        const disabled = state.busy !== null
        return h(Modal, {
          open,
          title: t('modal.deleteCloudWorkspace'),
          description: t('modal.deleteCloudWorkspaceDesc'),
          onClose: disabled ? undefined : onClose,
          footer: h(TextButton, { onClick: onClose, disabled }, t('modal.cancel')),
        },
          taskCount !== undefined && taskCount !== null ? h('div', { className: 'wc-modal-note' }, t('modal.deleteCloudWorkspaceTasks', { n: taskCount })) : null,
          state.error ? h('div', { className: 'wc-banner wc-banner-error' }, state.error) : null,
          h('div', { className: 'wc-modal-option' },
            h('div', { className: 'wc-modal-option-title' }, t('modal.deleteCloudWorkspaceRevert')),
            h('div', { className: 'wc-modal-option-desc' }, t('modal.deleteCloudWorkspaceRevertDesc')),
            h(TextButton, { tone: 'primary', disabled, onClick: () => run('revert') },
              state.busy === 'revert' ? h(Spinner, { size: 12 }) : null,
              t('modal.deleteCloudWorkspaceRevert')),
          ),
          h('div', { className: 'wc-modal-option' },
            h('div', { className: 'wc-modal-option-title' }, t('modal.deleteCloudWorkspaceCleanup')),
            h('div', { className: 'wc-modal-option-desc' }, t('modal.deleteCloudWorkspaceCleanupDesc')),
            h('div', { className: 'wc-modal-option-desc' }, t('modal.deleteCloudWorkspaceCleanupForce')),
            h(TextButton, { tone: 'danger', disabled, onClick: () => run('cleanup') },
              state.busy === 'cleanup' ? h(Spinner, { size: 12 }) : null,
              t('modal.deleteCloudWorkspaceCleanup')),
          ),
          h('div', { className: 'wc-modal-note' }, t('modal.deleteCloudWorkspaceRepoRetained')),
        )
      }

      function EmptyState({ t, onAdd }) {
        return h('div', { className: 'wc-empty' },
          h('div', { className: 'wc-empty-icon' }, h(CalendarIcon, { size: 28 })),
          h('div', { className: 'wc-empty-title' }, t('browser.empty')),
          h('div', { className: 'wc-empty-hint' }, t('browser.emptyHint')),
          onAdd ? h(TextButton, { tone: 'primary', onClick: onAdd }, h(PlusIcon, { size: 14 }), t('browser.add')) : null,
        )
      }

      function repoStatusLabel(t, host) {
        if (host === undefined) return t('workspace.repoPending')
        if (host.pathMissing) return t('workspace.missing')
        if (host.managed !== true) return t('browser.unmanagedHint')
        switch (host.repo?.status) {
          case 'ok': return host.repo.remoteUrl ? t('calendar.drawer.repoOk') : t('calendar.drawer.repoNone')
          case 'error': return t('workspace.repoError')
          case 'missing-path': return t('workspace.missing')
          default: return t('workspace.repoPending')
        }
      }

      function Portal({ children }) {
        if (typeof document === 'undefined' || ReactDOM === undefined || typeof ReactDOM.createPortal !== 'function') return children
        return ReactDOM.createPortal(children, document.body)
      }

      function cloudStatusOf(host) {
        if (host === undefined) return 'none'
        if (host.pathMissing || host.git?.exists === false) return 'missing'
        if (host.git?.remoteHost === 'github') return 'github'
        if (host.git?.remoteHost === 'gitlab') return 'gitlab'
        if (host.git?.remoteHost === 'other') return 'other'
        if (host.git?.hasGit === true) return 'local'
        return 'none'
      }

      function cloudStatusLabel(t, status) {
        switch (status) {
          case 'github': return t('gitmap.workspace.github')
          case 'gitlab': return t('gitmap.workspace.gitlab')
          case 'other': return t('gitmap.workspace.other')
          case 'local': return t('gitmap.workspace.local')
          case 'missing': return t('gitmap.workspace.missing')
          default: return t('gitmap.workspace.none')
        }
      }

      return {
        React,
        h,
        ReactDOM,
        NS,
        PANEL_ID,
        GITMAP_PANEL_ID,
        API,
        STAR_URL,
        createStore,
        stateStore,
        temporaryRestoreStore,
        gitmapSnapshotCache,
        selectionStore,
        toastStore,
        vscodeMissingStore,
        flowIntentStore,
        poll,
        notify,
        showError,
        syncResultMessage,
        requestFailureFormatter,
        setRequestFailureFormatter,
        requestFailMessage,
        newRequestId,
        requestJson,
        api,
        postApi,
        reportClientDiagnostic,
        refreshState,
        startPolling,
        stopPolling,
        useStore,
        pad2,
        formatDateTime,
        formatDate,
        daysInMonth,
        sameDay,
        iconBase,
        CalendarIcon,
        FolderIcon,
        FishIcon,
        TodoListIcon,
        ChevronIcon,
        VscodeIcon,
        BranchIcon,
        PlusIcon,
        MoreIcon,
        CloseIcon,
        RefreshIcon,
        ArchiveIcon,
        TrashIcon,
        EditIcon,
        SyncIcon,
        ExternalIcon,
        CheckIcon,
        GitMapIcon,
        CloudIcon,
        LinkIcon,
        RecoverIcon,
        IconButton,
        TextButton,
        Spinner,
        Hint,
        FixedHint,
        Modal,
        Toast,
        VscodeMissing,
        ArchiveTaskDialog,
        ArchiveWorkspaceDialog,
        TaskDeleteDialog,
        CleanupDialog,
        CloudDeleteDialog,
        EmptyState,
        repoStatusLabel,
        Portal,
        cloudStatusOf,
        cloudStatusLabel,
      }
    },
  })
})()
