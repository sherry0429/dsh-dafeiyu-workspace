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

      /* ------------------------------------------------------------------ */
      /* Plugin configuration form                                          */
      /* ------------------------------------------------------------------ */

      function ConfigForm(props) {
        const { t, loadConfig, saveConfig, view, refresh } = props
        const [state, setState] = React.useState({ status: 'loading', values: null, error: null, saving: false, saved: false })
        const [tokenDraft, setTokenDraft] = React.useState('')
        const [clearToken, setClearToken] = React.useState(false)
        const [gitlabTokenDraft, setGitlabTokenDraft] = React.useState('')
        const [clearGitlabToken, setClearGitlabToken] = React.useState(false)
        const fileRef = React.useRef(null)
        const calendarFileRef = React.useRef(null)
        React.useEffect(() => {
          let cancelled = false
          void loadConfig()
            .then(config => {
              if (!cancelled) setState({ status: 'ready', values: config, error: null, saving: false, saved: false })
            })
            .catch(error => {
              if (!cancelled) setState({ status: 'error', values: null, error: error instanceof Error ? error.message : String(error), saving: false, saved: false })
            })
          return () => { cancelled = true }
        }, [])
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
            clearGithubToken: clearToken,
            gitlabToken: gitlabTokenDraft,
            clearGitlabToken,
          }).then(next => {
            setTokenDraft('')
            setClearToken(false)
            setGitlabTokenDraft('')
            setClearGitlabToken(false)
            setState({ status: 'ready', values: next, error: null, saving: false, saved: true })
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
                notify(t('toast.imported'))
              }).catch(error => showError(error, `${t('config.importFailed')}: `))
            } catch (error) {
              showError(error, `${t('config.importFailed')}: `)
            }
          }
          reader.readAsText(file)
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
        return h('div', { className: 'wc-config' },
          h('div', { className: 'wc-config-title' }, t('config.title')),
          textField('workRoot', t('config.workRoot'), t('config.workRootPlaceholder')),
          textField('proxy', t('config.proxy'), t('config.proxyPlaceholder')),
          textField('githubOwner', t('config.githubOwner'), t('config.githubOwnerPlaceholder')),
          h('label', { className: 'wc-config-row' },
            h('span', { className: 'wc-config-label' }, t('config.githubToken')),
            h('input', {
              className: 'wc-input',
              type: 'password',
              value: tokenDraft,
              placeholder: values.githubTokenSet ? t('config.tokenSet') : t('config.githubTokenPlaceholder'),
              onChange: event => setTokenDraft(event.target.value),
            }),
            h('label', { className: 'wc-config-check' },
              h('input', { type: 'checkbox', checked: clearToken, onChange: event => setClearToken(event.target.checked) }),
              h('span', null, t('config.clearToken')),
            ),
          ),
          h('label', { className: 'wc-config-row' },
            h('span', { className: 'wc-config-label' }, t('config.gitlabToken')),
            h('input', {
              className: 'wc-input',
              type: 'password',
              value: gitlabTokenDraft,
              placeholder: values.gitlabTokenSet ? t('config.tokenSet') : t('config.gitlabToken'),
              onChange: event => setGitlabTokenDraft(event.target.value),
            }),
            h('label', { className: 'wc-config-check' },
              h('input', { type: 'checkbox', checked: clearGitlabToken, onChange: event => setClearGitlabToken(event.target.checked) }),
              h('span', null, t('config.clearToken')),
            ),
          ),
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
