/**
 * Workspace calendar stylesheet as a template literal.
 *
 * Chunk of the workspace calendar Client half. Registered as a package-local
 * module by the module system and loaded from client.js.
 */
(function () {
  const PLUGIN_NAME = 'dsh-dafeiyu-workspace'

  window.__ModuleLoader__.load({
    id: PLUGIN_NAME,
    chunk: 'client.styles.js',
    deps: [],
    factory(require) {
      /* ------------------------------------------------------------------ */
      /* Styles                                                             */
      /* ------------------------------------------------------------------ */

      const CSS = `
        .wc-browser, .wc-calendar { color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.4; }
        .wc-browser { display: flex; flex-direction: column; height: 100%; min-height: 0; }
        .wc-browser-head { padding: 8px 10px 6px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
        .wc-browser-head-row { display: flex; align-items: center; gap: 6px; }
        .wc-browser-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
        .wc-browser-count { font-size: 10px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border-radius: 999px; padding: 0 6px; }
        .wc-spacer { flex: 1; }
        .wc-search { margin-top: 6px; width: 100%; box-sizing: border-box; height: 26px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 0 8px; font-size: 12px; outline: none; }
        .wc-search:focus { border-color: var(--dsw-alias-brand-primary); }
        .wc-browser-tabs { display: flex; gap: 6px; margin-top: 8px; }
        .wc-browser-tab { flex: 1 1 0; height: 28px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: .86; outline: none; transition: background-color .18s ease, color .18s ease, border-color .18s ease, opacity .18s ease; }
        .wc-browser-tab:focus, .wc-browser-tab:focus-visible { outline: none; }
        .wc-browser-tab:hover { opacity: 1; }
        .wc-browser .wc-browser-tabs .wc-browser-tab { background: var(--dsw-alias-bg-layer-2) !important; color: var(--dsw-alias-label-secondary) !important; border-color: var(--dsw-alias-border-l1) !important; }
        .wc-browser .wc-browser-tabs .wc-browser-tab-active { background: var(--dsw-alias-brand-primary) !important; color: var(--dsw-alias-bg-base) !important; border-color: var(--dsw-alias-brand-primary) !important; opacity: 1; font-weight: 600; }
        .wc-browser-scroll { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 4px 0 12px; min-height: 0; }
        .wc-browser-section { margin-bottom: 8px; }
        .wc-browser-section-title { padding: 6px 10px 4px; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
        .wc-browser-section-empty { padding: 4px 10px 8px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
        .wc-workspace { margin: 2px 6px; border-radius: 7px; }
        .wc-workspace-row { display: flex; align-items: center; gap: 4px; min-height: 30px; padding: 2px 4px; border-radius: 6px; cursor: pointer; }
        .wc-workspace-row:hover { background: var(--dsw-alias-bg-layer-2); }
        .wc-workspace-open { background: var(--dsw-alias-bg-layer-1); }
        .wc-workspace-row-managed { box-shadow: inset 2px 0 0 color-mix(in srgb, var(--dsw-alias-brand-primary) 62%, transparent); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 4%, transparent); }
        .wc-workspace-row-managed .wc-folder { color: var(--dsw-alias-brand-primary); }
        .wc-workspace-row-managed.wc-workspace-open { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, var(--dsw-alias-bg-layer-1)); }
        .wc-workspace-title { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 550; }
        .wc-workspace-created { flex: 0 0 auto; font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
        .wc-workspace-count { flex: 0 0 auto; font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
        .wc-workspace-actions { display: flex; align-items: center; gap: 1px; margin-left: auto; opacity: 0; transition: opacity .12s; }
        .wc-workspace-row:hover .wc-workspace-actions, .wc-workspace-open .wc-workspace-actions { opacity: 1; }
        .wc-folder { display: inline-flex; color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
        .wc-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
        .wc-icon-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
        .wc-icon-btn:disabled { opacity: .45; cursor: default; }
        .wc-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 26px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12px; cursor: pointer; white-space: nowrap; }
        .wc-btn:hover { background: var(--dsw-alias-bg-layer-2); }
        .wc-btn:disabled { opacity: .5; cursor: default; }
        .wc-btn-primary { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
        .wc-btn-primary:hover { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); filter: brightness(1.05); }
        .wc-btn-danger { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
        .wc-init-mask { pointer-events: auto; z-index: 5; display: flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--dsw-alias-bg-base) 78%, transparent); backdrop-filter: blur(2px); box-sizing: border-box; padding: 24px; }
        .wc-init-mask-card { display: flex; flex-direction: column; align-items: center; gap: 10px; width: min(420px, 100%); padding: 24px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; background: var(--dsw-alias-bg-overlay); box-shadow: 0 20px 60px rgba(0,0,0,.22); text-align: center; box-sizing: border-box; }
        .wc-init-mask-title { font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary); }
        .wc-init-mask-desc { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
        .wc-init-mask-error { max-width: 100%; font-size: 11px; line-height: 1.45; color: var(--dsw-alias-state-error-primary); word-break: break-word; }
        .wc-init-mask-status { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
        .wc-spinner { display: inline-block; flex: 0 0 auto; border-style: solid; border-color: currentColor; border-top-color: transparent; border-radius: 50%; animation: wc-spin .7s linear infinite; box-sizing: border-box; vertical-align: middle; }
        @keyframes wc-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .wc-hint { position: relative; display: inline-flex; align-items: center; }
        .wc-hint-bubble { position: absolute; top: calc(100% + 6px); left: 0; z-index: 80; width: max-content; max-width: 260px; padding: 7px 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary); font-size: 11px; line-height: 1.45; box-shadow: 0 8px 24px rgba(0,0,0,.18); opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .12s, visibility .12s; white-space: normal; text-align: left; }
        .wc-hint:hover .wc-hint-bubble, .wc-hint:focus-within .wc-hint-bubble { opacity: 1; visibility: visible; }
        .wc-hint-right .wc-hint-bubble { left: auto; right: 0; }
        .wc-hint-up .wc-hint-bubble { top: auto; bottom: calc(100% + 6px); }
        .wc-hint-fixed { position: fixed; top: auto; left: auto; opacity: 1; visibility: visible; }
        .wc-tasks { margin: 0 0 2px 18px; border-left: 1px solid var(--dsw-alias-border-l1); padding-left: 4px; }
        .wc-task { display: flex; align-items: center; gap: 4px; min-height: 28px; padding: 2px 4px; border-radius: 5px; cursor: pointer; position: relative; }
        .wc-task:hover { background: var(--dsw-alias-bg-layer-2); }
        .wc-task-main { background: linear-gradient(90deg, color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, var(--dsw-alias-bg-layer-1)) 0%, color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, var(--dsw-alias-bg-layer-1)) 100%); box-shadow: inset 2px 0 0 color-mix(in srgb, var(--dsw-alias-brand-primary) 72%, transparent); }
        .wc-task-main:hover { background: linear-gradient(90deg, color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, var(--dsw-alias-bg-layer-1)) 0%, color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1)) 100%); }
        .wc-task-main .wc-task-title { font-weight: 600; }
        .wc-task-archived { opacity: .62; }
        .wc-task-leading { display: inline-flex; width: 14px; flex: 0 0 auto; }
        .wc-task-main-leading { width: auto; align-items: center; gap: 3px; }
        .wc-task-main-badge { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border-radius: 999px; background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font-size: 10px; font-weight: 800; line-height: 1; letter-spacing: 0; flex: 0 0 auto; box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); }
        .wc-dot { width: 6px; height: 6px; border-radius: 999px; display: inline-block; flex: 0 0 auto; }
        .wc-dot-running { background: var(--dsw-alias-state-success-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-success-primary) 20%, transparent); animation: wc-dot-blink 1.2s ease-in-out infinite; }
        .wc-dot-done { background: var(--dsw-alias-state-success-primary); }
        .wc-dot-pending { background: var(--dsw-alias-state-warn-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-warn-primary) 20%, transparent); }
        @keyframes wc-dot-blink { 0%, 100% { opacity: 1; } 50% { opacity: .3; } }
        .wc-task-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
        .wc-branch-chip { display: inline-flex; align-items: center; gap: 3px; max-width: 96px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; height: 18px; padding: 0 5px; border-radius: 4px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 10px; cursor: pointer; flex: 0 0 auto; }
        .wc-branch-chip:hover { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
        .wc-task-trailing { display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto; }
        .wc-task-actions { display: inline-flex; align-items: center; gap: 1px; opacity: 0; transition: opacity .12s; }
        .wc-task:hover .wc-task-actions { opacity: 1; }
        .wc-task-hover { display: none; position: absolute; left: 20px; top: calc(100% + 2px); z-index: 20; min-width: 180px; max-width: 280px; padding: 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-overlay); box-shadow: 0 8px 24px rgba(0,0,0,.18); }
        .wc-task:hover .wc-task-hover { display: block; }
        .wc-task-hover:empty { display: none !important; }
        .wc-tasks-empty, .wc-empty { color: var(--dsw-alias-label-secondary); font-size: 12px; }
        .wc-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 30px 16px; text-align: center; }
        .wc-empty-icon { color: var(--dsw-alias-label-secondary); }
        .wc-empty-title { font-weight: 600; color: var(--dsw-alias-label-primary); }
        .wc-empty-hint { max-width: 240px; }
        .wc-badge { display: inline-flex; align-items: center; height: 16px; padding: 0 5px; border-radius: 4px; font-size: 9px; white-space: nowrap; flex: 0 0 auto; }
        .wc-badge-archived { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
        .wc-badge-prep { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); color: var(--dsw-alias-brand-primary); }
        .wc-badge-error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, transparent); color: var(--dsw-alias-state-error-primary); }
        .wc-banner { margin: 6px 10px; padding: 6px 8px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; }
        .wc-banner-error { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); }
        .wc-todo-conflicts { display: flex; flex-direction: column; gap: 6px; }
        .wc-todo-conflict-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
        .wc-todo-conflict-title { font-weight: 600; min-width: 80px; word-break: break-word; }
        .wc-todo-conflict-actions { display: flex; gap: 6px; flex-wrap: wrap; }
        .wc-menu-backdrop { position: fixed; inset: 0; z-index: 40; }
        .wc-menu { position: absolute; right: 8px; top: 30px; z-index: 41; min-width: 170px; padding: 4px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-overlay); box-shadow: 0 10px 30px rgba(0,0,0,.2); }
        .wc-menu-fixed { position: fixed; right: auto; top: auto; max-height: calc(100vh - 16px); overflow-y: auto; }
        .wc-workspace { position: relative; }
        .wc-menu-item { display: flex; align-items: center; gap: 7px; width: 100%; height: 28px; padding: 0 8px; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-primary); font-size: 12px; text-align: left; cursor: pointer; }
        .wc-menu-item:hover { background: var(--dsw-alias-bg-layer-2); }
        .wc-menu-item:disabled { opacity: .5; cursor: default; }
        .wc-menu-danger { color: var(--dsw-alias-state-error-primary); }
        .wc-chat-clear-trigger { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 11px; cursor: pointer; white-space: nowrap; }
        .wc-chat-clear-trigger:hover { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
        .wc-chat-clear-trigger:disabled, .wc-chat-clear-trigger:disabled:hover { opacity: .45; cursor: default; color: var(--dsw-alias-label-secondary); border-color: var(--dsw-alias-border-l1); }
        .wc-chat-edit-label { display: block; margin-bottom: 5px; color: var(--dsw-alias-label-secondary); font-size: 11px; }
        .wc-chat-edit-area { box-sizing: border-box; width: 100%; min-height: 120px; resize: vertical; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 8px 10px; font: inherit; font-size: 12px; line-height: 1.6; outline: none; }
        .wc-chat-edit-area:focus { border-color: var(--dsw-alias-brand-primary); }
        .wc-chat-edit-note { margin-top: 7px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; }
        .wc-chat-edit-error { margin-top: 7px; color: var(--dsw-alias-state-error-primary); font-size: 11px; line-height: 1.5; white-space: pre-wrap; }
        .wc-todo-field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 9px; }
        .wc-todo-field label { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
        .wc-todo-field .wc-input { height: 30px; }
        .wc-todo-field-description { flex: 1 1 auto; min-height: 0; margin-bottom: 0; }
        .wc-todo-description { flex: 1 1 auto; min-height: 180px; }
        .wc-todo-date { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 7px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.45; }
        .wc-todo-date-label { font-weight: 600; color: var(--dsw-alias-label-primary); }
        .wc-todo-date-input { flex: 0 1 170px; width: auto; min-width: 0; }
        .wc-todo-converted { display: flex; align-items: center; gap: 5px; margin-top: 9px; padding: 7px 8px; border-radius: 6px; background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); color: var(--dsw-alias-state-success-primary); font-size: 11px; }
        .wc-todo-archived { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; margin-top: 9px; padding: 7px 8px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; }
        .wc-todo-workspace { margin-top: 9px; padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l1); }
        .wc-todo-workspace-row { display: flex; align-items: center; gap: 6px; }
        .wc-todo-workspace-row .wc-input { flex: 1 1 auto; min-width: 0; }
        .wc-todo-workspace-hint { margin-top: 4px; font-size: 10px; line-height: 1.45; color: var(--dsw-alias-label-secondary); }
        .wc-modal-backdrop { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.35); padding: 20px; }
        .wc-modal { width: min(420px, 100%); max-height: 80vh; overflow: auto; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-overlay); box-shadow: 0 20px 60px rgba(0,0,0,.28); }
        .wc-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 14px 14px 8px; }
        .wc-modal-title { font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary); }
        .wc-modal-desc { margin-top: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
        .wc-modal-body { padding: 4px 14px 12px; }
        .wc-modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 14px 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
        .wc-modal-note { font-size: 11px; color: var(--dsw-alias-label-secondary); }
        .wc-modal-warning { margin-top: 8px; padding: 8px 10px; border-radius: 6px; background: color-mix(in srgb, var(--dsw-alias-state-warning-primary) 10%, transparent); color: var(--dsw-alias-state-warning-primary); font-size: 11px; line-height: 1.5; }
        .wc-checkbox { display: flex; align-items: flex-start; gap: 8px; margin-top: 10px; font-size: 12px; color: var(--dsw-alias-label-primary); }
        .wc-checkbox input { margin: 2px 0 0; }
        .wc-modal-option { display: flex; flex-direction: column; gap: 6px; padding: 12px; margin-bottom: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; }
        .wc-modal-option-title { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
        .wc-modal-option-desc { font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
        .wc-modal-list { margin-top: 8px; max-height: 220px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; }
        .wc-modal-list-row { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); font-size: 11px; }
        .wc-modal-list-row:last-child { border-bottom: none; }
        .wc-modal-list-branch { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); }
        .wc-input { width: 100%; box-sizing: border-box; height: 30px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 0 9px; font-size: 12px; outline: none; }
        .wc-input:focus { border-color: var(--dsw-alias-brand-primary); }
        .wc-input-small { height: 24px; font-size: 11px; padding: 0 6px; }
        .wc-toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 1100; max-width: 70vw; padding: 8px 14px; border-radius: 8px; background: var(--dsw-alias-bg-overlay); border: 1px solid var(--dsw-alias-border-l2); box-shadow: 0 10px 30px rgba(0,0,0,.22); color: var(--dsw-alias-label-primary); font-size: 12px; }
        .wc-toast-error { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
        .wc-rail { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 0; }
        .wc-rail-btn { width: 36px; height: 36px; }
        .wc-calendar { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--dsw-alias-bg-base); padding: 18px 20px 0; box-sizing: border-box; }
        .wc-calendar-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding-bottom: 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
        .wc-calendar-title { font-size: 18px; font-weight: 650; }
        .wc-calendar-sub { margin-top: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
        .wc-calendar-controls { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; justify-content: flex-end; }
        .wc-calendar-month { min-width: 76px; text-align: center; font-size: 13px; font-weight: 600; }
        .wc-calendar-legend { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding: 10px 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
        .wc-legend { display: inline-flex; align-items: center; gap: 5px; }
        .wc-legend::before { content: ''; width: 14px; height: 6px; border-radius: 3px; display: inline-block; }
        .wc-legend-active::before { background: var(--dsw-alias-brand-primary); }
        .wc-legend-archived::before { background: var(--dsw-alias-state-idle-primary); }
        .wc-legend-note { color: var(--dsw-alias-label-secondary); }
        .wc-star-btn { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 999px; border: 1px solid color-mix(in srgb, #f59e0b 38%, transparent); background: color-mix(in srgb, #f59e0b 9%, transparent); color: #f59e0b; font-size: 11px; line-height: 1.5; cursor: pointer; white-space: nowrap; }
        .wc-star-btn:hover { background: color-mix(in srgb, #f59e0b 18%, transparent); border-color: color-mix(in srgb, #f59e0b 55%, transparent); }
        .wc-star-btn:focus-visible { outline: 2px solid color-mix(in srgb, #f59e0b 60%, transparent); outline-offset: 2px; }
        .wc-calendar-scroll { flex: 1; overflow: auto; min-height: 0; padding-bottom: 18px; }
        .wc-month-grid { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); min-width: 760px; }
        .wc-month-weekdays { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); background: var(--dsw-alias-bg-layer-2); border-bottom: 1px solid var(--dsw-alias-border-l1); }
        .wc-month-weekday { padding: 8px 10px; text-align: center; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
        .wc-month-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
        .wc-month-day { min-height: 118px; padding: 6px; border-right: 1px solid var(--dsw-alias-border-l1); border-bottom: 1px solid var(--dsw-alias-border-l1); display: flex; flex-direction: column; gap: 4px; }
        .wc-month-day:nth-child(7n) { border-right: 0; }
        .wc-month-day-empty { background: var(--dsw-alias-bg-layer-2); opacity: .55; }
        .wc-month-day-weekend { background: color-mix(in srgb, var(--dsw-alias-label-secondary) 4%, transparent); }
        .wc-month-day-today { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, var(--dsw-alias-bg-layer-1)); box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent); }
        .wc-month-day-today .wc-month-day-number { color: var(--dsw-alias-state-error-primary); font-weight: 700; }
        .wc-month-day-drop { box-shadow: inset 0 0 0 2px var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1)); }
        .wc-month-day-head { display: flex; align-items: center; justify-content: space-between; }
        .wc-month-day-number { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
        .wc-cal-add-todo { display: inline-grid; place-items: center; width: 18px; height: 18px; padding: 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 5px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 15px; line-height: 1; cursor: pointer; opacity: .34; }
        .wc-month-day:hover .wc-cal-add-todo, .wc-cal-add-todo:focus-visible { opacity: 1; }
        .wc-cal-add-todo:hover { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
        .wc-month-day-items { display: flex; flex-direction: column; gap: 3px; overflow: hidden; }
        .wc-cal-chip { display: flex; align-items: center; gap: 5px; width: 100%; padding: 3px 5px; border: 0; border-radius: 5px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 12px; text-align: left; cursor: pointer; }
        .wc-cal-chip:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
        .wc-todo-chip { display: flex; align-items: center; gap: 4px; box-sizing: border-box; width: 100%; padding: 3px 5px; border: 1px solid #9ca3af; border-radius: 5px; background: #ffffff; color: #111111; font-size: 12px; font-weight: 600; text-align: left; cursor: pointer; }
        .wc-todo-chip:hover { background: #f3f4f6; }
        .wc-todo-chip-draggable { cursor: grab; }
        .wc-todo-chip-draggable:active { cursor: grabbing; }
        .wc-todo-chip-dragging { opacity: .45; }
        .wc-todo-chip-conflict { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
        .wc-todo-chip-archived { opacity: .6; }
        .wc-todo-legend { gap: 4px; }
        .wc-todo-legend::before { display: none; }
        .wc-cal-chip-archived { opacity: .6; }
        .wc-cal-dot { width: 6px; height: 6px; border-radius: 999px; flex: 0 0 auto; }
        .wc-cal-dot-0 { background: #4f46e5; }
        .wc-cal-dot-1 { background: #0ea5e9; }
        .wc-cal-dot-2 { background: #10b981; }
        .wc-cal-dot-3 { background: #f59e0b; }
        .wc-cal-dot-4 { background: #ef4444; }
        .wc-cal-dot-5 { background: #8b5cf6; }
        .wc-cal-chip-title { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
        .wc-cal-chip-count { flex: 0 0 auto; opacity: .6; font-size: 9px; }
        .wc-cal-more { font-size: 9px; color: var(--dsw-alias-label-secondary); }
        .wc-calendar-filter { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); }
        .wc-filter-btn { border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 11px; padding: 4px 9px; border-radius: 5px; cursor: pointer; }
        .wc-filter-btn-active { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-weight: 600; }
        .wc-timeline { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
        .wc-timeline-header { display: flex; align-items: stretch; background: var(--dsw-alias-bg-layer-2); border-bottom: 1px solid var(--dsw-alias-border-l1); }
        .wc-timeline-header-label { width: 220px; flex: 0 0 220px; padding: 8px 10px; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); position: sticky; left: 0; background: var(--dsw-alias-bg-layer-2); z-index: 2; }
        .wc-timeline-days { flex: 1; display: flex; min-width: 0; }
        .wc-day-head { flex: 1 1 0; min-width: 0; padding: 8px 0; text-align: center; font-size: 10px; color: var(--dsw-alias-label-secondary); border-left: 1px solid var(--dsw-alias-border-l1); }
        .wc-day-head-weekend { background: color-mix(in srgb, var(--dsw-alias-label-secondary) 5%, transparent); }
        .wc-timeline-row { display: flex; align-items: stretch; min-height: 46px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
        .wc-timeline-row:last-child { border-bottom: 0; }
        .wc-timeline-label { width: 220px; flex: 0 0 220px; padding: 6px 10px; border: 0; background: var(--dsw-alias-bg-layer-1); color: inherit; text-align: left; cursor: pointer; position: sticky; left: 0; z-index: 2; display: flex; flex-direction: column; justify-content: center; gap: 2px; }
        .wc-timeline-label:hover { background: var(--dsw-alias-bg-layer-2); }
        .wc-timeline-label-title { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .wc-timeline-label-sub { font-size: 10px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .wc-timeline-days { position: relative; flex: 1; display: flex; min-width: 0; }
        .wc-day { flex: 1 1 0; min-width: 0; border-left: 1px solid var(--dsw-alias-border-l1); display: flex; justify-content: center; align-items: flex-start; padding-top: 3px; }
        .wc-day-weekend { background: color-mix(in srgb, var(--dsw-alias-label-secondary) 5%, transparent); }
        .wc-day-today { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, transparent); }
        .wc-day-number { font-size: 9px; color: var(--dsw-alias-label-secondary); opacity: .75; }
        .wc-bar { position: absolute; top: 9px; height: 22px; border: 0; border-radius: 5px; display: flex; align-items: center; gap: 6px; padding: 0 6px; overflow: hidden; cursor: pointer; font-size: 10px; color: var(--dsw-alias-bg-base); box-shadow: 0 1px 0 rgba(0,0,0,.08); }
        .wc-bar-active { background: var(--dsw-alias-brand-primary); }
        .wc-bar-archived { background: var(--dsw-alias-state-idle-primary); color: var(--dsw-alias-label-primary); }
        .wc-bar-clipped-left { border-top-left-radius: 2px; border-bottom-left-radius: 2px; }
        .wc-bar-clipped-right { border-top-right-radius: 2px; border-bottom-right-radius: 2px; }
        .wc-bar-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
        .wc-bar-count { margin-left: auto; opacity: .8; font-size: 9px; }
        .wc-timeline-empty { padding: 28px; text-align: center; color: var(--dsw-alias-label-secondary); }
        .wc-timeline-outside { padding: 8px 10px; font-size: 11px; color: var(--dsw-alias-label-secondary); border-top: 1px solid var(--dsw-alias-border-l1); }
        .wc-drawer-backdrop { position: fixed; inset: var(--dsh-frame-top-clearance, 0px) 0 0 0; z-index: 900; background: rgba(0,0,0,.22); display: flex; justify-content: flex-end; animation: wc-drawer-backdrop-in .18s ease-out; }
        html[data-fullscreen] .wc-drawer-backdrop { inset: 0; }
        .wc-drawer-backdrop-closing { animation: wc-drawer-backdrop-out .2s ease-in forwards; pointer-events: none; }
        .wc-drawer { width: min(380px, 92vw); height: 100%; overflow-y: auto; background: var(--dsw-alias-bg-overlay); border-left: 1px solid var(--dsw-alias-border-l2); box-shadow: -12px 0 40px rgba(0,0,0,.2); padding: 16px; box-sizing: border-box; animation: wc-drawer-slide-in .22s cubic-bezier(.2,.8,.2,1); }
        .wc-drawer-closing { animation: wc-drawer-slide-out .22s ease-in forwards; }
        @keyframes wc-drawer-backdrop-in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes wc-drawer-backdrop-out { from { opacity: 1; } to { opacity: 0; } }
        @keyframes wc-drawer-slide-in { from { transform: translateX(100%); } to { transform: translateX(0); } }
        @keyframes wc-drawer-slide-out { from { transform: translateX(0); } to { transform: translateX(100%); } }
        @media (prefers-reduced-motion: reduce) { .wc-drawer, .wc-drawer-backdrop, .wc-drawer-backdrop-closing, .wc-drawer-closing { animation-duration: .01ms; } }
        .wc-todo-drawer { width: min(420px, 92vw); display: flex; flex-direction: column; overflow: hidden; }
        .wc-todo-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: auto; }
        .wc-todo-body > * { flex-shrink: 0; }
        .wc-todo-body > .wc-todo-field-description { flex: 1 1 auto; }
        .wc-todo-footer { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1); }
        .wc-todo-footer-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 6px; margin-left: auto; }
        .wc-drawer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
        .wc-drawer-title { font-size: 15px; font-weight: 650; }
        .wc-drawer-sub { margin-top: 3px; font-size: 10px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
        .wc-drawer-section { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1); }
        .wc-drawer-kv { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; font-size: 11px; }
        .wc-drawer-kv > span:first-child { color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
        .wc-drawer-kv > span:last-child { text-align: right; word-break: break-all; }
        .wc-drawer-repo { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .wc-drawer-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 12px; }
        .wc-drawer-actions-end { justify-content: flex-end; }
        .wc-drawer-section-title { font-size: 12px; font-weight: 650; margin-bottom: 8px; }
        .wc-drawer-task { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px; margin-bottom: 8px; background: var(--dsw-alias-bg-layer-1); }
        .wc-drawer-task-main { background: linear-gradient(135deg, color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, var(--dsw-alias-bg-layer-1)) 0%, color-mix(in srgb, var(--dsw-alias-brand-primary) 4%, var(--dsw-alias-bg-layer-1)) 100%); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, var(--dsw-alias-border-l1)); box-shadow: inset 3px 0 0 color-mix(in srgb, var(--dsw-alias-brand-primary) 72%, transparent); }
        .wc-drawer-task-archived { opacity: .7; }
        .wc-drawer-task-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .wc-drawer-task-title { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 12px; font-weight: 600; }
        .wc-drawer-task-title-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .wc-drawer-task-meta { display: flex; align-items: center; gap: 8px; margin-top: 4px; font-size: 10px; color: var(--dsw-alias-label-secondary); }
        .wc-running { color: var(--dsw-alias-state-success-primary); }
        .wc-drawer-task-branch { display: flex; align-items: center; gap: 6px; margin-top: 8px; }
        .wc-branch-label { font-size: 10px; color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
        .wc-drawer-task-actions { display: flex; gap: 6px; margin-top: 8px; }
        .wc-drawer-task-error { margin-top: 6px; font-size: 10px; color: var(--dsw-alias-state-error-primary); }
        .wc-error { color: var(--dsw-alias-state-error-primary); }
        .wc-link { border: 0; background: transparent; color: var(--dsw-alias-brand-primary); cursor: pointer; font-size: inherit; padding: 0; }
        .wc-config { display: flex; flex-direction: column; gap: 10px; font-size: 12px; color: var(--dsw-alias-label-primary); }
        .wc-config-summary { font-size: 11px; color: var(--dsw-alias-label-secondary); }
        .wc-config-title { font-weight: 600; }
        .wc-config-section { display: flex; flex-direction: column; gap: 5px; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 9px; }
        .wc-config-note { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.45; }
        .wc-config-row { display: flex; flex-direction: column; gap: 4px; }
        .wc-config-label { color: var(--dsw-alias-label-secondary); font-size: 11px; }
        .wc-config-input-row { display: flex; align-items: center; gap: 6px; }
        .wc-config-input-row .wc-input { flex: 1; min-width: 0; }
        .wc-config-input-row .wc-btn { flex: none; white-space: nowrap; }
        .wc-config-check { display: flex; align-items: center; gap: 6px; font-size: 12px; }
        .wc-config-actions { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
        .wc-config-saved { color: var(--dsw-alias-state-success-primary); font-size: 11px; }
        .wc-config-error { color: var(--dsw-alias-state-error-primary); font-size: 11px; }
        .wc-badge-cloud { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); color: var(--dsw-alias-brand-primary); }
        .wc-badge-review { text-decoration: none; max-width: 92px; overflow: hidden; text-overflow: ellipsis; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); color: var(--dsw-alias-state-warn-primary); }
        .wc-badge-review-open { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); color: var(--dsw-alias-brand-primary); }
        .wc-badge-review-merged { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 15%, transparent); color: var(--dsw-alias-state-success-primary); }
        .wc-badge-review-closed { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
        .wc-badge-regular { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
        .wc-badge-gitlab { background: color-mix(in srgb, #fc6d26 16%, transparent); color: #fc6d26; }
        .wc-cloud-status { font-size: 9px; white-space: nowrap; flex: 0 0 auto; padding: 0 4px; border-radius: 4px; }
        .wc-cloud-status-github { color: var(--dsw-alias-brand-primary); }
        .wc-cloud-status-gitlab { color: #fc6d26; }
        .wc-cloud-status-other { color: var(--dsw-alias-label-secondary); }
        .wc-cloud-status-local { color: var(--dsw-alias-state-idle-primary); }
        .wc-cloud-status-none { color: var(--dsw-alias-label-secondary); opacity: .8; }
        .wc-cloud-status-missing { color: var(--dsw-alias-state-error-primary); }
        .wc-flow-modal { width: min(560px, 100%); }
        .wc-flow-step { display: flex; flex-direction: column; gap: 10px; }
        .wc-flow-step-title { font-size: 12px; color: var(--dsw-alias-label-secondary); }
        .wc-flow-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
        .wc-flow-options { display: flex; flex-direction: column; gap: 6px; }
        .wc-flow-card { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; width: 100%; padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; }
        .wc-flow-card:hover { border-color: var(--dsw-alias-brand-primary); }
        .wc-flow-card-active { border-color: var(--dsw-alias-brand-primary); box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary); }
        .wc-flow-card-icon { color: var(--dsw-alias-brand-primary); }
        .wc-flow-card-title { font-size: 13px; font-weight: 600; }
        .wc-flow-card-desc { font-size: 11px; color: var(--dsw-alias-label-secondary); }
        .wc-flow-option { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; }
        .wc-flow-option:hover { border-color: var(--dsw-alias-brand-primary); }
        .wc-flow-option-active { border-color: var(--dsw-alias-brand-primary); box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary); }
        .wc-flow-option-title { font-size: 12px; font-weight: 600; }
        .wc-flow-option-desc { font-size: 10px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
        .wc-flow-note { font-size: 11px; color: var(--dsw-alias-label-secondary); }
        .wc-flow-error { font-size: 11px; color: var(--dsw-alias-state-error-primary); }
        .wc-flow-working { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); font-size: 11px; color: var(--dsw-alias-label-secondary); }
        .wc-flow-inspect { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); }
        .wc-flow-kv { display: flex; justify-content: space-between; gap: 12px; font-size: 11px; }
        .wc-flow-kv > span:first-child { color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
        .wc-flow-path { word-break: break-all; text-align: right; }
        .wc-flow-section-title { margin-top: 6px; font-size: 12px; font-weight: 600; }
        .wc-flow-repos { display: flex; flex-direction: column; gap: 3px; max-height: 260px; overflow-y: auto; }
        .wc-flow-repo { display: flex; align-items: center; gap: 6px; width: 100%; padding: 6px 8px; border: 1px solid transparent; border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; }
        .wc-flow-repo:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
        .wc-flow-repo-active { border-color: var(--dsw-alias-brand-primary); }
        .wc-flow-repo-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
        .wc-flow-repo-path { flex: 0 0 auto; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; color: var(--dsw-alias-label-secondary); }
        .wc-gitmap { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--dsw-alias-bg-base); padding: 18px 20px 0; box-sizing: border-box; color: var(--dsw-alias-label-primary); font-size: 12px; }
        .wc-gitmap-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding-bottom: 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
        .wc-gitmap-title { font-size: 18px; font-weight: 650; }
        .wc-gitmap-sub { margin-top: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
        .wc-gitmap-loading { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-height: 260px; padding: 24px; color: var(--dsw-alias-label-secondary); }
        .wc-gitmap-loading-title { font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary); }
        .wc-gitmap-loading-hint { font-size: 11px; text-align: center; }
        .wc-gitmap-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
        .wc-gitmap-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; padding: 12px 0; }
        .wc-gitmap-card { padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); }
        .wc-gitmap-card-value { font-size: 22px; font-weight: 650; }
        .wc-gitmap-card-label { margin-top: 2px; font-size: 10px; color: var(--dsw-alias-label-secondary); }
        .wc-gitmap-card-github .wc-gitmap-card-value { color: var(--dsw-alias-brand-primary); }
        .wc-gitmap-card-gitlab .wc-gitmap-card-value { color: #fc6d26; }
        .wc-gitmap-card-local .wc-gitmap-card-value { color: var(--dsw-alias-state-idle-primary); }
        .wc-gitmap-card-none .wc-gitmap-card-value { color: var(--dsw-alias-label-secondary); }
        .wc-gitmap-card-plugin .wc-gitmap-card-value { color: var(--dsw-alias-state-success-primary); }
        .wc-gitmap-card-orphan .wc-gitmap-card-value { color: var(--dsw-alias-state-warn-primary); }
        .wc-gitmap-card-clickable { cursor: pointer; }
        .wc-gitmap-card-active { border-color: var(--dsw-alias-brand-primary); box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary); }
        .wc-gitmap-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-bottom: 8px; }
        .wc-gitmap-search { width: 220px; margin-top: 0; }
        .wc-gitmap-searchbar { display: flex; align-items: center; gap: 8px; }
        .wc-gitmap-repo-search { flex: 1 1 auto; width: auto; min-width: 200px; margin-top: 0; }
        .wc-gitmap-search-status { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
        .wc-gitmap-hint { padding: 4px 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
        .wc-gitmap-filter-note { display: flex; align-items: center; gap: 8px; padding: 4px 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
        .wc-gitmap-orphan { color: var(--dsw-alias-state-warn-primary); }
        .wc-gitmap-scroll { flex: 1; overflow: auto; min-height: 0; padding-bottom: 18px; }
        .wc-gitmap-section { margin-bottom: 16px; }
        .wc-gitmap-section-title { margin: 4px 0 8px; font-size: 13px; font-weight: 650; }
        .wc-gitmap-row { position: relative; display: flex; align-items: flex-start; gap: 12px; padding: 10px; margin-bottom: 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); }
        .wc-gitmap-row-main { flex: 1 1 auto; min-width: 0; }
        .wc-gitmap-row-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13px; font-weight: 600; }
        .wc-gitmap-row-sub { margin-top: 3px; font-size: 10px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
        .wc-gitmap-row-meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 5px; font-size: 10px; color: var(--dsw-alias-label-secondary); }
        .wc-gitmap-repo { color: var(--dsw-alias-brand-primary); }
        .wc-gitmap-row-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; justify-content: flex-end; flex: 0 0 auto; max-width: 48%; }
        @keyframes wc-flow { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
        .wc-workspace-syncing { position: relative; overflow: hidden; }
        .wc-workspace-syncing::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent) 50%, transparent 100%); background-size: 200% 100%; animation: wc-flow 1.4s linear infinite; pointer-events: none; }
        .wc-gitmap-row-busy { overflow: hidden; }
        .wc-gitmap-row-busy::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent) 50%, transparent 100%); background-size: 200% 100%; animation: wc-flow 1.4s linear infinite; pointer-events: none; }
        .wc-gitmap-expand { font-size: 10px; color: var(--dsw-alias-label-secondary); }
        .wc-progress { height: 4px; margin-top: 6px; border-radius: 2px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
        .wc-progress-fill { height: 100%; background: var(--dsw-alias-brand-primary); transition: width .2s ease; }
        .wc-drawer-sync-progress { margin-top: 8px; }
        .wc-gitmap-background { margin: 0 0 6px 10px; padding: 8px 10px; border-left: 2px solid var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, transparent); border-radius: 0 6px 6px 0; }
        .wc-gitmap-sub-head { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; }
        .wc-gitmap-sub-count { font-size: 10px; color: var(--dsw-alias-label-secondary); font-weight: 500; }
        .wc-gitmap-sub-empty { margin-top: 6px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
        .wc-gitmap-sub-row { display: flex; align-items: flex-start; gap: 8px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l1); }
        .wc-gitmap-sub-main { flex: 1 1 auto; min-width: 0; }
        .wc-gitmap-sub-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; font-weight: 550; }
        .wc-gitmap-sub-detail { margin-top: 3px; font-size: 10px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
        @media (max-width: 900px) {
          .wc-workspace-created, .wc-workspace-count { display: none; }
          .wc-calendar { padding: 12px 12px 0; }
          .wc-calendar-head { flex-direction: column; }
          .wc-calendar-controls { justify-content: flex-start; }
          .wc-gitmap { padding: 12px 12px 0; }
          .wc-gitmap-head { flex-direction: column; }
          .wc-gitmap-row { flex-direction: column; }
          .wc-gitmap-row-actions { max-width: 100%; justify-content: flex-start; }
          .wc-gitmap-search { width: 100%; }
        }
      `

      return { CSS }
    },
  })
})()
