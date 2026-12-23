# dsh-dafeiyu-workspace

**云·大肥鱼工作区** · DeepSeek Harness 云工作区插件

[![npm](https://img.shields.io/npm/v/dsh-dafeiyu-workspace.svg)](https://www.npmjs.com/package/dsh-dafeiyu-workspace)
[![GitHub release](https://img.shields.io/github/v/release/sherry0429/dsh-dafeiyu-workspace.svg)](https://github.com/sherry0429/dsh-dafeiyu-workspace/releases)
[![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-online-2dd4bf)](https://sherry0429.github.io/dsh-dafeiyu-workspace/)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](workspace-calendar/LICENSE)

- npm 包：<https://www.npmjs.com/package/dsh-dafeiyu-workspace>
- GitHub Pages：<https://sherry0429.github.io/dsh-dafeiyu-workspace/>
- 仓库：<https://github.com/sherry0429/dsh-dafeiyu-workspace>
- 版本发布：<https://github.com/sherry0429/dsh-dafeiyu-workspace/releases>
- English site: <https://sherry0429.github.io/dsh-dafeiyu-workspace/en/>
- 完整文档：[workspace-calendar/docs/DETAIL.md](workspace-calendar/docs/DETAIL.md)

> 本 README 优先使用中文；English version is available below.

> **2.0 Breaking Change / 不兼容升级**
>
> 本版本不读取或导入 1.x 的插件状态、旧任务、旧归档和旧 worktree 归属，旧数据按不存在处理，也没有自动迁移按钮。请先阅读 [升级指南](workspace-calendar/docs/workspace-evolution-design.md#10-breaking-changes-与用户升级指南)：重新添加普通工作区，或从大肥鱼仓库找回/关联已有的大肥鱼仓库；旧任务分支和工作目录需人工检查、合并或清理，旧文件不会被自动删除。

## 中文

### 这是什么

云·大肥鱼工作区，让项目在电脑间自由流动。它把 DeepSeek Harness 工作区接入 Git 与云端仓库，让项目不再绑定一台电脑：大肥鱼日历里可以记录 TODO 并同步到大肥鱼日历云端，工作区对应仓库，任务对应分支与 worktree，并通过大肥鱼日历和大肥鱼仓库管理生命周期与云端状态。

### 核心能力

1. **换设备，继续做。** 项目不绑定一台电脑。在另一台设备上打开 DeepSeek Harness，注册云工作区，即可从云端仓库继续之前的工作与创意。
2. **用大肥鱼日历记 TODO，也看见做过什么。** 双击日期或点 + 添加 TODO，保存后立即出现在当天，并同步到大肥鱼日历云端；TODO 可以关联现有工作区，也可以在不关联任何工作区时直接归档（例如通过其他途径完成后）。从创建到归档，也可以回看工作区与任务，点击工作区展开任务、点击任务回到会话。
3. **并行开发，不破坏已有项目。** 工作区对应仓库，任务对应独立分支与 worktree。新想法走新分支，已有项目保持稳定，多个任务可以同时推进。
4. **从 TODO 到交付。** TODO 可以转为普通或云工作区；任务完成后可自动创建 GitHub PR / GitLab MR 供审阅，插件不会自动合并。

### 安装

```bash
npm install dsh-dafeiyu-workspace
```

或安装到 DSH profile：

```bash
pnpm add dsh-dafeiyu-workspace
```

然后在 **Plugins → Installed plugins** 中启用 **云·大肥鱼工作区**。如果之前安装过本地 `@local/workspace-calendar` bundle，请先移除，再启用 npm 包。

> **如果它帮你省下了换设备的麻烦，点个 ★ 就是最好的支持。** → [Star on GitHub](https://github.com/sherry0429/dsh-dafeiyu-workspace)

### GitHub Pages

宣传站点已上线：

**<https://sherry0429.github.io/dsh-dafeiyu-workspace/>**

站点支持中文/英文切换，并会根据访问者 IP 所在国家/地区自动选择语言；页面内也提供手动切换。旧仓库名对应的 Pages 地址不会自动跳转，请使用上面的新地址。

宣传视频（45 秒）：[中文版](docs/assets/promo-zh.mp4) · [English](docs/assets/promo-en.mp4) · 封面：[中文](docs/assets/promo-zh-poster.jpg) / [English](docs/assets/promo-en-poster.jpg)

### 配置与安全

在 **Plugins → Installed plugins → 云·大肥鱼工作区 → Configure** 中按需配置 `workRoot`、`proxy`、`githubToken`、`gitlabToken`、`githubOwner`、`githubPrivate`、`defaultArchiveDays`、`autoPush`、`prepareGate`、`localCalendar` 和 `vscodeCommand`。

- GitHub 与 GitLab Token 保存在 DSH 凭据库，不写入仓库，也不包含在导出的配置中。
- `autoReviewEnabled` 是大肥鱼工作区菜单中的工作区级开关：新的大肥鱼工作区默认开启，普通工作区始终关闭、不显示开关；支持 GitHub PR / GitLab MR，需要对应 token。托管工作区会把它同步到默认分支的 `.dsh-cloud.json`。
- 新建 GitHub 仓库默认私有；已有远程不会被重建或改指向。
- 推送优先使用大肥鱼仓库或工作区菜单的“同步”。
- 大肥鱼日历 TODO 存在插件状态与独立的大肥鱼日历云端仓库里，不写入项目仓库；开启 `localCalendar` 后只保存在本机，可导出 / 导入 JSON 备份。同一 TODO 在两台设备同时修改时不会静默覆盖。
- 自动审查只创建 PR / MR，不会自动合并，需要对应的 GitHub 或 GitLab Token。
- 删除工作区注册不会删除云端仓库；可在大肥鱼仓库中找回。
- 非空目录找回时可能覆盖同名文件，操作前请备份。

### 工作区说明

本仓库本身是一个云·大肥鱼工作区，由 `dsh-dafeiyu-workspace` 插件管理。

- Created: 2026-12-08T13:43:08.810Z
- Remote: <https://github.com/sherry0429/dsh-dafeiyu-workspace.git>
- 每个任务对应一个 Git 分支；任务启动、VS Code 打开或显式打开时会创建 worktree。
- 日历面板展示工作区从创建到归档的生命周期；未归档时使用配置的默认周期。
- `.dsh-cloud.json` 标记由插件创建或接管的云工作区仓库。

### 从本仓库开发

插件源码位于 [`workspace-calendar/`](workspace-calendar/)。本地开发时可以把该目录作为本地 DSH bundle 安装；包级说明见 [`workspace-calendar/README.md`](workspace-calendar/README.md)。

## English

### What it is

Cloud Big Fish Workspace lets projects flow freely between computers. It connects DeepSeek Harness workspaces to Git and cloud repositories: TODOs can be written in Big Fish Calendar and synced to a private cloud calendar, a workspace maps to a repository, a task maps to a branch and worktree, and Big Fish Calendar and Big Fish Repository expose lifetime and cloud status.

### Core capabilities

1. **Continue on another device.** Projects are not tied to one computer. Open DeepSeek Harness on another device, register the cloud workspace, and continue from the cloud repository.
2. **Write TODOs in Big Fish Calendar, and review what you've done.** Double-click a date or use + to add a TODO; it appears on that day immediately and syncs to a private cloud calendar. You can also review workspaces and tasks from creation to archive, open a workspace's tasks, and jump back to a task conversation.
3. **Develop in parallel without breaking existing work.** A workspace maps to a repository, and each task gets an isolated branch and worktree. New ideas can proceed on new branches while the existing project stays stable.
4. **From TODO to delivery.** A TODO can become a regular or cloud workspace, and completed tasks can auto-create GitHub PR / GitLab MRs for review; the plugin never merges.

### Install

```bash
npm install dsh-dafeiyu-workspace
```

Or install into a DSH profile:

```bash
pnpm add dsh-dafeiyu-workspace
```

Then enable **云·大肥鱼工作区** under **Plugins → Installed plugins**. Remove the old local `@local/workspace-calendar` bundle before enabling the npm package.

> **If it saved you the hassle of switching machines, a ★ is the best way to say thanks.** → [Star on GitHub](https://github.com/sherry0429/dsh-dafeiyu-workspace)

### GitHub Pages

The promotional site is live at:

**<https://sherry0429.github.io/dsh-dafeiyu-workspace/>**

The site supports Chinese/English switching and selects a language from the visitor's IP country/region, with a manual toggle. The source lives in [`docs/`](docs/index.html) and is deployed by [`.github/workflows/pages.yml`](.github/workflows/pages.yml). The Pages URL from the previous repository name does not redirect automatically; use the new URL above.

Promo video (45 s): [Chinese](docs/assets/promo-zh.mp4) · [English](docs/assets/promo-en.mp4) · poster: [Chinese](docs/assets/promo-zh-poster.jpg) / [English](docs/assets/promo-en-poster.jpg)

### Configuration and security

Configure `workRoot`, `proxy`, `githubToken`, `gitlabToken`, `githubOwner`, `githubPrivate`, `defaultArchiveDays`, `autoPush`, and `vscodeCommand` under **Plugins → Installed plugins → 云·大肥鱼工作区 → Configure**.

- GitHub and GitLab tokens stay in the DSH credential store and are never written into repositories or exported configuration.
- `autoReviewEnabled` is a per-workspace switch in the cloud-workspace menu: new cloud workspaces default to on, while regular workspaces always remain off and do not show the switch. It supports GitHub PR / GitLab MR when the matching token is configured. Managed workspaces mirror the setting to `.dsh-cloud.json` on the default branch.
- New GitHub repositories are private by default; existing remotes are never re-created or re-pointed.
- Prefer the Big Fish Repository or workspace menu **同步** action for pushes.
- Deleting a workspace registration does not delete its cloud repository; recover it from the Big Fish Repository.
- Recovering into a non-empty directory can overwrite conflicting files; back up first.

### Workspace notes

This repository is a cloud workspace managed by the `dsh-dafeiyu-workspace` plugin.

- Created: 2026-12-08T13:43:08.810Z
- Remote: <https://github.com/sherry0429/dsh-dafeiyu-workspace.git>
- Each task maps to a Git branch; a worktree is created when the task starts, when VS Code opens it, or when it is explicitly opened.
- The calendar shows workspace lifetimes from creation to archive (using the configured default period when no archive time exists) and lets you create TODOs with names, descriptions and dates; TODOs sync to a private cloud calendar.
- Big Fish Calendar TODOs live in plugin state and a separate private cloud calendar repository, never inside project repositories. `localCalendar` keeps them on this machine only, with JSON export / import; a TODO edited on two devices is never overwritten silently.
- Auto-review only creates PR / MRs and never merges; it requires the matching GitHub or GitLab token.
- `.dsh-cloud.json` marks repositories created or adopted by the plugin.

### Develop from this repository

The plugin source lives in [`workspace-calendar/`](workspace-calendar/). Install that directory as a local DSH bundle for development; see [`workspace-calendar/README.md`](workspace-calendar/README.md).

## Star History / Star 趋势

[![Star History Chart](https://api.star-history.com/svg?repos=sherry0429/dsh-dafeiyu-workspace&type=Date)](https://star-history.com/#sherry0429/dsh-dafeiyu-workspace&Date)

## About this project

dafeiyu-workspace is a 云·大肥鱼工作区 (cloud workspace) managed as a Git repository by the workspace-calendar plugin. Each task is a branch; the plugin provides a calendar for browsing workspace lifetimes and a Big Fish Repository for cloud-repository status.

## Branch goal

## Cloud workspace

This workspace is a 云·大肥鱼工作区 managed by the workspace-calendar plugin. The plugin tracks it in Big Fish Calendar and keeps its repository synchronized with the configured cloud remote. The `.dsh-cloud.json` marker identifies repositories created or adopted by the plugin.
