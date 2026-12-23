# Agent instructions for dafeiyu-workspace

This workspace is one Git repository. Tasks are Git branches, not separate repositories.

- Work on the branch assigned to the task by the workspace-calendar plugin. Do not switch branches or create a new repository unless the task requires it.
- Use the task's worktree as the working directory. Keep changes scoped to the workspace.
- Do not rewrite README.md or AGENTS.md unless the task requires it; the plugin generates them once.
- Keep the repository history readable: commit coherent changes with descriptive messages.
- The workspace calendar panel lists tasks and their branches; use it to open a task's conversation or VS Code worktree.

## Cloud workspace

This workspace is a 云·大肥鱼工作区 managed by the workspace-calendar plugin. The Big Fish Repository panel lists its cloud-repository status.


## Git push and credentials

- The plugin's GitHub token lives in the DSH credential store, not in the system Git credential manager.
- Prefer the plugin sync action (Big Fish Repository or workspace menu → 同步) or let the plugin push; it applies the token as a transient HTTP header.
- A raw `git push`, `git fetch`, or `git ls-remote` in a shell uses the system Git credential helper and may pop a GitHub login dialog or fail with "could not read Username". That does not mean the plugin token is missing.
- If a manual push is required, configure Git credentials or use the plugin sync action instead.

<!-- dsh-git-push-note -->


This file is generated once by the plugin. Edit it freely; the plugin will not overwrite an existing file.

<!-- dsh-cloud-workspace: managed by dsh-dafeiyu-workspace -->
