/**
 * Plugin settings form, including GitHub/GitLab token fields and local calendar backup controls.
 *
 * Chunk of the workspace calendar Client half. Registered as a package-local
 * module by the module system and loaded from client.js.
 */
(function () {
  const PLUGIN_NAME = 'dsh-dafeiyu-workspace'

  window.__ModuleLoader__.load({
    id: PLUGIN_NAME,
    chunk: 'client.config.js',
    deps: ['./client.runtime.js'],
    factory(require) {
      const runtime = require('./client.runtime.js')
      const {
        React, h, API, notify, showError, requestJson, TextButton,
      } = runtime

      const formatBytes = bytes => {
        const value = Number(bytes)
        if (!Number.isFinite(value) || value < 0) return '0 B'
        if (value < 1024) return `${Math.round(value)} B`
        const units = ['KB', 'MB', 'GB', 'TB']
        let amount = value / 1024
        let unit = 0
        while (amount >= 1024 && unit < units.length - 1) {
          amount /= 1024
          unit += 1
        }
        return `${amount >= 10 ? amount.toFixed(1) : amount.toFixed(2)} ${units[unit]}`
      }

      /* ------------------------------------------------------------------ */
      /* Plugin configuration form                                          */
      /* ------------------------------------------------------------------ */

      function ConfigForm(props) {
        const { t, loadConfig, saveConfig, view, refresh } = props
        const [state, setState] = React.useState({ status: 'loading', values: null, error: null, saving: false, saved: false })
        const [tokenDraft, setTokenDraft] = React.useState('')
        const [gitlabTokenDraft, setGitlabTokenDraft] = React.useState('')
        const [clearingToken, setClearingToken] = React.useState(null)
        const [workRoot, setWorkRoot] = React.useState({ status: 'loading', data: null, error: null })
        const [openingWorkRoot, setOpeningWorkRoot] = React.useState(false)
        const fileRef = React.useRef(null)
        const calendarFileRef = React.useRef(null)
        const loadWorkRoot = React.useCallback(() => {
          setWorkRoot(current => ({ ...current, status: 'loading', error: null }))
          return requestJson(`${API}/work-root-info`, { cache: 'no-store' }).then(data => {
            setWorkRoot({ status: 'ready', data, error: null })
          }).catch(error => {
            setWorkRoot({ status: 'error', data: null, error: error instanceof Error ? error.message : String(error) })
          })
        }, [])
        React.useEffect(() => {
          let cancelled = false
          void loadWorkRoot()
          void loadConfig()
            .then(config => {
              if (!cancelled) setState({ status: 'ready', values: config, error: null, saving: false, saved: false })
            })
            .catch(error => {
              if (!cancelled) setState({ status: 'error', values: null, error: error instanceof Error ? error.message : String(error), saving: false, saved: false })
            })
          return () => { cancelled = true }
        }, [loadWorkRoot])
        const values = state.values
        if (view === 'summary') {
          return h('span', { className: 'wc-config-summary' },
            values === null
              ? t('config.loading')
              : `${values.defaultArchiveDays ?? 90} ${t('config.days')} · ${values.workRoot || t('config.defaultRoot')}${values.localCalendar ? ` · ${t('config.localCalendarSummary')}` : ''}`)
        }
        if (state.status === 'loading') return h('div', { className: 'wc-config' }, t('config.loading'))
        if (state.status === 'error') return h('div', { className: 'wc-config wc-config-error' }, `${t('config.error')}: ${state.error}`)
        const update = (key, value) => setState(current => ({ ...current, values: { ...current.values, [key]: value }, saved: false }))
        const save = () => {
          setState(current => ({ ...current, saving: true, error: null, saved: false }))
          void saveConfig({
            ...values,
            githubToken: tokenDraft,
            gitlabToken: gitlabTokenDraft,
          }).then(next => {
            setTokenDraft('')
            setGitlabTokenDraft('')
            setState({ status: 'ready', values: next, error: null, saving: false, saved: true })
            void loadWorkRoot()
          }).catch(error => {
            setState(current => ({ ...current, saving: false, error: error instanceof Error ? error.message : String(error) }))
          })
        }
        const exportConfig = () => {
          void requestJson(`${API}/config/export`, { cache: 'no-store' }).then(data => {
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = 'workspace-calendar-config.json'
            document.body.appendChild(link)
            link.click()
            link.remove()
            URL.revokeObjectURL(url)
            notify(t('toast.exported'))
          }).catch(error => showError(error, `${t('config.exportFailed')}: `))
        }
        const importFile = event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file === undefined) return
          const reader = new FileReader()
          reader.onload = () => {
            try {
              const parsed = JSON.parse(String(reader.result ?? '{}'))
              void requestJson(`${API}/config/import`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(parsed),
              }).then(data => {
                setState({ status: 'ready', values: data.config, error: null, saving: false, saved: true })
                void loadWorkRoot()
                notify(t('toast.imported'))
              }).catch(error => showError(error, `${t('config.importFailed')}: `))
            } catch (error) {
              showError(error, `${t('config.importFailed')}: `)
            }
          }
          reader.readAsText(file)
        }
        const openWorkRoot = () => {
          if (openingWorkRoot) return
          setOpeningWorkRoot(true)
          void requestJson(`${API}/open-work-root`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: '{}',
          }).then(() => {
            notify(t('toast.workRootOpened'))
          }).catch(error => {
            showError(error, `${t('config.openWorkRootFailed')}: `)
          }).finally(() => {
            setOpeningWorkRoot(false)
          })
        }
        const clearToken = which => {
          if (clearingToken !== null) return
          setClearingToken(which)
          const payload = which === 'github' ? { clearGithubToken: true } : { clearGitlabToken: true }
          void saveConfig(payload).then(next => {
            if (which === 'github') setTokenDraft('')
            else setGitlabTokenDraft('')
            setState(current => ({
              ...current,
              values: {
                ...current.values,
                githubTokenSet: next.githubTokenSet,
                gitlabTokenSet: next.gitlabTokenSet,
              },
              error: null,
              saved: true,
            }))
            notify(t('toast.tokenCleared'))
          }).catch(error => {
            showError(error, `${t('config.clearToken')}: `)
          }).finally(() => {
            setClearingToken(null)
          })
        }
        const exportCalendar = () => {
          void requestJson(`${API}/todo-export`, { cache: 'no-store' }).then(data => {
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = `workspace-calendar-todos-${new Date().toISOString().slice(0, 10)}.json`
            document.body.appendChild(link)
            link.click()
            link.remove()
            URL.revokeObjectURL(url)
            notify(t('config.calendarExported'))
          }).catch(error => showError(error, `${t('config.calendarExportFailed')}: `))
        }
        const importCalendarFile = event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file === undefined) return
          const reader = new FileReader()
          reader.onload = () => {
            try {
              const parsed = JSON.parse(String(reader.result ?? '{}'))
              void requestJson(`${API}/todo-import`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(parsed),
              }).then(result => {
                notify(t('config.calendarImported', {
                  added: result?.added ?? 0,
                  updated: result?.updated ?? 0,
                  skipped: result?.skipped ?? 0,
                }))
                if (typeof refresh === 'function') void refresh()
              }).catch(error => showError(error, `${t('config.calendarImportFailed')}: `))
            } catch (error) {
              showError(error, `${t('config.calendarImportFailed')}: `)
            }
          }
          reader.readAsText(file)
        }
        const textField = (key, label, placeholder, type = 'text') => h('label', { key, className: 'wc-config-row' },
          h('span', { className: 'wc-config-label' }, label),
          h('input', {
            className: 'wc-input',
            type,
            value: values[key] ?? '',
            placeholder,
            onChange: event => update(key, event.target.value),
          }),
        )
        const numberField = (key, label) => h('label', { key, className: 'wc-config-row' },
          h('span', { className: 'wc-config-label' }, label),
          h('input', {
            className: 'wc-input',
            type: 'number',
            min: 1,
            max: 3650,
            value: values[key] ?? 90,
            onChange: event => update(key, event.target.value === '' ? '' : Number(event.target.value)),
          }),
        )
        const checkField = (key, label) => h('label', { key, className: 'wc-config-check' },
          h('input', {
            type: 'checkbox',
            checked: Boolean(values[key]),
            onChange: event => update(key, event.target.checked),
          }),
          h('span', null, label),
        )
        const tokenField = (which, label, draft, setDraft, tokenSet, placeholder) => h('div', { className: 'wc-config-row' },
          h('span', { className: 'wc-config-label' }, label),
          h('div', { className: 'wc-config-input-row' },
            h('input', {
              className: 'wc-input',
              type: 'password',
              value: draft,
              placeholder: tokenSet ? t('config.tokenSet') : placeholder,
              onChange: event => setDraft(event.target.value),
            }),
            h(TextButton, {
              tone: 'default',
              disabled: tokenSet !== true || clearingToken !== null,
              title: t('config.clearToken'),
              onClick: () => clearToken(which),
            }, t('config.clearToken')),
          ),
        )
        const workRootUsage = workRoot.status === 'loading'
          ? t('config.workRootSizeLoading')
          : workRoot.status === 'error'
            ? t('config.workRootSizeUnavailable')
            : workRoot.data?.exists === true
              ? t('config.workRootSize', { size: formatBytes(workRoot.data.sizeBytes), count: workRoot.data.fileCount ?? 0 })
              : t('config.workRootSizeMissing')
        return h('div', { className: 'wc-config' },
          h('div', { className: 'wc-config-title' }, t('config.title')),
          h('div', { className: 'wc-config-row' },
            h('span', { className: 'wc-config-label' }, t('config.workRoot')),
            h('div', { className: 'wc-config-input-row' },
              h('input', {
                className: 'wc-input',
                type: 'text',
                value: values.workRoot ?? '',
                placeholder: t('config.workRootPlaceholder'),
                onChange: event => update('workRoot', event.target.value),
              }),
              h(TextButton, { tone: 'default', disabled: openingWorkRoot, onClick: openWorkRoot }, t('config.openWorkRoot')),
            ),
            h('div', { className: 'wc-config-note' }, workRootUsage),
          ),
          textField('proxy', t('config.proxy'), t('config.proxyPlaceholder')),
          textField('githubOwner', t('config.githubOwner'), t('config.githubOwnerPlaceholder')),
          tokenField('github', t('config.githubToken'), tokenDraft, setTokenDraft, values.githubTokenSet === true, t('config.githubTokenPlaceholder')),
          tokenField('gitlab', t('config.gitlabToken'), gitlabTokenDraft, setGitlabTokenDraft, values.gitlabTokenSet === true, t('config.gitlabToken')),
          h('div', { className: 'wc-config-note' }, t('config.gitlabTokenHelp')),
          checkField('githubPrivate', t('config.githubPrivate')),
          numberField('defaultArchiveDays', t('config.defaultArchiveDays')),
          checkField('autoPush', t('config.autoPush')),
          checkField('prepareGate', t('config.prepareGate')),
          h('div', { className: 'wc-config-section' },
            h('div', { className: 'wc-config-title' }, t('config.calendarTitle')),
            checkField('localCalendar', t('config.localCalendar')),
            h('div', { className: 'wc-config-note' }, t('config.localCalendarHelp')),
            h('div', { className: 'wc-config-actions' },
              h(TextButton, { onClick: exportCalendar }, t('config.exportCalendar')),
              h(TextButton, { onClick: () => calendarFileRef.current?.click() }, t('config.importCalendar')),
              h('input', { ref: calendarFileRef, type: 'file', accept: 'application/json,.json', style: { display: 'none' }, onChange: importCalendarFile }),
            ),
          ),
          textField('vscodeCommand', t('config.vscodeCommand'), 'code'),
          h('div', { className: 'wc-config-actions' },
            h(TextButton, { tone: 'primary', disabled: state.saving, onClick: save }, state.saving ? t('config.saving') : t('config.save')),
            h(TextButton, { onClick: exportConfig }, t('config.export')),
            h(TextButton, { onClick: () => fileRef.current?.click() }, t('config.import')),
            h('input', { ref: fileRef, type: 'file', accept: 'application/json,.json', style: { display: 'none' }, onChange: importFile }),
            state.saved ? h('span', { className: 'wc-config-saved' }, t('config.saved')) : null,
          ),
          state.error ? h('div', { className: 'wc-config-error' }, `${t('config.error')}: ${state.error}`) : null,
        )
      }

      return {
        ConfigForm,
      }
    },
  })
})()
