# 云·大肥鱼工作区

> **2.0 Breaking Change：** this release starts from a fresh `state.v3.json` and does not read, transform, or import 1.x plugin state, tasks, archives, or worktree ownership. See the [detailed design and manual upgrade guide](./workspace-evolution-design.md#10-breaking-changes-与用户升级指南). The new behavior in that document supersedes the older 1.x descriptions below where they differ.

This bundle turns selected DeepSeek Harness workspaces into cloud workspaces, keeps their tasks on Git branches, and adds Big Fish Calendar plus a Big Fish Repository for browsing their lifetimes and cloud-repository status.

Install it from npm with `npm install dsh-dafeiyu-workspace`, then enable **云·大肥鱼工作区** in the DSH plugin manager.

## What it adds

- **Enhanced workspace browser** in the left sidebar: creation time beside each name, expandable task lists, branch chips, VS Code buttons, cloud/regular badges, and workspace actions.
- **Big Fish Calendar panel** (`大肥鱼日历` in the sidebar panel list): a month timeline of every cloud workspace, from its creation time to its archive time. Workspaces without an archive time use the configured default lifetime (90 days by default). Clicking a workspace opens a task drawer; clicking a task opens its conversation. Regular workspaces are not tracked. TODOs can optionally link to an existing workspace and can be archived without linking any workspace. Unarchived TODOs can be dragged to another date or moved by editing the date field: this changes only the TODO's calendar record and its position, leaving the workspace (and its tasks, branches and history) untouched, so plans can be deferred without changing the work itself.
- **Big Fish Repository panel** (`大肥鱼仓库` in the sidebar panel list): classifies every workspace as GitHub cloud, GitLab cloud, other cloud, local Git only, or not cloud-synced, and filters them by cloud workspace by default. Instead of listing every GitHub repository, it offers a search field for repositories under the configured owner; a matching repository can be linked to an existing workspace or recovered as a new workspace. Repositories created or adopted by this plugin (`.dsh-cloud.json` marker or the generated `AGENTS.md`) are marked, and repositories left behind by a deleted workspace appear as recoverable entries.
- **Cloud workspace creation**: the add-workspace interaction first asks for a regular or a cloud workspace. For a cloud workspace it checks the picked folder, links an existing cloud repository when the folder has no `.git`, creates a new repository when requested, and initializes or adopts Git accordingly.
- **Host Git automation**: a cloud workspace is initialized as a Git repository (or adopts an existing one), receives generated `README.md`/`AGENTS.md`, and carries a `.dsh-cloud.json` marker. A brand-new repository is created on GitHub when a token is configured; existing remotes (GitHub, GitLab, or any other Git host) are respected. Each task gets a branch name and, when it is opened, a worktree under the plugin working directory. New task branches are named `task-<summary>`, where the summary is an AI-generated English summary of the user's first prompt capped at 20 characters; branches created before this scheme keep their existing names. Repository and worktree preparation runs in the background so creating a session is never blocked; the first model turn waits (configurable) for the worktree and fails closed with `worktree_not_ready` if it is not ready instead of running in the canonical workspace.
- **Default main-branch task**: every cloud workspace gets a prepared task whose fixed name is `M <workspace name>`. It has no initialization overlay, uses the canonical workspace directory on the default branch instead of a separate branch/worktree, and is created automatically when missing (for example after deletion or for an existing cloud workspace).
- **Automatic review requests**: each cloud workspace has `autoReviewEnabled` (new cloud workspaces default on; regular workspaces remain off and do not show the switch). Completed tasks with code changes are pushed and a GitHub Pull Request or GitLab Merge Request is created/reused through `reviewProviders`; it never merges. Managed workspaces keep the setting in `.dsh-cloud.json`, and the workspace menu validates the remote and token before enabling it. Failed PR/MR creation is recorded as `reviewError` and can be retried.
- **Conversion and reversion**: a regular workspace can be converted to a cloud workspace, and a cloud workspace can be reverted. Reverting stops Big Fish Calendar tracking, removes the cloud marker and generated cloud sections, removes `origin`, and deletes the GitHub repository when this plugin created it. The local Git repository remains.
- **Archived task cleanup**: an archived task can be deleted from the archived list or the calendar drawer. Deletion stops activity, removes the task session and its persisted log when the backend supports it, deletes the task worktree, deletes the local branch, and deletes the remote branch. Unmerged branches and dirty worktrees require an explicit force confirmation; shared branches, the default branch, and branches checked out in the main workspace are protected. Remote-branch and session-file cleanup failures are retried in the background.
- **Cloud workspace deletion**: deleting a cloud workspace opens a two-option dialog. The first option reverts it to a regular workspace and then deletes the registration; the second archives and deletes every task, then deletes the registration. Both keep the cloud repository, so it can be recovered from the Big Fish Repository. Regular workspaces keep the shipped delete confirmation.
- **Background tasks**: remote/session cleanup retries and background sync runs are listed per workspace in the Big Fish Repository. Click a workspace row to expand its background tasks, see progress/status, and stop a queued or running task. Workspaces with active background work show a flowing highlight; workspace sync also animates the row, and the calendar drawer shows a spinner and progress bar while a sync runs.
- **VS Code integration**: the task button opens the task's branch worktree in VS Code. It first tries the configured command and `code`, then, on macOS, the app bundle's `code` binary and finally `open -a` so an installed app works without the shell command. If no launcher is found, the UI explains how to install VS Code or its shell command.

## Localization

The plugin follows the DeepSeek Harness display language (Settings → General → Language). Its interface copy is available in Simplified Chinese, English, Japanese, Spanish, French, German, Russian, and Brazilian Portuguese, and the plugin title/description shown in the plugin manager is localized the same way. Technical Git output and error details returned by the host may remain in English.

## Workspace types

| Type | Git automation | Cloud repository | Big Fish Calendar | Big Fish Repository |
| --- | --- | --- | --- | --- |
| Regular workspace | Untouched | Untouched | No | Yes (status shown) |
| Cloud workspace | Managed | Created or adopted | Yes | Yes |

A workspace becomes a cloud workspace only through the cloud creation flow, an explicit conversion, or a recovery link. A workspace added through the regular flow is left exactly as the shipped Harness created it.

## Cloud repository marker

Every managed repository receives `.dsh-cloud.json`:

```json
{
  "plugin": "dsh-dafeiyu-workspace",
  "kind": "dsh-cloud-workspace",
  "version": 1,
  "workspaceId": "…",
  "workspaceTitle": "…",
  "origin": "created",
  "createdAt": "…"
}
```

`origin` is `created` when this plugin created the repository and `adopted` when it linked an existing one. The generated `AGENTS.md` also carries a `dsh-cloud-workspace` comment, so older repositories generated by previous versions are still recognized.

## Recovering a repository after a workspace deletion

Deleting a workspace registration does not delete its cloud repository. To continue from that history:

1. Open **大肥鱼仓库**, search for the repository under **查找云端仓库** (it is marked as unlinked), and choose **找回为工作区**.
2. Pick an empty folder (or a folder with local files).
3. The plugin clones the repository into an empty folder; for a non-empty folder it initializes Git, fetches the remote, and checks out the tracked branch, overwriting conflicting files.
4. The new workspace is registered as a cloud workspace and linked to the repository.

The same result is available from the normal add-workspace flow: choose **云·大肥鱼工作区**, pick the folder, and select the repository in the **是否从已有仓库关联？** step.

## Configuration

Open **Plugins → Installed plugins → 云·大肥鱼工作区 → Configure** (the gear on the component row) to edit these fields:

| Field | Meaning |
| --- | --- |
| `workRoot` | Base directory for task runtime worktrees under `runtime/`. Cloned repositories are placed in the workspace's registered directory. The settings form can open this directory and shows its current disk usage. Empty uses `$DSH_HOME/workspace-calendar`. The legacy `worktrees/` directory is no longer created for new tasks; clean, unreferenced leftovers are pruned automatically. |
| `proxy` | HTTP(S) proxy for git operations, e.g. `http://127.0.0.1:7897`. Empty uses direct access. GitHub API requests use direct access. |
| `githubToken` | GitHub token used to create, delete, and push repositories. Empty falls back to `GITHUB_TOKEN` or `GH_TOKEN`. |
| `gitlabToken` | GitLab token used for branch pushes and Merge Requests. Stored in the DSH credential store when entered in the form; empty falls back to `GITLAB_TOKEN` or `GLAB_TOKEN`. |
| `githubOwner` | GitHub account or organization that owns new repositories. Empty uses the token's user. An organization owner requires a token with permission to create repositories there. |
| `githubPrivate` | Whether newly created GitHub repositories are private. Defaults to `true`; existing Git remotes are never changed. |
| `defaultArchiveDays` | Default workspace lifetime used by Big Fish Calendar when no archive time exists. Defaults to `90`. |
| `autoPush` | Push the repository after archive, promotion, or an explicit sync. Defaults to `true`. |
| `prepareGate` | Wait up to 10 seconds for a task worktree before the first model turn. Defaults to `true`; when enabled, an unready or timed-out worktree blocks the turn with `worktree_not_ready` instead of running in the canonical workspace. |
| `localCalendar` | Keep Big Fish Calendar TODOs local to this profile and stop syncing them with the cloud calendar repository. Defaults to `true`. Local Big Fish Calendar data can be exported and imported as JSON from the same settings form. |
| `vscodeCommand` | Command used to launch VS Code. Defaults to `code`. |

Automatic review is no longer a plugin configuration field. Each cloud workspace has `autoReviewEnabled`: new cloud workspaces default to `true`, regular workspaces remain `false` and do not show the switch, and the cloud-workspace menu changes it via `set-auto-review`. Managed repositories mirror it in `.dsh-cloud.json` on the default branch; the switch requires a GitHub or GitLab remote and the matching token.

## Pushes and credentials

The plugin stores its GitHub and GitLab tokens in the DSH credential store (`workspace-calendar/github-token` and `workspace-calendar/gitlab-token`) and applies them to its own git pushes as transient HTTP headers. A raw `git push`, `git fetch`, or `git ls-remote` run in a shell uses the system Git credential helper instead, so it may open a login dialog or fail with `could not read Username`; that does not mean the plugin token is missing. The workspace UI no longer has a sync button and the task list no longer has a complete button, so agents run `git commit`, `git push`, merges, and PR/MR creation directly in the conversation. For GitHub remotes, first test `ssh -vT git@github.com`: if it prints a successful `Hi <user>!` greeting, the machine is a trusted SSH Git host and git operations can use SSH without configuring HTTPS credentials. Otherwise configure system Git credentials (Git Credential Manager, a PAT, or an SSH key) before pushing manually.

## Limitations

- Existing Git repositories with a remote are never re-created or re-pointed; only a repository without any remote receives a GitHub remote.
- GitHub repository creation and deletion require a token with the matching permission. Without a token the local repository is still initialized, and the remote can be created later.
- A new computer should register an empty directory for the workspace; the plugin then clones the matching remote into it when the remote is known. Missing original paths are reported rather than silently rewritten.
- A new task chat is covered by an initialization overlay and does not create a worktree merely by opening it. Click **Initialize** in the overlay (or send the first message) to create the runtime worktree; opening the task in VS Code also creates it. Archived tasks keep their branch metadata until they are deleted. Preparation failures appear in the task card and the Big Fish Repository's background panel, where they can be cancelled or retried.
- Session deletion uses the JSONL persistence backend's `locate()` capability. On a backend without it, the task is hidden with a tombstone but the session log may remain.
- Remote-branch and session-file cleanup retries run in the background; a workspace registration can be deleted while those retries are still pending.
- GitHub repository search and marker detection use the GitHub REST API and are cached for 30 seconds. The Big Fish Repository only loads search results on demand, so a large account does not slow down its initial load.
- GitLab repositories are detected from the local remote and can be linked by URL. With a configured GitLab token, tasks can push and create/update Merge Requests through `reviewProviders.gitlab`; the plugin does not create GitLab repositories or enumerate their project list.
