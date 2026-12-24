# dafeiyu-workspace Agent 指南

本工作区是一个 Git 仓库。任务是 Git 分支，不是独立的仓库。

- 在 workspace-calendar 插件分配给该任务的分支上工作。除非任务需要，不要切换分支或新建仓库。
- 任务运行时，插件会为其提供隐藏的临时 worktree 作为工作目录；对用户可见的工作区仍是唯一的规范目录。请把改动限制在工作区内。
- 除非任务需要，不要改写 README.md 或 AGENTS.md；插件只生成它们一次。
- 保持提交历史清晰：把相关改动合并成有意义的提交，并使用清晰的提交信息。
- 大肥鱼日历面板列出任务及其分支，可用它打开任务对话或 VS Code worktree。

## 云工作区

本工作区是由 workspace-calendar 插件管理的云·大肥鱼工作区。大肥鱼仓库面板显示其云端仓库状态。`.dsh-cloud.json` 标记用于识别由插件创建或接入的仓库。

## Git 连接、推送与凭据

工作区界面已不再提供同步按钮，任务列表也不再有“完成任务”按钮；提交、推送、合并到 main、创建 PR/MR 等 Git 操作直接在对话中让 Agent 执行，任务本身可直接归档。

1. 先查看远端：`git remote -v`。如果远端是 GitHub：
2. 检查 SSH：`ssh -vT git@github.com`。如果输出包含 `Hi <用户名>!`（连接成功），说明这台机器本身是受信任的 SSH Git 机器，可以直接通过 SSH 执行 `git fetch`、`git push`、`git ls-remote` 等操作，无需再配置 HTTPS 凭据。
3. 如果 SSH 检测失败，或远端不是 SSH 协议：为系统 Git 配置凭据（Git Credential Manager、PAT 或 SSH 密钥），然后再手动执行 Git 操作。

注意事项：

- 插件的 GitHub token 保存在 DSH 凭据库中，不在系统 Git 凭据管理器里；插件自己推送时会把 token 作为临时 HTTP 请求头使用。
- 在 shell 中直接执行 `git push`、`git fetch`、`git ls-remote` 时使用的是系统 Git 凭据配置，可能弹出 GitHub 登录框或报错 "could not read Username"；这不代表插件 token 缺失。
- 需要插件 token 的操作（如自动审查、标记同步）仍由插件自身完成。

<!-- dsh-git-push-note -->

本文件由插件生成一次，可自由编辑；插件不会覆盖已存在的文件。

<!-- dsh-cloud-workspace: managed by dsh-dafeiyu-workspace -->
