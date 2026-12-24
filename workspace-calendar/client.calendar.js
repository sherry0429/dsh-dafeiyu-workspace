/**
 * Calendar panel, TODO dialog and chat clear/edit actions.
 *
 * Chunk of the workspace calendar Client half. Registered as a package-local
 * module by the module system and loaded from client.js.
 */
(function () {
  const PLUGIN_NAME = 'dsh-dafeiyu-workspace'

  window.__ModuleLoader__.load({
    id: PLUGIN_NAME,
    chunk: 'client.calendar.js',
    deps: ['./client.runtime.js'],
    factory(require) {
      const runtime = require('./client.runtime.js')
      const {
        React, h, stateStore, selectionStore, vscodeMissingStore, notify, showError, postApi, useStore, pad2,
        formatDateTime, daysInMonth, sameDay, CalendarIcon, TodoListIcon, ChevronIcon, VscodeIcon, PlusIcon,
        CloseIcon, RefreshIcon, ArchiveIcon, TrashIcon, EditIcon, SyncIcon, CheckIcon, IconButton, TextButton,
        Spinner, Modal, Toast, VscodeMissing, ArchiveTaskDialog, TaskDeleteDialog, repoStatusLabel, newRequestId,
        STAR_URL,
      } = runtime

      /* ------------------------------------------------------------------ */
      /* Calendar panel                                                     */
      /* ------------------------------------------------------------------ */

      /** Find a task in the shared Host snapshot for chat-action gating. */
      function taskForSession(stateData, sessionId) {
        for (const workspace of stateData?.workspaces ?? []) {
          const task = (workspace.tasks ?? []).find(item => item.sessionId === sessionId || item.currentSessionId === sessionId)
          if (task !== undefined) return task
        }
        return undefined
      }

      function ChatUserEditAction(props) {
        const { sessionId, messageId, useChat, useSessions, t, openSession, refresh } = props
        const node = useChat(snapshot => snapshot.nodes.values().find(item => item.kind === 'user' && item.data?.messageId === messageId))
        const running = useSessions(snapshot => snapshot.byId[sessionId]?.running === true)
        const hostState = useStore(stateStore)
        const hostTask = taskForSession(hostState.data, sessionId)
        const readOnly = hostTask !== undefined && (
          hostTask.phase === 'archived' || hostTask.phase === 'archiving'
          || hostTask.merge?.state === 'merged' || hostTask.review?.state === 'merged'
        )
        const [open, setOpen] = React.useState(false)
        const [draft, setDraft] = React.useState('')
        const [busy, setBusy] = React.useState(false)
        const [error, setError] = React.useState(null)
        const [requestId, setRequestId] = React.useState('')
        const [affectedFiles, setAffectedFiles] = React.useState(null)
        if (messageId === undefined || messageId === null) return null
        const content = Array.isArray(node?.data?.content) ? node.data.content : []
        const textOnly = content.every(block => block?.type === 'text')
        const originalText = content.filter(block => block?.type === 'text').map(block => block.text).join('\n')
        const openEditor = () => {
          if (node === undefined || !textOnly) return
          setDraft(originalText)
          setError(null)
          setAffectedFiles(null)
          setRequestId(newRequestId())
          setOpen(true)
          void postApi('edit-message-preview', { sessionId, messageId })
            .then(result => {
              const files = Array.isArray(result?.files) ? result.files : []
              setAffectedFiles(files.map(file => typeof file === 'string' ? file : (file?.display ?? file?.path ?? '')).filter(Boolean))
            })
            .catch(() => setAffectedFiles([]))
        }
        const submit = async () => {
          const text = draft.trim()
          if (text === '') { setError(t('chat.emptyMessage')); return }
          setBusy(true)
          setError(null)
          try {
            const result = await postApi('edit-message', { sessionId, messageId, text, requestId: requestId || newRequestId() })
            setOpen(false)
            if (result.cleanupPending) notify(t('chat.cleanupPending'), 'error')
            else notify(t('chat.messageEdited'))
            if (result.sessionId) openSession?.(result.sessionId)
            refresh?.()
          } catch (failure) {
            setError(t('chat.editFailed', { message: failure instanceof Error ? failure.message : String(failure) }))
          } finally {
            setBusy(false)
          }
        }
        return h(React.Fragment, null,
          h(IconButton, {
            label: readOnly ? t('chat.readOnly') : t('chat.editMessage'),
            disabled: running || readOnly || node === undefined || !textOnly,
            className: 'wc-chat-edit-trigger',
            onClick: openEditor,
          }, h(EditIcon, { size: 14 })),
          h(Modal, {
            open,
            title: t('chat.editTitle'),
            description: t('chat.editDescription'),
            onClose: () => { if (!busy) setOpen(false) },
            footer: h(React.Fragment, null,
              h(TextButton, { disabled: busy, onClick: () => setOpen(false) }, t('modal.cancel')),
              h(TextButton, { tone: 'primary', disabled: busy || draft.trim() === '', onClick: () => { void submit() } }, busy ? t('chat.editWorking') : t('chat.editSend')),
            ),
          },
            h('label', { className: 'wc-chat-edit-label', htmlFor: `wc-chat-edit-${sessionId}` }, t('chat.editMessage')),
            h('textarea', {
              id: `wc-chat-edit-${sessionId}`,
              className: 'wc-chat-edit-area',
              value: draft,
              onChange: event => {
                setDraft(event.target.value)
                if (!busy) setRequestId(newRequestId())
              },
              placeholder: t('chat.editPlaceholder'),
              rows: 6,
              autoFocus: true,
            }),
            error ? h('div', { className: 'wc-chat-edit-error', role: 'alert' }, error) : null,
            affectedFiles === null
              ? h('div', { className: 'wc-chat-edit-note' }, t('chat.fileNotReverted'))
              : affectedFiles.length > 0
                ? h('div', { className: 'wc-chat-edit-note' },
                  h('div', null, t('chat.editWarningFiles', { files: affectedFiles.slice(0, 12).join(', ') })),
                  affectedFiles.length > 12 ? h('div', null, `+${affectedFiles.length - 12}`) : null,
                )
                : h('div', { className: 'wc-chat-edit-note' }, t('chat.fileNotReverted')),
          ),
        )
      }

      function ChatClearButton(props) {
        const { sessionId, t, openSession, refresh } = props
        const hostState = useStore(stateStore)
        const hostTask = taskForSession(hostState.data, sessionId)
        const readOnly = hostTask !== undefined && (
          hostTask.phase === 'archived' || hostTask.phase === 'archiving'
          || hostTask.merge?.state === 'merged' || hostTask.review?.state === 'merged'
        )
        const [open, setOpen] = React.useState(false)
        const [busy, setBusy] = React.useState(false)
        const [error, setError] = React.useState(null)
        const [requestId, setRequestId] = React.useState('')
        const submit = async () => {
          setBusy(true)
          setError(null)
          try {
            const result = await postApi('clear-chat', { sessionId, requestId: requestId || newRequestId() })
            setOpen(false)
            if (result.cleanupPending) notify(t('chat.cleanupPending'), 'error')
            else notify(t('chat.cleared'))
            if (result.sessionId) openSession?.(result.sessionId)
            refresh?.()
          } catch (failure) {
            setError(t('chat.clearFailed', { message: failure instanceof Error ? failure.message : String(failure) }))
          } finally {
            setBusy(false)
          }
        }
        return h(React.Fragment, null,
          h('button', {
            type: 'button',
            className: 'wc-chat-clear-trigger',
            disabled: readOnly,
            onClick: () => { setError(null); setRequestId(newRequestId()); setOpen(true) },
            title: readOnly ? t('chat.readOnly') : t('chat.clear'),
          }, h(TrashIcon, { size: 14 }), h('span', null, t('chat.clear'))),
          h(Modal, {
            open,
            title: t('chat.clearTitle'),
            description: t('chat.clearDesc'),
            onClose: () => { if (!busy) setOpen(false) },
            footer: h(React.Fragment, null,
              h(TextButton, { disabled: busy, onClick: () => setOpen(false) }, t('modal.cancel')),
              h(TextButton, { tone: 'danger', disabled: busy, onClick: () => { void submit() } }, busy ? t('chat.clearWorking') : t('chat.clearConfirm')),
            ),
          }, error ? h('div', { className: 'wc-chat-edit-error', role: 'alert' }, error) : null),
        )
      }

      function TaskCard({ t, session, task, onOpen, onVscode, onBranch, onDelete, onRetryPrepare, onRetryReview, onFinalize }) {
        const [draft, setDraft] = React.useState(task.branch ?? '')
        React.useEffect(() => { setDraft(task.branch ?? '') }, [task.branch])
        const title = task.title || session?.displayTitle || session?.title || t('task.untitled')
        const listId = `wc-branch-list-${task.sessionId}`
        const apply = () => {
          const branch = draft.trim()
          if (branch === '' || branch === task.branch) return
          onBranch(task.sessionId, branch)
        }
        const prepare = task.prepare
        const preparing = prepare?.status === 'queued' || prepare?.status === 'running'
        const prepareBadge = preparing
          ? h('span', { className: 'wc-badge wc-badge-prep' }, t('task.prepare'))
          : prepare?.status === 'failed'
            ? h('span', { className: 'wc-badge wc-badge-error', title: prepare.error ?? undefined }, t('task.prepareFailed'))
            : prepare?.status === 'cancelled'
              ? h('span', { className: 'wc-badge wc-badge-archived' }, t('task.prepareCancelled'))
              : null
        const archiveBadge = task.phase === 'archiving'
          ? h('span', {
            className: 'wc-badge wc-badge-error',
            title: task.archive?.lastError ?? '',
          }, task.archive?.state === 'retry' ? t('task.archiveRetrying') : t('task.archiving'))
          : null
        return h('div', { className: `wc-drawer-task ${task.archived ? 'wc-drawer-task-archived' : ''}` },
          h('div', { className: 'wc-drawer-task-head' },
            h('div', { className: 'wc-drawer-task-title' }, title),
            task.archived ? h('span', { className: 'wc-badge wc-badge-archived' }, t('calendar.drawer.archivedBadge')) : null,
            prepareBadge,
            archiveBadge,
          ),
          h('div', { className: 'wc-drawer-task-meta' },
            h('span', null, t('calendar.drawer.createdAt', { time: formatDateTime(task.createdAt) })),
            session?.running ? h('span', { className: 'wc-running' }, '●') : null,
          ),
          h('div', { className: 'wc-drawer-task-branch' },
            h('label', { className: 'wc-branch-label' }, t('calendar.drawer.branch')),
            h('input', {
              className: 'wc-input wc-input-small', value: draft, list: listId,
              placeholder: t('task.branchPlaceholder'),
              onChange: event => setDraft(event.target.value),
              onBlur: apply,
              onKeyDown: event => {
                if (event.key === 'Enter') { event.preventDefault(); apply() }
              },
            }),
            h('datalist', { id: listId }, (task.branches ?? []).map(branch => h('option', { key: branch, value: branch }))),
          ),
          h('div', { className: 'wc-drawer-task-actions' },
            h(TextButton, { tone: 'primary', onClick: () => onOpen(task.sessionId, task.archived) }, t('calendar.drawer.openChat')),
            h(TextButton, { tone: 'default', disabled: preparing, onClick: () => onVscode({ sessionId: task.sessionId }) }, h(VscodeIcon, { size: 14 }), t('calendar.drawer.vscode')),
            prepare?.status === 'idle' || prepare?.status === 'failed' || prepare?.status === 'cancelled'
              ? h(TextButton, { tone: prepare?.status === 'idle' ? 'primary' : 'default', onClick: () => onRetryPrepare?.(task.sessionId) }, prepare?.status === 'idle' ? t('task.initialize') : t('task.prepareRetry'))
              : null,
            task.reviewError && task.phase === 'completed'
              ? h(TextButton, { tone: 'default', onClick: () => onRetryReview?.(task.sessionId) }, t('task.reviewRetryCreate'))
              : null,
            !task.archived
              ? h(TextButton, { tone: 'default', disabled: preparing, onClick: () => onFinalize?.(task.sessionId) }, h(ArchiveIcon, { size: 14 }), t('task.archiveFinal'))
              : null,
            task.archived
              ? h(TextButton, { tone: 'danger', onClick: () => onDelete?.(task.sessionId) }, h(TrashIcon, { size: 14 }), t('calendar.drawer.deleteTask'))
              : null,
          ),
          task.error ? h('div', { className: 'wc-drawer-task-error' }, task.error) : null,
        )
      }

      /** Right-side drawer with an enter/exit transition for every calendar drawer. */
      function Drawer({ open, onClose, className = '', label, children }) {
        const [mounted, setMounted] = React.useState(open)
        const [closing, setClosing] = React.useState(false)
        React.useEffect(() => {
          if (open) {
            setMounted(true)
            setClosing(false)
            return undefined
          }
          if (!mounted) return undefined
          setClosing(true)
          const timer = window.setTimeout(() => {
            setMounted(false)
            setClosing(false)
          }, 230)
          return () => window.clearTimeout(timer)
        }, [open, mounted])
        if (!mounted) return null
        const closingClass = closing ? ' wc-drawer-closing' : ''
        return h('div', {
          className: `wc-drawer-backdrop${closing ? ' wc-drawer-backdrop-closing' : ''}`,
          onClick: closing ? undefined : onClose,
        },
          h('aside', {
            className: `wc-drawer ${className}${closingClass}`,
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': label,
            onClick: event => event.stopPropagation(),
          }, children),
        )
      }

      function todoWorkspaceOptionKey(workspace) {
        if (workspace === null || workspace === undefined) return ''
        if (typeof workspace.workspaceKey === 'string' && workspace.workspaceKey !== '') return `key:${workspace.workspaceKey}`
        if (typeof workspace.workspaceId === 'string' && workspace.workspaceId !== '') return `id:${workspace.workspaceId}`
        return ''
      }

      function todoWorkspaceLinkKey(link, resolvedWorkspaceId, workspaces) {
        if (typeof resolvedWorkspaceId === 'string' && resolvedWorkspaceId !== '') {
          const resolved = (workspaces ?? []).find(workspace => workspace.workspaceId === resolvedWorkspaceId)
          if (resolved !== undefined) return todoWorkspaceOptionKey(resolved)
        }
        if (link === null || link === undefined || typeof link !== 'object') return ''
        if (typeof link.workspaceKey === 'string' && link.workspaceKey !== '') return `key:${link.workspaceKey}`
        if (typeof link.workspaceId === 'string' && link.workspaceId !== '') return `id:${link.workspaceId}`
        return ''
      }

      function TodoDialog({ t, open, date, todo, error, busy, workspaces, onClose, onSave, onDelete, onConvert, onArchive, onRestore, onOpenWorkspace }) {
        const [title, setTitle] = React.useState('')
        const [description, setDescription] = React.useState('')
        const [dateValue, setDateValue] = React.useState('')
        const [workspaceKey, setWorkspaceKey] = React.useState('')
        const lastTarget = React.useRef({ todo, date })
        React.useEffect(() => {
          if (open) lastTarget.current = { todo, date }
        }, [open, todo, date])
        React.useEffect(() => {
          if (!open) return
          setTitle(todo?.title ?? '')
          setDescription(todo?.description ?? '')
          setDateValue(todo?.date ?? date ?? '')
          setWorkspaceKey(todoWorkspaceLinkKey(todo?.workspaceLink, todo?.resolvedWorkspaceId, workspaces))
        }, [open, todo?.id, todo?.revision, todo?.date, date, todo?.resolvedWorkspaceId, todo?.workspaceLink?.workspaceKey, todo?.workspaceLink?.workspaceId, workspaces])
        const activeTodo = open ? todo : lastTarget.current.todo
        const activeDate = open ? date : lastTarget.current.date
        const isConverted = activeTodo?.state === 'converted'
        const isArchived = activeTodo?.state === 'archived'
        const readOnly = isConverted || isArchived
        const displayDate = activeTodo?.date ?? activeDate ?? ''
        const activeLink = activeTodo?.workspaceLink ?? null
        const activeLinkKey = todoWorkspaceLinkKey(activeLink, activeTodo?.resolvedWorkspaceId, workspaces)
        const workspaceOptions = (workspaces ?? []).map(workspace => ({
          key: todoWorkspaceOptionKey(workspace),
          title: workspace.title,
          workspaceId: workspace.workspaceId,
          workspaceKey: workspace.workspaceKey ?? null,
          archived: workspace.archivedAt !== undefined && workspace.archivedAt !== null,
        })).filter(option => option.key !== '')
        const missingLinkOption = activeLinkKey !== '' && !workspaceOptions.some(option => option.key === activeLinkKey)
          ? {
            key: activeLinkKey,
            title: activeLink?.title || activeLink?.workspaceKey || activeLink?.workspaceId || '',
            unavailable: true,
          }
          : null
        const selectOptions = missingLinkOption === null ? workspaceOptions : [...workspaceOptions, missingLinkOption]
        const selectedWorkspace = workspaceOptions.find(option => option.key === workspaceKey)
        const submit = () => {
          if (readOnly || title.trim() === '') return
          const selectedLink = workspaceKey === ''
            ? null
            : selectedWorkspace === undefined
              ? (activeLinkKey === workspaceKey ? activeLink : null)
              : {
                workspaceId: selectedWorkspace.workspaceId,
                workspaceKey: selectedWorkspace.workspaceKey,
                title: selectedWorkspace.title,
              }
          onSave?.({
            ...(activeTodo?.id === undefined ? {} : { id: activeTodo.id, revision: activeTodo.revision }),
            title: title.trim(),
            description,
            date: dateValue || displayDate,
            workspaceLink: selectedLink,
          })
        }
        const editorTitle = activeTodo === undefined ? t('calendar.todo.new') : t('calendar.todo.edit')
        return h(Drawer, {
          open,
          onClose: busy ? undefined : onClose,
          className: 'wc-todo-drawer',
          label: editorTitle,
        },
          h('div', { className: 'wc-drawer-head' },
            h('div', null,
              h('div', { className: 'wc-drawer-title' }, editorTitle),
              h('div', { className: 'wc-drawer-sub' }, t('calendar.todo.dateHint')),
            ),
            h(IconButton, { label: t('modal.close'), disabled: busy, onClick: onClose }, h(CloseIcon, { size: 16 })),
          ),
          h('div', { className: 'wc-drawer-section' },
            h('div', { className: 'wc-todo-field' },
              h('label', { htmlFor: 'wc-todo-title' }, t('calendar.todo.name')),
              h('input', {
                id: 'wc-todo-title', className: 'wc-input', value: title, maxLength: 120,
                placeholder: t('calendar.todo.namePlaceholder'), autoFocus: true, readOnly,
                onChange: event => setTitle(event.target.value),
                onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); submit() } },
              }),
            ),
            h('div', { className: 'wc-todo-field' },
              h('label', { htmlFor: 'wc-todo-description' }, t('calendar.todo.desc')),
              h('textarea', {
                id: 'wc-todo-description', className: 'wc-chat-edit-area', value: description, maxLength: 4000,
                placeholder: t('calendar.todo.descPlaceholder'), readOnly,
                onChange: event => setDescription(event.target.value),
              }),
            ),
            h('div', { className: 'wc-todo-field wc-todo-workspace' },
              h('label', { htmlFor: 'wc-todo-workspace' }, t('calendar.todo.workspace')),
              h('div', { className: 'wc-todo-workspace-row' },
                h('select', {
                  id: 'wc-todo-workspace',
                  className: 'wc-input',
                  value: workspaceKey,
                  disabled: readOnly || busy,
                  onChange: event => setWorkspaceKey(event.target.value),
                },
                  h('option', { value: '' }, t('calendar.todo.workspaceNone')),
                  selectOptions.map(option => h('option', { key: option.key, value: option.key },
                    option.unavailable
                      ? `${option.title} ${t('calendar.todo.workspaceMissing')}`
                      : option.archived ? `${option.title} · ${t('workspace.archived')}` : option.title)),
                ),
                selectedWorkspace === undefined
                  ? null
                  : h(TextButton, {
                    tone: 'default', disabled: busy,
                    onClick: () => { onOpenWorkspace?.(selectedWorkspace.workspaceId) },
                  }, t('calendar.todo.workspaceOpen')),
              ),
              h('div', { className: 'wc-todo-workspace-hint' }, t('calendar.todo.workspaceHint')),
            ),
            h('div', { className: 'wc-todo-field wc-todo-date-field' },
              h('label', { htmlFor: 'wc-todo-date' }, t('calendar.todo.date')),
              h('div', { className: 'wc-todo-date' },
                h(CalendarIcon, { size: 15 }),
                h('input', {
                  id: 'wc-todo-date',
                  className: 'wc-input wc-todo-date-input',
                  type: 'date',
                  value: dateValue,
                  disabled: readOnly || busy,
                  onChange: event => setDateValue(event.target.value),
                }),
              ),
              h('div', { className: 'wc-todo-workspace-hint' }, t('calendar.todo.dateHint')),
            ),
            activeTodo === undefined
              ? null
              : isConverted
                ? h('div', { className: 'wc-todo-converted' }, h(CheckIcon, { size: 14 }), t('calendar.todo.converted'))
                : isArchived
                  ? h('div', { className: 'wc-todo-archived' },
                    h(ArchiveIcon, { size: 14 }),
                    h('span', null, t('calendar.todo.archived')),
                    activeTodo.archivedAt ? h('span', null, ` · ${t('calendar.todo.archivedAt', { time: formatDateTime(activeTodo.archivedAt) })}`) : null,
                  )
                : h('div', { className: 'wc-todo-convert' },
                  h('div', { className: 'wc-todo-convert-title' }, t('calendar.todo.convertRegular') + ' / ' + t('calendar.todo.convertManaged')),
                  h('div', { className: 'wc-todo-convert-actions' },
                    h(TextButton, { disabled: busy, onClick: () => onConvert?.('regular') }, t('calendar.todo.convertRegular')),
                    h(TextButton, { disabled: busy, onClick: () => onConvert?.('managed') }, t('calendar.todo.convertManaged')),
                  ),
                ),
            error ? h('div', { className: 'wc-chat-edit-error', role: 'alert' }, error) : null,
          ),
          h('div', { className: 'wc-drawer-actions' },
            h(TextButton, { disabled: busy, onClick: onClose }, t('modal.cancel')),
            activeTodo !== undefined
              ? h(TextButton, {
                tone: 'danger', disabled: busy,
                onClick: () => { if (window.confirm(t('calendar.todo.deleteConfirm'))) onDelete?.(activeTodo) },
              }, t('calendar.todo.delete'))
              : null,
            activeTodo !== undefined && activeTodo.state === 'open'
              ? h(TextButton, { disabled: busy, onClick: () => onArchive?.(activeTodo) }, h(ArchiveIcon, { size: 14 }), t('calendar.todo.archive'))
              : null,
            isArchived
              ? h(TextButton, { disabled: busy, onClick: () => onRestore?.(activeTodo) }, t('calendar.todo.restore'))
              : null,
            readOnly
              ? null
              : h(TextButton, { tone: 'primary', disabled: busy || title.trim() === '' || dateValue === '', onClick: submit },
                h(CheckIcon, { size: 14 }), t('calendar.todo.save')),
          ),
        )
      }

      function CalendarPanel(props) {
        const {
          useWorkspaces, useSessions, t,
        openTask, openVscode, archiveWorkspace, restoreWorkspace, syncWorkspace, syncStart, refresh, selectCalendar,
        startSession, assignBranch, retryPrepare, deleteTask, taskDeleteInfo,
        pickDirectory, todoSave, todoMove, todoDelete, todoArchive, todoRestore, todoSync, todoConvert, todoResolveConflict, retryReview,
        archiveTaskFinal, previewArchiveTask,
        } = props
        const calendar = useStore(stateStore)
        const selection = useStore(selectionStore)
        const workspaceSnapshot = useWorkspaces(snapshot => snapshot)
        const sessionList = useSessions(snapshot => snapshot)
        const [month, setMonth] = React.useState(() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), 1) })
        const [filter, setFilter] = React.useState('unarchived')
        const [busy, setBusy] = React.useState(null)
        const [syncPending, setSyncPending] = React.useState(false)
        const [deleteTarget, setDeleteTarget] = React.useState(null)
        const [archiveTarget, setArchiveTarget] = React.useState(null)
        const [todoEditor, setTodoEditor] = React.useState(null)
        const [todoBusy, setTodoBusy] = React.useState(false)
        const [todoMoveBusy, setTodoMoveBusy] = React.useState(false)
        const [todoError, setTodoError] = React.useState(null)
        const [todoSyncBusy, setTodoSyncBusy] = React.useState(false)
        const [dragTodoId, setDragTodoId] = React.useState(null)
        const [dragOverDate, setDragOverDate] = React.useState(null)
        const dragTodoRef = React.useRef(null)
        const hostById = React.useMemo(() => {
          const map = new Map()
          for (const item of calendar.data?.workspaces ?? []) map.set(item.workspaceId, item)
          return map
        }, [calendar.data])
        const dayNames = [t('calendar.weekday.sun'), t('calendar.weekday.mon'), t('calendar.weekday.tue'), t('calendar.weekday.wed'), t('calendar.weekday.thu'), t('calendar.weekday.fri'), t('calendar.weekday.sat')]
        const now = new Date()
        const selectedHost = selection.workspaceId === null ? undefined : hostById.get(selection.workspaceId)
        const lastDrawerHostRef = React.useRef(undefined)
        if (selectedHost !== undefined) lastDrawerHostRef.current = selectedHost
        const drawerHost = selectedHost ?? lastDrawerHostRef.current
        const syncTasks = (selectedHost?.background ?? []).filter(task => task.kind === 'sync' && (task.status === 'queued' || task.status === 'running'))
        const syncing = syncPending || syncTasks.length > 0
        const syncTask = syncTasks[0]
        React.useEffect(() => {
          if (selection.workspaceId !== null && calendar.data !== null && selectedHost === undefined) {
            selectionStore.set({ workspaceId: null })
          }
        }, [selection.workspaceId, calendar.data, selectedHost])
        React.useEffect(() => { void refresh() }, [])
        const monthLabel = `${month.getFullYear()}-${pad2(month.getMonth() + 1)}`
        const dateKeyOf = day => `${day.getFullYear()}-${pad2(day.getMonth() + 1)}-${pad2(day.getDate())}`
        const allTodos = calendar.data?.todos ?? []
        const visibleTodos = allTodos.filter(todo => {
          if (todo.deletedAt) return false
          if (filter === 'archived') return todo.state === 'archived'
          if (filter === 'unarchived') return todo.state === 'open'
          return true
        })
        const todosOnDay = day => visibleTodos.filter(todo => todo.date === dateKeyOf(day))
        const todoSyncState = calendar.data?.todoSync ?? { repo: null, lastSyncAt: null, error: null, conflicts: [] }
        const localCalendar = calendar.data?.config?.localCalendar === true
        const conflictItems = (todoSyncState.conflicts ?? []).map(id => ({
          id,
          title: allTodos.find(todo => todo.id === id)?.title ?? id,
        }))
      const openNewTodo = day => {
        setTodoError(null)
        setTodoEditor({ date: dateKeyOf(day), requestId: newRequestId() })
      }
      const openExistingTodo = todo => {
        setTodoError(null)
        setTodoEditor({ todo, requestId: newRequestId() })
      }
        const clearTodoDrag = () => {
          dragTodoRef.current = null
          setDragTodoId(null)
          setDragOverDate(null)
        }
        const startTodoDrag = (event, todo) => {
          if (todo?.state !== 'open' || todo.deletedAt) return
          dragTodoRef.current = todo
          setDragTodoId(todo.id)
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', todo.id)
          }
        }
        const dropTodoOnDay = async (event, day) => {
          event.preventDefault()
          const todo = dragTodoRef.current ?? visibleTodos.find(item => item.id === dragTodoId)
          const targetDate = dateKeyOf(day)
          clearTodoDrag()
          if (todo === undefined || todo === null || todo.date === targetDate || todoMoveBusy) return
          setTodoMoveBusy(true)
          try {
            await todoMove({ id: todo.id, revision: todo.revision, date: targetDate, requestId: newRequestId() })
            notify(t('calendar.todo.moved', { date: targetDate }))
            await refresh()
          } catch (error) {
            notify(t('calendar.todo.moveFailed', { message: error instanceof Error ? error.message : String(error) }), 'error')
          } finally { setTodoMoveBusy(false) }
        }
        const saveTodoEditor = async draft => {
          setTodoBusy(true)
          setTodoError(null)
          try {
            await todoSave({ ...draft, requestId: todoEditor?.requestId ?? newRequestId() })
            setTodoEditor(null)
            notify(t('calendar.todo.saved'))
            await refresh()
          } catch (error) {
            setTodoError(t('calendar.todo.saveFailed', { message: error instanceof Error ? error.message : String(error) }))
          } finally { setTodoBusy(false) }
        }
        const removeTodoEditor = async todo => {
          setTodoBusy(true)
          setTodoError(null)
          try {
            await todoDelete({ id: todo.id, revision: todo.revision, requestId: newRequestId() })
            setTodoEditor(null)
            notify(t('calendar.todo.deleted'))
            await refresh()
          } catch (error) {
            setTodoError(error instanceof Error ? error.message : String(error))
          } finally { setTodoBusy(false) }
        }
        const archiveTodoEditor = async todo => {
          if (todo === undefined || todo === null) return
          setTodoBusy(true)
          setTodoError(null)
          try {
            await todoArchive({ id: todo.id, revision: todo.revision, requestId: newRequestId() })
            setTodoEditor(null)
            notify(t('calendar.todo.archivedToast'))
            await refresh()
          } catch (error) {
            setTodoError(t('calendar.todo.archiveFailed', { message: error instanceof Error ? error.message : String(error) }))
          } finally { setTodoBusy(false) }
        }
        const restoreTodoEditor = async todo => {
          if (todo === undefined || todo === null) return
          setTodoBusy(true)
          setTodoError(null)
          try {
            await todoRestore({ id: todo.id, revision: todo.revision, requestId: newRequestId() })
            setTodoEditor(null)
            notify(t('calendar.todo.restoredToast'))
            await refresh()
          } catch (error) {
            setTodoError(t('calendar.todo.restoreFailed', { message: error instanceof Error ? error.message : String(error) }))
          } finally { setTodoBusy(false) }
        }
        const openTodoWorkspace = workspaceId => {
          if (workspaceId === undefined || workspaceId === null || workspaceId === '') return
          if (!hostById.has(workspaceId)) return
          setTodoEditor(null)
          selectionStore.set({ workspaceId })
        }
        const convertTodoEditor = async (todo, kind) => {
          if (todo === undefined || todo === null) return
          let target
          try { target = await pickDirectory?.() } catch (error) { setTodoError(error instanceof Error ? error.message : String(error)); return }
          if (target === undefined || target === null || target === '') return
          setTodoBusy(true)
          setTodoError(null)
          const requestId = newRequestId()
          try {
            const submit = initialize => todoConvert({
              id: todo.id,
              kind,
              path: target,
              initialize: initialize === true,
              revision: todo.revision,
              requestId,
              conversionId: requestId,
            })
            try {
              await submit(false)
            } catch (error) {
              if (String(error?.code ?? '').endsWith('not_git_repo') && window.confirm(t('calendar.todo.convertInitConfirm'))) await submit(true)
              else throw error
            }
            setTodoEditor(null)
            notify(t('calendar.todo.convertDone'))
            await refresh()
          } catch (error) {
            setTodoError(t('calendar.todo.convertFailed', { message: error instanceof Error ? error.message : String(error) }))
          } finally { setTodoBusy(false) }
        }
        const runTodoSync = async () => {
          if (todoSyncBusy) return
          setTodoSyncBusy(true)
          setTodoError(null)
          try {
            const result = await todoSync(newRequestId())
            const conflicts = result?.conflicts ?? []
            if (conflicts.length > 0) notify(t('calendar.todo.syncConflicts', { n: conflicts.length }), 'error')
            else notify(t('calendar.todo.syncDone'))
            await refresh()
          } catch (error) {
            notify(t('calendar.todo.syncFailed', { message: error instanceof Error ? error.message : String(error) }), 'error')
          } finally { setTodoSyncBusy(false) }
        }
        const runResolveConflict = async (id, choice) => {
          if (todoSyncBusy) return
          setTodoSyncBusy(true)
          setTodoError(null)
          try {
            const result = await todoResolveConflict({ id, choice })
            if (result?.syncError) notify(t('calendar.todo.syncFailed', { message: result.syncError }), 'error')
            else notify(t('calendar.todo.conflictResolved'))
            await refresh()
          } catch (error) {
            notify(t('calendar.todo.syncFailed', { message: error instanceof Error ? error.message : String(error) }), 'error')
          } finally { setTodoSyncBusy(false) }
        }
        const filtered = workspaceSnapshot.items.filter(workspace => {
          const host = hostById.get(workspace.workspaceId)
          if (host === undefined) return false
          const archived = host.archivedAt !== undefined && host.archivedAt !== null
          if (filter === 'unarchived') return !archived
          if (filter === 'archived') return archived
          return true
        })
        const days = daysInMonth(month.getFullYear(), month.getMonth())
        const firstDay = new Date(month.getFullYear(), month.getMonth(), 1).getDay()
        const cells = []
        for (let index = 0; index < firstDay; index += 1) cells.push(null)
        for (let day = 1; day <= days; day += 1) cells.push(new Date(month.getFullYear(), month.getMonth(), day))
        while (cells.length % 7 !== 0) cells.push(null)
        const weeks = []
        for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7))
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
        const dayWorkspaces = day => {
          const start = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
          const end = start + 86_400_000
          return filtered.filter(workspace => {
            const host = hostById.get(workspace.workspaceId)
            if (host === undefined) return false
            const created = new Date(host.createdAt).getTime()
            if (Number.isNaN(created)) return false
            const archived = host.archivedAt !== undefined && host.archivedAt !== null
            if (!archived) {
              // An unarchived workspace's lifetime ends now, so it appears only
              // in today's cell; tomorrow it moves to tomorrow's cell.
              return start <= todayStart && todayStart < end
            }
            const finish = new Date(host.archivedAt).getTime()
            if (Number.isNaN(finish)) return false
            return created < end && finish >= start
          })
        }
        const drawer = drawerHost !== undefined && drawerHost !== null ? h(Drawer, {
          open: selectedHost !== undefined,
          onClose: () => selectionStore.set({ workspaceId: null }),
          label: t('calendar.drawer.title'),
        },
            h('div', { className: 'wc-drawer-head' },
              h('div', null,
                h('div', { className: 'wc-drawer-title' }, drawerHost.title),
                h('div', { className: 'wc-drawer-sub' }, drawerHost.path),
              ),
              h(IconButton, { label: t('calendar.drawer.close'), onClick: () => selectionStore.set({ workspaceId: null }) }, h(CloseIcon, { size: 16 })),
            ),
            h('div', { className: 'wc-drawer-section' },
              h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.created')), h('span', null, formatDateTime(drawerHost.createdAt))),
              h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.archived')), h('span', null, drawerHost.archivedAt ? formatDateTime(drawerHost.archivedAt) : t('common.none'))),
              h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.defaultEnd')), h('span', null, formatDateTime(drawerHost.defaultArchiveAt))),
              h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.repo')), h('span', { className: 'wc-drawer-repo' }, drawerHost.repo?.remoteUrl ?? t('calendar.drawer.repoNone'))),
              h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.status')), h('span', { className: drawerHost.repo?.status === 'error' ? 'wc-error' : '' }, repoStatusLabel(t, drawerHost))),
              drawerHost.pathMissing ? h('div', { className: 'wc-banner wc-banner-error' }, t('calendar.drawer.pathMissing')) : null,
              drawerHost.repo?.error ? h('div', { className: 'wc-banner wc-banner-error' }, t('calendar.drawer.repoError', { message: drawerHost.repo.error })) : null,
            ),
            h('div', { className: 'wc-drawer-actions' },
              h(TextButton, { tone: 'primary', onClick: () => { startSession(drawerHost.workspaceId); void refresh() } }, h(PlusIcon, { size: 14 }), t('calendar.drawer.newTask')),
              h(TextButton, { tone: 'default', onClick: () => { void openVscode({ workspaceId: drawerHost.workspaceId }).then(() => notify(t('toast.vscodeOpened'))).catch(error => { if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message }); else showError(error, `${t('toast.vscodeFailed')}: `) }) } }, h(VscodeIcon, { size: 14 }), t('calendar.drawer.openVscode')),
              drawerHost.lifecycle === 'archived'
                ? null
                : h(TextButton, {
                  tone: 'default', disabled: busy === 'archive',
                  onClick: () => {
                    const archived = drawerHost.archivedAt !== undefined && drawerHost.archivedAt !== null
                    setBusy('archive')
                    void (archived ? restoreWorkspace(drawerHost.workspaceId) : archiveWorkspace(drawerHost.workspaceId)).then(result => {
                      if (result.failures?.length > 0) notify(t(archived ? 'toast.restoreFailed' : 'toast.archiveFailed', { n: result.failures.length }), 'error')
                      else notify(t(archived ? 'toast.restored' : 'workspace.hiddenToast'))
                      void refresh()
                    }).catch(error => showError(error)).finally(() => setBusy(null))
                  },
                }, h(ArchiveIcon, { size: 14 }), t(drawerHost.archivedAt ? 'calendar.drawer.restore' : 'workspace.hide')),
              h(TextButton, {
                tone: 'default', disabled: syncing,
                onClick: () => {
                  setSyncPending(true)
                  window.setTimeout(() => setSyncPending(false), 6_000)
                  void syncStart(drawerHost.workspaceId).then(result => {
                    notify(result?.alreadyRunning ? t('toast.syncAlreadyRunning') : t('toast.syncStarted'))
                    void refresh()
                  }).catch(error => {
                    setSyncPending(false)
                    showError(error, `${t('toast.syncFailed')}: `)
                  })
                },
              }, syncing ? h(Spinner, { size: 14 }) : h(SyncIcon, { size: 14 }), syncing ? t('calendar.drawer.syncing') : t('calendar.drawer.sync')),
            ),
            syncing ? h('div', { className: 'wc-drawer-sync-progress' },
              h('div', { className: 'wc-progress' },
                h('div', {
                  className: 'wc-progress-fill',
                  style: { width: syncTask?.progress?.total > 0 ? `${Math.round((syncTask.progress.done / syncTask.progress.total) * 100)}%` : '8%' },
                }),
              ),
              h('div', { className: 'wc-modal-note' }, t('calendar.drawer.syncProgress', {
                done: syncTask?.progress?.done ?? 0,
                total: syncTask?.progress?.total ?? 0,
              })),
            ) : null,
            h('div', { className: 'wc-drawer-section' },
              h('div', { className: 'wc-drawer-section-title' }, t('calendar.drawer.tasks')),
              (drawerHost.tasks ?? []).length === 0
                ? h('div', { className: 'wc-tasks-empty' }, t('calendar.drawer.noTasks'))
                : (drawerHost.tasks ?? []).map(task => h(TaskCard, {
                  key: task.sessionId,
                  t,
                  session: sessionList.byId[task.sessionId],
                  task: { ...task, branches: drawerHost.branches ?? [] },
                  onOpen: openTask,
                  onVscode: params => { void openVscode(params).then(() => notify(t('toast.vscodeOpened'))).catch(error => { if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message }); else showError(error, `${t('toast.vscodeFailed')}: `) }) },
                  onBranch: (sessionId, branch) => {
                    void assignBranch(sessionId, branch).then(() => { notify(t('toast.branchUpdated')); void refresh() }).catch(error => showError(error, `${t('toast.branchFailed')}: `))
                  },
                  onRetryPrepare: sessionId => {
                    void retryPrepare(sessionId).then(() => { notify(t('toast.prepareRetryStarted')); void refresh() }).catch(error => showError(error, `${t('toast.prepareRetryFailed')}: `))
                  },
                  onRetryReview: sessionId => {
                    void retryReview(sessionId).then(result => {
                      if (result?.reviewError) notify(t('task.reviewRetryFailedToast', { message: result.reviewError }), 'error')
                      else notify(t('task.reviewRetriedToast'))
                      void refresh()
                    }).catch(error => showError(error))
                  },
                  onDelete: sessionId => setDeleteTarget({
                    sessionId,
                    title: task.title || sessionList.byId[sessionId]?.displayTitle || sessionList.byId[sessionId]?.title || t('task.untitled'),
                  }),
                  onFinalize: sessionId => setArchiveTarget({
                    sessionId,
                    title: task.title || sessionList.byId[sessionId]?.displayTitle || sessionList.byId[sessionId]?.title || t('task.untitled'),
                  }),
                })),
            )
        ) : null
        return h('div', { className: 'wc-calendar' },
          h('div', { className: 'wc-calendar-head' },
            h('div', null,
              h('div', { className: 'wc-calendar-title' }, t('calendar.title')),
              h('div', { className: 'wc-calendar-sub' }, t('calendar.subtitle')),
            ),
            h('div', { className: 'wc-calendar-controls' },
              h('div', { className: 'wc-calendar-filter', role: 'group', 'aria-label': t('calendar.filter.label') },
                ['unarchived', 'archived', 'all'].map(value => h('button', {
                  key: value, type: 'button',
                  className: `wc-filter-btn ${filter === value ? 'wc-filter-btn-active' : ''}`,
                  onClick: () => setFilter(value),
                }, t(`calendar.filter.${value}`))),
              ),
              h(IconButton, { label: t('calendar.prev'), onClick: () => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1)) }, h(ChevronIcon, { size: 16, direction: 'left' })),
              h('div', { className: 'wc-calendar-month' }, monthLabel),
              h(IconButton, { label: t('calendar.next'), onClick: () => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1)) }, h(ChevronIcon, { size: 16, direction: 'right' })),
              h(TextButton, { tone: 'default', onClick: () => setMonth(new Date(now.getFullYear(), now.getMonth(), 1)) }, t('calendar.today')),
              h(TextButton, { tone: 'default', onClick: () => { void refresh(); notify(t('toast.refreshed')) } }, h(RefreshIcon, { size: 14 }), t('calendar.refresh')),
              localCalendar
                ? null
                : h(TextButton, { tone: 'default', disabled: todoSyncBusy, onClick: () => { void runTodoSync() } }, h(SyncIcon, { size: 14 }), todoSyncBusy ? t('calendar.todo.syncing') : t('calendar.todo.sync')),
            ),
          ),
          h('div', { className: 'wc-calendar-legend' },
            h('span', { className: 'wc-legend-note' }, t('calendar.legend.managed')),
            h('span', { className: 'wc-legend-note wc-todo-legend' }, h(TodoListIcon, { size: 12 }), t('calendar.todo.legend')),
            h('span', { className: 'wc-legend-note' }, localCalendar
              ? t('calendar.todo.localMode')
              : todoSyncState.lastSyncAt ? `${t('calendar.todo.syncDone')} · ${formatDateTime(todoSyncState.lastSyncAt)}` : t('calendar.todo.syncLocal')),
            calendar.data?.config?.workRoot ? h('span', { className: 'wc-legend-note' }, `workRoot: ${calendar.data.config.workRoot}`) : null,
            calendar.data?.config?.githubConfigured ? h('span', { className: 'wc-legend-note' }, t('calendar.githubConfigured')) : h('span', { className: 'wc-legend-note' }, t('calendar.githubTokenMissing')),
            h('button', {
              type: 'button',
              className: 'wc-star-btn',
              title: t('calendar.star'),
              onClick: () => { window.open(STAR_URL, '_blank', 'noopener,noreferrer') },
            }, t('calendar.star')),
          ),
          calendar.status === 'loading' ? h('div', { className: 'wc-banner' }, t('calendar.loading')) : null,
          calendar.error ? h('div', { className: 'wc-banner wc-banner-error' },
            `${t('calendar.error', { message: calendar.error })} `,
            h('button', { type: 'button', className: 'wc-link', onClick: () => { void refresh() } }, t('calendar.retry')),
          ) : null,
          !localCalendar && conflictItems.length > 0 ? h('div', { className: 'wc-banner wc-banner-error wc-todo-conflicts' },
            h('div', null, `${t('calendar.todo.syncConflicts', { n: conflictItems.length })} — ${t('calendar.todo.syncConflictHelp')}`),
            conflictItems.map(item => h('div', { key: item.id, className: 'wc-todo-conflict-row' },
              h('span', { className: 'wc-todo-conflict-title' }, item.title),
              h('span', { className: 'wc-todo-conflict-actions' },
                h(TextButton, { disabled: todoSyncBusy, onClick: () => { void runResolveConflict(item.id, 'overwrite') } }, t('calendar.todo.conflictOverwrite')),
                h(TextButton, { disabled: todoSyncBusy, onClick: () => { void runResolveConflict(item.id, 'copy') } }, t('calendar.todo.conflictCopy')),
                h(TextButton, { disabled: todoSyncBusy, onClick: () => { void runResolveConflict(item.id, 'discard') } }, t('calendar.todo.conflictDiscard')),
              ),
            )),
          ) : null,
          !localCalendar && conflictItems.length === 0 && todoSyncState.error ? h('div', { className: 'wc-banner wc-banner-error' },
            t('calendar.todo.syncError', { message: todoSyncState.error }),
          ) : null,
          h('div', { className: 'wc-calendar-scroll' },
            h('div', { className: 'wc-month-grid' },
              h('div', { className: 'wc-month-weekdays' },
                dayNames.map((name, index) => h('div', { key: index, className: 'wc-month-weekday' }, name)),
              ),
              weeks.map((week, weekIndex) => h('div', { key: weekIndex, className: 'wc-month-week' },
                week.map((day, dayIndex) => {
                  if (day === null) return h('div', { key: dayIndex, className: 'wc-month-day wc-month-day-empty' })
                  const items = dayWorkspaces(day)
                  const dayTodos = todosOnDay(day)
                  const weekend = day.getDay() === 0 || day.getDay() === 6
                  const today = sameDay(day, now)
                  const dropTarget = dragOverDate === dateKeyOf(day)
                  return h('div', {
                    key: dayIndex,
                    className: `wc-month-day ${weekend ? 'wc-month-day-weekend' : ''} ${today ? 'wc-month-day-today' : ''} ${dropTarget ? 'wc-month-day-drop' : ''}`,
                    onDragOver: event => {
                      if (dragTodoRef.current === null) return
                      event.preventDefault()
                      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
                      if (dragOverDate !== dateKeyOf(day)) setDragOverDate(dateKeyOf(day))
                    },
                    onDragLeave: event => {
                      if (event.currentTarget.contains(event.relatedTarget)) return
                      setDragOverDate(current => current === dateKeyOf(day) ? null : current)
                    },
                    onDrop: event => { void dropTodoOnDay(event, day) },
                    onDoubleClick: event => {
                      if (event.target.closest('button')) return
                      openNewTodo(day)
                    },
                  },
                    h('div', { className: 'wc-month-day-head' },
                      h('span', { className: 'wc-month-day-number' }, String(day.getDate())),
                      h('button', {
                        type: 'button', className: 'wc-cal-add-todo',
                        title: t('calendar.todo.plus'), 'aria-label': `${t('calendar.todo.plus')} ${dateKeyOf(day)}`,
                        onClick: event => { event.stopPropagation(); openNewTodo(day) },
                      }, '+'),
                    ),
                    h('div', { className: 'wc-month-day-items' },
                      items.slice(0, 4).map(workspace => {
                        const host = hostById.get(workspace.workspaceId)
                        const archived = host.archivedAt !== undefined && host.archivedAt !== null
                        const colorIndex = Number.isInteger(host.color) ? host.color : 0
                        const hue = (colorIndex * 137.508) % 360
                        const saturation = 55 + (colorIndex % 5) * 8
                        const lightness = 45 + (Math.floor(colorIndex / 5) % 5) * 6
                        const ageDays = Math.max(0, Math.floor((now.getTime() - new Date(host.createdAt).getTime()) / 86_400_000))
                        return h('button', {
                          key: workspace.workspaceId,
                          type: 'button',
                          className: `wc-cal-chip ${archived ? 'wc-cal-chip-archived' : ''}`,
                          title: workspace.title,
                          style: { background: `hsl(${hue} ${saturation}% ${lightness}% / 0.12)` },
                          onClick: () => selectionStore.set({ workspaceId: workspace.workspaceId }),
                        },
                          h('span', { className: 'wc-cal-dot', style: { background: `hsl(${hue} ${saturation}% ${lightness}%)` } }),
                          h('span', { className: 'wc-cal-chip-title' }, workspace.title),
                          h('span', { className: 'wc-cal-chip-count' }, archived
                            ? String(host.tasks?.length ?? workspace.sessionIds.length)
                            : t('calendar.createdDaysAgo', { n: ageDays })),
                        )
                      }),
                      dayTodos.slice(0, 4).map(todo => h('button', {
                        key: `todo-${todo.id}`,
                        type: 'button',
                        className: `wc-todo-chip ${todo.state === 'archived' ? 'wc-todo-chip-archived' : ''} ${todo.state === 'open' ? 'wc-todo-chip-draggable' : ''} ${dragTodoId === todo.id ? 'wc-todo-chip-dragging' : ''} ${todoSyncState.conflicts?.includes(todo.id) ? 'wc-todo-chip-conflict' : ''}`,
                        title: todo.workspaceLink?.title ? `${todo.title} · ${todo.workspaceLink.title}` : todo.title,
                        draggable: todo.state === 'open',
                        onDragStart: todo.state === 'open' ? event => startTodoDrag(event, todo) : undefined,
                        onDragEnd: clearTodoDrag,
                        onClick: event => { event.stopPropagation(); openExistingTodo(todo) },
                      },
                        h(TodoListIcon, { size: 11 }),
                        h('span', { className: 'wc-cal-chip-title' }, todo.title),
                      )),
                      items.length + dayTodos.length > 8
                        ? h('div', { className: 'wc-cal-more' }, `+${items.length + dayTodos.length - 8}`)
                        : null,
                    ),
                  )
                }),
              )),
              filtered.length === 0 && visibleTodos.length === 0 ? h('div', { className: 'wc-timeline-empty' }, t('calendar.noWorkspaces')) : null,
            ),
          ),
          drawer,
          h(TodoDialog, {
            t,
            open: todoEditor !== null,
            date: todoEditor?.date,
            todo: todoEditor?.todo,
            error: todoError,
            busy: todoBusy,
            workspaces: calendar.data?.workspaces ?? [],
            onClose: () => { if (!todoBusy) setTodoEditor(null) },
            onSave: draft => { void saveTodoEditor(draft) },
            onDelete: todo => { void removeTodoEditor(todo) },
            onConvert: kind => { void convertTodoEditor(todoEditor?.todo, kind) },
            onArchive: todo => { void archiveTodoEditor(todo) },
            onRestore: todo => { void restoreTodoEditor(todo) },
            onOpenWorkspace: workspaceId => { openTodoWorkspace(workspaceId) },
          }),
          h(TaskDeleteDialog, {
            t,
            open: deleteTarget !== null,
            sessionId: deleteTarget?.sessionId,
            title: deleteTarget?.title,
            taskDeleteInfo,
            deleteTask,
            onClose: () => setDeleteTarget(null),
            onDeleted: result => {
              setDeleteTarget(null)
              const pending = []
              if (result?.remotePending) pending.push(t('toast.remoteCleanupPending'))
              if (result?.sessionDeletePending) pending.push(t('toast.sessionDeletePending'))
              if (pending.length > 0) notify(t('toast.taskDeletePartial', { message: pending.join(' / ') }), 'error')
              else notify(t('toast.taskDeleted'))
              void refresh()
            },
          }),
          h(ArchiveTaskDialog, {
            t,
            open: archiveTarget !== null,
            sessionId: archiveTarget?.sessionId,
            title: archiveTarget?.title,
            previewArchiveTask,
            archiveTaskFinal,
            onClose: () => setArchiveTarget(null),
            onArchived: () => {
              setArchiveTarget(null)
              notify(t('task.archiveFinalToast'))
              void refresh()
            },
          }),
          h(Toast, { t }),
          h(VscodeMissing, { t }),
        )
      }

      return {
        ChatUserEditAction,
        ChatClearButton,
        TaskCard,
        TodoDialog,
        CalendarPanel,
      }
    },
  })
})()
