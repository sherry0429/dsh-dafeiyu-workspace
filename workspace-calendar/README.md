# dsh-dafeiyu-workspace

> **2.0 breaking change / 不兼容升级**
>
> 新版本使用全新的 `state.v3.json` 数据模型，不读取、不转换、不导入 1.x 的 `state.json`、任务、归档或 worktree 归属。旧数据一律视为不存在，也没有自动迁移入口。
>
> 升级后请重新添加普通工作区，或通过 GIT 地图找回/关联已有的大肥鱼仓库；旧任务分支和 worktree 先按 [升级指南](docs/workspace-evolution-design.md#10-breaking-changes-与用户升级指南) 人工检查、合并或清理。旧文件不会被自动删除。详细行为和字段以 [设计规范 v1.1](docs/workspace-evolution-design.md) 为准。

云·大肥鱼工作区 is a DeepSeek Harness bundle that turns selected workspaces into Git-backed cloud workspaces. Each task becomes a branch and worktree; the plugin adds a calendar for workspace lifetimes, a GIT map for local and cloud-repository status, and recovery for repositories left behind by deleted workspaces.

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
- Git-backed tasks: each task gets a branch and a worktree when opened.
- A calendar panel for workspace lifetimes, with a configurable default period.
- A GIT map for GitHub, GitLab, other remotes, local-only repositories, background tasks, and recoverable repositories.
- VS Code integration for opening a task worktree.
- Archived-task cleanup and cloud-workspace deletion flows.
- GitHub token storage in the DSH credential store; existing remotes are never re-pointed.

## Configuration

Open **Plugins → Installed plugins → 云·大肥鱼工作区 → Configure** and set the fields you need: `workRoot`, `proxy`, `githubToken`, `githubOwner`, `githubPrivate`, `defaultArchiveDays`, `autoPush`, and `vscodeCommand`.

The GitHub token is stored in the DSH credential store and is not written into repositories or exported configuration. New GitHub repositories are private by default.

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
