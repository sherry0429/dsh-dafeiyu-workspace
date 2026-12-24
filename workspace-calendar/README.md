# dsh-dafeiyu-workspace

> **2.0 breaking change / 不兼容升级**
>
> 新版本使用全新的 `state.v3.json` 数据模型，不读取、不转换、不导入 1.x 的 `state.json`、任务、归档或 worktree 归属。旧数据一律视为不存在，也没有自动迁移入口。
>
> 升级后请重新添加普通工作区，或通过大肥鱼仓库找回/关联已有的大肥鱼仓库；旧任务分支和 worktree 先按 [升级指南](docs/workspace-evolution-design.md#10-breaking-changes-与用户升级指南) 人工检查、合并或清理。旧文件不会被自动删除。详细行为和字段以 [设计规范 v1.3](docs/workspace-evolution-design.md) 为准。

云·大肥鱼工作区 is a DeepSeek Harness bundle that turns selected workspaces into Git-backed cloud workspaces. Each task becomes a branch and worktree; the plugin adds a calendar for workspace lifetimes, a Big Fish Repository for local and cloud-repository status, and recovery for repositories left behind by deleted workspaces.

## Install from npm

```bash
npm install dsh-dafeiyu-workspace
```

Or install it into your DSH profile with pnpm:

```bash
pnpm add dsh-dafeiyu-workspace
```

Then open **Plugins → Installed plugins** in DeepSeek Harness and enable **云·大肥鱼工作区**. Configure the GitHub token, owner, and privacy settings only when you need cloud repository creation or pushes.

## What it adds

- Cloud workspace creation and conversion, with `.dsh-cloud.json` markers and generated `README.md` / `AGENTS.md`.
- Git-backed tasks: each task gets a branch; a new task chat is covered by an initialization overlay with an **Initialize** button and only creates its runtime worktree when you click it (sending the first message also initializes it). New worktrees live under `workRoot/runtime`; the legacy `workRoot/worktrees` directory is no longer used and clean leftovers are pruned automatically.
- A default main-branch task: every cloud workspace automatically has a prepared task named `M <workspace name>` that works directly in the canonical workspace on its default branch, needs no initialization, and is recreated if it disappears.
- A Big Fish Calendar panel with TODOs (double-click a date or use +; name, description, date) synced to a separate private cloud calendar repository, with explicit conflict resolution and a local-only mode that supports JSON export / import. A TODO can optionally link to an existing workspace, and can be archived without linking any workspace. Unarchived TODOs can be dragged to another day or moved by editing their date; this only changes the calendar record's date and never touches the linked workspace. Workspace lifetimes are also shown, with a configurable default period.
- Conversion from a TODO into a regular or cloud workspace, keeping converted TODOs as read-only history.
- Automatic review requests: completed tasks with code changes can push their branch and create or reuse a GitHub Pull Request or GitLab Merge Request. The per-workspace switch defaults to on for cloud workspaces, and the plugin never auto-merges.
- A Big Fish Repository for GitHub, GitLab, other remotes, local-only repositories, background tasks, and recoverable repositories.
- VS Code integration for opening a task worktree.
- Archived-task cleanup and cloud-workspace deletion flows.
- GitHub token storage in the DSH credential store; existing remotes are never re-pointed.

## Configuration

Open **Plugins → Installed plugins → 云·大肥鱼工作区 → Configure** and set the fields you need: `workRoot`, `proxy`, `githubToken`, `gitlabToken`, `githubOwner`, `githubPrivate`, `defaultArchiveDays`, `autoPush`, `prepareGate`, `localCalendar`, and `vscodeCommand`.

`autoReviewEnabled` is a per-cloud-workspace switch in the workspace menu. New cloud workspaces default to on, while regular workspaces remain off and do not show the switch; it is stored in plugin state and mirrored to `.dsh-cloud.json` on managed repositories. It supports GitHub Pull Requests and GitLab Merge Requests and requires the matching GitHub or GitLab token. `localCalendar` defaults to on: it keeps Big Fish Calendar TODOs on this machine only and disables cloud TODO sync; use the calendar export/import buttons in the same settings form for backups.

The GitHub token is stored in the DSH credential store and is not written into repositories or exported configuration. New GitHub repositories are private by default.

## Client source layout

The browser half is split into package-local chunks so each concern stays small: `client.js` is the entry, `client.runtime.js` holds shared stores/API helpers/primitives, and `client.locale.js`, `client.browser.js`, `client.calendar.js`, `client.gitmap.js`, `client.config.js`, `client.slots.js`, and `client.styles.js` contain their named sections. Change the owning chunk instead of growing the entry file.

## Requirements

- DeepSeek Harness desktop
- Git
- VS Code and a GitHub token are optional

## Links

- Website: <https://sherry0429.github.io/dsh-dafeiyu-workspace/>
- Repository: <https://github.com/sherry0429/dsh-dafeiyu-workspace>
- Full documentation: [docs/DETAIL.md](https://github.com/sherry0429/dsh-dafeiyu-workspace/blob/main/workspace-calendar/docs/DETAIL.md)
- Issues: <https://github.com/sherry0429/dsh-dafeiyu-workspace/issues>

## License

MIT
