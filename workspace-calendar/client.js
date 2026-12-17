/* rev: diagnostics-2 */
/**
 * Git workspace calendar — Client half.
 *
 * Replaces the workspace browser with an enhanced list (creation time, branch
 * chips, VS Code actions) and adds a calendar main panel. Plain-JS module; only
 * React is imported from the browser module table.
 */
const PLUGIN_NAME = 'dsh-dafeiyu-workspace'

window.__ModuleLoader__.load({
  id: PLUGIN_NAME,
  factory(require) {
    const React = require('react')
    const h = React.createElement
    let ReactDOM
    try { ReactDOM = require('react-dom') } catch (_ignored) { ReactDOM = undefined }
    const NS = 'workspaceCalendar'
    const PANEL_ID = 'workspace-calendar'
    const GITMAP_PANEL_ID = 'workspace-gitmap'
    const API = '/api/workspace-calendar'
    reportClientDiagnostic('factory-start')

    /* ------------------------------------------------------------------ */
    /* Locale dictionaries                                                */
    /* ------------------------------------------------------------------ */

    const zh = {
      'panel.title': '日历',
      'panel.description': '按创建与归档时间浏览工作区',
      'browser.title': '工作区',
      'browser.search': '搜索工作区或任务',
      'browser.add': '添加工作区',
      'browser.calendar': '日历',
      'browser.empty': '暂无工作区',
      'browser.emptyHint': '添加一个目录作为工作区，插件会把它初始化为 Git 仓库。',
      'browser.unarchived': '未归档工作区',
      'browser.archived': '已归档工作区',
      'browser.noUnarchived': '暂无未归档工作区',
      'browser.noArchived': '暂无已归档内容',
      'browser.rail.expand': '展开侧栏',
      'browser.rail.add': '添加工作区',
      'browser.rail.calendar': '打开日历',
      'browser.noPicker': '目录选择器不可用',
      'workspace.created': '创建于 {time}',
      'workspace.collapse': '收起',
      'workspace.expand': '展开',
      'workspace.tasks': '{n} 个任务',
      'workspace.archived': '已归档',
      'workspace.menu': '工作区操作',
      'workspace.rename': '重命名',
      'workspace.delete': '删除',
      'workspace.archive': '归档工作区',
      'workspace.restore': '恢复工作区',
      'workspace.sync': '同步到远程',
      'workspace.vscode': '在 VS Code 中打开',
      'workspace.newTask': '新建任务',
      'workspace.calendar': '在日历中查看',
      'workspace.missing': '目录缺失',
      'workspace.repoPending': 'Git 初始化中',
      'workspace.repoError': 'Git 错误',
      'workspace.repoOk': 'Git 已就绪',
      'task.untitled': '未命名任务',
      'task.open': '打开聊天',
      'task.vscode': 'VS Code',
      'task.branch': '分支',
      'task.branchPlaceholder': '输入或选择分支',
      'task.branchApply': '应用',
      'task.prepare': '准备中',
      'task.prepareFailed': '准备失败',
      'task.prepareCancelled': '已取消',
      'task.prepareRetry': '重试准备',
      'toast.prepareRetryStarted': '已重新开始准备',
      'toast.prepareRetryFailed': '重试准备失败：{message}',
      'gitmap.background.prepare': '准备任务',
      'gitmap.background.retry': '重试',
      'config.prepareGate': '首轮等待工作树准备完成',
      'task.menu': '任务操作',
      'task.created': '创建于 {time}',
      'task.archived': '已归档',
      'task.statusRunning': '运行中',
      'task.statusDone': '已完成，未查看',
      'task.statusPending': '等待处理',
      'task.sessionMissing': '会话记录不可用',
      'modal.cancel': '取消',
      'modal.confirm': '确定',
      'modal.close': '关闭',
      'modal.renameWorkspace': '重命名工作区',
      'modal.workspaceName': '工作区名称',
      'modal.deleteWorkspace': '删除工作区',
      'modal.deleteDesc': '将从工作区列表移除“{name}”。文件夹与会话记录会保留，会话会出现在“未分组”下。',
      'modal.archiveWorkspace': '归档工作区',
      'modal.archiveDesc': '将归档“{name}”的全部任务，并停止仍在运行的工作。',
      'modal.restoreWorkspace': '恢复工作区',
      'modal.restoreDesc': '将恢复“{name}”的全部任务，并清除归档时间。',
      'modal.vscodeMissing': '需要先安装 VS Code',
      'modal.vscodeMissingDesc': '未找到可用的 VS Code 启动方式。请先安装 Visual Studio Code；macOS 上可在 VS Code 命令面板执行“Shell Command: Install ‘code’ command in PATH”，或把 VS Code 安装到“应用程序”目录。',
      'modal.vscodeDownload': '下载 VS Code',
      'toast.renamed': '工作区已重命名',
      'toast.deleted': '工作区已删除',
      'toast.archived': '工作区已归档',
      'toast.archiveFailed': '归档完成，但 {n} 个任务失败',
      'toast.restored': '工作区已恢复',
      'toast.restoreFailed': '恢复完成，但 {n} 个任务失败',
      'toast.taskArchived': '任务已归档',
      'toast.taskRestored': '任务已恢复',
      'toast.synced': '已同步 {n} 个分支',
      'toast.syncFailed': '同步失败：{message}',
      'toast.branchUpdated': '分支已更新',
      'toast.branchFailed': '分支更新失败：{message}',
      'toast.added': '工作区已添加',
      'toast.addFailed': '添加工作区失败：{message}',
      'toast.vscodeOpened': '已在 VS Code 中打开',
      'toast.vscodeFailed': '打开 VS Code 失败：{message}',
      'toast.refreshed': '已刷新',
      'task.delete': '删除任务',
      'modal.deleteTask': '删除任务',
      'modal.deleteTaskDesc': '将删除任务“{name}”的会话、分支和工作树。此操作不可撤销。',
      'modal.deleteTaskSession': '会话：{id}',
      'modal.deleteTaskBranch': '分支：{branch}',
      'modal.deleteTaskWorktree': '工作树：{path}',
      'modal.deleteTaskUnmerged': '该分支有 {n} 个提交未合并到 {branch}。',
      'modal.deleteTaskDirty': '工作树有未提交修改。',
      'modal.deleteTaskShared': '分支被其他任务共享，将保留分支。',
      'modal.deleteTaskDefault': '这是默认分支，将保留分支。',
      'modal.deleteTaskForce': '强制删除：丢弃未提交修改并删除未合并分支。',
      'modal.deleteTaskBlocked': '无法删除：{message}',
      'modal.deleteTaskLoading': '正在检查…',
      'modal.deleteTaskConfirm': '删除任务',
      'modal.deleteTaskNoInfo': '无法获取删除预览。',
      'modal.deleteTaskSessionUnsupported': '当前后端不支持删除会话文件，任务会从列表隐藏。',
      'toast.taskDeleted': '任务已删除',
      'toast.taskDeleteFailed': '删除任务失败：{message}',
      'toast.taskDeletePartial': '任务已删除，部分清理将在后台重试：{message}',
      'toast.remoteCleanupPending': '远端分支待清理',
      'toast.sessionDeletePending': '会话文件待清理',
      'browser.cleanupArchived': '清理已归档任务',
      'modal.cleanupArchived': '清理已归档任务',
      'modal.cleanupArchivedDesc': '将删除“{name}”的 {n} 个已归档任务及其会话、分支和工作树。',
      'modal.cleanupArchivedSummary': '共 {total} 个任务，{deletable} 个可删除，{blocked} 个被阻断。',
      'modal.cleanupArchivedBlocked': '被阻断',
      'modal.cleanupArchivedForce': '强制清理：丢弃未提交修改并删除未合并分支。',
      'modal.cleanupArchivedConfirm': '开始清理',
      'toast.cleanupDone': '已清理 {n} 个任务',
      'toast.cleanupPartial': '清理完成，{n} 个任务失败',
      'modal.deleteCloudWorkspace': '删除大肥鱼工作区',
      'modal.deleteCloudWorkspaceDesc': '这是一个大肥鱼工作区。请选择删除方式；云端仓库会保留。',
      'modal.deleteCloudWorkspaceRevert': '还原为原始工作区并删除',
      'modal.deleteCloudWorkspaceRevertDesc': '停止日历追踪并移除云端标记和 origin；本地仓库、任务和分支保留，云端仓库保留。',
      'modal.deleteCloudWorkspaceCleanup': '归档并删除全部任务后删除',
      'modal.deleteCloudWorkspaceCleanupDesc': '归档全部任务，删除会话、分支和工作树，然后删除工作区；云端仓库保留。',
      'modal.deleteCloudWorkspaceCleanupForce': '会强制丢弃未提交修改并删除未合并分支。',
      'modal.deleteCloudWorkspaceRepoRetained': '云端仓库会保留，可稍后从 GIT 地图找回。',
      'modal.deleteCloudWorkspaceTasks': '任务：{n} 个',
      'toast.workspaceDeleted': '工作区已删除',
      'toast.workspaceDeleteFailed': '删除工作区失败：{message}',
      'calendar.drawer.deleteTask': '删除任务',
      'gitmap.summary.pendingCleanup': '待清理 {n}',
      'toast.syncStarted': '同步已在后台开始',
      'toast.syncAlreadyRunning': '该工作区已有同步任务',
      'toast.backgroundCancelled': '后台任务已停止',
      'toast.backgroundCancelFailed': '停止后台任务失败：{message}',
      'calendar.drawer.syncing': '同步中…',
      'calendar.drawer.syncProgress': '已推送 {done}/{total} 个分支',
      'gitmap.background.title': '后台任务',
      'gitmap.background.empty': '暂无后台任务',
      'gitmap.background.sync': '同步到远程',
      'gitmap.background.remoteCleanup': '清理远端分支',
      'gitmap.background.sessionCleanup': '清理会话文件',
      'gitmap.background.queued': '等待中',
      'gitmap.background.running': '运行中',
      'gitmap.background.done': '已完成',
      'gitmap.background.failed': '失败',
      'gitmap.background.cancelled': '已取消',
      'gitmap.background.cancel': '停止',
      'gitmap.background.progress': '{done}/{total}',
      'gitmap.background.nextRetry': '下次重试：{time}',
      'gitmap.background.branch': '分支：{branch}',
      'gitmap.background.session': '会话：{id}',
      'calendar.title': '工作区日历',
      'calendar.subtitle': '按创建与归档时间浏览工作区；点击工作区查看任务。',
      'calendar.prev': '上个月',
      'calendar.next': '下个月',
      'calendar.today': '今天',
      'calendar.refresh': '刷新',
      'calendar.legend.created': '创建',
      'calendar.legend.archived': '归档',
      'calendar.legend.default': '未归档按默认时长显示',
      'calendar.legend.unarchived': '未归档',
      'calendar.legend.managed': '仅显示云·大肥鱼工作区',
      'calendar.filter.label': '过滤',
      'calendar.filter.unarchived': '未归档',
      'calendar.filter.archived': '已归档',
      'calendar.filter.all': '全部',
      'calendar.createdDaysAgo': '创建于 {n} 天前',
      'calendar.githubConfigured': 'GitHub：已配置',
      'calendar.githubTokenMissing': 'GitHub：缺少令牌',
      'config.title': '云·大肥鱼工作区配置',
      'config.loading': '正在读取配置…',
      'config.error': '配置错误',
      'config.save': '保存',
      'config.saving': '保存中…',
      'config.saved': '已保存',
      'config.workRoot': '工作目录',
      'config.workRootPlaceholder': '留空使用默认目录',
      'config.proxy': 'Git 代理',
      'config.proxyPlaceholder': '例如 http://127.0.0.1:7897，留空则直连',
      'config.githubOwner': 'GitHub 账号或组织',
      'config.githubOwnerPlaceholder': '留空则使用令牌对应的账号',
      'config.githubToken': 'GitHub 令牌',
      'config.githubTokenPlaceholder': '留空则使用 GITHUB_TOKEN / GH_TOKEN',
      'config.githubPrivate': '新建仓库默认私有',
      'config.defaultArchiveDays': '默认归档天数',
      'config.autoPush': '归档后自动推送',
      'config.vscodeCommand': 'VS Code 命令',
      'config.defaultRoot': '默认目录',
      'config.days': '天',
      'config.tokenSet': '已保存（留空保持不变）',
      'config.clearToken': '清除已保存的令牌',
      'config.export': '导出配置',
      'config.import': '导入配置',
      'config.exportFailed': '导出失败',
      'config.importFailed': '导入失败',
      'toast.exported': '配置已导出',
      'toast.imported': '配置已导入',
      'calendar.loading': '正在加载日历…',
      'calendar.error': '日历加载失败：{message}',
      'calendar.retry': '重试',
      'calendar.noWorkspaces': '本月没有工作区',
      'calendar.outside': '本月之外还有 {n} 个工作区',
      'calendar.drawer.title': '工作区详情',
      'calendar.drawer.close': '关闭',
      'calendar.drawer.path': '路径',
      'calendar.drawer.repo': '远程仓库',
      'calendar.drawer.status': '状态',
      'calendar.drawer.created': '创建时间',
      'calendar.drawer.archived': '归档时间',
      'calendar.drawer.defaultEnd': '默认结束',
      'calendar.drawer.tasks': '任务',
      'calendar.drawer.noTasks': '暂无任务',
      'calendar.drawer.openVscode': '在 VS Code 中打开',
      'calendar.drawer.newTask': '新建任务',
      'calendar.drawer.archiveTask': '归档任务',
      'calendar.drawer.restoreTask': '恢复任务',
      'calendar.drawer.archive': '归档工作区',
      'calendar.drawer.restore': '恢复工作区',
      'calendar.drawer.sync': '同步',
      'calendar.drawer.branch': '分支',
      'calendar.drawer.openChat': '打开聊天',
      'calendar.drawer.vscode': 'VS Code',
      'calendar.drawer.createdAt': '创建于 {time}',
      'calendar.drawer.archivedAt': '归档于 {time}',
      'calendar.drawer.pathMissing': '本机缺少该目录',
      'calendar.drawer.repoNone': '未配置远程',
      'calendar.drawer.repoOk': '已连接',
      'calendar.drawer.repoError': '错误：{message}',
      'calendar.drawer.repoPending': '正在初始化',
      'calendar.drawer.repoMissing': '目录缺失',
      'calendar.drawer.archivedBadge': '已归档',
      'calendar.weekday.sun': '日',
      'calendar.weekday.mon': '一',
      'calendar.weekday.tue': '二',
      'calendar.weekday.wed': '三',
      'calendar.weekday.thu': '四',
      'calendar.weekday.fri': '五',
      'calendar.weekday.sat': '六',
      'common.loading': '加载中…',
      'common.error': '错误',
      'common.close': '关闭',
      'common.cancel': '取消',
      'common.save': '保存',
      'common.apply': '应用',
      'common.delete': '删除',
      'common.confirm': '确定',
      'common.none': '无',
      'common.unknown': '未知',
      'common.refresh': '刷新',
      'panel.gitmap': 'GIT地图',
      'browser.gitmap': 'GIT地图',
      'browser.rail.gitmap': '打开 GIT地图',
      'browser.managed': '云·大肥鱼',
      'browser.regular': '普通工作区',
      'browser.unmanagedHint': '未启用云能力',
      'browser.promote': '转化为云·大肥鱼工作区',
      'browser.demote': '还原为普通工作区',
      'browser.linkRepo': '关联云端仓库',
      'browser.addNormal': '添加普通工作区',
      'browser.addCloud': '添加云·大肥鱼工作区',
      'modal.promoteWorkspace': '转化为云·大肥鱼工作区',
      'modal.promoteDesc': '将把“{name}”初始化为云工作区：启用 Git 自动化、写入 AGENTS.md 与云标记，并创建或关联云端仓库。',
      'modal.promoteCreate': '创建新的云端仓库',
      'modal.promoteLocal': '仅启用本地 Git',
      'modal.promoteAdopt': '使用现有远程仓库',
      'modal.promoteNoToken': '未配置 GitHub 令牌，将只启用本地 Git；稍后可在配置中补充令牌。',
      'modal.demoteWorkspace': '还原为普通工作区',
      'modal.demoteDesc': '将取消“{name}”的云端能力并停止日历追踪。由本插件创建的 GitHub 仓库会被删除；本地 Git 仓库会保留。',
      'modal.linkRepo': '关联云端仓库',
      'modal.linkRepoDesc': '选择一个已有云端仓库，把“{name}”从该仓库的历史继续。',
      'modal.linkRepoNone': '没有可用的云端仓库',
      'modal.linkRepoManual': '或输入仓库地址',
      'modal.linkRepoWarn': '本地目录非空时，检出仓库历史可能覆盖同名文件。',
      'modal.linkRepoBusy': '正在关联…',
      'modal.linkRepoConfirm': '关联',
      'flow.title': '添加工作区',
      'flow.subtitle': '选择工作区的类型。普通工作区不受插件影响。',
      'flow.normal': '普通工作区',
      'flow.normalDesc': '仅注册目录，不初始化 Git，不写入 AGENTS.md，也不进入日历。',
      'flow.cloud': '云·大肥鱼工作区',
      'flow.cloudDesc': '初始化或使用 Git，创建或关联云端仓库，写入 AGENTS.md 与云标记，并启用日历追踪。',
      'flow.choose': '选择文件夹',
      'flow.picking': '正在选择文件夹…',
      'flow.inspectTitle': '检查目录',
      'flow.hasGit': '检测到已有 Git 仓库',
      'flow.noGit': '未检测到 Git 仓库',
      'flow.remote': '远程仓库：{url}',
      'flow.noRemote': '尚未配置远程仓库',
      'flow.empty': '目录为空',
      'flow.nonEmpty': '目录非空',
      'flow.linkTitle': '是否从已有仓库关联？',
      'flow.linkDesc': '该目录还没有 Git 仓库。可以从一个已有云端仓库继续，也可以创建新仓库。',
      'flow.createNew': '创建新的云端仓库',
      'flow.localOnly': '仅启用本地 Git',
      'flow.useExisting': '使用现有远程仓库',
      'flow.adoptLocal': '保留本地 Git，不创建远程',
      'flow.manual': '手动输入仓库地址',
      'flow.repoSearch': '搜索仓库',
      'flow.reposLoading': '正在读取云端仓库…',
      'flow.reposEmpty': '没有找到云端仓库',
      'flow.reposError': '读取仓库失败：{message}',
      'flow.back': '上一步',
      'flow.next': '下一步',
      'flow.confirm': '开始创建',
      'flow.preparing': '正在准备…',
      'flow.creating': '正在创建工作区…',
      'flow.cancel': '取消',
      'toast.promoted': '已转化为云·大肥鱼工作区',
      'toast.promoteFailed': '转化失败：{message}',
      'toast.demoted': '已还原为普通工作区',
      'toast.demoteFailed': '还原失败：{message}',
      'toast.repoDeleted': '云端仓库已删除',
      'toast.repoDeleteFailed': '云端仓库删除失败：{message}',
      'toast.linked': '已关联云端仓库',
      'toast.linkFailed': '关联失败：{message}',
      'toast.gitmapRefreshed': 'GIT地图已刷新',
      'gitmap.title': 'GIT地图',
      'gitmap.subtitle': '查看工作区与云端仓库的关联状态；搜索已有仓库并关联或找回为工作区。',
      'gitmap.refresh': '刷新',
      'gitmap.loading': '正在加载 GIT地图…',
      'gitmap.loadingHint': '正在读取工作区与云端仓库状态，请稍候…',
      'gitmap.error': 'GIT地图加载失败：{message}',
      'gitmap.retry': '重试',
      'gitmap.summary.github': 'GitHub 云端',
      'gitmap.summary.gitlab': 'GitLab 云端',
      'gitmap.summary.other': '其他云端',
      'gitmap.summary.local': '仅本地 Git',
      'gitmap.summary.none': '未云端同步',
      'gitmap.summary.pluginRepos': '插件创建仓库',
      'gitmap.summary.orphanRepos': '待找回仓库',
      'gitmap.tab.workspaces': '工作区',
      'gitmap.noWorkspaces': '没有符合筛选条件的工作区',
      'gitmap.tab.repos': 'GitHub 仓库',
      'gitmap.filter.all': '全部',
      'gitmap.filter.github': 'GitHub',
      'gitmap.filter.gitlab': 'GitLab',
      'gitmap.filter.local': '本地 Git',
      'gitmap.filter.none': '未同步',
      'gitmap.filter.managed': '大肥鱼工作区',
      'gitmap.filter.label': '筛选工作区',
      'gitmap.workspace.managed': '云·大肥鱼',
      'gitmap.workspace.regular': '普通工作区',
      'gitmap.workspace.github': 'GitHub 云端',
      'gitmap.workspace.gitlab': 'GitLab 云端',
      'gitmap.workspace.other': '其他云端',
      'gitmap.workspace.local': '仅本地 Git',
      'gitmap.workspace.none': '未云端同步',
      'gitmap.workspace.missing': '目录缺失',
      'gitmap.workspace.tasks': '{n} 个任务',
      'gitmap.workspace.menu': '工作区操作',
      'gitmap.workspace.promote': '转为云工作区',
      'gitmap.workspace.promoteTip': '转为云工作区：初始化 Git、写入云标记，并按需创建或关联云端仓库。',
      'gitmap.workspace.promoting': '转化中…',
      'gitmap.workspace.demote': '还原',
      'gitmap.workspace.demoting': '还原中…',
      'gitmap.workspace.sync': '同步',
      'gitmap.workspace.syncing': '同步中…',
      'gitmap.workspace.openRepo': '打开仓库',
      'gitmap.workspace.link': '关联仓库',
      'gitmap.workspace.linking': '关联中…',
      'gitmap.workspace.recover': '找回',
      'gitmap.repo.plugin': '插件创建',
      'gitmap.repo.pluginTip': '插件创建仓库：由本插件创建并写入云标记的云端仓库。',
      'gitmap.repo.adopted': '插件接管',
      'gitmap.repo.private': '私有',
      'gitmap.repo.linked': '已关联：{name}',
      'gitmap.repo.orphan': '未关联',
      'gitmap.repo.orphanTip': '未关联仓库：该云端仓库目前没有对应的本地工作区，可以关联到现有工作区，或找回为新工作区。',
      'gitmap.repo.previous': '原工作区：{name}',
      'gitmap.repo.open': '打开',
      'gitmap.repo.menu': '仓库操作',
      'gitmap.repo.filterOrphan': '筛选：待找回仓库',
      'gitmap.repo.filterClear': '清除筛选',
      'gitmap.repo.link': '关联为工作区',
      'gitmap.repo.linkTip': '关联为工作区：把这个仓库关联到一个已存在的工作区目录，不会新建工作区。',
      'gitmap.repo.recover': '找回为工作区',
      'gitmap.repo.recoverTip': '找回为工作区：用这个仓库新建一个云·大肥鱼工作区，并拉取仓库内容。',
      'gitmap.repo.updated': '更新于 {time}',
      'gitmap.repo.noRepos': '暂无 GitHub 仓库',
      'gitmap.repo.noToken': '未配置 GitHub 令牌，无法搜索仓库',
      'gitmap.repo.error': '仓库搜索失败：{message}',
      'gitmap.repo.catalogError': '仓库统计加载失败：{message}',
      'gitmap.repo.searchPlaceholder': '搜索 GitHub 仓库（名称或 owner/name）',
      'gitmap.repo.searchHint': '输入关键字搜索已存在的 GitHub 仓库；找到后可关联为工作区，或找回为新的工作区。',
      'gitmap.repo.searchEmpty': '没有找到匹配的仓库。',
      'gitmap.repo.searchError': '仓库搜索失败：{message}',
      'gitmap.repo.searchLoading': '正在搜索…',
      'gitmap.tab.search': '查找云端仓库',
      'gitmap.summary.pluginReposTip': '插件创建仓库：本插件创建过的云端仓库数量。',
      'gitmap.summary.orphanReposTip': '待找回仓库：工作区已删除、但云端仓库仍可找回的数量。',
      'gitmap.link.title': '关联为工作区',
      'gitmap.link.desc': '选择要关联“{repo}”的工作区。目录为空或没有远程仓库的工作区最适合。',
      'gitmap.link.empty': '没有可关联的工作区',
      'gitmap.link.confirm': '关联',
      'gitmap.link.newCloud': '新建云·大肥鱼工作区',
      'gitmap.addCloud': '添加云·大肥鱼工作区',
      'gitmap.openVscode': 'VS Code',
      'modal.promoting': '正在转化…',
    }

    const en = {
      'panel.title': 'Calendar',
      'panel.description': 'Browse workspaces by creation and archive time',
      'browser.title': 'Workspaces',
      'browser.search': 'Search workspaces or tasks',
      'browser.add': 'Add workspace',
      'browser.calendar': 'Calendar',
      'browser.empty': 'No workspaces yet',
      'browser.emptyHint': 'Add a directory as a workspace; the plugin initializes it as a Git repository.',
      'browser.unarchived': 'Unarchived workspaces',
      'browser.archived': 'Archived workspaces',
      'browser.noUnarchived': 'No unarchived workspaces',
      'browser.noArchived': 'No archived content',
      'browser.rail.expand': 'Expand sidebar',
      'browser.rail.add': 'Add workspace',
      'browser.rail.calendar': 'Open calendar',
      'browser.noPicker': 'Directory picker unavailable',
      'workspace.created': 'Created {time}',
      'workspace.collapse': 'Collapse',
      'workspace.expand': 'Expand',
      'workspace.tasks': '{n} tasks',
      'workspace.archived': 'Archived',
      'workspace.menu': 'Workspace actions',
      'workspace.rename': 'Rename',
      'workspace.delete': 'Delete',
      'workspace.archive': 'Archive workspace',
      'workspace.restore': 'Restore workspace',
      'workspace.sync': 'Sync remote',
      'workspace.vscode': 'Open in VS Code',
      'workspace.newTask': 'New task',
      'workspace.calendar': 'View in calendar',
      'workspace.missing': 'Directory missing',
      'workspace.repoPending': 'Git initializing',
      'workspace.repoError': 'Git error',
      'workspace.repoOk': 'Git ready',
      'task.untitled': 'Untitled task',
      'task.open': 'Open chat',
      'task.vscode': 'VS Code',
      'task.branch': 'Branch',
      'task.branchPlaceholder': 'Type or choose a branch',
      'task.branchApply': 'Apply',
      'task.prepare': 'Preparing',
      'task.prepareFailed': 'Preparation failed',
      'task.prepareCancelled': 'Cancelled',
      'task.prepareRetry': 'Retry preparation',
      'toast.prepareRetryStarted': 'Preparation restarted',
      'toast.prepareRetryFailed': 'Retry preparation failed: {message}',
      'gitmap.background.prepare': 'Preparing task',
      'gitmap.background.retry': 'Retry',
      'config.prepareGate': 'Wait for worktree preparation before the first turn',
      'task.menu': 'Task actions',
      'task.created': 'Created {time}',
      'task.archived': 'Archived',
      'task.statusRunning': 'Running',
      'task.statusDone': 'Completed, unviewed',
      'task.statusPending': 'Waiting for attention',
      'task.sessionMissing': 'Session record unavailable',
      'modal.cancel': 'Cancel',
      'modal.confirm': 'Confirm',
      'modal.close': 'Close',
      'modal.renameWorkspace': 'Rename workspace',
      'modal.workspaceName': 'Workspace name',
      'modal.deleteWorkspace': 'Delete workspace',
      'modal.deleteDesc': 'This removes “{name}” from the workspace list. The folder and session logs are kept; its sessions appear under Ungrouped.',
      'modal.archiveWorkspace': 'Archive workspace',
      'modal.archiveDesc': 'This archives every task in “{name}” and stops any work still running.',
      'modal.restoreWorkspace': 'Restore workspace',
      'modal.restoreDesc': 'This restores every task in “{name}” and clears its archive time.',
      'modal.vscodeMissing': 'Install VS Code first',
      'modal.vscodeMissingDesc': 'No working VS Code launcher was found. Install Visual Studio Code; on macOS, run “Shell Command: Install ‘code’ command in PATH” from its Command Palette, or install VS Code into the Applications folder.',
      'modal.vscodeDownload': 'Download VS Code',
      'toast.renamed': 'Workspace renamed',
      'toast.deleted': 'Workspace deleted',
      'toast.archived': 'Workspace archived',
      'toast.archiveFailed': 'Archived, but {n} tasks failed',
      'toast.restored': 'Workspace restored',
      'toast.restoreFailed': 'Restored, but {n} tasks failed',
      'toast.taskArchived': 'Task archived',
      'toast.taskRestored': 'Task restored',
      'toast.synced': 'Synced {n} branches',
      'toast.syncFailed': 'Sync failed: {message}',
      'toast.branchUpdated': 'Branch updated',
      'toast.branchFailed': 'Branch update failed: {message}',
      'toast.added': 'Workspace added',
      'toast.addFailed': 'Add workspace failed: {message}',
      'toast.vscodeOpened': 'Opened in VS Code',
      'toast.vscodeFailed': 'VS Code failed: {message}',
      'toast.refreshed': 'Refreshed',
      'task.delete': 'Delete task',
      'modal.deleteTask': 'Delete task',
      'modal.deleteTaskDesc': 'This deletes the session, branch, and worktree of "{name}". This cannot be undone.',
      'modal.deleteTaskSession': 'Session: {id}',
      'modal.deleteTaskBranch': 'Branch: {branch}',
      'modal.deleteTaskWorktree': 'Worktree: {path}',
      'modal.deleteTaskUnmerged': 'This branch has {n} commit(s) not merged into {branch}.',
      'modal.deleteTaskDirty': 'The worktree has uncommitted changes.',
      'modal.deleteTaskShared': 'The branch is shared by another task and will be kept.',
      'modal.deleteTaskDefault': 'This is the default branch and will be kept.',
      'modal.deleteTaskForce': 'Force delete: discard uncommitted changes and delete unmerged commits.',
      'modal.deleteTaskBlocked': 'Cannot delete: {message}',
      'modal.deleteTaskLoading': 'Checking…',
      'modal.deleteTaskConfirm': 'Delete task',
      'modal.deleteTaskNoInfo': 'Could not load the delete preview.',
      'modal.deleteTaskSessionUnsupported': 'This backend cannot delete session files; the task will be hidden from the list.',
      'toast.taskDeleted': 'Task deleted',
      'toast.taskDeleteFailed': 'Delete task failed: {message}',
      'toast.taskDeletePartial': 'Task deleted; some cleanup will retry in the background: {message}',
      'toast.remoteCleanupPending': 'Remote branch cleanup pending',
      'toast.sessionDeletePending': 'Session file cleanup pending',
      'browser.cleanupArchived': 'Clean archived tasks',
      'modal.cleanupArchived': 'Clean archived tasks',
      'modal.cleanupArchivedDesc': 'This deletes {n} archived task(s) in "{name}" with their sessions, branches, and worktrees.',
      'modal.cleanupArchivedSummary': 'Total {total}, {deletable} deletable, {blocked} blocked.',
      'modal.cleanupArchivedBlocked': 'Blocked',
      'modal.cleanupArchivedForce': 'Force cleanup: discard uncommitted changes and delete unmerged branches.',
      'modal.cleanupArchivedConfirm': 'Start cleanup',
      'toast.cleanupDone': 'Cleaned {n} task(s)',
      'toast.cleanupPartial': 'Cleanup finished; {n} task(s) failed',
      'modal.deleteCloudWorkspace': 'Delete cloud workspace',
      'modal.deleteCloudWorkspaceDesc': 'This is a cloud workspace. Choose a deletion path; the cloud repository is retained.',
      'modal.deleteCloudWorkspaceRevert': 'Revert to a regular workspace and delete',
      'modal.deleteCloudWorkspaceRevertDesc': 'Stops calendar tracking and removes the cloud marker and origin; local repository, tasks, and branches remain; the cloud repository is retained.',
      'modal.deleteCloudWorkspaceCleanup': 'Archive and delete all tasks, then delete',
      'modal.deleteCloudWorkspaceCleanupDesc': 'Archives all tasks, deletes sessions, branches, and worktrees, then deletes the workspace; the cloud repository is retained.',
      'modal.deleteCloudWorkspaceCleanupForce': 'This force-discards uncommitted changes and deletes unmerged branches.',
      'modal.deleteCloudWorkspaceRepoRetained': 'The cloud repository is retained and can be recovered from the GIT map.',
      'modal.deleteCloudWorkspaceTasks': 'Tasks: {n}',
      'toast.workspaceDeleted': 'Workspace deleted',
      'toast.workspaceDeleteFailed': 'Delete workspace failed: {message}',
      'calendar.drawer.deleteTask': 'Delete task',
      'gitmap.summary.pendingCleanup': 'Pending cleanup {n}',
      'toast.syncStarted': 'Sync started in the background',
      'toast.syncAlreadyRunning': 'A sync task is already running for this workspace',
      'toast.backgroundCancelled': 'Background task stopped',
      'toast.backgroundCancelFailed': 'Stop background task failed: {message}',
      'calendar.drawer.syncing': 'Syncing…',
      'calendar.drawer.syncProgress': 'Pushed {done}/{total} branches',
      'gitmap.background.title': 'Background tasks',
      'gitmap.background.empty': 'No background tasks',
      'gitmap.background.sync': 'Sync to remote',
      'gitmap.background.remoteCleanup': 'Clean up remote branch',
      'gitmap.background.sessionCleanup': 'Clean up session file',
      'gitmap.background.queued': 'Queued',
      'gitmap.background.running': 'Running',
      'gitmap.background.done': 'Done',
      'gitmap.background.failed': 'Failed',
      'gitmap.background.cancelled': 'Cancelled',
      'gitmap.background.cancel': 'Stop',
      'gitmap.background.progress': '{done}/{total}',
      'gitmap.background.nextRetry': 'Next retry: {time}',
      'gitmap.background.branch': 'Branch: {branch}',
      'gitmap.background.session': 'Session: {id}',
      'calendar.title': 'Workspace calendar',
      'calendar.subtitle': 'Browse workspace lifetimes by creation and archive time; click a workspace for its tasks.',
      'calendar.prev': 'Previous month',
      'calendar.next': 'Next month',
      'calendar.today': 'Today',
      'calendar.refresh': 'Refresh',
      'calendar.legend.created': 'Created',
      'calendar.legend.archived': 'Archived',
      'calendar.legend.default': 'Unarchived bars use the default lifetime',
      'calendar.legend.unarchived': 'Unarchived',
      'calendar.legend.managed': 'Cloud workspaces only',
      'calendar.filter.label': 'Filter',
      'calendar.filter.unarchived': 'Unarchived',
      'calendar.filter.archived': 'Archived',
      'calendar.filter.all': 'All',
      'calendar.createdDaysAgo': 'Created {n} days ago',
      'calendar.githubConfigured': 'GitHub: configured',
      'calendar.githubTokenMissing': 'GitHub: token missing',
      'config.title': 'Cloud workspace configuration',
      'config.loading': 'Loading configuration…',
      'config.error': 'Configuration error',
      'config.save': 'Save',
      'config.saving': 'Saving…',
      'config.saved': 'Saved',
      'config.workRoot': 'Working directory',
      'config.workRootPlaceholder': 'Leave empty for the default directory',
      'config.proxy': 'Git proxy',
      'config.proxyPlaceholder': 'e.g. http://127.0.0.1:7897; empty uses direct access',
      'config.githubOwner': 'GitHub account or organization',
      'config.githubOwnerPlaceholder': 'Empty uses the token owner',
      'config.githubToken': 'GitHub token',
      'config.githubTokenPlaceholder': 'Empty falls back to GITHUB_TOKEN / GH_TOKEN',
      'config.githubPrivate': 'New repositories are private',
      'config.defaultArchiveDays': 'Default archive days',
      'config.autoPush': 'Push after archive',
      'config.vscodeCommand': 'VS Code command',
      'config.defaultRoot': 'default directory',
      'config.days': 'days',
      'config.tokenSet': 'Saved (leave empty to keep)',
      'config.clearToken': 'Clear saved token',
      'config.export': 'Export configuration',
      'config.import': 'Import configuration',
      'config.exportFailed': 'Export failed',
      'config.importFailed': 'Import failed',
      'toast.exported': 'Configuration exported',
      'toast.imported': 'Configuration imported',
      'calendar.loading': 'Loading calendar…',
      'calendar.error': 'Calendar failed to load: {message}',
      'calendar.retry': 'Retry',
      'calendar.noWorkspaces': 'No workspaces this month',
      'calendar.outside': '{n} workspaces are outside this month',
      'calendar.drawer.title': 'Workspace details',
      'calendar.drawer.close': 'Close',
      'calendar.drawer.path': 'Path',
      'calendar.drawer.repo': 'Remote repository',
      'calendar.drawer.status': 'Status',
      'calendar.drawer.created': 'Created',
      'calendar.drawer.archived': 'Archived',
      'calendar.drawer.defaultEnd': 'Default end',
      'calendar.drawer.tasks': 'Tasks',
      'calendar.drawer.noTasks': 'No tasks yet',
      'calendar.drawer.openVscode': 'Open in VS Code',
      'calendar.drawer.newTask': 'New task',
      'calendar.drawer.archiveTask': 'Archive task',
      'calendar.drawer.restoreTask': 'Restore task',
      'calendar.drawer.archive': 'Archive workspace',
      'calendar.drawer.restore': 'Restore workspace',
      'calendar.drawer.sync': 'Sync',
      'calendar.drawer.branch': 'Branch',
      'calendar.drawer.openChat': 'Open chat',
      'calendar.drawer.vscode': 'VS Code',
      'calendar.drawer.createdAt': 'Created {time}',
      'calendar.drawer.archivedAt': 'Archived {time}',
      'calendar.drawer.pathMissing': 'Directory missing on this machine',
      'calendar.drawer.repoNone': 'No remote configured',
      'calendar.drawer.repoOk': 'Connected',
      'calendar.drawer.repoError': 'Error: {message}',
      'calendar.drawer.repoPending': 'Initializing',
      'calendar.drawer.repoMissing': 'Directory missing',
      'calendar.drawer.archivedBadge': 'Archived',
      'calendar.weekday.sun': 'Sun',
      'calendar.weekday.mon': 'Mon',
      'calendar.weekday.tue': 'Tue',
      'calendar.weekday.wed': 'Wed',
      'calendar.weekday.thu': 'Thu',
      'calendar.weekday.fri': 'Fri',
      'calendar.weekday.sat': 'Sat',
      'common.loading': 'Loading…',
      'common.error': 'Error',
      'common.close': 'Close',
      'common.cancel': 'Cancel',
      'common.save': 'Save',
      'common.apply': 'Apply',
      'common.delete': 'Delete',
      'common.confirm': 'Confirm',
      'common.none': 'None',
      'common.unknown': 'Unknown',
      'common.refresh': 'Refresh',
      'panel.gitmap': 'GIT map',
      'browser.gitmap': 'GIT map',
      'browser.rail.gitmap': 'Open GIT map',
      'browser.managed': 'Cloud workspace',
      'browser.regular': 'Regular workspace',
      'browser.unmanagedHint': 'Cloud disabled',
      'browser.promote': 'Convert to cloud workspace',
      'browser.demote': 'Revert to regular workspace',
      'browser.linkRepo': 'Link cloud repository',
      'browser.addNormal': 'Add regular workspace',
      'browser.addCloud': 'Add cloud workspace',
      'modal.promoteWorkspace': 'Convert to cloud workspace',
      'modal.promoteDesc': 'This turns “{name}” into a cloud workspace: Git automation, generated AGENTS.md and cloud marker, plus a created or linked cloud repository.',
      'modal.promoteCreate': 'Create a new cloud repository',
      'modal.promoteLocal': 'Local Git only',
      'modal.promoteAdopt': 'Use the existing remote',
      'modal.promoteNoToken': 'No GitHub token is configured. Only local Git will be enabled; add a token in the plugin configuration later.',
      'modal.demoteWorkspace': 'Revert to regular workspace',
      'modal.demoteDesc': 'This disables the cloud capability of “{name}” and stops calendar tracking. GitHub repositories created by this plugin are deleted; the local Git repository is kept.',
      'modal.linkRepo': 'Link cloud repository',
      'modal.linkRepoDesc': 'Choose an existing cloud repository to continue “{name}” from its history.',
      'modal.linkRepoNone': 'No cloud repositories available',
      'modal.linkRepoManual': 'Or enter a repository URL',
      'modal.linkRepoWarn': 'When the local directory is not empty, checking out the repository history may overwrite files with the same name.',
      'modal.linkRepoBusy': 'Linking…',
      'modal.linkRepoConfirm': 'Link',
      'flow.title': 'Add workspace',
      'flow.subtitle': 'Choose the workspace type. Regular workspaces are untouched by the plugin.',
      'flow.normal': 'Regular workspace',
      'flow.normalDesc': 'Register the directory only: no Git init, no AGENTS.md, and no calendar tracking.',
      'flow.cloud': 'Cloud workspace',
      'flow.cloudDesc': 'Initialize or reuse Git, create or link a cloud repository, write AGENTS.md and the cloud marker, and enable calendar tracking.',
      'flow.choose': 'Choose folder',
      'flow.picking': 'Choosing a folder…',
      'flow.inspectTitle': 'Inspect directory',
      'flow.hasGit': 'An existing Git repository was found',
      'flow.noGit': 'No Git repository was found',
      'flow.remote': 'Remote: {url}',
      'flow.noRemote': 'No remote repository configured',
      'flow.empty': 'Directory is empty',
      'flow.nonEmpty': 'Directory is not empty',
      'flow.linkTitle': 'Link an existing repository?',
      'flow.linkDesc': 'This directory has no Git repository yet. Continue from an existing cloud repository or create a new one.',
      'flow.createNew': 'Create a new cloud repository',
      'flow.localOnly': 'Local Git only',
      'flow.useExisting': 'Use the existing remote',
      'flow.adoptLocal': 'Keep local Git without a remote',
      'flow.manual': 'Enter a repository URL',
      'flow.repoSearch': 'Search repositories',
      'flow.reposLoading': 'Loading cloud repositories…',
      'flow.reposEmpty': 'No cloud repositories found',
      'flow.reposError': 'Repository loading failed: {message}',
      'flow.back': 'Back',
      'flow.next': 'Next',
      'flow.confirm': 'Start',
      'flow.preparing': 'Preparing…',
      'flow.creating': 'Creating workspace…',
      'flow.cancel': 'Cancel',
      'toast.promoted': 'Converted to a cloud workspace',
      'toast.promoteFailed': 'Conversion failed: {message}',
      'toast.demoted': 'Reverted to a regular workspace',
      'toast.demoteFailed': 'Revert failed: {message}',
      'toast.repoDeleted': 'Cloud repository deleted',
      'toast.repoDeleteFailed': 'Cloud repository deletion failed: {message}',
      'toast.linked': 'Cloud repository linked',
      'toast.linkFailed': 'Link failed: {message}',
      'toast.gitmapRefreshed': 'GIT map refreshed',
      'gitmap.title': 'GIT map',
      'gitmap.subtitle': 'Inspect workspace-to-cloud-repository status; search existing repositories to link or recover them as workspaces.',
      'gitmap.refresh': 'Refresh',
      'gitmap.loading': 'Loading GIT map…',
      'gitmap.loadingHint': 'Reading workspace and cloud repository status, please wait…',
      'gitmap.error': 'GIT map failed to load: {message}',
      'gitmap.retry': 'Retry',
      'gitmap.summary.github': 'GitHub cloud',
      'gitmap.summary.gitlab': 'GitLab cloud',
      'gitmap.summary.other': 'Other cloud',
      'gitmap.summary.local': 'Local Git only',
      'gitmap.summary.none': 'Not cloud-synced',
      'gitmap.summary.pluginRepos': 'Plugin-created repos',
      'gitmap.summary.orphanRepos': 'Recoverable repos',
      'gitmap.tab.workspaces': 'Workspaces',
      'gitmap.noWorkspaces': 'No workspaces match the filter',
      'gitmap.tab.repos': 'GitHub repositories',
      'gitmap.filter.all': 'All',
      'gitmap.filter.github': 'GitHub',
      'gitmap.filter.gitlab': 'GitLab',
      'gitmap.filter.local': 'Local Git',
      'gitmap.filter.none': 'Not synced',
      'gitmap.filter.managed': 'Cloud workspace',
      'gitmap.filter.label': 'Filter workspaces',
      'gitmap.workspace.managed': 'Cloud workspace',
      'gitmap.workspace.regular': 'Regular workspace',
      'gitmap.workspace.github': 'GitHub cloud',
      'gitmap.workspace.gitlab': 'GitLab cloud',
      'gitmap.workspace.other': 'Other cloud',
      'gitmap.workspace.local': 'Local Git only',
      'gitmap.workspace.none': 'Not cloud-synced',
      'gitmap.workspace.missing': 'Directory missing',
      'gitmap.workspace.tasks': '{n} tasks',
      'gitmap.workspace.menu': 'Workspace actions',
      'gitmap.workspace.promote': 'Make cloud',
      'gitmap.workspace.promoteTip': 'Make cloud: initialize Git, write the cloud marker, and create or link a cloud repository as needed.',
      'gitmap.workspace.promoting': 'Converting…',
      'gitmap.workspace.demote': 'Revert',
      'gitmap.workspace.demoting': 'Reverting…',
      'gitmap.workspace.sync': 'Sync',
      'gitmap.workspace.syncing': 'Syncing…',
      'gitmap.workspace.openRepo': 'Open repo',
      'gitmap.workspace.link': 'Link repo',
      'gitmap.workspace.linking': 'Linking…',
      'gitmap.workspace.recover': 'Recover',
      'gitmap.repo.plugin': 'Plugin-created',
      'gitmap.repo.pluginTip': 'Plugin-created repository: a cloud repository created by this plugin and carrying its cloud marker.',
      'gitmap.repo.adopted': 'Plugin-adopted',
      'gitmap.repo.private': 'Private',
      'gitmap.repo.linked': 'Linked: {name}',
      'gitmap.repo.orphan': 'Unlinked',
      'gitmap.repo.orphanTip': 'Unlinked repository: no local workspace currently points at this cloud repository; link it to an existing workspace or recover it as a new workspace.',
      'gitmap.repo.previous': 'Previous workspace: {name}',
      'gitmap.repo.open': 'Open',
      'gitmap.repo.menu': 'Repository actions',
      'gitmap.repo.filterOrphan': 'Filter: recoverable repositories',
      'gitmap.repo.filterClear': 'Clear filter',
      'gitmap.repo.link': 'Link as workspace',
      'gitmap.repo.linkTip': 'Link as workspace: attach this repository to an existing workspace directory without creating a new workspace.',
      'gitmap.repo.recover': 'Recover as workspace',
      'gitmap.repo.recoverTip': 'Recover as workspace: create a new cloud workspace from this repository and pull its contents.',
      'gitmap.repo.updated': 'Updated {time}',
      'gitmap.repo.noRepos': 'No GitHub repositories',
      'gitmap.repo.noToken': 'No GitHub token configured; repository search is unavailable',
      'gitmap.repo.error': 'Repository search failed: {message}',
      'gitmap.repo.catalogError': 'Repository counts failed to load: {message}',
      'gitmap.repo.searchPlaceholder': 'Search GitHub repositories (name or owner/name)',
      'gitmap.repo.searchHint': 'Type a keyword to search existing GitHub repositories; link a match as a workspace or recover it as a new workspace.',
      'gitmap.repo.searchEmpty': 'No matching repositories.',
      'gitmap.repo.searchError': 'Repository search failed: {message}',
      'gitmap.repo.searchLoading': 'Searching…',
      'gitmap.tab.search': 'Find cloud repositories',
      'gitmap.summary.pluginReposTip': 'Plugin-created repositories: cloud repositories created by this plugin.',
      'gitmap.summary.orphanReposTip': 'Recoverable repositories: cloud repositories whose workspace was deleted and that can still be recovered.',
      'gitmap.link.title': 'Link as workspace',
      'gitmap.link.desc': 'Choose a workspace to link “{repo}”. Empty workspaces or workspaces without a remote are best.',
      'gitmap.link.empty': 'No workspace available',
      'gitmap.link.confirm': 'Link',
      'gitmap.link.newCloud': 'New cloud workspace',
      'gitmap.addCloud': 'Add cloud workspace',
      'gitmap.openVscode': 'VS Code',
      'modal.promoting': 'Converting…',
    }

    const ja = {
      'panel.title': 'カレンダー',
      'panel.description': '作成日時とアーカイブ日時でワークスペースを閲覧',
      'browser.title': 'ワークスペース',
      'browser.search': 'ワークスペースまたはタスクを検索',
      'browser.add': 'ワークスペースを追加',
      'browser.calendar': 'カレンダー',
      'browser.empty': 'ワークスペースはまだありません',
      'browser.emptyHint': 'ディレクトリをワークスペースとして追加してください。プラグインが Git リポジトリとして初期化します。',
      'browser.unarchived': '未アーカイブのワークスペース',
      'browser.archived': 'アーカイブ済みワークスペース',
      'browser.noUnarchived': '未アーカイブのワークスペースはありません',
      'browser.noArchived': 'アーカイブ済みのコンテンツはありません',
      'browser.rail.expand': 'サイドバーを展開',
      'browser.rail.add': 'ワークスペースを追加',
      'browser.rail.calendar': 'カレンダーを開く',
      'browser.noPicker': 'ディレクトリ選択を利用できません',
      'workspace.created': '作成: {time}',
      'workspace.collapse': '折りたたむ',
      'workspace.expand': '展開',
      'workspace.tasks': '{n} 件のタスク',
      'workspace.archived': 'アーカイブ済み',
      'workspace.menu': 'ワークスペースの操作',
      'workspace.rename': '名前を変更',
      'workspace.delete': '削除',
      'workspace.archive': 'ワークスペースをアーカイブ',
      'workspace.restore': 'ワークスペースを復元',
      'workspace.sync': 'リモートと同期',
      'workspace.vscode': 'VS Code で開く',
      'workspace.newTask': '新しいタスク',
      'workspace.calendar': 'カレンダーで表示',
      'workspace.missing': 'ディレクトリが見つかりません',
      'workspace.repoPending': 'Git を初期化中',
      'workspace.repoError': 'Git エラー',
      'workspace.repoOk': 'Git の準備完了',
      'task.untitled': '無題のタスク',
      'task.open': 'チャットを開く',
      'task.vscode': 'VS Code',
      'task.branch': 'ブランチ',
      'task.branchPlaceholder': 'ブランチを入力または選択',
      'task.branchApply': '適用',
      'task.prepare': '準備中',
      'task.prepareFailed': '準備に失敗',
      'task.prepareCancelled': 'キャンセル済み',
      'task.prepareRetry': '準備を再試行',
      'toast.prepareRetryStarted': '準備を再開しました',
      'toast.prepareRetryFailed': '準備の再試行に失敗しました：{message}',
      'gitmap.background.prepare': 'タスクの準備',
      'gitmap.background.retry': '再試行',
      'config.prepareGate': '最初のターンの前にワークツリーの準備を待つ',
      'task.menu': 'タスクの操作',
      'task.created': '作成: {time}',
      'task.archived': 'アーカイブ済み',
      'task.statusRunning': '実行中',
      'task.statusDone': '完了・未確認',
      'task.statusPending': '対応待ち',
      'task.sessionMissing': 'セッション記録を利用できません',
      'modal.cancel': 'キャンセル',
      'modal.confirm': '確認',
      'modal.close': '閉じる',
      'modal.renameWorkspace': 'ワークスペースの名前を変更',
      'modal.workspaceName': 'ワークスペース名',
      'modal.deleteWorkspace': 'ワークスペースを削除',
      'modal.deleteDesc': '「{name}」をワークスペース一覧から削除します。フォルダーとセッションログは保持され、セッションは「未グループ」に表示されます。',
      'modal.archiveWorkspace': 'ワークスペースをアーカイブ',
      'modal.archiveDesc': '「{name}」のすべてのタスクをアーカイブし、実行中の処理を停止します。',
      'modal.restoreWorkspace': 'ワークスペースを復元',
      'modal.restoreDesc': '「{name}」のすべてのタスクを復元し、アーカイブ日時をクリアします。',
      'modal.vscodeMissing': '先に VS Code をインストールしてください',
      'modal.vscodeMissingDesc': '動作する VS Code の起動方法が見つかりませんでした。Visual Studio Code をインストールしてください。macOS では、VS Code のコマンドパレットから「Shell Command: Install ‘code’ command in PATH」を実行するか、VS Code を「アプリケーション」フォルダーにインストールしてください。',
      'modal.vscodeDownload': 'VS Code をダウンロード',
      'toast.renamed': 'ワークスペースの名前を変更しました',
      'toast.deleted': 'ワークスペースを削除しました',
      'toast.archived': 'ワークスペースをアーカイブしました',
      'toast.archiveFailed': 'アーカイブしましたが、{n} 件のタスクが失敗しました',
      'toast.restored': 'ワークスペースを復元しました',
      'toast.restoreFailed': '復元しましたが、{n} 件のタスクが失敗しました',
      'toast.taskArchived': 'タスクをアーカイブしました',
      'toast.taskRestored': 'タスクを復元しました',
      'toast.synced': '{n} 件のブランチを同期しました',
      'toast.syncFailed': '同期に失敗しました: {message}',
      'toast.branchUpdated': 'ブランチを更新しました',
      'toast.branchFailed': 'ブランチの更新に失敗しました: {message}',
      'toast.added': 'ワークスペースを追加しました',
      'toast.addFailed': 'ワークスペースの追加に失敗しました: {message}',
      'toast.vscodeOpened': 'VS Code で開きました',
      'toast.vscodeFailed': 'VS Code の起動に失敗しました: {message}',
      'toast.refreshed': '更新しました',
      'task.delete': 'タスクを削除',
      'modal.deleteTask': 'タスクを削除',
      'modal.deleteTaskDesc': '「{name}」のセッション、ブランチ、ワークツリーを削除します。この操作は元に戻せません。',
      'modal.deleteTaskSession': 'セッション: {id}',
      'modal.deleteTaskBranch': 'ブランチ: {branch}',
      'modal.deleteTaskWorktree': 'ワークツリー: {path}',
      'modal.deleteTaskUnmerged': 'このブランチには {branch} にマージされていないコミットが {n} 件あります。',
      'modal.deleteTaskDirty': 'ワークツリーに未コミットの変更があります。',
      'modal.deleteTaskShared': 'このブランチは別のタスクと共有されているため、保持されます。',
      'modal.deleteTaskDefault': 'これはデフォルトブランチのため、保持されます。',
      'modal.deleteTaskForce': '強制削除: 未コミットの変更を破棄し、未マージのコミットを削除します。',
      'modal.deleteTaskBlocked': '削除できません: {message}',
      'modal.deleteTaskLoading': '確認中…',
      'modal.deleteTaskConfirm': 'タスクを削除',
      'modal.deleteTaskNoInfo': '削除のプレビューを取得できませんでした。',
      'modal.deleteTaskSessionUnsupported': 'このバックエンドではセッションファイルを削除できません。タスクは一覧から非表示になります。',
      'toast.taskDeleted': 'タスクを削除しました',
      'toast.taskDeleteFailed': 'タスクの削除に失敗しました: {message}',
      'toast.taskDeletePartial': 'タスクを削除しました。一部のクリーンアップはバックグラウンドで再試行されます: {message}',
      'toast.remoteCleanupPending': 'リモートブランチのクリーンアップ待ち',
      'toast.sessionDeletePending': 'セッションファイルのクリーンアップ待ち',
      'browser.cleanupArchived': 'アーカイブ済みタスクをクリーンアップ',
      'modal.cleanupArchived': 'アーカイブ済みタスクをクリーンアップ',
      'modal.cleanupArchivedDesc': '「{name}」のアーカイブ済みタスク {n} 件を、セッション、ブランチ、ワークツリーとともに削除します。',
      'modal.cleanupArchivedSummary': '合計 {total} 件、削除可能 {deletable} 件、ブロック {blocked} 件。',
      'modal.cleanupArchivedBlocked': 'ブロック',
      'modal.cleanupArchivedForce': '強制クリーンアップ: 未コミットの変更を破棄し、未マージのブランチを削除します。',
      'modal.cleanupArchivedConfirm': 'クリーンアップを開始',
      'toast.cleanupDone': '{n} 件のタスクをクリーンアップしました',
      'toast.cleanupPartial': 'クリーンアップが完了しました。{n} 件のタスクが失敗しました',
      'modal.deleteCloudWorkspace': 'クラウドワークスペースを削除',
      'modal.deleteCloudWorkspaceDesc': 'これはクラウドワークスペースです。削除方法を選択してください。クラウドリポジトリは保持されます。',
      'modal.deleteCloudWorkspaceRevert': '通常のワークスペースに戻して削除',
      'modal.deleteCloudWorkspaceRevertDesc': 'カレンダー追跡を停止し、クラウドマーカーと origin を削除します。ローカルリポジトリ、タスク、ブランチは保持され、クラウドリポジトリも保持されます。',
      'modal.deleteCloudWorkspaceCleanup': 'すべてのタスクをアーカイブして削除してから削除',
      'modal.deleteCloudWorkspaceCleanupDesc': 'すべてのタスクをアーカイブし、セッション、ブランチ、ワークツリーを削除してからワークスペースを削除します。クラウドリポジトリは保持されます。',
      'modal.deleteCloudWorkspaceCleanupForce': '未コミットの変更を強制的に破棄し、未マージのブランチを削除します。',
      'modal.deleteCloudWorkspaceRepoRetained': 'クラウドリポジトリは保持され、GITマップから復元できます。',
      'modal.deleteCloudWorkspaceTasks': 'タスク: {n} 件',
      'toast.workspaceDeleted': 'ワークスペースを削除しました',
      'toast.workspaceDeleteFailed': 'ワークスペースの削除に失敗しました: {message}',
      'calendar.drawer.deleteTask': 'タスクを削除',
      'gitmap.summary.pendingCleanup': 'クリーンアップ待ち {n}',
      'toast.syncStarted': 'バックグラウンドで同期を開始しました',
      'toast.syncAlreadyRunning': 'このワークスペースでは既に同期タスクが実行中です',
      'toast.backgroundCancelled': 'バックグラウンドタスクを停止しました',
      'toast.backgroundCancelFailed': 'バックグラウンドタスクの停止に失敗しました: {message}',
      'calendar.drawer.syncing': '同期中…',
      'calendar.drawer.syncProgress': '{done}/{total} 件のブランチをプッシュしました',
      'gitmap.background.title': 'バックグラウンドタスク',
      'gitmap.background.empty': 'バックグラウンドタスクはありません',
      'gitmap.background.sync': 'リモートに同期',
      'gitmap.background.remoteCleanup': 'リモートブランチをクリーンアップ',
      'gitmap.background.sessionCleanup': 'セッションファイルをクリーンアップ',
      'gitmap.background.queued': '待機中',
      'gitmap.background.running': '実行中',
      'gitmap.background.done': '完了',
      'gitmap.background.failed': '失敗',
      'gitmap.background.cancelled': 'キャンセル済み',
      'gitmap.background.cancel': '停止',
      'gitmap.background.progress': '{done}/{total}',
      'gitmap.background.nextRetry': '次回の再試行: {time}',
      'gitmap.background.branch': 'ブランチ: {branch}',
      'gitmap.background.session': 'セッション: {id}',
      'calendar.title': 'ワークスペースカレンダー',
      'calendar.subtitle': '作成日時とアーカイブ日時でワークスペースの存続期間を閲覧できます。ワークスペースをクリックするとタスクが表示されます。',
      'calendar.prev': '前月',
      'calendar.next': '翌月',
      'calendar.today': '今日',
      'calendar.refresh': '更新',
      'calendar.legend.created': '作成',
      'calendar.legend.archived': 'アーカイブ',
      'calendar.legend.default': '未アーカイブのバーは既定の存続期間で表示されます',
      'calendar.legend.unarchived': '未アーカイブ',
      'calendar.legend.managed': 'クラウドワークスペースのみ',
      'calendar.filter.label': 'フィルター',
      'calendar.filter.unarchived': '未アーカイブ',
      'calendar.filter.archived': 'アーカイブ済み',
      'calendar.filter.all': 'すべて',
      'calendar.createdDaysAgo': '{n} 日前に作成',
      'calendar.githubConfigured': 'GitHub: 設定済み',
      'calendar.githubTokenMissing': 'GitHub: トークン未設定',
      'config.title': 'クラウドワークスペースの設定',
      'config.loading': '設定を読み込み中…',
      'config.error': '設定エラー',
      'config.save': '保存',
      'config.saving': '保存中…',
      'config.saved': '保存しました',
      'config.workRoot': '作業ディレクトリ',
      'config.workRootPlaceholder': '空欄の場合は既定のディレクトリを使用',
      'config.proxy': 'Git プロキシ',
      'config.proxyPlaceholder': '例: http://127.0.0.1:7897。空欄の場合は直接接続します',
      'config.githubOwner': 'GitHub アカウントまたは組織',
      'config.githubOwnerPlaceholder': '空欄の場合はトークンの所有者を使用',
      'config.githubToken': 'GitHub トークン',
      'config.githubTokenPlaceholder': '空欄の場合は GITHUB_TOKEN / GH_TOKEN を使用',
      'config.githubPrivate': '新しいリポジトリを非公開にする',
      'config.defaultArchiveDays': '既定のアーカイブ日数',
      'config.autoPush': 'アーカイブ後にプッシュ',
      'config.vscodeCommand': 'VS Code コマンド',
      'config.defaultRoot': '既定のディレクトリ',
      'config.days': '日',
      'config.tokenSet': '保存済み（空欄のままにすると維持）',
      'config.clearToken': '保存済みトークンをクリア',
      'config.export': '設定をエクスポート',
      'config.import': '設定をインポート',
      'config.exportFailed': 'エクスポートに失敗しました',
      'config.importFailed': 'インポートに失敗しました',
      'toast.exported': '設定をエクスポートしました',
      'toast.imported': '設定をインポートしました',
      'calendar.loading': 'カレンダーを読み込み中…',
      'calendar.error': 'カレンダーの読み込みに失敗しました: {message}',
      'calendar.retry': '再試行',
      'calendar.noWorkspaces': '今月のワークスペースはありません',
      'calendar.outside': '今月の範囲外に {n} 件のワークスペースがあります',
      'calendar.drawer.title': 'ワークスペースの詳細',
      'calendar.drawer.close': '閉じる',
      'calendar.drawer.path': 'パス',
      'calendar.drawer.repo': 'リモートリポジトリ',
      'calendar.drawer.status': 'ステータス',
      'calendar.drawer.created': '作成日時',
      'calendar.drawer.archived': 'アーカイブ日時',
      'calendar.drawer.defaultEnd': '既定の終了',
      'calendar.drawer.tasks': 'タスク',
      'calendar.drawer.noTasks': 'タスクはまだありません',
      'calendar.drawer.openVscode': 'VS Code で開く',
      'calendar.drawer.newTask': '新しいタスク',
      'calendar.drawer.archiveTask': 'タスクをアーカイブ',
      'calendar.drawer.restoreTask': 'タスクを復元',
      'calendar.drawer.archive': 'ワークスペースをアーカイブ',
      'calendar.drawer.restore': 'ワークスペースを復元',
      'calendar.drawer.sync': '同期',
      'calendar.drawer.branch': 'ブランチ',
      'calendar.drawer.openChat': 'チャットを開く',
      'calendar.drawer.vscode': 'VS Code',
      'calendar.drawer.createdAt': '作成: {time}',
      'calendar.drawer.archivedAt': 'アーカイブ: {time}',
      'calendar.drawer.pathMissing': 'このマシンにディレクトリがありません',
      'calendar.drawer.repoNone': 'リモートが設定されていません',
      'calendar.drawer.repoOk': '接続済み',
      'calendar.drawer.repoError': 'エラー: {message}',
      'calendar.drawer.repoPending': '初期化中',
      'calendar.drawer.repoMissing': 'ディレクトリが見つかりません',
      'calendar.drawer.archivedBadge': 'アーカイブ済み',
      'calendar.weekday.sun': '日',
      'calendar.weekday.mon': '月',
      'calendar.weekday.tue': '火',
      'calendar.weekday.wed': '水',
      'calendar.weekday.thu': '木',
      'calendar.weekday.fri': '金',
      'calendar.weekday.sat': '土',
      'common.loading': '読み込み中…',
      'common.error': 'エラー',
      'common.close': '閉じる',
      'common.cancel': 'キャンセル',
      'common.save': '保存',
      'common.apply': '適用',
      'common.delete': '削除',
      'common.confirm': '確認',
      'common.none': 'なし',
      'common.unknown': '不明',
      'common.refresh': '更新',
      'panel.gitmap': 'GITマップ',
      'browser.gitmap': 'GITマップ',
      'browser.rail.gitmap': 'GITマップを開く',
      'browser.managed': 'クラウドワークスペース',
      'browser.regular': '通常のワークスペース',
      'browser.unmanagedHint': 'クラウド機能は無効です',
      'browser.promote': 'クラウドワークスペースに変換',
      'browser.demote': '通常のワークスペースに戻す',
      'browser.linkRepo': 'クラウドリポジトリをリンク',
      'browser.addNormal': '通常のワークスペースを追加',
      'browser.addCloud': 'クラウドワークスペースを追加',
      'modal.promoteWorkspace': 'クラウドワークスペースに変換',
      'modal.promoteDesc': '「{name}」をクラウドワークスペースに変換します。Git の自動化、AGENTS.md とクラウドマーカーの生成、およびクラウドリポジトリの作成またはリンクを行います。',
      'modal.promoteCreate': '新しいクラウドリポジトリを作成',
      'modal.promoteLocal': 'ローカル Git のみ',
      'modal.promoteAdopt': '既存のリモートを使用',
      'modal.promoteNoToken': 'GitHub トークンが設定されていません。ローカル Git のみが有効になります。後でプラグインの設定からトークンを追加してください。',
      'modal.demoteWorkspace': '通常のワークスペースに戻す',
      'modal.demoteDesc': '「{name}」のクラウド機能を無効にし、カレンダー追跡を停止します。このプラグインが作成した GitHub リポジトリは削除されますが、ローカル Git リポジトリは保持されます。',
      'modal.linkRepo': 'クラウドリポジトリをリンク',
      'modal.linkRepoDesc': '「{name}」を既存のクラウドリポジトリの履歴から続行するには、リポジトリを選択してください。',
      'modal.linkRepoNone': '利用可能なクラウドリポジトリがありません',
      'modal.linkRepoManual': 'またはリポジトリの URL を入力',
      'modal.linkRepoWarn': 'ローカルディレクトリが空でない場合、リポジトリの履歴をチェックアウトすると同名のファイルが上書きされる可能性があります。',
      'modal.linkRepoBusy': 'リンク中…',
      'modal.linkRepoConfirm': 'リンク',
      'flow.title': 'ワークスペースを追加',
      'flow.subtitle': 'ワークスペースの種類を選択してください。通常のワークスペースはプラグインの影響を受けません。',
      'flow.normal': '通常のワークスペース',
      'flow.normalDesc': 'ディレクトリを登録するだけです。Git の初期化、AGENTS.md の作成、カレンダー追跡は行いません。',
      'flow.cloud': 'クラウドワークスペース',
      'flow.cloudDesc': 'Git を初期化または再利用し、クラウドリポジトリを作成またはリンクして、AGENTS.md とクラウドマーカーを書き込み、カレンダー追跡を有効にします。',
      'flow.choose': 'フォルダーを選択',
      'flow.picking': 'フォルダーを選択中…',
      'flow.inspectTitle': 'ディレクトリを確認',
      'flow.hasGit': '既存の Git リポジトリが見つかりました',
      'flow.noGit': 'Git リポジトリが見つかりませんでした',
      'flow.remote': 'リモート: {url}',
      'flow.noRemote': 'リモートリポジトリが設定されていません',
      'flow.empty': 'ディレクトリは空です',
      'flow.nonEmpty': 'ディレクトリは空ではありません',
      'flow.linkTitle': '既存のリポジトリをリンクしますか？',
      'flow.linkDesc': 'このディレクトリにはまだ Git リポジトリがありません。既存のクラウドリポジトリから続行するか、新しいリポジトリを作成してください。',
      'flow.createNew': '新しいクラウドリポジトリを作成',
      'flow.localOnly': 'ローカル Git のみ',
      'flow.useExisting': '既存のリモートを使用',
      'flow.adoptLocal': 'リモートなしでローカル Git を保持',
      'flow.manual': 'リポジトリの URL を入力',
      'flow.repoSearch': 'リポジトリを検索',
      'flow.reposLoading': 'クラウドリポジトリを読み込み中…',
      'flow.reposEmpty': 'クラウドリポジトリが見つかりませんでした',
      'flow.reposError': 'リポジトリの読み込みに失敗しました: {message}',
      'flow.back': '戻る',
      'flow.next': '次へ',
      'flow.confirm': '開始',
      'flow.preparing': '準備中…',
      'flow.creating': 'ワークスペースを作成中…',
      'flow.cancel': 'キャンセル',
      'toast.promoted': 'クラウドワークスペースに変換しました',
      'toast.promoteFailed': '変換に失敗しました: {message}',
      'toast.demoted': '通常のワークスペースに戻しました',
      'toast.demoteFailed': '元に戻す処理に失敗しました: {message}',
      'toast.repoDeleted': 'クラウドリポジトリを削除しました',
      'toast.repoDeleteFailed': 'クラウドリポジトリの削除に失敗しました: {message}',
      'toast.linked': 'クラウドリポジトリをリンクしました',
      'toast.linkFailed': 'リンクに失敗しました: {message}',
      'toast.gitmapRefreshed': 'GITマップを更新しました',
      'gitmap.title': 'GITマップ',
      'gitmap.subtitle': 'ワークスペースとクラウドリポジトリの連携状態を確認できます。既存のリポジトリを検索し、ワークスペースとしてリンクまたは復元できます。',
      'gitmap.refresh': '更新',
      'gitmap.loading': 'GITマップを読み込み中…',
      'gitmap.loadingHint': 'ワークスペースとクラウドリポジトリの状態を読み取っています。しばらくお待ちください…',
      'gitmap.error': 'GITマップの読み込みに失敗しました: {message}',
      'gitmap.retry': '再試行',
      'gitmap.summary.github': 'GitHub クラウド',
      'gitmap.summary.gitlab': 'GitLab クラウド',
      'gitmap.summary.other': 'その他のクラウド',
      'gitmap.summary.local': 'ローカル Git のみ',
      'gitmap.summary.none': 'クラウド未同期',
      'gitmap.summary.pluginRepos': 'プラグイン作成リポジトリ',
      'gitmap.summary.orphanRepos': '復元可能なリポジトリ',
      'gitmap.tab.workspaces': 'ワークスペース',
      'gitmap.noWorkspaces': 'フィルターに一致するワークスペースはありません',
      'gitmap.tab.repos': 'GitHub リポジトリ',
      'gitmap.filter.all': 'すべて',
      'gitmap.filter.github': 'GitHub',
      'gitmap.filter.gitlab': 'GitLab',
      'gitmap.filter.local': 'ローカル Git',
      'gitmap.filter.none': '未同期',
      'gitmap.filter.managed': 'クラウドワークスペース',
      'gitmap.filter.label': 'ワークスペースを絞り込む',
      'gitmap.workspace.managed': 'クラウドワークスペース',
      'gitmap.workspace.regular': '通常のワークスペース',
      'gitmap.workspace.github': 'GitHub クラウド',
      'gitmap.workspace.gitlab': 'GitLab クラウド',
      'gitmap.workspace.other': 'その他のクラウド',
      'gitmap.workspace.local': 'ローカル Git のみ',
      'gitmap.workspace.none': 'クラウド未同期',
      'gitmap.workspace.missing': 'ディレクトリが見つかりません',
      'gitmap.workspace.tasks': '{n} 件のタスク',
      'gitmap.workspace.menu': 'ワークスペースの操作',
      'gitmap.workspace.promote': 'クラウド化',
      'gitmap.workspace.promoteTip': 'クラウド化: Git を初期化し、クラウドマーカーを書き込み、必要に応じてクラウドリポジトリを作成またはリンクします。',
      'gitmap.workspace.promoting': '変換中…',
      'gitmap.workspace.demote': '元に戻す',
      'gitmap.workspace.demoting': '元に戻しています…',
      'gitmap.workspace.sync': '同期',
      'gitmap.workspace.syncing': '同期中…',
      'gitmap.workspace.openRepo': 'リポジトリを開く',
      'gitmap.workspace.link': 'リポジトリをリンク',
      'gitmap.workspace.linking': 'リンク中…',
      'gitmap.workspace.recover': '復元',
      'gitmap.repo.plugin': 'プラグイン作成',
      'gitmap.repo.pluginTip': 'プラグイン作成リポジトリ: このプラグインが作成し、クラウドマーカーが付与されたクラウドリポジトリです。',
      'gitmap.repo.adopted': 'プラグイン引き継ぎ',
      'gitmap.repo.private': '非公開',
      'gitmap.repo.linked': 'リンク済み: {name}',
      'gitmap.repo.orphan': '未リンク',
      'gitmap.repo.orphanTip': '未リンクのリポジトリ: このクラウドリポジトリを参照しているローカルワークスペースがありません。既存のワークスペースにリンクするか、新しいワークスペースとして復元してください。',
      'gitmap.repo.previous': '以前のワークスペース: {name}',
      'gitmap.repo.open': '開く',
      'gitmap.repo.menu': 'リポジトリの操作',
      'gitmap.repo.filterOrphan': 'フィルター: 復元可能なリポジトリ',
      'gitmap.repo.filterClear': 'フィルターを解除',
      'gitmap.repo.link': 'ワークスペースとしてリンク',
      'gitmap.repo.linkTip': 'ワークスペースとしてリンク: 新しいワークスペースを作成せず、このリポジトリを既存のワークスペースディレクトリに紐付けます。',
      'gitmap.repo.recover': 'ワークスペースとして復元',
      'gitmap.repo.recoverTip': 'ワークスペースとして復元: このリポジトリから新しいクラウドワークスペースを作成し、内容を取得します。',
      'gitmap.repo.updated': '更新: {time}',
      'gitmap.repo.noRepos': 'GitHub リポジトリはありません',
      'gitmap.repo.noToken': 'GitHub トークンが設定されていないため、リポジトリを検索できません',
      'gitmap.repo.error': 'リポジトリの検索に失敗しました: {message}',
      'gitmap.repo.catalogError': 'リポジトリ数の読み込みに失敗しました: {message}',
      'gitmap.repo.searchPlaceholder': 'GitHub リポジトリを検索（名前または owner/name）',
      'gitmap.repo.searchHint': 'キーワードを入力して既存の GitHub リポジトリを検索します。一致したリポジトリはワークスペースとしてリンクするか、新しいワークスペースとして復元できます。',
      'gitmap.repo.searchEmpty': '一致するリポジトリはありません。',
      'gitmap.repo.searchError': 'リポジトリの検索に失敗しました: {message}',
      'gitmap.repo.searchLoading': '検索中…',
      'gitmap.tab.search': 'クラウドリポジトリを検索',
      'gitmap.summary.pluginReposTip': 'プラグイン作成リポジトリ: このプラグインが作成したクラウドリポジトリです。',
      'gitmap.summary.orphanReposTip': '復元可能なリポジトリ: ワークスペースは削除されたものの、まだ復元できるクラウドリポジトリです。',
      'gitmap.link.title': 'ワークスペースとしてリンク',
      'gitmap.link.desc': '「{repo}」をリンクするワークスペースを選択してください。空のワークスペース、またはリモートのないワークスペースが最適です。',
      'gitmap.link.empty': '利用可能なワークスペースがありません',
      'gitmap.link.confirm': 'リンク',
      'gitmap.link.newCloud': '新しいクラウドワークスペース',
      'gitmap.addCloud': 'クラウドワークスペースを追加',
      'gitmap.openVscode': 'VS Code',
      'modal.promoting': '変換中…',
    }

    const es = {
      'panel.title': 'Calendario',
      'panel.description': 'Explora los espacios de trabajo por fecha de creación y de archivo',
      'browser.title': 'Espacios de trabajo',
      'browser.search': 'Buscar espacios de trabajo o tareas',
      'browser.add': 'Agregar espacio de trabajo',
      'browser.calendar': 'Calendario',
      'browser.empty': 'Aún no hay espacios de trabajo',
      'browser.emptyHint': 'Agrega un directorio como espacio de trabajo; el plugin lo inicializa como repositorio Git.',
      'browser.unarchived': 'Espacios de trabajo sin archivar',
      'browser.archived': 'Espacios de trabajo archivados',
      'browser.noUnarchived': 'No hay espacios de trabajo sin archivar',
      'browser.noArchived': 'No hay contenido archivado',
      'browser.rail.expand': 'Expandir la barra lateral',
      'browser.rail.add': 'Agregar espacio de trabajo',
      'browser.rail.calendar': 'Abrir el calendario',
      'browser.noPicker': 'Selector de directorios no disponible',
      'workspace.created': 'Creado el {time}',
      'workspace.collapse': 'Contraer',
      'workspace.expand': 'Expandir',
      'workspace.tasks': '{n} tareas',
      'workspace.archived': 'Archivado',
      'workspace.menu': 'Acciones del espacio de trabajo',
      'workspace.rename': 'Renombrar',
      'workspace.delete': 'Eliminar',
      'workspace.archive': 'Archivar espacio de trabajo',
      'workspace.restore': 'Restaurar espacio de trabajo',
      'workspace.sync': 'Sincronizar remoto',
      'workspace.vscode': 'Abrir en VS Code',
      'workspace.newTask': 'Nueva tarea',
      'workspace.calendar': 'Ver en el calendario',
      'workspace.missing': 'Falta el directorio',
      'workspace.repoPending': 'Inicializando Git',
      'workspace.repoError': 'Error de Git',
      'workspace.repoOk': 'Git listo',
      'task.untitled': 'Tarea sin título',
      'task.open': 'Abrir chat',
      'task.vscode': 'VS Code',
      'task.branch': 'Rama',
      'task.branchPlaceholder': 'Escribe o elige una rama',
      'task.branchApply': 'Aplicar',
      'task.prepare': 'Preparando',
      'task.prepareFailed': 'Error de preparación',
      'task.prepareCancelled': 'Cancelado',
      'task.prepareRetry': 'Reintentar preparación',
      'toast.prepareRetryStarted': 'Preparación reiniciada',
      'toast.prepareRetryFailed': 'Error al reintentar la preparación: {message}',
      'gitmap.background.prepare': 'Preparación de tarea',
      'gitmap.background.retry': 'Reintentar',
      'config.prepareGate': 'Esperar la preparación del árbol de trabajo antes del primer turno',
      'task.menu': 'Acciones de la tarea',
      'task.created': 'Creada el {time}',
      'task.archived': 'Archivada',
      'task.statusRunning': 'En ejecución',
      'task.statusDone': 'Completada, sin ver',
      'task.statusPending': 'Esperando atención',
      'task.sessionMissing': 'Registro de sesión no disponible',
      'modal.cancel': 'Cancelar',
      'modal.confirm': 'Confirmar',
      'modal.close': 'Cerrar',
      'modal.renameWorkspace': 'Renombrar espacio de trabajo',
      'modal.workspaceName': 'Nombre del espacio de trabajo',
      'modal.deleteWorkspace': 'Eliminar espacio de trabajo',
      'modal.deleteDesc': 'Esto quita “{name}” de la lista de espacios de trabajo. La carpeta y los registros de sesión se conservan; sus sesiones aparecen en Sin agrupar.',
      'modal.archiveWorkspace': 'Archivar espacio de trabajo',
      'modal.archiveDesc': 'Esto archiva todas las tareas de “{name}” y detiene cualquier trabajo que siga en ejecución.',
      'modal.restoreWorkspace': 'Restaurar espacio de trabajo',
      'modal.restoreDesc': 'Esto restaura todas las tareas de “{name}” y borra su fecha de archivo.',
      'modal.vscodeMissing': 'Instala VS Code primero',
      'modal.vscodeMissingDesc': 'No se encontró un lanzador de VS Code que funcione. Instala Visual Studio Code; en macOS, ejecuta “Shell Command: Install ‘code’ command in PATH” desde su Paleta de comandos, o instala VS Code en la carpeta Aplicaciones.',
      'modal.vscodeDownload': 'Descargar VS Code',
      'toast.renamed': 'Espacio de trabajo renombrado',
      'toast.deleted': 'Espacio de trabajo eliminado',
      'toast.archived': 'Espacio de trabajo archivado',
      'toast.archiveFailed': 'Archivado, pero {n} tareas fallaron',
      'toast.restored': 'Espacio de trabajo restaurado',
      'toast.restoreFailed': 'Restaurado, pero {n} tareas fallaron',
      'toast.taskArchived': 'Tarea archivada',
      'toast.taskRestored': 'Tarea restaurada',
      'toast.synced': 'Se sincronizaron {n} ramas',
      'toast.syncFailed': 'Error de sincronización: {message}',
      'toast.branchUpdated': 'Rama actualizada',
      'toast.branchFailed': 'Error al actualizar la rama: {message}',
      'toast.added': 'Espacio de trabajo agregado',
      'toast.addFailed': 'Error al agregar el espacio de trabajo: {message}',
      'toast.vscodeOpened': 'Abierto en VS Code',
      'toast.vscodeFailed': 'Error de VS Code: {message}',
      'toast.refreshed': 'Actualizado',
      'task.delete': 'Eliminar tarea',
      'modal.deleteTask': 'Eliminar tarea',
      'modal.deleteTaskDesc': 'Esto elimina la sesión, la rama y el árbol de trabajo de "{name}". No se puede deshacer.',
      'modal.deleteTaskSession': 'Sesión: {id}',
      'modal.deleteTaskBranch': 'Rama: {branch}',
      'modal.deleteTaskWorktree': 'Árbol de trabajo: {path}',
      'modal.deleteTaskUnmerged': 'Esta rama tiene {n} commits sin fusionar en {branch}.',
      'modal.deleteTaskDirty': 'El árbol de trabajo tiene cambios sin confirmar.',
      'modal.deleteTaskShared': 'La rama es compartida por otra tarea y se conservará.',
      'modal.deleteTaskDefault': 'Esta es la rama predeterminada y se conservará.',
      'modal.deleteTaskForce': 'Eliminación forzada: descarta los cambios sin confirmar y elimina los commits sin fusionar.',
      'modal.deleteTaskBlocked': 'No se puede eliminar: {message}',
      'modal.deleteTaskLoading': 'Verificando…',
      'modal.deleteTaskConfirm': 'Eliminar tarea',
      'modal.deleteTaskNoInfo': 'No se pudo cargar la vista previa de eliminación.',
      'modal.deleteTaskSessionUnsupported': 'Este backend no puede eliminar archivos de sesión; la tarea se ocultará de la lista.',
      'toast.taskDeleted': 'Tarea eliminada',
      'toast.taskDeleteFailed': 'Error al eliminar la tarea: {message}',
      'toast.taskDeletePartial': 'Tarea eliminada; parte de la limpieza se reintentará en segundo plano: {message}',
      'toast.remoteCleanupPending': 'Limpieza de la rama remota pendiente',
      'toast.sessionDeletePending': 'Limpieza del archivo de sesión pendiente',
      'browser.cleanupArchived': 'Limpiar tareas archivadas',
      'modal.cleanupArchived': 'Limpiar tareas archivadas',
      'modal.cleanupArchivedDesc': 'Esto elimina {n} tarea(s) archivada(s) en "{name}" junto con sus sesiones, ramas y árboles de trabajo.',
      'modal.cleanupArchivedSummary': 'Total {total}, {deletable} eliminables, {blocked} bloqueadas.',
      'modal.cleanupArchivedBlocked': 'Bloqueada',
      'modal.cleanupArchivedForce': 'Limpieza forzada: descarta los cambios sin confirmar y elimina las ramas sin fusionar.',
      'modal.cleanupArchivedConfirm': 'Iniciar limpieza',
      'toast.cleanupDone': 'Se limpiaron {n} tarea(s)',
      'toast.cleanupPartial': 'Limpieza finalizada; {n} tarea(s) fallaron',
      'modal.deleteCloudWorkspace': 'Eliminar espacio de trabajo en la nube',
      'modal.deleteCloudWorkspaceDesc': 'Este es un espacio de trabajo en la nube. Elige una forma de eliminación; el repositorio en la nube se conserva.',
      'modal.deleteCloudWorkspaceRevert': 'Revertir a un espacio de trabajo normal y eliminar',
      'modal.deleteCloudWorkspaceRevertDesc': 'Detiene el seguimiento del calendario y quita el marcador de nube y el origen; el repositorio local, las tareas y las ramas se conservan; el repositorio en la nube se conserva.',
      'modal.deleteCloudWorkspaceCleanup': 'Archivar y eliminar todas las tareas, y luego eliminar',
      'modal.deleteCloudWorkspaceCleanupDesc': 'Archiva todas las tareas, elimina las sesiones, las ramas y los árboles de trabajo, y luego elimina el espacio de trabajo; el repositorio en la nube se conserva.',
      'modal.deleteCloudWorkspaceCleanupForce': 'Esto descarta a la fuerza los cambios sin confirmar y elimina las ramas sin fusionar.',
      'modal.deleteCloudWorkspaceRepoRetained': 'El repositorio en la nube se conserva y se puede recuperar desde el mapa GIT.',
      'modal.deleteCloudWorkspaceTasks': 'Tareas: {n}',
      'toast.workspaceDeleted': 'Espacio de trabajo eliminado',
      'toast.workspaceDeleteFailed': 'Error al eliminar el espacio de trabajo: {message}',
      'calendar.drawer.deleteTask': 'Eliminar tarea',
      'gitmap.summary.pendingCleanup': 'Limpieza pendiente {n}',
      'toast.syncStarted': 'Sincronización iniciada en segundo plano',
      'toast.syncAlreadyRunning': 'Ya hay una tarea de sincronización en ejecución para este espacio de trabajo',
      'toast.backgroundCancelled': 'Tarea en segundo plano detenida',
      'toast.backgroundCancelFailed': 'Error al detener la tarea en segundo plano: {message}',
      'calendar.drawer.syncing': 'Sincronizando…',
      'calendar.drawer.syncProgress': 'Se enviaron {done}/{total} ramas',
      'gitmap.background.title': 'Tareas en segundo plano',
      'gitmap.background.empty': 'No hay tareas en segundo plano',
      'gitmap.background.sync': 'Sincronizar con el remoto',
      'gitmap.background.remoteCleanup': 'Limpiar rama remota',
      'gitmap.background.sessionCleanup': 'Limpiar archivo de sesión',
      'gitmap.background.queued': 'En cola',
      'gitmap.background.running': 'En ejecución',
      'gitmap.background.done': 'Completada',
      'gitmap.background.failed': 'Fallida',
      'gitmap.background.cancelled': 'Cancelada',
      'gitmap.background.cancel': 'Detener',
      'gitmap.background.progress': '{done}/{total}',
      'gitmap.background.nextRetry': 'Próximo reintento: {time}',
      'gitmap.background.branch': 'Rama: {branch}',
      'gitmap.background.session': 'Sesión: {id}',
      'calendar.title': 'Calendario de espacios de trabajo',
      'calendar.subtitle': 'Explora el ciclo de vida de los espacios de trabajo por fecha de creación y de archivo; haz clic en un espacio de trabajo para ver sus tareas.',
      'calendar.prev': 'Mes anterior',
      'calendar.next': 'Mes siguiente',
      'calendar.today': 'Hoy',
      'calendar.refresh': 'Actualizar',
      'calendar.legend.created': 'Creado',
      'calendar.legend.archived': 'Archivado',
      'calendar.legend.default': 'Las barras sin archivar usan la duración predeterminada',
      'calendar.legend.unarchived': 'Sin archivar',
      'calendar.legend.managed': 'Solo espacios de trabajo en la nube',
      'calendar.filter.label': 'Filtro',
      'calendar.filter.unarchived': 'Sin archivar',
      'calendar.filter.archived': 'Archivados',
      'calendar.filter.all': 'Todos',
      'calendar.createdDaysAgo': 'Creado hace {n} días',
      'calendar.githubConfigured': 'GitHub: configurado',
      'calendar.githubTokenMissing': 'GitHub: falta el token',
      'config.title': 'Configuración del espacio de trabajo en la nube',
      'config.loading': 'Cargando la configuración…',
      'config.error': 'Error de configuración',
      'config.save': 'Guardar',
      'config.saving': 'Guardando…',
      'config.saved': 'Guardado',
      'config.workRoot': 'Directorio de trabajo',
      'config.workRootPlaceholder': 'Déjalo vacío para usar el directorio predeterminado',
      'config.proxy': 'Proxy de Git',
      'config.proxyPlaceholder': 'p. ej., http://127.0.0.1:7897; vacío usa acceso directo',
      'config.githubOwner': 'Cuenta u organización de GitHub',
      'config.githubOwnerPlaceholder': 'Vacío usa el propietario del token',
      'config.githubToken': 'Token de GitHub',
      'config.githubTokenPlaceholder': 'Vacío usa GITHUB_TOKEN / GH_TOKEN',
      'config.githubPrivate': 'Los repositorios nuevos son privados',
      'config.defaultArchiveDays': 'Días de archivo predeterminados',
      'config.autoPush': 'Enviar al remoto después de archivar',
      'config.vscodeCommand': 'Comando de VS Code',
      'config.defaultRoot': 'directorio predeterminado',
      'config.days': 'días',
      'config.tokenSet': 'Guardado (déjalo vacío para conservarlo)',
      'config.clearToken': 'Borrar el token guardado',
      'config.export': 'Exportar configuración',
      'config.import': 'Importar configuración',
      'config.exportFailed': 'Error al exportar',
      'config.importFailed': 'Error al importar',
      'toast.exported': 'Configuración exportada',
      'toast.imported': 'Configuración importada',
      'calendar.loading': 'Cargando el calendario…',
      'calendar.error': 'Error al cargar el calendario: {message}',
      'calendar.retry': 'Reintentar',
      'calendar.noWorkspaces': 'No hay espacios de trabajo este mes',
      'calendar.outside': '{n} espacios de trabajo quedan fuera de este mes',
      'calendar.drawer.title': 'Detalles del espacio de trabajo',
      'calendar.drawer.close': 'Cerrar',
      'calendar.drawer.path': 'Ruta',
      'calendar.drawer.repo': 'Repositorio remoto',
      'calendar.drawer.status': 'Estado',
      'calendar.drawer.created': 'Creado',
      'calendar.drawer.archived': 'Archivado',
      'calendar.drawer.defaultEnd': 'Fin predeterminado',
      'calendar.drawer.tasks': 'Tareas',
      'calendar.drawer.noTasks': 'Aún no hay tareas',
      'calendar.drawer.openVscode': 'Abrir en VS Code',
      'calendar.drawer.newTask': 'Nueva tarea',
      'calendar.drawer.archiveTask': 'Archivar tarea',
      'calendar.drawer.restoreTask': 'Restaurar tarea',
      'calendar.drawer.archive': 'Archivar espacio de trabajo',
      'calendar.drawer.restore': 'Restaurar espacio de trabajo',
      'calendar.drawer.sync': 'Sincronizar',
      'calendar.drawer.branch': 'Rama',
      'calendar.drawer.openChat': 'Abrir chat',
      'calendar.drawer.vscode': 'VS Code',
      'calendar.drawer.createdAt': 'Creado el {time}',
      'calendar.drawer.archivedAt': 'Archivado el {time}',
      'calendar.drawer.pathMissing': 'Falta el directorio en este equipo',
      'calendar.drawer.repoNone': 'No hay remoto configurado',
      'calendar.drawer.repoOk': 'Conectado',
      'calendar.drawer.repoError': 'Error: {message}',
      'calendar.drawer.repoPending': 'Inicializando',
      'calendar.drawer.repoMissing': 'Falta el directorio',
      'calendar.drawer.archivedBadge': 'Archivado',
      'calendar.weekday.sun': 'Dom',
      'calendar.weekday.mon': 'Lun',
      'calendar.weekday.tue': 'Mar',
      'calendar.weekday.wed': 'Mié',
      'calendar.weekday.thu': 'Jue',
      'calendar.weekday.fri': 'Vie',
      'calendar.weekday.sat': 'Sáb',
      'common.loading': 'Cargando…',
      'common.error': 'Error',
      'common.close': 'Cerrar',
      'common.cancel': 'Cancelar',
      'common.save': 'Guardar',
      'common.apply': 'Aplicar',
      'common.delete': 'Eliminar',
      'common.confirm': 'Confirmar',
      'common.none': 'Ninguno',
      'common.unknown': 'Desconocido',
      'common.refresh': 'Actualizar',
      'panel.gitmap': 'Mapa GIT',
      'browser.gitmap': 'Mapa GIT',
      'browser.rail.gitmap': 'Abrir el mapa GIT',
      'browser.managed': 'Espacio de trabajo en la nube',
      'browser.regular': 'Espacio de trabajo normal',
      'browser.unmanagedHint': 'Nube desactivada',
      'browser.promote': 'Convertir en espacio de trabajo en la nube',
      'browser.demote': 'Revertir a espacio de trabajo normal',
      'browser.linkRepo': 'Vincular repositorio en la nube',
      'browser.addNormal': 'Agregar espacio de trabajo normal',
      'browser.addCloud': 'Agregar espacio de trabajo en la nube',
      'modal.promoteWorkspace': 'Convertir en espacio de trabajo en la nube',
      'modal.promoteDesc': 'Esto convierte “{name}” en un espacio de trabajo en la nube: automatización de Git, AGENTS.md generado y marcador de nube, además de un repositorio en la nube creado o vinculado.',
      'modal.promoteCreate': 'Crear un nuevo repositorio en la nube',
      'modal.promoteLocal': 'Solo Git local',
      'modal.promoteAdopt': 'Usar el remoto existente',
      'modal.promoteNoToken': 'No hay ningún token de GitHub configurado. Solo se habilitará Git local; agrega un token en la configuración del plugin más adelante.',
      'modal.demoteWorkspace': 'Revertir a espacio de trabajo normal',
      'modal.demoteDesc': 'Esto desactiva la capacidad de nube de “{name}” y detiene el seguimiento del calendario. Los repositorios de GitHub creados por este plugin se eliminan; el repositorio Git local se conserva.',
      'modal.linkRepo': 'Vincular repositorio en la nube',
      'modal.linkRepoDesc': 'Elige un repositorio en la nube existente para continuar “{name}” desde su historial.',
      'modal.linkRepoNone': 'No hay repositorios en la nube disponibles',
      'modal.linkRepoManual': 'O introduce la URL de un repositorio',
      'modal.linkRepoWarn': 'Cuando el directorio local no está vacío, extraer el historial del repositorio puede sobrescribir archivos con el mismo nombre.',
      'modal.linkRepoBusy': 'Vinculando…',
      'modal.linkRepoConfirm': 'Vincular',
      'flow.title': 'Agregar espacio de trabajo',
      'flow.subtitle': 'Elige el tipo de espacio de trabajo. El plugin no modifica los espacios de trabajo normales.',
      'flow.normal': 'Espacio de trabajo normal',
      'flow.normalDesc': 'Solo registra el directorio: sin inicialización de Git, sin AGENTS.md y sin seguimiento en el calendario.',
      'flow.cloud': 'Espacio de trabajo en la nube',
      'flow.cloudDesc': 'Inicializa o reutiliza Git, crea o vincula un repositorio en la nube, escribe AGENTS.md y el marcador de nube, y habilita el seguimiento en el calendario.',
      'flow.choose': 'Elegir carpeta',
      'flow.picking': 'Eligiendo una carpeta…',
      'flow.inspectTitle': 'Inspeccionar directorio',
      'flow.hasGit': 'Se encontró un repositorio Git existente',
      'flow.noGit': 'No se encontró ningún repositorio Git',
      'flow.remote': 'Remoto: {url}',
      'flow.noRemote': 'No hay repositorio remoto configurado',
      'flow.empty': 'El directorio está vacío',
      'flow.nonEmpty': 'El directorio no está vacío',
      'flow.linkTitle': '¿Vincular un repositorio existente?',
      'flow.linkDesc': 'Este directorio aún no tiene un repositorio Git. Continúa desde un repositorio en la nube existente o crea uno nuevo.',
      'flow.createNew': 'Crear un nuevo repositorio en la nube',
      'flow.localOnly': 'Solo Git local',
      'flow.useExisting': 'Usar el remoto existente',
      'flow.adoptLocal': 'Conservar Git local sin remoto',
      'flow.manual': 'Introducir la URL de un repositorio',
      'flow.repoSearch': 'Buscar repositorios',
      'flow.reposLoading': 'Cargando repositorios en la nube…',
      'flow.reposEmpty': 'No se encontraron repositorios en la nube',
      'flow.reposError': 'Error al cargar los repositorios: {message}',
      'flow.back': 'Atrás',
      'flow.next': 'Siguiente',
      'flow.confirm': 'Iniciar',
      'flow.preparing': 'Preparando…',
      'flow.creating': 'Creando el espacio de trabajo…',
      'flow.cancel': 'Cancelar',
      'toast.promoted': 'Convertido en espacio de trabajo en la nube',
      'toast.promoteFailed': 'Error de conversión: {message}',
      'toast.demoted': 'Revertido a espacio de trabajo normal',
      'toast.demoteFailed': 'Error al revertir: {message}',
      'toast.repoDeleted': 'Repositorio en la nube eliminado',
      'toast.repoDeleteFailed': 'Error al eliminar el repositorio en la nube: {message}',
      'toast.linked': 'Repositorio en la nube vinculado',
      'toast.linkFailed': 'Error de vinculación: {message}',
      'toast.gitmapRefreshed': 'Mapa GIT actualizado',
      'gitmap.title': 'Mapa GIT',
      'gitmap.subtitle': 'Consulta el estado de los espacios de trabajo frente a los repositorios en la nube; busca repositorios existentes para vincularlos o recuperarlos como espacios de trabajo.',
      'gitmap.refresh': 'Actualizar',
      'gitmap.loading': 'Cargando el mapa GIT…',
      'gitmap.loadingHint': 'Leyendo el estado de los espacios de trabajo y los repositorios en la nube; espera un momento…',
      'gitmap.error': 'Error al cargar el mapa GIT: {message}',
      'gitmap.retry': 'Reintentar',
      'gitmap.summary.github': 'Nube de GitHub',
      'gitmap.summary.gitlab': 'Nube de GitLab',
      'gitmap.summary.other': 'Otra nube',
      'gitmap.summary.local': 'Solo Git local',
      'gitmap.summary.none': 'Sin sincronización en la nube',
      'gitmap.summary.pluginRepos': 'Repositorios creados por el plugin',
      'gitmap.summary.orphanRepos': 'Repositorios recuperables',
      'gitmap.tab.workspaces': 'Espacios de trabajo',
      'gitmap.noWorkspaces': 'Ningún espacio de trabajo coincide con el filtro',
      'gitmap.tab.repos': 'Repositorios de GitHub',
      'gitmap.filter.all': 'Todos',
      'gitmap.filter.github': 'GitHub',
      'gitmap.filter.gitlab': 'GitLab',
      'gitmap.filter.local': 'Git local',
      'gitmap.filter.none': 'Sin sincronizar',
      'gitmap.filter.managed': 'Espacio de trabajo en la nube',
      'gitmap.filter.label': 'Filtrar espacios de trabajo',
      'gitmap.workspace.managed': 'Espacio de trabajo en la nube',
      'gitmap.workspace.regular': 'Espacio de trabajo normal',
      'gitmap.workspace.github': 'Nube de GitHub',
      'gitmap.workspace.gitlab': 'Nube de GitLab',
      'gitmap.workspace.other': 'Otra nube',
      'gitmap.workspace.local': 'Solo Git local',
      'gitmap.workspace.none': 'Sin sincronización en la nube',
      'gitmap.workspace.missing': 'Falta el directorio',
      'gitmap.workspace.tasks': '{n} tareas',
      'gitmap.workspace.menu': 'Acciones del espacio de trabajo',
      'gitmap.workspace.promote': 'Convertir a nube',
      'gitmap.workspace.promoteTip': 'Convertir a nube: inicializa Git, escribe el marcador de nube y crea o vincula un repositorio en la nube según sea necesario.',
      'gitmap.workspace.promoting': 'Convirtiendo…',
      'gitmap.workspace.demote': 'Revertir',
      'gitmap.workspace.demoting': 'Revirtiendo…',
      'gitmap.workspace.sync': 'Sincronizar',
      'gitmap.workspace.syncing': 'Sincronizando…',
      'gitmap.workspace.openRepo': 'Abrir repositorio',
      'gitmap.workspace.link': 'Vincular repositorio',
      'gitmap.workspace.linking': 'Vinculando…',
      'gitmap.workspace.recover': 'Recuperar',
      'gitmap.repo.plugin': 'Creado por el plugin',
      'gitmap.repo.pluginTip': 'Repositorio creado por el plugin: un repositorio en la nube creado por este plugin y que lleva su marcador de nube.',
      'gitmap.repo.adopted': 'Adoptado por el plugin',
      'gitmap.repo.private': 'Privado',
      'gitmap.repo.linked': 'Vinculado: {name}',
      'gitmap.repo.orphan': 'Sin vincular',
      'gitmap.repo.orphanTip': 'Repositorio sin vincular: ningún espacio de trabajo local apunta actualmente a este repositorio en la nube; vincúlalo a un espacio de trabajo existente o recupéralo como un espacio de trabajo nuevo.',
      'gitmap.repo.previous': 'Espacio de trabajo anterior: {name}',
      'gitmap.repo.open': 'Abrir',
      'gitmap.repo.menu': 'Acciones del repositorio',
      'gitmap.repo.filterOrphan': 'Filtro: repositorios recuperables',
      'gitmap.repo.filterClear': 'Borrar filtro',
      'gitmap.repo.link': 'Vincular como espacio de trabajo',
      'gitmap.repo.linkTip': 'Vincular como espacio de trabajo: asocia este repositorio a un directorio de espacio de trabajo existente sin crear uno nuevo.',
      'gitmap.repo.recover': 'Recuperar como espacio de trabajo',
      'gitmap.repo.recoverTip': 'Recuperar como espacio de trabajo: crea un nuevo espacio de trabajo en la nube a partir de este repositorio y descarga su contenido.',
      'gitmap.repo.updated': 'Actualizado el {time}',
      'gitmap.repo.noRepos': 'No hay repositorios de GitHub',
      'gitmap.repo.noToken': 'No hay ningún token de GitHub configurado; la búsqueda de repositorios no está disponible',
      'gitmap.repo.error': 'Error en la búsqueda de repositorios: {message}',
      'gitmap.repo.catalogError': 'Error al cargar el recuento de repositorios: {message}',
      'gitmap.repo.searchPlaceholder': 'Buscar repositorios de GitHub (nombre o propietario/nombre)',
      'gitmap.repo.searchHint': 'Escribe una palabra clave para buscar repositorios de GitHub existentes; vincula una coincidencia como espacio de trabajo o recupérala como un espacio de trabajo nuevo.',
      'gitmap.repo.searchEmpty': 'No se encontraron repositorios coincidentes.',
      'gitmap.repo.searchError': 'Error en la búsqueda de repositorios: {message}',
      'gitmap.repo.searchLoading': 'Buscando…',
      'gitmap.tab.search': 'Buscar repositorios en la nube',
      'gitmap.summary.pluginReposTip': 'Repositorios creados por el plugin: repositorios en la nube creados por este plugin.',
      'gitmap.summary.orphanReposTip': 'Repositorios recuperables: repositorios en la nube cuyo espacio de trabajo se eliminó y que aún se pueden recuperar.',
      'gitmap.link.title': 'Vincular como espacio de trabajo',
      'gitmap.link.desc': 'Elige un espacio de trabajo para vincular “{repo}”. Los espacios de trabajo vacíos o sin remoto son los más adecuados.',
      'gitmap.link.empty': 'No hay ningún espacio de trabajo disponible',
      'gitmap.link.confirm': 'Vincular',
      'gitmap.link.newCloud': 'Nuevo espacio de trabajo en la nube',
      'gitmap.addCloud': 'Agregar espacio de trabajo en la nube',
      'gitmap.openVscode': 'VS Code',
      'modal.promoting': 'Convirtiendo…',
    }

    const fr = {
      'panel.title': 'Calendrier',
      'panel.description': 'Parcourir les espaces de travail par date de création et d\'archivage',
      'browser.title': 'Espaces de travail',
      'browser.search': 'Rechercher des espaces de travail ou des tâches',
      'browser.add': 'Ajouter un espace de travail',
      'browser.calendar': 'Calendrier',
      'browser.empty': 'Aucun espace de travail pour l\'instant',
      'browser.emptyHint': 'Ajoutez un dossier comme espace de travail ; le plugin l\'initialise comme dépôt Git.',
      'browser.unarchived': 'Espaces de travail non archivés',
      'browser.archived': 'Espaces de travail archivés',
      'browser.noUnarchived': 'Aucun espace de travail non archivé',
      'browser.noArchived': 'Aucun contenu archivé',
      'browser.rail.expand': 'Développer la barre latérale',
      'browser.rail.add': 'Ajouter un espace de travail',
      'browser.rail.calendar': 'Ouvrir le calendrier',
      'browser.noPicker': 'Sélecteur de dossier indisponible',
      'workspace.created': 'Créé le {time}',
      'workspace.collapse': 'Réduire',
      'workspace.expand': 'Développer',
      'workspace.tasks': '{n} tâches',
      'workspace.archived': 'Archivé',
      'workspace.menu': 'Actions de l\'espace de travail',
      'workspace.rename': 'Renommer',
      'workspace.delete': 'Supprimer',
      'workspace.archive': 'Archiver l\'espace de travail',
      'workspace.restore': 'Restaurer l\'espace de travail',
      'workspace.sync': 'Synchroniser le distant',
      'workspace.vscode': 'Ouvrir dans VS Code',
      'workspace.newTask': 'Nouvelle tâche',
      'workspace.calendar': 'Afficher dans le calendrier',
      'workspace.missing': 'Dossier manquant',
      'workspace.repoPending': 'Initialisation de Git',
      'workspace.repoError': 'Erreur Git',
      'workspace.repoOk': 'Git prêt',
      'task.untitled': 'Tâche sans titre',
      'task.open': 'Ouvrir le chat',
      'task.vscode': 'VS Code',
      'task.branch': 'Branche',
      'task.branchPlaceholder': 'Saisissez ou choisissez une branche',
      'task.branchApply': 'Appliquer',
      'task.prepare': 'Préparation…',
      'task.prepareFailed': 'Échec de la préparation',
      'task.prepareCancelled': 'Annulé',
      'task.prepareRetry': 'Réessayer la préparation',
      'toast.prepareRetryStarted': 'Préparation relancée',
      'toast.prepareRetryFailed': 'Échec de la nouvelle préparation : {message}',
      'gitmap.background.prepare': 'Préparation de tâche',
      'gitmap.background.retry': 'Réessayer',
      'config.prepareGate': 'Attendre la préparation de l\'arbre de travail avant le premier tour',
      'task.menu': 'Actions de la tâche',
      'task.created': 'Créé le {time}',
      'task.archived': 'Archivé',
      'task.statusRunning': 'En cours',
      'task.statusDone': 'Terminé, non consulté',
      'task.statusPending': 'En attente d\'attention',
      'task.sessionMissing': 'Enregistrement de session indisponible',
      'modal.cancel': 'Annuler',
      'modal.confirm': 'Confirmer',
      'modal.close': 'Fermer',
      'modal.renameWorkspace': 'Renommer l\'espace de travail',
      'modal.workspaceName': 'Nom de l\'espace de travail',
      'modal.deleteWorkspace': 'Supprimer l\'espace de travail',
      'modal.deleteDesc': 'Cela retire « {name} » de la liste des espaces de travail. Le dossier et les journaux de session sont conservés ; ses sessions apparaissent sous Non groupé.',
      'modal.archiveWorkspace': 'Archiver l\'espace de travail',
      'modal.archiveDesc': 'Cela archive toutes les tâches de « {name} » et arrête tout travail encore en cours.',
      'modal.restoreWorkspace': 'Restaurer l\'espace de travail',
      'modal.restoreDesc': 'Cela restaure toutes les tâches de « {name} » et efface sa date d\'archivage.',
      'modal.vscodeMissing': 'Installez d\'abord VS Code',
      'modal.vscodeMissingDesc': 'Aucun lanceur VS Code fonctionnel n\'a été trouvé. Installez Visual Studio Code ; sur macOS, exécutez « Shell Command: Install ‘code’ command in PATH » depuis sa palette de commandes, ou installez VS Code dans le dossier Applications.',
      'modal.vscodeDownload': 'Télécharger VS Code',
      'toast.renamed': 'Espace de travail renommé',
      'toast.deleted': 'Espace de travail supprimé',
      'toast.archived': 'Espace de travail archivé',
      'toast.archiveFailed': 'Archivé, mais {n} tâches ont échoué',
      'toast.restored': 'Espace de travail restauré',
      'toast.restoreFailed': 'Restauré, mais {n} tâches ont échoué',
      'toast.taskArchived': 'Tâche archivée',
      'toast.taskRestored': 'Tâche restaurée',
      'toast.synced': '{n} branches synchronisées',
      'toast.syncFailed': 'Échec de la synchronisation : {message}',
      'toast.branchUpdated': 'Branche mise à jour',
      'toast.branchFailed': 'Échec de la mise à jour de la branche : {message}',
      'toast.added': 'Espace de travail ajouté',
      'toast.addFailed': 'Échec de l\'ajout de l\'espace de travail : {message}',
      'toast.vscodeOpened': 'Ouvert dans VS Code',
      'toast.vscodeFailed': 'Échec de VS Code : {message}',
      'toast.refreshed': 'Actualisé',
      'task.delete': 'Supprimer la tâche',
      'modal.deleteTask': 'Supprimer la tâche',
      'modal.deleteTaskDesc': 'Cela supprime la session, la branche et l\'arbre de travail de « {name} ». Cette action est irréversible.',
      'modal.deleteTaskSession': 'Session : {id}',
      'modal.deleteTaskBranch': 'Branche : {branch}',
      'modal.deleteTaskWorktree': 'Arbre de travail : {path}',
      'modal.deleteTaskUnmerged': 'Cette branche contient {n} commit(s) non fusionné(s) dans {branch}.',
      'modal.deleteTaskDirty': 'L\'arbre de travail contient des modifications non validées.',
      'modal.deleteTaskShared': 'La branche est partagée avec une autre tâche et sera conservée.',
      'modal.deleteTaskDefault': 'Il s\'agit de la branche par défaut, elle sera conservée.',
      'modal.deleteTaskForce': 'Suppression forcée : abandonner les modifications non validées et supprimer les commits non fusionnés.',
      'modal.deleteTaskBlocked': 'Suppression impossible : {message}',
      'modal.deleteTaskLoading': 'Vérification…',
      'modal.deleteTaskConfirm': 'Supprimer la tâche',
      'modal.deleteTaskNoInfo': 'Impossible de charger l\'aperçu de suppression.',
      'modal.deleteTaskSessionUnsupported': 'Ce backend ne peut pas supprimer les fichiers de session ; la tâche sera masquée dans la liste.',
      'toast.taskDeleted': 'Tâche supprimée',
      'toast.taskDeleteFailed': 'Échec de la suppression de la tâche : {message}',
      'toast.taskDeletePartial': 'Tâche supprimée ; certains nettoyages seront réessayés en arrière-plan : {message}',
      'toast.remoteCleanupPending': 'Nettoyage de la branche distante en attente',
      'toast.sessionDeletePending': 'Nettoyage du fichier de session en attente',
      'browser.cleanupArchived': 'Nettoyer les tâches archivées',
      'modal.cleanupArchived': 'Nettoyer les tâches archivées',
      'modal.cleanupArchivedDesc': 'Cela supprime {n} tâche(s) archivée(s) dans « {name} » avec leurs sessions, branches et arbres de travail.',
      'modal.cleanupArchivedSummary': 'Total {total}, {deletable} supprimable(s), {blocked} bloquée(s).',
      'modal.cleanupArchivedBlocked': 'Bloquée',
      'modal.cleanupArchivedForce': 'Nettoyage forcé : abandonner les modifications non validées et supprimer les branches non fusionnées.',
      'modal.cleanupArchivedConfirm': 'Lancer le nettoyage',
      'toast.cleanupDone': '{n} tâche(s) nettoyée(s)',
      'toast.cleanupPartial': 'Nettoyage terminé ; {n} tâche(s) ont échoué',
      'modal.deleteCloudWorkspace': 'Supprimer l\'espace de travail cloud',
      'modal.deleteCloudWorkspaceDesc': 'Il s\'agit d\'un espace de travail cloud. Choisissez un mode de suppression ; le dépôt cloud est conservé.',
      'modal.deleteCloudWorkspaceRevert': 'Revenir à un espace de travail standard et supprimer',
      'modal.deleteCloudWorkspaceRevertDesc': 'Arrête le suivi du calendrier et retire le marqueur cloud et l\'origine ; le dépôt local, les tâches et les branches restent ; le dépôt cloud est conservé.',
      'modal.deleteCloudWorkspaceCleanup': 'Archiver et supprimer toutes les tâches, puis supprimer',
      'modal.deleteCloudWorkspaceCleanupDesc': 'Archive toutes les tâches, supprime les sessions, branches et arbres de travail, puis supprime l\'espace de travail ; le dépôt cloud est conservé.',
      'modal.deleteCloudWorkspaceCleanupForce': 'Cela abandonne de force les modifications non validées et supprime les branches non fusionnées.',
      'modal.deleteCloudWorkspaceRepoRetained': 'Le dépôt cloud est conservé et peut être récupéré depuis la carte GIT.',
      'modal.deleteCloudWorkspaceTasks': 'Tâches : {n}',
      'toast.workspaceDeleted': 'Espace de travail supprimé',
      'toast.workspaceDeleteFailed': 'Échec de la suppression de l\'espace de travail : {message}',
      'calendar.drawer.deleteTask': 'Supprimer la tâche',
      'gitmap.summary.pendingCleanup': 'Nettoyages en attente {n}',
      'toast.syncStarted': 'Synchronisation lancée en arrière-plan',
      'toast.syncAlreadyRunning': 'Une tâche de synchronisation est déjà en cours pour cet espace de travail',
      'toast.backgroundCancelled': 'Tâche en arrière-plan arrêtée',
      'toast.backgroundCancelFailed': 'Échec de l\'arrêt de la tâche en arrière-plan : {message}',
      'calendar.drawer.syncing': 'Synchronisation…',
      'calendar.drawer.syncProgress': '{done}/{total} branches poussées',
      'gitmap.background.title': 'Tâches en arrière-plan',
      'gitmap.background.empty': 'Aucune tâche en arrière-plan',
      'gitmap.background.sync': 'Synchroniser vers le distant',
      'gitmap.background.remoteCleanup': 'Nettoyer la branche distante',
      'gitmap.background.sessionCleanup': 'Nettoyer le fichier de session',
      'gitmap.background.queued': 'En file d\'attente',
      'gitmap.background.running': 'En cours',
      'gitmap.background.done': 'Terminé',
      'gitmap.background.failed': 'Échec',
      'gitmap.background.cancelled': 'Annulé',
      'gitmap.background.cancel': 'Arrêter',
      'gitmap.background.progress': '{done}/{total}',
      'gitmap.background.nextRetry': 'Nouvelle tentative : {time}',
      'gitmap.background.branch': 'Branche : {branch}',
      'gitmap.background.session': 'Session : {id}',
      'calendar.title': 'Calendrier des espaces de travail',
      'calendar.subtitle': 'Parcourez la durée de vie des espaces de travail par date de création et d\'archivage ; cliquez sur un espace de travail pour voir ses tâches.',
      'calendar.prev': 'Mois précédent',
      'calendar.next': 'Mois suivant',
      'calendar.today': 'Aujourd\'hui',
      'calendar.refresh': 'Actualiser',
      'calendar.legend.created': 'Créé',
      'calendar.legend.archived': 'Archivé',
      'calendar.legend.default': 'Les barres non archivées utilisent la durée par défaut',
      'calendar.legend.unarchived': 'Non archivé',
      'calendar.legend.managed': 'Espaces de travail cloud uniquement',
      'calendar.filter.label': 'Filtre',
      'calendar.filter.unarchived': 'Non archivé',
      'calendar.filter.archived': 'Archivé',
      'calendar.filter.all': 'Tout',
      'calendar.createdDaysAgo': 'Créé il y a {n} jours',
      'calendar.githubConfigured': 'GitHub : configuré',
      'calendar.githubTokenMissing': 'GitHub : jeton manquant',
      'config.title': 'Configuration de l\'espace de travail cloud',
      'config.loading': 'Chargement de la configuration…',
      'config.error': 'Erreur de configuration',
      'config.save': 'Enregistrer',
      'config.saving': 'Enregistrement…',
      'config.saved': 'Enregistré',
      'config.workRoot': 'Répertoire de travail',
      'config.workRootPlaceholder': 'Laisser vide pour utiliser le répertoire par défaut',
      'config.proxy': 'Proxy Git',
      'config.proxyPlaceholder': 'par ex. http://127.0.0.1:7897 ; vide = accès direct',
      'config.githubOwner': 'Compte ou organisation GitHub',
      'config.githubOwnerPlaceholder': 'Vide = propriétaire du jeton',
      'config.githubToken': 'Jeton GitHub',
      'config.githubTokenPlaceholder': 'Vide = utilise GITHUB_TOKEN / GH_TOKEN',
      'config.githubPrivate': 'Les nouveaux dépôts sont privés',
      'config.defaultArchiveDays': 'Jours d\'archivage par défaut',
      'config.autoPush': 'Pousser après archivage',
      'config.vscodeCommand': 'Commande VS Code',
      'config.defaultRoot': 'répertoire par défaut',
      'config.days': 'jours',
      'config.tokenSet': 'Enregistré (laisser vide pour conserver)',
      'config.clearToken': 'Effacer le jeton enregistré',
      'config.export': 'Exporter la configuration',
      'config.import': 'Importer la configuration',
      'config.exportFailed': 'Échec de l\'export',
      'config.importFailed': 'Échec de l\'import',
      'toast.exported': 'Configuration exportée',
      'toast.imported': 'Configuration importée',
      'calendar.loading': 'Chargement du calendrier…',
      'calendar.error': 'Échec du chargement du calendrier : {message}',
      'calendar.retry': 'Réessayer',
      'calendar.noWorkspaces': 'Aucun espace de travail ce mois-ci',
      'calendar.outside': '{n} espaces de travail sont hors de ce mois',
      'calendar.drawer.title': 'Détails de l\'espace de travail',
      'calendar.drawer.close': 'Fermer',
      'calendar.drawer.path': 'Chemin',
      'calendar.drawer.repo': 'Dépôt distant',
      'calendar.drawer.status': 'État',
      'calendar.drawer.created': 'Créé',
      'calendar.drawer.archived': 'Archivé',
      'calendar.drawer.defaultEnd': 'Fin par défaut',
      'calendar.drawer.tasks': 'Tâches',
      'calendar.drawer.noTasks': 'Aucune tâche pour l\'instant',
      'calendar.drawer.openVscode': 'Ouvrir dans VS Code',
      'calendar.drawer.newTask': 'Nouvelle tâche',
      'calendar.drawer.archiveTask': 'Archiver la tâche',
      'calendar.drawer.restoreTask': 'Restaurer la tâche',
      'calendar.drawer.archive': 'Archiver l\'espace de travail',
      'calendar.drawer.restore': 'Restaurer l\'espace de travail',
      'calendar.drawer.sync': 'Synchroniser',
      'calendar.drawer.branch': 'Branche',
      'calendar.drawer.openChat': 'Ouvrir le chat',
      'calendar.drawer.vscode': 'VS Code',
      'calendar.drawer.createdAt': 'Créé le {time}',
      'calendar.drawer.archivedAt': 'Archivé le {time}',
      'calendar.drawer.pathMissing': 'Dossier manquant sur cette machine',
      'calendar.drawer.repoNone': 'Aucun distant configuré',
      'calendar.drawer.repoOk': 'Connecté',
      'calendar.drawer.repoError': 'Erreur : {message}',
      'calendar.drawer.repoPending': 'Initialisation',
      'calendar.drawer.repoMissing': 'Dossier manquant',
      'calendar.drawer.archivedBadge': 'Archivé',
      'calendar.weekday.sun': 'dim.',
      'calendar.weekday.mon': 'lun.',
      'calendar.weekday.tue': 'mar.',
      'calendar.weekday.wed': 'mer.',
      'calendar.weekday.thu': 'jeu.',
      'calendar.weekday.fri': 'ven.',
      'calendar.weekday.sat': 'sam.',
      'common.loading': 'Chargement…',
      'common.error': 'Erreur',
      'common.close': 'Fermer',
      'common.cancel': 'Annuler',
      'common.save': 'Enregistrer',
      'common.apply': 'Appliquer',
      'common.delete': 'Supprimer',
      'common.confirm': 'Confirmer',
      'common.none': 'Aucun',
      'common.unknown': 'Inconnu',
      'common.refresh': 'Actualiser',
      'panel.gitmap': 'Carte GIT',
      'browser.gitmap': 'Carte GIT',
      'browser.rail.gitmap': 'Ouvrir la carte GIT',
      'browser.managed': 'Espace de travail cloud',
      'browser.regular': 'Espace de travail standard',
      'browser.unmanagedHint': 'Cloud désactivé',
      'browser.promote': 'Convertir en espace de travail cloud',
      'browser.demote': 'Revenir à un espace de travail standard',
      'browser.linkRepo': 'Lier un dépôt cloud',
      'browser.addNormal': 'Ajouter un espace de travail standard',
      'browser.addCloud': 'Ajouter un espace de travail cloud',
      'modal.promoteWorkspace': 'Convertir en espace de travail cloud',
      'modal.promoteDesc': 'Cela transforme « {name} » en espace de travail cloud : automatisation Git, AGENTS.md généré et marqueur cloud, plus un dépôt cloud créé ou lié.',
      'modal.promoteCreate': 'Créer un nouveau dépôt cloud',
      'modal.promoteLocal': 'Git local uniquement',
      'modal.promoteAdopt': 'Utiliser le distant existant',
      'modal.promoteNoToken': 'Aucun jeton GitHub n\'est configuré. Seul Git local sera activé ; ajoutez un jeton dans la configuration du plugin plus tard.',
      'modal.demoteWorkspace': 'Revenir à un espace de travail standard',
      'modal.demoteDesc': 'Cela désactive la capacité cloud de « {name} » et arrête le suivi du calendrier. Les dépôts GitHub créés par ce plugin sont supprimés ; le dépôt Git local est conservé.',
      'modal.linkRepo': 'Lier un dépôt cloud',
      'modal.linkRepoDesc': 'Choisissez un dépôt cloud existant pour continuer « {name} » depuis son historique.',
      'modal.linkRepoNone': 'Aucun dépôt cloud disponible',
      'modal.linkRepoManual': 'Ou saisissez l\'URL d\'un dépôt',
      'modal.linkRepoWarn': 'Lorsque le dossier local n\'est pas vide, extraire l\'historique du dépôt peut écraser des fichiers de même nom.',
      'modal.linkRepoBusy': 'Liaison…',
      'modal.linkRepoConfirm': 'Lier',
      'flow.title': 'Ajouter un espace de travail',
      'flow.subtitle': 'Choisissez le type d\'espace de travail. Les espaces de travail standard ne sont pas modifiés par le plugin.',
      'flow.normal': 'Espace de travail standard',
      'flow.normalDesc': 'Enregistre uniquement le dossier : pas d\'initialisation Git, pas d\'AGENTS.md et pas de suivi dans le calendrier.',
      'flow.cloud': 'Espace de travail cloud',
      'flow.cloudDesc': 'Initialise ou réutilise Git, crée ou lie un dépôt cloud, écrit AGENTS.md et le marqueur cloud, et active le suivi du calendrier.',
      'flow.choose': 'Choisir un dossier',
      'flow.picking': 'Choix d\'un dossier…',
      'flow.inspectTitle': 'Inspecter le dossier',
      'flow.hasGit': 'Un dépôt Git existant a été trouvé',
      'flow.noGit': 'Aucun dépôt Git n\'a été trouvé',
      'flow.remote': 'Distant : {url}',
      'flow.noRemote': 'Aucun dépôt distant configuré',
      'flow.empty': 'Le dossier est vide',
      'flow.nonEmpty': 'Le dossier n\'est pas vide',
      'flow.linkTitle': 'Lier un dépôt existant ?',
      'flow.linkDesc': 'Ce dossier n\'a pas encore de dépôt Git. Continuez depuis un dépôt cloud existant ou créez-en un nouveau.',
      'flow.createNew': 'Créer un nouveau dépôt cloud',
      'flow.localOnly': 'Git local uniquement',
      'flow.useExisting': 'Utiliser le distant existant',
      'flow.adoptLocal': 'Conserver Git local sans distant',
      'flow.manual': 'Saisir l\'URL d\'un dépôt',
      'flow.repoSearch': 'Rechercher des dépôts',
      'flow.reposLoading': 'Chargement des dépôts cloud…',
      'flow.reposEmpty': 'Aucun dépôt cloud trouvé',
      'flow.reposError': 'Échec du chargement des dépôts : {message}',
      'flow.back': 'Retour',
      'flow.next': 'Suivant',
      'flow.confirm': 'Démarrer',
      'flow.preparing': 'Préparation…',
      'flow.creating': 'Création de l\'espace de travail…',
      'flow.cancel': 'Annuler',
      'toast.promoted': 'Converti en espace de travail cloud',
      'toast.promoteFailed': 'Échec de la conversion : {message}',
      'toast.demoted': 'Revenu à un espace de travail standard',
      'toast.demoteFailed': 'Échec du retour en arrière : {message}',
      'toast.repoDeleted': 'Dépôt cloud supprimé',
      'toast.repoDeleteFailed': 'Échec de la suppression du dépôt cloud : {message}',
      'toast.linked': 'Dépôt cloud lié',
      'toast.linkFailed': 'Échec de la liaison : {message}',
      'toast.gitmapRefreshed': 'Carte GIT actualisée',
      'gitmap.title': 'Carte GIT',
      'gitmap.subtitle': 'Inspectez l\'état des espaces de travail et de leurs dépôts cloud ; recherchez des dépôts existants pour les lier ou les récupérer comme espaces de travail.',
      'gitmap.refresh': 'Actualiser',
      'gitmap.loading': 'Chargement de la carte GIT…',
      'gitmap.loadingHint': 'Lecture de l\'état des espaces de travail et des dépôts cloud, veuillez patienter…',
      'gitmap.error': 'Échec du chargement de la carte GIT : {message}',
      'gitmap.retry': 'Réessayer',
      'gitmap.summary.github': 'Cloud GitHub',
      'gitmap.summary.gitlab': 'Cloud GitLab',
      'gitmap.summary.other': 'Autre cloud',
      'gitmap.summary.local': 'Git local uniquement',
      'gitmap.summary.none': 'Non synchronisé au cloud',
      'gitmap.summary.pluginRepos': 'Dépôts créés par le plugin',
      'gitmap.summary.orphanRepos': 'Dépôts récupérables',
      'gitmap.tab.workspaces': 'Espaces de travail',
      'gitmap.noWorkspaces': 'Aucun espace de travail ne correspond au filtre',
      'gitmap.tab.repos': 'Dépôts GitHub',
      'gitmap.filter.all': 'Tout',
      'gitmap.filter.github': 'GitHub',
      'gitmap.filter.gitlab': 'GitLab',
      'gitmap.filter.local': 'Git local',
      'gitmap.filter.none': 'Non synchronisé',
      'gitmap.filter.managed': 'Espace de travail cloud',
      'gitmap.filter.label': 'Filtrer les espaces de travail',
      'gitmap.workspace.managed': 'Espace de travail cloud',
      'gitmap.workspace.regular': 'Espace de travail standard',
      'gitmap.workspace.github': 'Cloud GitHub',
      'gitmap.workspace.gitlab': 'Cloud GitLab',
      'gitmap.workspace.other': 'Autre cloud',
      'gitmap.workspace.local': 'Git local uniquement',
      'gitmap.workspace.none': 'Non synchronisé au cloud',
      'gitmap.workspace.missing': 'Dossier manquant',
      'gitmap.workspace.tasks': '{n} tâches',
      'gitmap.workspace.menu': 'Actions de l\'espace de travail',
      'gitmap.workspace.promote': 'Passer au cloud',
      'gitmap.workspace.promoteTip': 'Passer au cloud : initialiser Git, écrire le marqueur cloud et créer ou lier un dépôt cloud si nécessaire.',
      'gitmap.workspace.promoting': 'Conversion…',
      'gitmap.workspace.demote': 'Revenir',
      'gitmap.workspace.demoting': 'Retour en cours…',
      'gitmap.workspace.sync': 'Synchroniser',
      'gitmap.workspace.syncing': 'Synchronisation…',
      'gitmap.workspace.openRepo': 'Ouvrir le dépôt',
      'gitmap.workspace.link': 'Lier un dépôt',
      'gitmap.workspace.linking': 'Liaison…',
      'gitmap.workspace.recover': 'Récupérer',
      'gitmap.repo.plugin': 'Créé par le plugin',
      'gitmap.repo.pluginTip': 'Dépôt créé par le plugin : un dépôt cloud créé par ce plugin et portant son marqueur cloud.',
      'gitmap.repo.adopted': 'Adopté par le plugin',
      'gitmap.repo.private': 'Privé',
      'gitmap.repo.linked': 'Lié : {name}',
      'gitmap.repo.orphan': 'Non lié',
      'gitmap.repo.orphanTip': 'Dépôt non lié : aucun espace de travail local ne pointe actuellement vers ce dépôt cloud ; liez-le à un espace de travail existant ou récupérez-le comme nouvel espace de travail.',
      'gitmap.repo.previous': 'Espace de travail précédent : {name}',
      'gitmap.repo.open': 'Ouvrir',
      'gitmap.repo.menu': 'Actions du dépôt',
      'gitmap.repo.filterOrphan': 'Filtre : dépôts récupérables',
      'gitmap.repo.filterClear': 'Effacer le filtre',
      'gitmap.repo.link': 'Lier comme espace de travail',
      'gitmap.repo.linkTip': 'Lier comme espace de travail : associer ce dépôt à un dossier d\'espace de travail existant sans créer de nouvel espace de travail.',
      'gitmap.repo.recover': 'Récupérer comme espace de travail',
      'gitmap.repo.recoverTip': 'Récupérer comme espace de travail : créer un nouvel espace de travail cloud à partir de ce dépôt et en récupérer le contenu.',
      'gitmap.repo.updated': 'Mis à jour le {time}',
      'gitmap.repo.noRepos': 'Aucun dépôt GitHub',
      'gitmap.repo.noToken': 'Aucun jeton GitHub configuré ; la recherche de dépôts est indisponible',
      'gitmap.repo.error': 'Échec de la recherche de dépôts : {message}',
      'gitmap.repo.catalogError': 'Échec du chargement du nombre de dépôts : {message}',
      'gitmap.repo.searchPlaceholder': 'Rechercher des dépôts GitHub (nom ou propriétaire/nom)',
      'gitmap.repo.searchHint': 'Saisissez un mot-clé pour rechercher des dépôts GitHub existants ; liez un résultat comme espace de travail ou récupérez-le comme nouvel espace de travail.',
      'gitmap.repo.searchEmpty': 'Aucun dépôt correspondant.',
      'gitmap.repo.searchError': 'Échec de la recherche de dépôts : {message}',
      'gitmap.repo.searchLoading': 'Recherche…',
      'gitmap.tab.search': 'Trouver des dépôts cloud',
      'gitmap.summary.pluginReposTip': 'Dépôts créés par le plugin : dépôts cloud créés par ce plugin.',
      'gitmap.summary.orphanReposTip': 'Dépôts récupérables : dépôts cloud dont l\'espace de travail a été supprimé et qui peuvent encore être récupérés.',
      'gitmap.link.title': 'Lier comme espace de travail',
      'gitmap.link.desc': 'Choisissez un espace de travail pour y lier « {repo} ». Les espaces de travail vides ou sans distant sont les plus adaptés.',
      'gitmap.link.empty': 'Aucun espace de travail disponible',
      'gitmap.link.confirm': 'Lier',
      'gitmap.link.newCloud': 'Nouvel espace de travail cloud',
      'gitmap.addCloud': 'Ajouter un espace de travail cloud',
      'gitmap.openVscode': 'VS Code',
      'modal.promoting': 'Conversion…',
    }

    const de = {
      'panel.title': 'Kalender',
      'panel.description': 'Arbeitsbereiche nach Erstellungs- und Archivierungszeit durchsuchen',
      'browser.title': 'Arbeitsbereiche',
      'browser.search': 'Arbeitsbereiche oder Aufgaben suchen',
      'browser.add': 'Arbeitsbereich hinzufügen',
      'browser.calendar': 'Kalender',
      'browser.empty': 'Noch keine Arbeitsbereiche',
      'browser.emptyHint': 'Fügen Sie ein Verzeichnis als Arbeitsbereich hinzu; das Plugin initialisiert es als Git-Repository.',
      'browser.unarchived': 'Nicht archivierte Arbeitsbereiche',
      'browser.archived': 'Archivierte Arbeitsbereiche',
      'browser.noUnarchived': 'Keine nicht archivierten Arbeitsbereiche',
      'browser.noArchived': 'Keine archivierten Inhalte',
      'browser.rail.expand': 'Seitenleiste ausklappen',
      'browser.rail.add': 'Arbeitsbereich hinzufügen',
      'browser.rail.calendar': 'Kalender öffnen',
      'browser.noPicker': 'Verzeichnisauswahl nicht verfügbar',
      'workspace.created': 'Erstellt {time}',
      'workspace.collapse': 'Einklappen',
      'workspace.expand': 'Ausklappen',
      'workspace.tasks': '{n} Aufgaben',
      'workspace.archived': 'Archiviert',
      'workspace.menu': 'Arbeitsbereich-Aktionen',
      'workspace.rename': 'Umbenennen',
      'workspace.delete': 'Löschen',
      'workspace.archive': 'Arbeitsbereich archivieren',
      'workspace.restore': 'Arbeitsbereich wiederherstellen',
      'workspace.sync': 'Remote synchronisieren',
      'workspace.vscode': 'In VS Code öffnen',
      'workspace.newTask': 'Neue Aufgabe',
      'workspace.calendar': 'Im Kalender anzeigen',
      'workspace.missing': 'Verzeichnis fehlt',
      'workspace.repoPending': 'Git wird initialisiert',
      'workspace.repoError': 'Git-Fehler',
      'workspace.repoOk': 'Git bereit',
      'task.untitled': 'Unbenannte Aufgabe',
      'task.open': 'Chat öffnen',
      'task.vscode': 'VS Code',
      'task.branch': 'Branch',
      'task.branchPlaceholder': 'Branch eingeben oder auswählen',
      'task.branchApply': 'Anwenden',
      'task.prepare': 'Wird vorbereitet',
      'task.prepareFailed': 'Vorbereitung fehlgeschlagen',
      'task.prepareCancelled': 'Abgebrochen',
      'task.prepareRetry': 'Vorbereitung wiederholen',
      'toast.prepareRetryStarted': 'Vorbereitung neu gestartet',
      'toast.prepareRetryFailed': 'Vorbereitung erneut fehlgeschlagen: {message}',
      'gitmap.background.prepare': 'Aufgaben-Vorbereitung',
      'gitmap.background.retry': 'Wiederholen',
      'config.prepareGate': 'Vor dem ersten Zug die Worktree-Vorbereitung abwarten',
      'task.menu': 'Aufgaben-Aktionen',
      'task.created': 'Erstellt {time}',
      'task.archived': 'Archiviert',
      'task.statusRunning': 'Läuft',
      'task.statusDone': 'Abgeschlossen, nicht angesehen',
      'task.statusPending': 'Erfordert Aufmerksamkeit',
      'task.sessionMissing': 'Sitzungsdatensatz nicht verfügbar',
      'modal.cancel': 'Abbrechen',
      'modal.confirm': 'Bestätigen',
      'modal.close': 'Schließen',
      'modal.renameWorkspace': 'Arbeitsbereich umbenennen',
      'modal.workspaceName': 'Name des Arbeitsbereichs',
      'modal.deleteWorkspace': 'Arbeitsbereich löschen',
      'modal.deleteDesc': 'Hiermit wird „{name}“ aus der Arbeitsbereichsliste entfernt. Der Ordner und die Sitzungsprotokolle bleiben erhalten; die Sitzungen erscheinen unter „Nicht gruppiert“.',
      'modal.archiveWorkspace': 'Arbeitsbereich archivieren',
      'modal.archiveDesc': 'Hiermit werden alle Aufgaben in „{name}“ archiviert und laufende Arbeiten beendet.',
      'modal.restoreWorkspace': 'Arbeitsbereich wiederherstellen',
      'modal.restoreDesc': 'Hiermit werden alle Aufgaben in „{name}“ wiederhergestellt und die Archivierungszeit gelöscht.',
      'modal.vscodeMissing': 'VS Code zuerst installieren',
      'modal.vscodeMissingDesc': 'Es wurde kein funktionierender VS Code-Starter gefunden. Installieren Sie Visual Studio Code; unter macOS führen Sie „Shell Command: Install ‘code’ command in PATH“ in der Befehlspalette aus oder installieren Sie VS Code in den Ordner „Programme“.',
      'modal.vscodeDownload': 'VS Code herunterladen',
      'toast.renamed': 'Arbeitsbereich umbenannt',
      'toast.deleted': 'Arbeitsbereich gelöscht',
      'toast.archived': 'Arbeitsbereich archiviert',
      'toast.archiveFailed': 'Archiviert, aber {n} Aufgaben sind fehlgeschlagen',
      'toast.restored': 'Arbeitsbereich wiederhergestellt',
      'toast.restoreFailed': 'Wiederhergestellt, aber {n} Aufgaben sind fehlgeschlagen',
      'toast.taskArchived': 'Aufgabe archiviert',
      'toast.taskRestored': 'Aufgabe wiederhergestellt',
      'toast.synced': '{n} Branches synchronisiert',
      'toast.syncFailed': 'Synchronisierung fehlgeschlagen: {message}',
      'toast.branchUpdated': 'Branch aktualisiert',
      'toast.branchFailed': 'Branch-Aktualisierung fehlgeschlagen: {message}',
      'toast.added': 'Arbeitsbereich hinzugefügt',
      'toast.addFailed': 'Arbeitsbereich konnte nicht hinzugefügt werden: {message}',
      'toast.vscodeOpened': 'In VS Code geöffnet',
      'toast.vscodeFailed': 'VS Code fehlgeschlagen: {message}',
      'toast.refreshed': 'Aktualisiert',
      'task.delete': 'Aufgabe löschen',
      'modal.deleteTask': 'Aufgabe löschen',
      'modal.deleteTaskDesc': 'Hiermit werden Sitzung, Branch und Worktree von „{name}“ gelöscht. Dies kann nicht rückgängig gemacht werden.',
      'modal.deleteTaskSession': 'Sitzung: {id}',
      'modal.deleteTaskBranch': 'Branch: {branch}',
      'modal.deleteTaskWorktree': 'Worktree: {path}',
      'modal.deleteTaskUnmerged': 'Dieser Branch enthält {n} Commit(s), die nicht in {branch} zusammengeführt wurden.',
      'modal.deleteTaskDirty': 'Der Worktree enthält nicht committete Änderungen.',
      'modal.deleteTaskShared': 'Der Branch wird von einer anderen Aufgabe gemeinsam genutzt und bleibt erhalten.',
      'modal.deleteTaskDefault': 'Dies ist der Standard-Branch und er bleibt erhalten.',
      'modal.deleteTaskForce': 'Erzwungenes Löschen: nicht committete Änderungen verwerfen und nicht zusammengeführte Commits löschen.',
      'modal.deleteTaskBlocked': 'Löschen nicht möglich: {message}',
      'modal.deleteTaskLoading': 'Wird geprüft…',
      'modal.deleteTaskConfirm': 'Aufgabe löschen',
      'modal.deleteTaskNoInfo': 'Die Löschvorschau konnte nicht geladen werden.',
      'modal.deleteTaskSessionUnsupported': 'Dieses Backend kann keine Sitzungsdateien löschen; die Aufgabe wird aus der Liste ausgeblendet.',
      'toast.taskDeleted': 'Aufgabe gelöscht',
      'toast.taskDeleteFailed': 'Löschen der Aufgabe fehlgeschlagen: {message}',
      'toast.taskDeletePartial': 'Aufgabe gelöscht; einige Aufräumarbeiten werden im Hintergrund erneut versucht: {message}',
      'toast.remoteCleanupPending': 'Bereinigung des Remote-Branch ausstehend',
      'toast.sessionDeletePending': 'Bereinigung der Sitzungsdatei ausstehend',
      'browser.cleanupArchived': 'Archivierte Aufgaben bereinigen',
      'modal.cleanupArchived': 'Archivierte Aufgaben bereinigen',
      'modal.cleanupArchivedDesc': 'Hiermit werden {n} archivierte Aufgabe(n) in „{name}“ samt Sitzungen, Branches und Worktrees gelöscht.',
      'modal.cleanupArchivedSummary': 'Insgesamt {total}, {deletable} löschbar, {blocked} blockiert.',
      'modal.cleanupArchivedBlocked': 'Blockiert',
      'modal.cleanupArchivedForce': 'Erzwungene Bereinigung: nicht committete Änderungen verwerfen und nicht zusammengeführte Branches löschen.',
      'modal.cleanupArchivedConfirm': 'Bereinigung starten',
      'toast.cleanupDone': '{n} Aufgabe(n) bereinigt',
      'toast.cleanupPartial': 'Bereinigung abgeschlossen; {n} Aufgabe(n) fehlgeschlagen',
      'modal.deleteCloudWorkspace': 'Cloud-Arbeitsbereich löschen',
      'modal.deleteCloudWorkspaceDesc': 'Dies ist ein Cloud-Arbeitsbereich. Wählen Sie einen Löschweg; das Cloud-Repository bleibt erhalten.',
      'modal.deleteCloudWorkspaceRevert': 'In normalen Arbeitsbereich umwandeln und löschen',
      'modal.deleteCloudWorkspaceRevertDesc': 'Beendet die Kalenderverfolgung und entfernt Cloud-Markierung und Origin; lokales Repository, Aufgaben und Branches bleiben erhalten; das Cloud-Repository bleibt erhalten.',
      'modal.deleteCloudWorkspaceCleanup': 'Alle Aufgaben archivieren und löschen, dann löschen',
      'modal.deleteCloudWorkspaceCleanupDesc': 'Archiviert alle Aufgaben, löscht Sitzungen, Branches und Worktrees und löscht dann den Arbeitsbereich; das Cloud-Repository bleibt erhalten.',
      'modal.deleteCloudWorkspaceCleanupForce': 'Dies verwirft nicht committete Änderungen zwangsweise und löscht nicht zusammengeführte Branches.',
      'modal.deleteCloudWorkspaceRepoRetained': 'Das Cloud-Repository bleibt erhalten und kann aus der GIT-Karte wiederhergestellt werden.',
      'modal.deleteCloudWorkspaceTasks': 'Aufgaben: {n}',
      'toast.workspaceDeleted': 'Arbeitsbereich gelöscht',
      'toast.workspaceDeleteFailed': 'Löschen des Arbeitsbereichs fehlgeschlagen: {message}',
      'calendar.drawer.deleteTask': 'Aufgabe löschen',
      'gitmap.summary.pendingCleanup': 'Ausstehende Bereinigung {n}',
      'toast.syncStarted': 'Synchronisierung im Hintergrund gestartet',
      'toast.syncAlreadyRunning': 'Für diesen Arbeitsbereich läuft bereits eine Synchronisierungsaufgabe',
      'toast.backgroundCancelled': 'Hintergrundaufgabe gestoppt',
      'toast.backgroundCancelFailed': 'Stoppen der Hintergrundaufgabe fehlgeschlagen: {message}',
      'calendar.drawer.syncing': 'Synchronisierung läuft…',
      'calendar.drawer.syncProgress': '{done}/{total} Branches gepusht',
      'gitmap.background.title': 'Hintergrundaufgaben',
      'gitmap.background.empty': 'Keine Hintergrundaufgaben',
      'gitmap.background.sync': 'Mit Remote synchronisieren',
      'gitmap.background.remoteCleanup': 'Remote-Branch bereinigen',
      'gitmap.background.sessionCleanup': 'Sitzungsdatei bereinigen',
      'gitmap.background.queued': 'In Warteschlange',
      'gitmap.background.running': 'Läuft',
      'gitmap.background.done': 'Fertig',
      'gitmap.background.failed': 'Fehlgeschlagen',
      'gitmap.background.cancelled': 'Abgebrochen',
      'gitmap.background.cancel': 'Stoppen',
      'gitmap.background.progress': '{done}/{total}',
      'gitmap.background.nextRetry': 'Nächster Versuch: {time}',
      'gitmap.background.branch': 'Branch: {branch}',
      'gitmap.background.session': 'Sitzung: {id}',
      'calendar.title': 'Arbeitsbereich-Kalender',
      'calendar.subtitle': 'Durchsuchen Sie Arbeitsbereiche nach Erstellungs- und Archivierungszeit; klicken Sie auf einen Arbeitsbereich, um seine Aufgaben zu sehen.',
      'calendar.prev': 'Vorheriger Monat',
      'calendar.next': 'Nächster Monat',
      'calendar.today': 'Heute',
      'calendar.refresh': 'Aktualisieren',
      'calendar.legend.created': 'Erstellt',
      'calendar.legend.archived': 'Archiviert',
      'calendar.legend.default': 'Balken für nicht archivierte Arbeitsbereiche nutzen die Standardlaufzeit',
      'calendar.legend.unarchived': 'Nicht archiviert',
      'calendar.legend.managed': 'Nur Cloud-Arbeitsbereiche',
      'calendar.filter.label': 'Filter',
      'calendar.filter.unarchived': 'Nicht archiviert',
      'calendar.filter.archived': 'Archiviert',
      'calendar.filter.all': 'Alle',
      'calendar.createdDaysAgo': 'Erstellt vor {n} Tagen',
      'calendar.githubConfigured': 'GitHub: konfiguriert',
      'calendar.githubTokenMissing': 'GitHub: Token fehlt',
      'config.title': 'Konfiguration des Cloud-Arbeitsbereichs',
      'config.loading': 'Konfiguration wird geladen…',
      'config.error': 'Konfigurationsfehler',
      'config.save': 'Speichern',
      'config.saving': 'Wird gespeichert…',
      'config.saved': 'Gespeichert',
      'config.workRoot': 'Arbeitsverzeichnis',
      'config.workRootPlaceholder': 'Leer lassen für das Standardverzeichnis',
      'config.proxy': 'Git-Proxy',
      'config.proxyPlaceholder': 'z. B. http://127.0.0.1:7897; leer bedeutet direkter Zugriff',
      'config.githubOwner': 'GitHub-Konto oder -Organisation',
      'config.githubOwnerPlaceholder': 'Leer verwendet den Token-Inhaber',
      'config.githubToken': 'GitHub-Token',
      'config.githubTokenPlaceholder': 'Leer greift auf GITHUB_TOKEN / GH_TOKEN zurück',
      'config.githubPrivate': 'Neue Repositories sind privat',
      'config.defaultArchiveDays': 'Standard-Archivierungstage',
      'config.autoPush': 'Nach Archivierung pushen',
      'config.vscodeCommand': 'VS Code-Befehl',
      'config.defaultRoot': 'Standardverzeichnis',
      'config.days': 'Tage',
      'config.tokenSet': 'Gespeichert (leer lassen, um beizubehalten)',
      'config.clearToken': 'Gespeicherten Token löschen',
      'config.export': 'Konfiguration exportieren',
      'config.import': 'Konfiguration importieren',
      'config.exportFailed': 'Export fehlgeschlagen',
      'config.importFailed': 'Import fehlgeschlagen',
      'toast.exported': 'Konfiguration exportiert',
      'toast.imported': 'Konfiguration importiert',
      'calendar.loading': 'Kalender wird geladen…',
      'calendar.error': 'Kalender konnte nicht geladen werden: {message}',
      'calendar.retry': 'Erneut versuchen',
      'calendar.noWorkspaces': 'Keine Arbeitsbereiche in diesem Monat',
      'calendar.outside': '{n} Arbeitsbereiche liegen außerhalb dieses Monats',
      'calendar.drawer.title': 'Arbeitsbereich-Details',
      'calendar.drawer.close': 'Schließen',
      'calendar.drawer.path': 'Pfad',
      'calendar.drawer.repo': 'Remote-Repository',
      'calendar.drawer.status': 'Status',
      'calendar.drawer.created': 'Erstellt',
      'calendar.drawer.archived': 'Archiviert',
      'calendar.drawer.defaultEnd': 'Standardende',
      'calendar.drawer.tasks': 'Aufgaben',
      'calendar.drawer.noTasks': 'Noch keine Aufgaben',
      'calendar.drawer.openVscode': 'In VS Code öffnen',
      'calendar.drawer.newTask': 'Neue Aufgabe',
      'calendar.drawer.archiveTask': 'Aufgabe archivieren',
      'calendar.drawer.restoreTask': 'Aufgabe wiederherstellen',
      'calendar.drawer.archive': 'Arbeitsbereich archivieren',
      'calendar.drawer.restore': 'Arbeitsbereich wiederherstellen',
      'calendar.drawer.sync': 'Synchronisieren',
      'calendar.drawer.branch': 'Branch',
      'calendar.drawer.openChat': 'Chat öffnen',
      'calendar.drawer.vscode': 'VS Code',
      'calendar.drawer.createdAt': 'Erstellt {time}',
      'calendar.drawer.archivedAt': 'Archiviert {time}',
      'calendar.drawer.pathMissing': 'Verzeichnis fehlt auf diesem Rechner',
      'calendar.drawer.repoNone': 'Kein Remote konfiguriert',
      'calendar.drawer.repoOk': 'Verbunden',
      'calendar.drawer.repoError': 'Fehler: {message}',
      'calendar.drawer.repoPending': 'Wird initialisiert',
      'calendar.drawer.repoMissing': 'Verzeichnis fehlt',
      'calendar.drawer.archivedBadge': 'Archiviert',
      'calendar.weekday.sun': 'So',
      'calendar.weekday.mon': 'Mo',
      'calendar.weekday.tue': 'Di',
      'calendar.weekday.wed': 'Mi',
      'calendar.weekday.thu': 'Do',
      'calendar.weekday.fri': 'Fr',
      'calendar.weekday.sat': 'Sa',
      'common.loading': 'Wird geladen…',
      'common.error': 'Fehler',
      'common.close': 'Schließen',
      'common.cancel': 'Abbrechen',
      'common.save': 'Speichern',
      'common.apply': 'Anwenden',
      'common.delete': 'Löschen',
      'common.confirm': 'Bestätigen',
      'common.none': 'Keine',
      'common.unknown': 'Unbekannt',
      'common.refresh': 'Aktualisieren',
      'panel.gitmap': 'GIT-Karte',
      'browser.gitmap': 'GIT-Karte',
      'browser.rail.gitmap': 'GIT-Karte öffnen',
      'browser.managed': 'Cloud-Arbeitsbereich',
      'browser.regular': 'Normaler Arbeitsbereich',
      'browser.unmanagedHint': 'Cloud deaktiviert',
      'browser.promote': 'In Cloud-Arbeitsbereich umwandeln',
      'browser.demote': 'In normalen Arbeitsbereich zurückwandeln',
      'browser.linkRepo': 'Cloud-Repository verknüpfen',
      'browser.addNormal': 'Normalen Arbeitsbereich hinzufügen',
      'browser.addCloud': 'Cloud-Arbeitsbereich hinzufügen',
      'modal.promoteWorkspace': 'In Cloud-Arbeitsbereich umwandeln',
      'modal.promoteDesc': 'Hiermit wird „{name}“ in einen Cloud-Arbeitsbereich umgewandelt: Git-Automatisierung, generierte AGENTS.md und Cloud-Markierung sowie ein erstelltes oder verknüpftes Cloud-Repository.',
      'modal.promoteCreate': 'Neues Cloud-Repository erstellen',
      'modal.promoteLocal': 'Nur lokales Git',
      'modal.promoteAdopt': 'Vorhandenes Remote verwenden',
      'modal.promoteNoToken': 'Es ist kein GitHub-Token konfiguriert. Es wird nur lokales Git aktiviert; fügen Sie später einen Token in der Plugin-Konfiguration hinzu.',
      'modal.demoteWorkspace': 'In normalen Arbeitsbereich zurückwandeln',
      'modal.demoteDesc': 'Hiermit wird die Cloud-Funktion von „{name}“ deaktiviert und die Kalenderverfolgung beendet. Von diesem Plugin erstellte GitHub-Repositories werden gelöscht; das lokale Git-Repository bleibt erhalten.',
      'modal.linkRepo': 'Cloud-Repository verknüpfen',
      'modal.linkRepoDesc': 'Wählen Sie ein vorhandenes Cloud-Repository, um „{name}“ aus dessen Verlauf fortzusetzen.',
      'modal.linkRepoNone': 'Keine Cloud-Repositories verfügbar',
      'modal.linkRepoManual': 'Oder Repository-URL eingeben',
      'modal.linkRepoWarn': 'Wenn das lokale Verzeichnis nicht leer ist, kann das Auschecken des Repository-Verlaufs Dateien mit gleichem Namen überschreiben.',
      'modal.linkRepoBusy': 'Wird verknüpft…',
      'modal.linkRepoConfirm': 'Verknüpfen',
      'flow.title': 'Arbeitsbereich hinzufügen',
      'flow.subtitle': 'Wählen Sie den Arbeitsbereichstyp. Normale Arbeitsbereiche werden vom Plugin nicht verändert.',
      'flow.normal': 'Normaler Arbeitsbereich',
      'flow.normalDesc': 'Nur das Verzeichnis registrieren: keine Git-Initialisierung, keine AGENTS.md und keine Kalenderverfolgung.',
      'flow.cloud': 'Cloud-Arbeitsbereich',
      'flow.cloudDesc': 'Git initialisieren oder wiederverwenden, ein Cloud-Repository erstellen oder verknüpfen, AGENTS.md und die Cloud-Markierung schreiben und die Kalenderverfolgung aktivieren.',
      'flow.choose': 'Ordner wählen',
      'flow.picking': 'Ordner wird gewählt…',
      'flow.inspectTitle': 'Verzeichnis prüfen',
      'flow.hasGit': 'Ein vorhandenes Git-Repository wurde gefunden',
      'flow.noGit': 'Kein Git-Repository gefunden',
      'flow.remote': 'Remote: {url}',
      'flow.noRemote': 'Kein Remote-Repository konfiguriert',
      'flow.empty': 'Verzeichnis ist leer',
      'flow.nonEmpty': 'Verzeichnis ist nicht leer',
      'flow.linkTitle': 'Vorhandenes Repository verknüpfen?',
      'flow.linkDesc': 'Dieses Verzeichnis hat noch kein Git-Repository. Setzen Sie aus einem vorhandenen Cloud-Repository fort oder erstellen Sie ein neues.',
      'flow.createNew': 'Neues Cloud-Repository erstellen',
      'flow.localOnly': 'Nur lokales Git',
      'flow.useExisting': 'Vorhandenes Remote verwenden',
      'flow.adoptLocal': 'Lokales Git ohne Remote beibehalten',
      'flow.manual': 'Repository-URL eingeben',
      'flow.repoSearch': 'Repositories suchen',
      'flow.reposLoading': 'Cloud-Repositories werden geladen…',
      'flow.reposEmpty': 'Keine Cloud-Repositories gefunden',
      'flow.reposError': 'Repository konnte nicht geladen werden: {message}',
      'flow.back': 'Zurück',
      'flow.next': 'Weiter',
      'flow.confirm': 'Starten',
      'flow.preparing': 'Wird vorbereitet…',
      'flow.creating': 'Arbeitsbereich wird erstellt…',
      'flow.cancel': 'Abbrechen',
      'toast.promoted': 'In einen Cloud-Arbeitsbereich umgewandelt',
      'toast.promoteFailed': 'Umwandlung fehlgeschlagen: {message}',
      'toast.demoted': 'In einen normalen Arbeitsbereich zurückgewandelt',
      'toast.demoteFailed': 'Rückwandlung fehlgeschlagen: {message}',
      'toast.repoDeleted': 'Cloud-Repository gelöscht',
      'toast.repoDeleteFailed': 'Löschen des Cloud-Repositorys fehlgeschlagen: {message}',
      'toast.linked': 'Cloud-Repository verknüpft',
      'toast.linkFailed': 'Verknüpfung fehlgeschlagen: {message}',
      'toast.gitmapRefreshed': 'GIT-Karte aktualisiert',
      'gitmap.title': 'GIT-Karte',
      'gitmap.subtitle': 'Prüfen Sie den Status zwischen Arbeitsbereichen und Cloud-Repositories; suchen Sie vorhandene Repositories, um sie als Arbeitsbereiche zu verknüpfen oder wiederherzustellen.',
      'gitmap.refresh': 'Aktualisieren',
      'gitmap.loading': 'GIT-Karte wird geladen…',
      'gitmap.loadingHint': 'Status von Arbeitsbereichen und Cloud-Repositories wird gelesen, bitte warten…',
      'gitmap.error': 'GIT-Karte konnte nicht geladen werden: {message}',
      'gitmap.retry': 'Erneut versuchen',
      'gitmap.summary.github': 'GitHub-Cloud',
      'gitmap.summary.gitlab': 'GitLab-Cloud',
      'gitmap.summary.other': 'Andere Cloud',
      'gitmap.summary.local': 'Nur lokales Git',
      'gitmap.summary.none': 'Nicht mit Cloud synchronisiert',
      'gitmap.summary.pluginRepos': 'Vom Plugin erstellte Repos',
      'gitmap.summary.orphanRepos': 'Wiederherstellbare Repos',
      'gitmap.tab.workspaces': 'Arbeitsbereiche',
      'gitmap.noWorkspaces': 'Keine Arbeitsbereiche entsprechen dem Filter',
      'gitmap.tab.repos': 'GitHub-Repositories',
      'gitmap.filter.all': 'Alle',
      'gitmap.filter.github': 'GitHub',
      'gitmap.filter.gitlab': 'GitLab',
      'gitmap.filter.local': 'Lokales Git',
      'gitmap.filter.none': 'Nicht synchronisiert',
      'gitmap.filter.managed': 'Cloud-Arbeitsbereich',
      'gitmap.filter.label': 'Arbeitsbereiche filtern',
      'gitmap.workspace.managed': 'Cloud-Arbeitsbereich',
      'gitmap.workspace.regular': 'Normaler Arbeitsbereich',
      'gitmap.workspace.github': 'GitHub-Cloud',
      'gitmap.workspace.gitlab': 'GitLab-Cloud',
      'gitmap.workspace.other': 'Andere Cloud',
      'gitmap.workspace.local': 'Nur lokales Git',
      'gitmap.workspace.none': 'Nicht mit Cloud synchronisiert',
      'gitmap.workspace.missing': 'Verzeichnis fehlt',
      'gitmap.workspace.tasks': '{n} Aufgaben',
      'gitmap.workspace.menu': 'Arbeitsbereich-Aktionen',
      'gitmap.workspace.promote': 'Zu Cloud machen',
      'gitmap.workspace.promoteTip': 'Zu Cloud machen: Git initialisieren, die Cloud-Markierung schreiben und bei Bedarf ein Cloud-Repository erstellen oder verknüpfen.',
      'gitmap.workspace.promoting': 'Wird umgewandelt…',
      'gitmap.workspace.demote': 'Zurückwandeln',
      'gitmap.workspace.demoting': 'Wird zurückgewandelt…',
      'gitmap.workspace.sync': 'Synchronisieren',
      'gitmap.workspace.syncing': 'Synchronisierung läuft…',
      'gitmap.workspace.openRepo': 'Repo öffnen',
      'gitmap.workspace.link': 'Repo verknüpfen',
      'gitmap.workspace.linking': 'Wird verknüpft…',
      'gitmap.workspace.recover': 'Wiederherstellen',
      'gitmap.repo.plugin': 'Vom Plugin erstellt',
      'gitmap.repo.pluginTip': 'Vom Plugin erstelltes Repository: ein Cloud-Repository, das von diesem Plugin erstellt wurde und dessen Cloud-Markierung trägt.',
      'gitmap.repo.adopted': 'Vom Plugin übernommen',
      'gitmap.repo.private': 'Privat',
      'gitmap.repo.linked': 'Verknüpft: {name}',
      'gitmap.repo.orphan': 'Nicht verknüpft',
      'gitmap.repo.orphanTip': 'Nicht verknüpftes Repository: Derzeit verweist kein lokaler Arbeitsbereich auf dieses Cloud-Repository; verknüpfen Sie es mit einem vorhandenen Arbeitsbereich oder stellen Sie es als neuen Arbeitsbereich wieder her.',
      'gitmap.repo.previous': 'Vorheriger Arbeitsbereich: {name}',
      'gitmap.repo.open': 'Öffnen',
      'gitmap.repo.menu': 'Repository-Aktionen',
      'gitmap.repo.filterOrphan': 'Filter: wiederherstellbare Repositories',
      'gitmap.repo.filterClear': 'Filter löschen',
      'gitmap.repo.link': 'Als Arbeitsbereich verknüpfen',
      'gitmap.repo.linkTip': 'Als Arbeitsbereich verknüpfen: Dieses Repository einem vorhandenen Arbeitsbereichsverzeichnis zuordnen, ohne einen neuen Arbeitsbereich zu erstellen.',
      'gitmap.repo.recover': 'Als Arbeitsbereich wiederherstellen',
      'gitmap.repo.recoverTip': 'Als Arbeitsbereich wiederherstellen: Aus diesem Repository einen neuen Cloud-Arbeitsbereich erstellen und dessen Inhalte abrufen.',
      'gitmap.repo.updated': 'Aktualisiert {time}',
      'gitmap.repo.noRepos': 'Keine GitHub-Repositories',
      'gitmap.repo.noToken': 'Kein GitHub-Token konfiguriert; Repository-Suche nicht verfügbar',
      'gitmap.repo.error': 'Repository-Suche fehlgeschlagen: {message}',
      'gitmap.repo.catalogError': 'Repository-Anzahl konnte nicht geladen werden: {message}',
      'gitmap.repo.searchPlaceholder': 'GitHub-Repositories suchen (Name oder owner/name)',
      'gitmap.repo.searchHint': 'Geben Sie ein Stichwort ein, um vorhandene GitHub-Repositories zu suchen; verknüpfen Sie einen Treffer als Arbeitsbereich oder stellen Sie ihn als neuen Arbeitsbereich wieder her.',
      'gitmap.repo.searchEmpty': 'Keine passenden Repositories.',
      'gitmap.repo.searchError': 'Repository-Suche fehlgeschlagen: {message}',
      'gitmap.repo.searchLoading': 'Suche läuft…',
      'gitmap.tab.search': 'Cloud-Repositories finden',
      'gitmap.summary.pluginReposTip': 'Vom Plugin erstellte Repositories: Cloud-Repositories, die von diesem Plugin erstellt wurden.',
      'gitmap.summary.orphanReposTip': 'Wiederherstellbare Repositories: Cloud-Repositories, deren Arbeitsbereich gelöscht wurde und die noch wiederhergestellt werden können.',
      'gitmap.link.title': 'Als Arbeitsbereich verknüpfen',
      'gitmap.link.desc': 'Wählen Sie einen Arbeitsbereich, um „{repo}“ zu verknüpfen. Leere Arbeitsbereiche oder Arbeitsbereiche ohne Remote eignen sich am besten.',
      'gitmap.link.empty': 'Kein Arbeitsbereich verfügbar',
      'gitmap.link.confirm': 'Verknüpfen',
      'gitmap.link.newCloud': 'Neuer Cloud-Arbeitsbereich',
      'gitmap.addCloud': 'Cloud-Arbeitsbereich hinzufügen',
      'gitmap.openVscode': 'VS Code',
      'modal.promoting': 'Wird umgewandelt…',
    }

    const ru = {
      'panel.title': 'Календарь',
      'panel.description': 'Просмотр рабочих пространств по времени создания и архивации',
      'browser.title': 'Рабочие пространства',
      'browser.search': 'Поиск рабочих пространств или задач',
      'browser.add': 'Добавить рабочее пространство',
      'browser.calendar': 'Календарь',
      'browser.empty': 'Рабочих пространств пока нет',
      'browser.emptyHint': 'Добавьте каталог как рабочее пространство; плагин инициализирует его как репозиторий Git.',
      'browser.unarchived': 'Неархивированные рабочие пространства',
      'browser.archived': 'Архивированные рабочие пространства',
      'browser.noUnarchived': 'Нет неархивированных рабочих пространств',
      'browser.noArchived': 'Нет архивированных элементов',
      'browser.rail.expand': 'Развернуть боковую панель',
      'browser.rail.add': 'Добавить рабочее пространство',
      'browser.rail.calendar': 'Открыть календарь',
      'browser.noPicker': 'Выбор каталога недоступен',
      'workspace.created': 'Создано {time}',
      'workspace.collapse': 'Свернуть',
      'workspace.expand': 'Развернуть',
      'workspace.tasks': '{n} задач',
      'workspace.archived': 'Архивировано',
      'workspace.menu': 'Действия с рабочим пространством',
      'workspace.rename': 'Переименовать',
      'workspace.delete': 'Удалить',
      'workspace.archive': 'Архивировать рабочее пространство',
      'workspace.restore': 'Восстановить рабочее пространство',
      'workspace.sync': 'Синхронизировать с удалённым',
      'workspace.vscode': 'Открыть в VS Code',
      'workspace.newTask': 'Новая задача',
      'workspace.calendar': 'Показать в календаре',
      'workspace.missing': 'Каталог отсутствует',
      'workspace.repoPending': 'Инициализация Git',
      'workspace.repoError': 'Ошибка Git',
      'workspace.repoOk': 'Git готов',
      'task.untitled': 'Задача без названия',
      'task.open': 'Открыть чат',
      'task.vscode': 'VS Code',
      'task.branch': 'Ветка',
      'task.branchPlaceholder': 'Введите или выберите ветку',
      'task.branchApply': 'Применить',
      'task.prepare': 'Подготовка…',
      'task.prepareFailed': 'Ошибка подготовки',
      'task.prepareCancelled': 'Отменено',
      'task.prepareRetry': 'Повторить подготовку',
      'toast.prepareRetryStarted': 'Подготовка перезапущена',
      'toast.prepareRetryFailed': 'Не удалось повторить подготовку: {message}',
      'gitmap.background.prepare': 'Подготовка задачи',
      'gitmap.background.retry': 'Повторить',
      'config.prepareGate': 'Дождаться подготовки рабочего дерева перед первым ходом',
      'task.menu': 'Действия с задачей',
      'task.created': 'Создано {time}',
      'task.archived': 'Архивировано',
      'task.statusRunning': 'Выполняется',
      'task.statusDone': 'Завершено, не просмотрено',
      'task.statusPending': 'Ожидает внимания',
      'task.sessionMissing': 'Запись сессии недоступна',
      'modal.cancel': 'Отмена',
      'modal.confirm': 'Подтвердить',
      'modal.close': 'Закрыть',
      'modal.renameWorkspace': 'Переименовать рабочее пространство',
      'modal.workspaceName': 'Название рабочего пространства',
      'modal.deleteWorkspace': 'Удалить рабочее пространство',
      'modal.deleteDesc': '«{name}» будет удалено из списка рабочих пространств. Папка и журналы сессий сохраняются; его сессии появятся в разделе «Без группы».',
      'modal.archiveWorkspace': 'Архивировать рабочее пространство',
      'modal.archiveDesc': 'Будут архивированы все задачи в «{name}», а выполняющаяся работа остановлена.',
      'modal.restoreWorkspace': 'Восстановить рабочее пространство',
      'modal.restoreDesc': 'Будут восстановлены все задачи в «{name}», а время архивации сброшено.',
      'modal.vscodeMissing': 'Сначала установите VS Code',
      'modal.vscodeMissingDesc': 'Не найден рабочий способ запуска VS Code. Установите Visual Studio Code; в macOS выполните «Shell Command: Install ‘code’ command in PATH» в палитре команд или установите VS Code в папку «Программы».',
      'modal.vscodeDownload': 'Скачать VS Code',
      'toast.renamed': 'Рабочее пространство переименовано',
      'toast.deleted': 'Рабочее пространство удалено',
      'toast.archived': 'Рабочее пространство архивировано',
      'toast.archiveFailed': 'Архивировано, но {n} задач не удалось',
      'toast.restored': 'Рабочее пространство восстановлено',
      'toast.restoreFailed': 'Восстановлено, но {n} задач не удалось',
      'toast.taskArchived': 'Задача архивирована',
      'toast.taskRestored': 'Задача восстановлена',
      'toast.synced': 'Синхронизировано веток: {n}',
      'toast.syncFailed': 'Синхронизация не удалась: {message}',
      'toast.branchUpdated': 'Ветка обновлена',
      'toast.branchFailed': 'Не удалось обновить ветку: {message}',
      'toast.added': 'Рабочее пространство добавлено',
      'toast.addFailed': 'Не удалось добавить рабочее пространство: {message}',
      'toast.vscodeOpened': 'Открыто в VS Code',
      'toast.vscodeFailed': 'Ошибка VS Code: {message}',
      'toast.refreshed': 'Обновлено',
      'task.delete': 'Удалить задачу',
      'modal.deleteTask': 'Удалить задачу',
      'modal.deleteTaskDesc': 'Будут удалены сессия, ветка и рабочее дерево задачи «{name}». Это действие нельзя отменить.',
      'modal.deleteTaskSession': 'Сессия: {id}',
      'modal.deleteTaskBranch': 'Ветка: {branch}',
      'modal.deleteTaskWorktree': 'Рабочее дерево: {path}',
      'modal.deleteTaskUnmerged': 'В этой ветке есть неслитые в {branch} коммиты: {n}.',
      'modal.deleteTaskDirty': 'В рабочем дереве есть незакоммиченные изменения.',
      'modal.deleteTaskShared': 'Ветка используется другой задачей и будет сохранена.',
      'modal.deleteTaskDefault': 'Это ветка по умолчанию, она будет сохранена.',
      'modal.deleteTaskForce': 'Принудительное удаление: отменить незакоммиченные изменения и удалить неслитые коммиты.',
      'modal.deleteTaskBlocked': 'Невозможно удалить: {message}',
      'modal.deleteTaskLoading': 'Проверка…',
      'modal.deleteTaskConfirm': 'Удалить задачу',
      'modal.deleteTaskNoInfo': 'Не удалось загрузить предварительный просмотр удаления.',
      'modal.deleteTaskSessionUnsupported': 'Этот бэкенд не может удалять файлы сессий; задача будет скрыта из списка.',
      'toast.taskDeleted': 'Задача удалена',
      'toast.taskDeleteFailed': 'Не удалось удалить задачу: {message}',
      'toast.taskDeletePartial': 'Задача удалена; часть очистки будет повторена в фоне: {message}',
      'toast.remoteCleanupPending': 'Очистка удалённой ветки ожидается',
      'toast.sessionDeletePending': 'Очистка файла сессии ожидается',
      'browser.cleanupArchived': 'Очистить архивированные задачи',
      'modal.cleanupArchived': 'Очистить архивированные задачи',
      'modal.cleanupArchivedDesc': 'Будут удалены {n} архивированных задач в «{name}» вместе с их сессиями, ветками и рабочими деревьями.',
      'modal.cleanupArchivedSummary': 'Всего {total}, можно удалить {deletable}, заблокировано {blocked}.',
      'modal.cleanupArchivedBlocked': 'Заблокировано',
      'modal.cleanupArchivedForce': 'Принудительная очистка: отменить незакоммиченные изменения и удалить неслитые ветки.',
      'modal.cleanupArchivedConfirm': 'Начать очистку',
      'toast.cleanupDone': 'Очищено задач: {n}',
      'toast.cleanupPartial': 'Очистка завершена; {n} задач не удалось',
      'modal.deleteCloudWorkspace': 'Удалить облачное рабочее пространство',
      'modal.deleteCloudWorkspaceDesc': 'Это облачное рабочее пространство. Выберите способ удаления; облачный репозиторий будет сохранён.',
      'modal.deleteCloudWorkspaceRevert': 'Вернуть в обычное рабочее пространство и удалить',
      'modal.deleteCloudWorkspaceRevertDesc': 'Останавливает отслеживание в календаре и удаляет облачный маркер и origin; локальный репозиторий, задачи и ветки сохраняются; облачный репозиторий сохраняется.',
      'modal.deleteCloudWorkspaceCleanup': 'Архивировать и удалить все задачи, затем удалить',
      'modal.deleteCloudWorkspaceCleanupDesc': 'Архивирует все задачи, удаляет сессии, ветки и рабочие деревья, затем удаляет рабочее пространство; облачный репозиторий сохраняется.',
      'modal.deleteCloudWorkspaceCleanupForce': 'Принудительно отменит незакоммиченные изменения и удалит неслитые ветки.',
      'modal.deleteCloudWorkspaceRepoRetained': 'Облачный репозиторий сохраняется, его можно восстановить из GIT-карты.',
      'modal.deleteCloudWorkspaceTasks': 'Задачи: {n}',
      'toast.workspaceDeleted': 'Рабочее пространство удалено',
      'toast.workspaceDeleteFailed': 'Не удалось удалить рабочее пространство: {message}',
      'calendar.drawer.deleteTask': 'Удалить задачу',
      'gitmap.summary.pendingCleanup': 'Ожидает очистки: {n}',
      'toast.syncStarted': 'Синхронизация запущена в фоне',
      'toast.syncAlreadyRunning': 'Для этого рабочего пространства уже выполняется синхронизация',
      'toast.backgroundCancelled': 'Фоновая задача остановлена',
      'toast.backgroundCancelFailed': 'Не удалось остановить фоновую задачу: {message}',
      'calendar.drawer.syncing': 'Синхронизация…',
      'calendar.drawer.syncProgress': 'Отправлено веток: {done}/{total}',
      'gitmap.background.title': 'Фоновые задачи',
      'gitmap.background.empty': 'Нет фоновых задач',
      'gitmap.background.sync': 'Синхронизировать с удалённым',
      'gitmap.background.remoteCleanup': 'Очистить удалённую ветку',
      'gitmap.background.sessionCleanup': 'Очистить файл сессии',
      'gitmap.background.queued': 'В очереди',
      'gitmap.background.running': 'Выполняется',
      'gitmap.background.done': 'Готово',
      'gitmap.background.failed': 'Ошибка',
      'gitmap.background.cancelled': 'Отменено',
      'gitmap.background.cancel': 'Остановить',
      'gitmap.background.progress': '{done}/{total}',
      'gitmap.background.nextRetry': 'Следующая попытка: {time}',
      'gitmap.background.branch': 'Ветка: {branch}',
      'gitmap.background.session': 'Сессия: {id}',
      'calendar.title': 'Календарь рабочих пространств',
      'calendar.subtitle': 'Просмотр времени жизни рабочих пространств по времени создания и архивации; нажмите на рабочее пространство, чтобы увидеть его задачи.',
      'calendar.prev': 'Предыдущий месяц',
      'calendar.next': 'Следующий месяц',
      'calendar.today': 'Сегодня',
      'calendar.refresh': 'Обновить',
      'calendar.legend.created': 'Создано',
      'calendar.legend.archived': 'Архивировано',
      'calendar.legend.default': 'Для неархивированных используется срок по умолчанию',
      'calendar.legend.unarchived': 'Неархивированные',
      'calendar.legend.managed': 'Только облачные рабочие пространства',
      'calendar.filter.label': 'Фильтр',
      'calendar.filter.unarchived': 'Неархивированные',
      'calendar.filter.archived': 'Архивированные',
      'calendar.filter.all': 'Все',
      'calendar.createdDaysAgo': 'Создано {n} дн. назад',
      'calendar.githubConfigured': 'GitHub: настроен',
      'calendar.githubTokenMissing': 'GitHub: токен отсутствует',
      'config.title': 'Конфигурация облачного рабочего пространства',
      'config.loading': 'Загрузка конфигурации…',
      'config.error': 'Ошибка конфигурации',
      'config.save': 'Сохранить',
      'config.saving': 'Сохранение…',
      'config.saved': 'Сохранено',
      'config.workRoot': 'Рабочий каталог',
      'config.workRootPlaceholder': 'Оставьте пустым для каталога по умолчанию',
      'config.proxy': 'Прокси Git',
      'config.proxyPlaceholder': 'например, http://127.0.0.1:7897; пусто — прямое подключение',
      'config.githubOwner': 'Аккаунт или организация GitHub',
      'config.githubOwnerPlaceholder': 'Пусто — используется владелец токена',
      'config.githubToken': 'Токен GitHub',
      'config.githubTokenPlaceholder': 'Пусто — используются GITHUB_TOKEN / GH_TOKEN',
      'config.githubPrivate': 'Новые репозитории приватные',
      'config.defaultArchiveDays': 'Дни архивации по умолчанию',
      'config.autoPush': 'Отправлять после архивации',
      'config.vscodeCommand': 'Команда VS Code',
      'config.defaultRoot': 'каталог по умолчанию',
      'config.days': 'дней',
      'config.tokenSet': 'Сохранён (оставьте пустым, чтобы сохранить)',
      'config.clearToken': 'Очистить сохранённый токен',
      'config.export': 'Экспорт конфигурации',
      'config.import': 'Импорт конфигурации',
      'config.exportFailed': 'Экспорт не удался',
      'config.importFailed': 'Импорт не удался',
      'toast.exported': 'Конфигурация экспортирована',
      'toast.imported': 'Конфигурация импортирована',
      'calendar.loading': 'Загрузка календаря…',
      'calendar.error': 'Не удалось загрузить календарь: {message}',
      'calendar.retry': 'Повторить',
      'calendar.noWorkspaces': 'В этом месяце нет рабочих пространств',
      'calendar.outside': 'За пределами этого месяца ещё {n} рабочих пространств',
      'calendar.drawer.title': 'Сведения о рабочем пространстве',
      'calendar.drawer.close': 'Закрыть',
      'calendar.drawer.path': 'Путь',
      'calendar.drawer.repo': 'Удалённый репозиторий',
      'calendar.drawer.status': 'Статус',
      'calendar.drawer.created': 'Создано',
      'calendar.drawer.archived': 'Архивировано',
      'calendar.drawer.defaultEnd': 'Окончание по умолчанию',
      'calendar.drawer.tasks': 'Задачи',
      'calendar.drawer.noTasks': 'Задач пока нет',
      'calendar.drawer.openVscode': 'Открыть в VS Code',
      'calendar.drawer.newTask': 'Новая задача',
      'calendar.drawer.archiveTask': 'Архивировать задачу',
      'calendar.drawer.restoreTask': 'Восстановить задачу',
      'calendar.drawer.archive': 'Архивировать рабочее пространство',
      'calendar.drawer.restore': 'Восстановить рабочее пространство',
      'calendar.drawer.sync': 'Синхронизировать',
      'calendar.drawer.branch': 'Ветка',
      'calendar.drawer.openChat': 'Открыть чат',
      'calendar.drawer.vscode': 'VS Code',
      'calendar.drawer.createdAt': 'Создано {time}',
      'calendar.drawer.archivedAt': 'Архивировано {time}',
      'calendar.drawer.pathMissing': 'Каталог отсутствует на этом компьютере',
      'calendar.drawer.repoNone': 'Удалённый репозиторий не настроен',
      'calendar.drawer.repoOk': 'Подключено',
      'calendar.drawer.repoError': 'Ошибка: {message}',
      'calendar.drawer.repoPending': 'Инициализация',
      'calendar.drawer.repoMissing': 'Каталог отсутствует',
      'calendar.drawer.archivedBadge': 'Архивировано',
      'calendar.weekday.sun': 'Вс',
      'calendar.weekday.mon': 'Пн',
      'calendar.weekday.tue': 'Вт',
      'calendar.weekday.wed': 'Ср',
      'calendar.weekday.thu': 'Чт',
      'calendar.weekday.fri': 'Пт',
      'calendar.weekday.sat': 'Сб',
      'common.loading': 'Загрузка…',
      'common.error': 'Ошибка',
      'common.close': 'Закрыть',
      'common.cancel': 'Отмена',
      'common.save': 'Сохранить',
      'common.apply': 'Применить',
      'common.delete': 'Удалить',
      'common.confirm': 'Подтвердить',
      'common.none': 'Нет',
      'common.unknown': 'Неизвестно',
      'common.refresh': 'Обновить',
      'panel.gitmap': 'GIT-карта',
      'browser.gitmap': 'GIT-карта',
      'browser.rail.gitmap': 'Открыть GIT-карту',
      'browser.managed': 'Облачное рабочее пространство',
      'browser.regular': 'Обычное рабочее пространство',
      'browser.unmanagedHint': 'Облачные функции отключены',
      'browser.promote': 'Преобразовать в облачное рабочее пространство',
      'browser.demote': 'Вернуть в обычное рабочее пространство',
      'browser.linkRepo': 'Связать облачный репозиторий',
      'browser.addNormal': 'Добавить обычное рабочее пространство',
      'browser.addCloud': 'Добавить облачное рабочее пространство',
      'modal.promoteWorkspace': 'Преобразовать в облачное рабочее пространство',
      'modal.promoteDesc': '«{name}» станет облачным рабочим пространством: включится автоматизация Git, будут созданы AGENTS.md и облачный маркер, а также создан или связан облачный репозиторий.',
      'modal.promoteCreate': 'Создать новый облачный репозиторий',
      'modal.promoteLocal': 'Только локальный Git',
      'modal.promoteAdopt': 'Использовать существующий удалённый репозиторий',
      'modal.promoteNoToken': 'Токен GitHub не настроен. Будет включён только локальный Git; добавьте токен в конфигурации плагина позже.',
      'modal.demoteWorkspace': 'Вернуть в обычное рабочее пространство',
      'modal.demoteDesc': 'Облачные функции «{name}» будут отключены, отслеживание в календаре остановится. Репозитории GitHub, созданные этим плагином, будут удалены; локальный репозиторий Git сохранится.',
      'modal.linkRepo': 'Связать облачный репозиторий',
      'modal.linkRepoDesc': 'Выберите существующий облачный репозиторий, чтобы продолжить «{name}» с его истории.',
      'modal.linkRepoNone': 'Нет доступных облачных репозиториев',
      'modal.linkRepoManual': 'Или введите URL репозитория',
      'modal.linkRepoWarn': 'Если локальный каталог не пуст, извлечение истории репозитория может перезаписать одноимённые файлы.',
      'modal.linkRepoBusy': 'Связывание…',
      'modal.linkRepoConfirm': 'Связать',
      'flow.title': 'Добавить рабочее пространство',
      'flow.subtitle': 'Выберите тип рабочего пространства. Обычные рабочие пространства плагин не изменяет.',
      'flow.normal': 'Обычное рабочее пространство',
      'flow.normalDesc': 'Только регистрация каталога: без инициализации Git, без AGENTS.md и без отслеживания в календаре.',
      'flow.cloud': 'Облачное рабочее пространство',
      'flow.cloudDesc': 'Инициализировать или использовать Git, создать или связать облачный репозиторий, записать AGENTS.md и облачный маркер и включить отслеживание в календаре.',
      'flow.choose': 'Выбрать папку',
      'flow.picking': 'Выбор папки…',
      'flow.inspectTitle': 'Проверить каталог',
      'flow.hasGit': 'Найден существующий репозиторий Git',
      'flow.noGit': 'Репозиторий Git не найден',
      'flow.remote': 'Удалённый: {url}',
      'flow.noRemote': 'Удалённый репозиторий не настроен',
      'flow.empty': 'Каталог пуст',
      'flow.nonEmpty': 'Каталог не пуст',
      'flow.linkTitle': 'Связать существующий репозиторий?',
      'flow.linkDesc': 'В этом каталоге пока нет репозитория Git. Продолжите с существующего облачного репозитория или создайте новый.',
      'flow.createNew': 'Создать новый облачный репозиторий',
      'flow.localOnly': 'Только локальный Git',
      'flow.useExisting': 'Использовать существующий удалённый репозиторий',
      'flow.adoptLocal': 'Оставить локальный Git без удалённого',
      'flow.manual': 'Введите URL репозитория',
      'flow.repoSearch': 'Поиск репозиториев',
      'flow.reposLoading': 'Загрузка облачных репозиториев…',
      'flow.reposEmpty': 'Облачные репозитории не найдены',
      'flow.reposError': 'Не удалось загрузить репозитории: {message}',
      'flow.back': 'Назад',
      'flow.next': 'Далее',
      'flow.confirm': 'Начать',
      'flow.preparing': 'Подготовка…',
      'flow.creating': 'Создание рабочего пространства…',
      'flow.cancel': 'Отмена',
      'toast.promoted': 'Преобразовано в облачное рабочее пространство',
      'toast.promoteFailed': 'Преобразование не удалось: {message}',
      'toast.demoted': 'Возвращено в обычное рабочее пространство',
      'toast.demoteFailed': 'Не удалось вернуть в обычное рабочее пространство: {message}',
      'toast.repoDeleted': 'Облачный репозиторий удалён',
      'toast.repoDeleteFailed': 'Не удалось удалить облачный репозиторий: {message}',
      'toast.linked': 'Облачный репозиторий связан',
      'toast.linkFailed': 'Связывание не удалось: {message}',
      'toast.gitmapRefreshed': 'GIT-карта обновлена',
      'gitmap.title': 'GIT-карта',
      'gitmap.subtitle': 'Просмотр статуса связи рабочих пространств с облачными репозиториями; ищите существующие репозитории, чтобы связать их или восстановить как рабочие пространства.',
      'gitmap.refresh': 'Обновить',
      'gitmap.loading': 'Загрузка GIT-карты…',
      'gitmap.loadingHint': 'Чтение статуса рабочих пространств и облачных репозиториев, подождите…',
      'gitmap.error': 'Не удалось загрузить GIT-карту: {message}',
      'gitmap.retry': 'Повторить',
      'gitmap.summary.github': 'Облако GitHub',
      'gitmap.summary.gitlab': 'Облако GitLab',
      'gitmap.summary.other': 'Другое облако',
      'gitmap.summary.local': 'Только локальный Git',
      'gitmap.summary.none': 'Без облачной синхронизации',
      'gitmap.summary.pluginRepos': 'Репозитории, созданные плагином',
      'gitmap.summary.orphanRepos': 'Восстанавливаемые репозитории',
      'gitmap.tab.workspaces': 'Рабочие пространства',
      'gitmap.noWorkspaces': 'Нет рабочих пространств, соответствующих фильтру',
      'gitmap.tab.repos': 'Репозитории GitHub',
      'gitmap.filter.all': 'Все',
      'gitmap.filter.github': 'GitHub',
      'gitmap.filter.gitlab': 'GitLab',
      'gitmap.filter.local': 'Локальный Git',
      'gitmap.filter.none': 'Без синхронизации',
      'gitmap.filter.managed': 'Облачное рабочее пространство',
      'gitmap.filter.label': 'Фильтр рабочих пространств',
      'gitmap.workspace.managed': 'Облачное рабочее пространство',
      'gitmap.workspace.regular': 'Обычное рабочее пространство',
      'gitmap.workspace.github': 'Облако GitHub',
      'gitmap.workspace.gitlab': 'Облако GitLab',
      'gitmap.workspace.other': 'Другое облако',
      'gitmap.workspace.local': 'Только локальный Git',
      'gitmap.workspace.none': 'Без облачной синхронизации',
      'gitmap.workspace.missing': 'Каталог отсутствует',
      'gitmap.workspace.tasks': '{n} задач',
      'gitmap.workspace.menu': 'Действия с рабочим пространством',
      'gitmap.workspace.promote': 'Сделать облачным',
      'gitmap.workspace.promoteTip': 'Сделать облачным: инициализировать Git, записать облачный маркер и при необходимости создать или связать облачный репозиторий.',
      'gitmap.workspace.promoting': 'Преобразование…',
      'gitmap.workspace.demote': 'Вернуть',
      'gitmap.workspace.demoting': 'Возврат…',
      'gitmap.workspace.sync': 'Синхронизировать',
      'gitmap.workspace.syncing': 'Синхронизация…',
      'gitmap.workspace.openRepo': 'Открыть репозиторий',
      'gitmap.workspace.link': 'Связать репозиторий',
      'gitmap.workspace.linking': 'Связывание…',
      'gitmap.workspace.recover': 'Восстановить',
      'gitmap.repo.plugin': 'Создан плагином',
      'gitmap.repo.pluginTip': 'Репозиторий, созданный плагином: облачный репозиторий, созданный этим плагином и содержащий его облачный маркер.',
      'gitmap.repo.adopted': 'Принят плагином',
      'gitmap.repo.private': 'Приватный',
      'gitmap.repo.linked': 'Связан: {name}',
      'gitmap.repo.orphan': 'Не связан',
      'gitmap.repo.orphanTip': 'Несвязанный репозиторий: ни одно локальное рабочее пространство сейчас не указывает на этот облачный репозиторий; свяжите его с существующим рабочим пространством или восстановите как новое рабочее пространство.',
      'gitmap.repo.previous': 'Предыдущее рабочее пространство: {name}',
      'gitmap.repo.open': 'Открыть',
      'gitmap.repo.menu': 'Действия с репозиторием',
      'gitmap.repo.filterOrphan': 'Фильтр: восстанавливаемые репозитории',
      'gitmap.repo.filterClear': 'Сбросить фильтр',
      'gitmap.repo.link': 'Связать как рабочее пространство',
      'gitmap.repo.linkTip': 'Связать как рабочее пространство: подключить этот репозиторий к существующему каталогу рабочего пространства без создания нового рабочего пространства.',
      'gitmap.repo.recover': 'Восстановить как рабочее пространство',
      'gitmap.repo.recoverTip': 'Восстановить как рабочее пространство: создать новое облачное рабочее пространство из этого репозитория и загрузить его содержимое.',
      'gitmap.repo.updated': 'Обновлено {time}',
      'gitmap.repo.noRepos': 'Нет репозиториев GitHub',
      'gitmap.repo.noToken': 'Токен GitHub не настроен; поиск репозиториев недоступен',
      'gitmap.repo.error': 'Поиск репозиториев не удался: {message}',
      'gitmap.repo.catalogError': 'Не удалось загрузить статистику репозиториев: {message}',
      'gitmap.repo.searchPlaceholder': 'Поиск репозиториев GitHub (название или owner/name)',
      'gitmap.repo.searchHint': 'Введите ключевое слово для поиска существующих репозиториев GitHub; найденный можно связать как рабочее пространство или восстановить как новое рабочее пространство.',
      'gitmap.repo.searchEmpty': 'Подходящие репозитории не найдены.',
      'gitmap.repo.searchError': 'Поиск репозиториев не удался: {message}',
      'gitmap.repo.searchLoading': 'Поиск…',
      'gitmap.tab.search': 'Найти облачные репозитории',
      'gitmap.summary.pluginReposTip': 'Репозитории, созданные плагином: облачные репозитории, созданные этим плагином.',
      'gitmap.summary.orphanReposTip': 'Восстанавливаемые репозитории: облачные репозитории, чьё рабочее пространство было удалено, но которые всё ещё можно восстановить.',
      'gitmap.link.title': 'Связать как рабочее пространство',
      'gitmap.link.desc': 'Выберите рабочее пространство, чтобы связать «{repo}». Лучше всего подходят пустые рабочие пространства или рабочие пространства без удалённого репозитория.',
      'gitmap.link.empty': 'Нет доступного рабочего пространства',
      'gitmap.link.confirm': 'Связать',
      'gitmap.link.newCloud': 'Новое облачное рабочее пространство',
      'gitmap.addCloud': 'Добавить облачное рабочее пространство',
      'gitmap.openVscode': 'VS Code',
      'modal.promoting': 'Преобразование…',
    }

    const pt = {
      'panel.title': 'Calendário',
      'panel.description': 'Navegue pelos espaços de trabalho por data de criação e de arquivamento',
      'browser.title': 'Espaços de trabalho',
      'browser.search': 'Pesquisar espaços de trabalho ou tarefas',
      'browser.add': 'Adicionar espaço de trabalho',
      'browser.calendar': 'Calendário',
      'browser.empty': 'Ainda não há espaços de trabalho',
      'browser.emptyHint': 'Adicione um diretório como espaço de trabalho; o plugin o inicializa como repositório Git.',
      'browser.unarchived': 'Espaços de trabalho não arquivados',
      'browser.archived': 'Espaços de trabalho arquivados',
      'browser.noUnarchived': 'Nenhum espaço de trabalho não arquivado',
      'browser.noArchived': 'Nenhum conteúdo arquivado',
      'browser.rail.expand': 'Expandir barra lateral',
      'browser.rail.add': 'Adicionar espaço de trabalho',
      'browser.rail.calendar': 'Abrir calendário',
      'browser.noPicker': 'Seletor de diretórios indisponível',
      'workspace.created': 'Criado em {time}',
      'workspace.collapse': 'Recolher',
      'workspace.expand': 'Expandir',
      'workspace.tasks': '{n} tarefas',
      'workspace.archived': 'Arquivado',
      'workspace.menu': 'Ações do espaço de trabalho',
      'workspace.rename': 'Renomear',
      'workspace.delete': 'Excluir',
      'workspace.archive': 'Arquivar espaço de trabalho',
      'workspace.restore': 'Restaurar espaço de trabalho',
      'workspace.sync': 'Sincronizar remoto',
      'workspace.vscode': 'Abrir no VS Code',
      'workspace.newTask': 'Nova tarefa',
      'workspace.calendar': 'Ver no calendário',
      'workspace.missing': 'Diretório ausente',
      'workspace.repoPending': 'Git inicializando',
      'workspace.repoError': 'Erro de Git',
      'workspace.repoOk': 'Git pronto',
      'task.untitled': 'Tarefa sem título',
      'task.open': 'Abrir chat',
      'task.vscode': 'VS Code',
      'task.branch': 'Branch',
      'task.branchPlaceholder': 'Digite ou escolha um branch',
      'task.branchApply': 'Aplicar',
      'task.prepare': 'Preparando',
      'task.prepareFailed': 'Falha na preparação',
      'task.prepareCancelled': 'Cancelado',
      'task.prepareRetry': 'Repetir preparação',
      'toast.prepareRetryStarted': 'Preparação reiniciada',
      'toast.prepareRetryFailed': 'Falha ao repetir a preparação: {message}',
      'gitmap.background.prepare': 'Preparação de tarefa',
      'gitmap.background.retry': 'Repetir',
      'config.prepareGate': 'Aguardar a preparação da árvore de trabalho antes do primeiro turno',
      'task.menu': 'Ações da tarefa',
      'task.created': 'Criada em {time}',
      'task.archived': 'Arquivada',
      'task.statusRunning': 'Em execução',
      'task.statusDone': 'Concluída, não visualizada',
      'task.statusPending': 'Aguardando atenção',
      'task.sessionMissing': 'Registro da sessão indisponível',
      'modal.cancel': 'Cancelar',
      'modal.confirm': 'Confirmar',
      'modal.close': 'Fechar',
      'modal.renameWorkspace': 'Renomear espaço de trabalho',
      'modal.workspaceName': 'Nome do espaço de trabalho',
      'modal.deleteWorkspace': 'Excluir espaço de trabalho',
      'modal.deleteDesc': 'Isso remove “{name}” da lista de espaços de trabalho. A pasta e os registros de sessão são mantidos; as sessões dele aparecem em Não agrupados.',
      'modal.archiveWorkspace': 'Arquivar espaço de trabalho',
      'modal.archiveDesc': 'Isso arquiva todas as tarefas de “{name}” e interrompe qualquer trabalho ainda em execução.',
      'modal.restoreWorkspace': 'Restaurar espaço de trabalho',
      'modal.restoreDesc': 'Isso restaura todas as tarefas de “{name}” e limpa a data de arquivamento.',
      'modal.vscodeMissing': 'Instale o VS Code primeiro',
      'modal.vscodeMissingDesc': 'Nenhum inicializador funcional do VS Code foi encontrado. Instale o Visual Studio Code; no macOS, execute “Shell Command: Install ‘code’ command in PATH” na Paleta de Comandos ou instale o VS Code na pasta Aplicativos.',
      'modal.vscodeDownload': 'Baixar o VS Code',
      'toast.renamed': 'Espaço de trabalho renomeado',
      'toast.deleted': 'Espaço de trabalho excluído',
      'toast.archived': 'Espaço de trabalho arquivado',
      'toast.archiveFailed': 'Arquivado, mas {n} tarefas falharam',
      'toast.restored': 'Espaço de trabalho restaurado',
      'toast.restoreFailed': 'Restaurado, mas {n} tarefas falharam',
      'toast.taskArchived': 'Tarefa arquivada',
      'toast.taskRestored': 'Tarefa restaurada',
      'toast.synced': '{n} branches sincronizados',
      'toast.syncFailed': 'Falha na sincronização: {message}',
      'toast.branchUpdated': 'Branch atualizado',
      'toast.branchFailed': 'Falha ao atualizar o branch: {message}',
      'toast.added': 'Espaço de trabalho adicionado',
      'toast.addFailed': 'Falha ao adicionar espaço de trabalho: {message}',
      'toast.vscodeOpened': 'Aberto no VS Code',
      'toast.vscodeFailed': 'Falha no VS Code: {message}',
      'toast.refreshed': 'Atualizado',
      'task.delete': 'Excluir tarefa',
      'modal.deleteTask': 'Excluir tarefa',
      'modal.deleteTaskDesc': 'Isso exclui a sessão, o branch e a árvore de trabalho de "{name}". Isso não pode ser desfeito.',
      'modal.deleteTaskSession': 'Sessão: {id}',
      'modal.deleteTaskBranch': 'Branch: {branch}',
      'modal.deleteTaskWorktree': 'Árvore de trabalho: {path}',
      'modal.deleteTaskUnmerged': 'Este branch tem {n} commit(s) não mesclados em {branch}.',
      'modal.deleteTaskDirty': 'A árvore de trabalho tem alterações não commitadas.',
      'modal.deleteTaskShared': 'O branch é compartilhado com outra tarefa e será mantido.',
      'modal.deleteTaskDefault': 'Este é o branch padrão e será mantido.',
      'modal.deleteTaskForce': 'Exclusão forçada: descarta alterações não commitadas e exclui commits não mesclados.',
      'modal.deleteTaskBlocked': 'Não é possível excluir: {message}',
      'modal.deleteTaskLoading': 'Verificando…',
      'modal.deleteTaskConfirm': 'Excluir tarefa',
      'modal.deleteTaskNoInfo': 'Não foi possível carregar a prévia da exclusão.',
      'modal.deleteTaskSessionUnsupported': 'Este backend não consegue excluir arquivos de sessão; a tarefa será ocultada da lista.',
      'toast.taskDeleted': 'Tarefa excluída',
      'toast.taskDeleteFailed': 'Falha ao excluir a tarefa: {message}',
      'toast.taskDeletePartial': 'Tarefa excluída; parte da limpeza será tentada novamente em segundo plano: {message}',
      'toast.remoteCleanupPending': 'Limpeza do branch remoto pendente',
      'toast.sessionDeletePending': 'Limpeza do arquivo de sessão pendente',
      'browser.cleanupArchived': 'Limpar tarefas arquivadas',
      'modal.cleanupArchived': 'Limpar tarefas arquivadas',
      'modal.cleanupArchivedDesc': 'Isso exclui {n} tarefa(s) arquivada(s) em "{name}" junto com as sessões, os branches e as árvores de trabalho delas.',
      'modal.cleanupArchivedSummary': 'Total {total}, {deletable} excluíveis, {blocked} bloqueadas.',
      'modal.cleanupArchivedBlocked': 'Bloqueada',
      'modal.cleanupArchivedForce': 'Limpeza forçada: descarta alterações não commitadas e exclui branches não mesclados.',
      'modal.cleanupArchivedConfirm': 'Iniciar limpeza',
      'toast.cleanupDone': '{n} tarefa(s) limpa(s)',
      'toast.cleanupPartial': 'Limpeza concluída; {n} tarefa(s) com falha',
      'modal.deleteCloudWorkspace': 'Excluir espaço de trabalho na nuvem',
      'modal.deleteCloudWorkspaceDesc': 'Este é um espaço de trabalho na nuvem. Escolha uma forma de exclusão; o repositório na nuvem é mantido.',
      'modal.deleteCloudWorkspaceRevert': 'Reverter para um espaço de trabalho normal e excluir',
      'modal.deleteCloudWorkspaceRevertDesc': 'Interrompe o acompanhamento no calendário e remove o marcador de nuvem e a origem; o repositório local, as tarefas e os branches permanecem; o repositório na nuvem é mantido.',
      'modal.deleteCloudWorkspaceCleanup': 'Arquivar e excluir todas as tarefas, depois excluir',
      'modal.deleteCloudWorkspaceCleanupDesc': 'Arquiva todas as tarefas, exclui sessões, branches e árvores de trabalho e, em seguida, exclui o espaço de trabalho; o repositório na nuvem é mantido.',
      'modal.deleteCloudWorkspaceCleanupForce': 'Isso descarta à força alterações não commitadas e exclui branches não mesclados.',
      'modal.deleteCloudWorkspaceRepoRetained': 'O repositório na nuvem é mantido e pode ser recuperado pelo mapa GIT.',
      'modal.deleteCloudWorkspaceTasks': 'Tarefas: {n}',
      'toast.workspaceDeleted': 'Espaço de trabalho excluído',
      'toast.workspaceDeleteFailed': 'Falha ao excluir o espaço de trabalho: {message}',
      'calendar.drawer.deleteTask': 'Excluir tarefa',
      'gitmap.summary.pendingCleanup': 'Limpeza pendente {n}',
      'toast.syncStarted': 'Sincronização iniciada em segundo plano',
      'toast.syncAlreadyRunning': 'Já há uma tarefa de sincronização em execução para este espaço de trabalho',
      'toast.backgroundCancelled': 'Tarefa em segundo plano interrompida',
      'toast.backgroundCancelFailed': 'Falha ao interromper a tarefa em segundo plano: {message}',
      'calendar.drawer.syncing': 'Sincronizando…',
      'calendar.drawer.syncProgress': 'Branches enviados: {done}/{total}',
      'gitmap.background.title': 'Tarefas em segundo plano',
      'gitmap.background.empty': 'Nenhuma tarefa em segundo plano',
      'gitmap.background.sync': 'Sincronizar com o remoto',
      'gitmap.background.remoteCleanup': 'Limpar branch remoto',
      'gitmap.background.sessionCleanup': 'Limpar arquivo de sessão',
      'gitmap.background.queued': 'Na fila',
      'gitmap.background.running': 'Em execução',
      'gitmap.background.done': 'Concluída',
      'gitmap.background.failed': 'Falhou',
      'gitmap.background.cancelled': 'Cancelada',
      'gitmap.background.cancel': 'Interromper',
      'gitmap.background.progress': '{done}/{total}',
      'gitmap.background.nextRetry': 'Próxima tentativa: {time}',
      'gitmap.background.branch': 'Branch: {branch}',
      'gitmap.background.session': 'Sessão: {id}',
      'calendar.title': 'Calendário de espaços de trabalho',
      'calendar.subtitle': 'Navegue pelo ciclo de vida dos espaços de trabalho por data de criação e de arquivamento; clique em um espaço de trabalho para ver as tarefas dele.',
      'calendar.prev': 'Mês anterior',
      'calendar.next': 'Próximo mês',
      'calendar.today': 'Hoje',
      'calendar.refresh': 'Atualizar',
      'calendar.legend.created': 'Criado',
      'calendar.legend.archived': 'Arquivado',
      'calendar.legend.default': 'Barras não arquivadas usam o ciclo de vida padrão',
      'calendar.legend.unarchived': 'Não arquivado',
      'calendar.legend.managed': 'Somente espaços de trabalho na nuvem',
      'calendar.filter.label': 'Filtro',
      'calendar.filter.unarchived': 'Não arquivados',
      'calendar.filter.archived': 'Arquivados',
      'calendar.filter.all': 'Todos',
      'calendar.createdDaysAgo': 'Criado há {n} dias',
      'calendar.githubConfigured': 'GitHub: configurado',
      'calendar.githubTokenMissing': 'GitHub: token ausente',
      'config.title': 'Configuração do espaço de trabalho na nuvem',
      'config.loading': 'Carregando configuração…',
      'config.error': 'Erro de configuração',
      'config.save': 'Salvar',
      'config.saving': 'Salvando…',
      'config.saved': 'Salvo',
      'config.workRoot': 'Diretório de trabalho',
      'config.workRootPlaceholder': 'Deixe vazio para usar o diretório padrão',
      'config.proxy': 'Proxy do Git',
      'config.proxyPlaceholder': 'ex.: http://127.0.0.1:7897; vazio usa acesso direto',
      'config.githubOwner': 'Conta ou organização do GitHub',
      'config.githubOwnerPlaceholder': 'Vazio usa o proprietário do token',
      'config.githubToken': 'Token do GitHub',
      'config.githubTokenPlaceholder': 'Vazio usa GITHUB_TOKEN / GH_TOKEN como alternativa',
      'config.githubPrivate': 'Novos repositórios são privados',
      'config.defaultArchiveDays': 'Dias de arquivamento padrão',
      'config.autoPush': 'Enviar após arquivar',
      'config.vscodeCommand': 'Comando do VS Code',
      'config.defaultRoot': 'diretório padrão',
      'config.days': 'dias',
      'config.tokenSet': 'Salvo (deixe vazio para manter)',
      'config.clearToken': 'Limpar token salvo',
      'config.export': 'Exportar configuração',
      'config.import': 'Importar configuração',
      'config.exportFailed': 'Falha na exportação',
      'config.importFailed': 'Falha na importação',
      'toast.exported': 'Configuração exportada',
      'toast.imported': 'Configuração importada',
      'calendar.loading': 'Carregando calendário…',
      'calendar.error': 'Falha ao carregar o calendário: {message}',
      'calendar.retry': 'Tentar novamente',
      'calendar.noWorkspaces': 'Nenhum espaço de trabalho neste mês',
      'calendar.outside': '{n} espaços de trabalho estão fora deste mês',
      'calendar.drawer.title': 'Detalhes do espaço de trabalho',
      'calendar.drawer.close': 'Fechar',
      'calendar.drawer.path': 'Caminho',
      'calendar.drawer.repo': 'Repositório remoto',
      'calendar.drawer.status': 'Status',
      'calendar.drawer.created': 'Criado',
      'calendar.drawer.archived': 'Arquivado',
      'calendar.drawer.defaultEnd': 'Fim padrão',
      'calendar.drawer.tasks': 'Tarefas',
      'calendar.drawer.noTasks': 'Ainda não há tarefas',
      'calendar.drawer.openVscode': 'Abrir no VS Code',
      'calendar.drawer.newTask': 'Nova tarefa',
      'calendar.drawer.archiveTask': 'Arquivar tarefa',
      'calendar.drawer.restoreTask': 'Restaurar tarefa',
      'calendar.drawer.archive': 'Arquivar espaço de trabalho',
      'calendar.drawer.restore': 'Restaurar espaço de trabalho',
      'calendar.drawer.sync': 'Sincronizar',
      'calendar.drawer.branch': 'Branch',
      'calendar.drawer.openChat': 'Abrir chat',
      'calendar.drawer.vscode': 'VS Code',
      'calendar.drawer.createdAt': 'Criado em {time}',
      'calendar.drawer.archivedAt': 'Arquivado em {time}',
      'calendar.drawer.pathMissing': 'Diretório ausente nesta máquina',
      'calendar.drawer.repoNone': 'Nenhum remoto configurado',
      'calendar.drawer.repoOk': 'Conectado',
      'calendar.drawer.repoError': 'Erro: {message}',
      'calendar.drawer.repoPending': 'Inicializando',
      'calendar.drawer.repoMissing': 'Diretório ausente',
      'calendar.drawer.archivedBadge': 'Arquivado',
      'calendar.weekday.sun': 'Dom',
      'calendar.weekday.mon': 'Seg',
      'calendar.weekday.tue': 'Ter',
      'calendar.weekday.wed': 'Qua',
      'calendar.weekday.thu': 'Qui',
      'calendar.weekday.fri': 'Sex',
      'calendar.weekday.sat': 'Sáb',
      'common.loading': 'Carregando…',
      'common.error': 'Erro',
      'common.close': 'Fechar',
      'common.cancel': 'Cancelar',
      'common.save': 'Salvar',
      'common.apply': 'Aplicar',
      'common.delete': 'Excluir',
      'common.confirm': 'Confirmar',
      'common.none': 'Nenhum',
      'common.unknown': 'Desconhecido',
      'common.refresh': 'Atualizar',
      'panel.gitmap': 'Mapa GIT',
      'browser.gitmap': 'Mapa GIT',
      'browser.rail.gitmap': 'Abrir mapa GIT',
      'browser.managed': 'Espaço de trabalho na nuvem',
      'browser.regular': 'Espaço de trabalho normal',
      'browser.unmanagedHint': 'Nuvem desativada',
      'browser.promote': 'Converter em espaço de trabalho na nuvem',
      'browser.demote': 'Reverter para espaço de trabalho normal',
      'browser.linkRepo': 'Vincular repositório na nuvem',
      'browser.addNormal': 'Adicionar espaço de trabalho normal',
      'browser.addCloud': 'Adicionar espaço de trabalho na nuvem',
      'modal.promoteWorkspace': 'Converter em espaço de trabalho na nuvem',
      'modal.promoteDesc': 'Isso transforma “{name}” em um espaço de trabalho na nuvem: automação do Git, AGENTS.md gerado e marcador de nuvem, além de um repositório na nuvem criado ou vinculado.',
      'modal.promoteCreate': 'Criar um novo repositório na nuvem',
      'modal.promoteLocal': 'Somente Git local',
      'modal.promoteAdopt': 'Usar o remoto existente',
      'modal.promoteNoToken': 'Nenhum token do GitHub está configurado. Somente o Git local será ativado; adicione um token na configuração do plugin mais tarde.',
      'modal.demoteWorkspace': 'Reverter para espaço de trabalho normal',
      'modal.demoteDesc': 'Isso desativa o recurso de nuvem de “{name}” e interrompe o acompanhamento no calendário. Os repositórios do GitHub criados por este plugin são excluídos; o repositório Git local é mantido.',
      'modal.linkRepo': 'Vincular repositório na nuvem',
      'modal.linkRepoDesc': 'Escolha um repositório na nuvem existente para continuar “{name}” a partir do histórico dele.',
      'modal.linkRepoNone': 'Nenhum repositório na nuvem disponível',
      'modal.linkRepoManual': 'Ou insira a URL de um repositório',
      'modal.linkRepoWarn': 'Quando o diretório local não está vazio, fazer checkout do histórico do repositório pode substituir arquivos com o mesmo nome.',
      'modal.linkRepoBusy': 'Vinculando…',
      'modal.linkRepoConfirm': 'Vincular',
      'flow.title': 'Adicionar espaço de trabalho',
      'flow.subtitle': 'Escolha o tipo de espaço de trabalho. Os espaços de trabalho normais não são alterados pelo plugin.',
      'flow.normal': 'Espaço de trabalho normal',
      'flow.normalDesc': 'Apenas registra o diretório: sem inicialização do Git, sem AGENTS.md e sem acompanhamento no calendário.',
      'flow.cloud': 'Espaço de trabalho na nuvem',
      'flow.cloudDesc': 'Inicializa ou reutiliza o Git, cria ou vincula um repositório na nuvem, grava o AGENTS.md e o marcador de nuvem e ativa o acompanhamento no calendário.',
      'flow.choose': 'Escolher pasta',
      'flow.picking': 'Escolhendo uma pasta…',
      'flow.inspectTitle': 'Inspecionar diretório',
      'flow.hasGit': 'Foi encontrado um repositório Git existente',
      'flow.noGit': 'Nenhum repositório Git foi encontrado',
      'flow.remote': 'Remoto: {url}',
      'flow.noRemote': 'Nenhum repositório remoto configurado',
      'flow.empty': 'O diretório está vazio',
      'flow.nonEmpty': 'O diretório não está vazio',
      'flow.linkTitle': 'Vincular um repositório existente?',
      'flow.linkDesc': 'Este diretório ainda não tem um repositório Git. Continue a partir de um repositório na nuvem existente ou crie um novo.',
      'flow.createNew': 'Criar um novo repositório na nuvem',
      'flow.localOnly': 'Somente Git local',
      'flow.useExisting': 'Usar o remoto existente',
      'flow.adoptLocal': 'Manter o Git local sem um remoto',
      'flow.manual': 'Insira a URL de um repositório',
      'flow.repoSearch': 'Pesquisar repositórios',
      'flow.reposLoading': 'Carregando repositórios na nuvem…',
      'flow.reposEmpty': 'Nenhum repositório na nuvem encontrado',
      'flow.reposError': 'Falha ao carregar repositórios: {message}',
      'flow.back': 'Voltar',
      'flow.next': 'Avançar',
      'flow.confirm': 'Iniciar',
      'flow.preparing': 'Preparando…',
      'flow.creating': 'Criando espaço de trabalho…',
      'flow.cancel': 'Cancelar',
      'toast.promoted': 'Convertido em espaço de trabalho na nuvem',
      'toast.promoteFailed': 'Falha na conversão: {message}',
      'toast.demoted': 'Revertido para espaço de trabalho normal',
      'toast.demoteFailed': 'Falha na reversão: {message}',
      'toast.repoDeleted': 'Repositório na nuvem excluído',
      'toast.repoDeleteFailed': 'Falha ao excluir o repositório na nuvem: {message}',
      'toast.linked': 'Repositório na nuvem vinculado',
      'toast.linkFailed': 'Falha ao vincular: {message}',
      'toast.gitmapRefreshed': 'Mapa GIT atualizado',
      'gitmap.title': 'Mapa GIT',
      'gitmap.subtitle': 'Inspecione o status dos espaços de trabalho em relação aos repositórios na nuvem; pesquise repositórios existentes para vinculá-los ou recuperá-los como espaços de trabalho.',
      'gitmap.refresh': 'Atualizar',
      'gitmap.loading': 'Carregando mapa GIT…',
      'gitmap.loadingHint': 'Lendo o status dos espaços de trabalho e dos repositórios na nuvem, aguarde…',
      'gitmap.error': 'Falha ao carregar o mapa GIT: {message}',
      'gitmap.retry': 'Tentar novamente',
      'gitmap.summary.github': 'Nuvem GitHub',
      'gitmap.summary.gitlab': 'Nuvem GitLab',
      'gitmap.summary.other': 'Outra nuvem',
      'gitmap.summary.local': 'Somente Git local',
      'gitmap.summary.none': 'Não sincronizado na nuvem',
      'gitmap.summary.pluginRepos': 'Repositórios criados pelo plugin',
      'gitmap.summary.orphanRepos': 'Repositórios recuperáveis',
      'gitmap.tab.workspaces': 'Espaços de trabalho',
      'gitmap.noWorkspaces': 'Nenhum espaço de trabalho corresponde ao filtro',
      'gitmap.tab.repos': 'Repositórios do GitHub',
      'gitmap.filter.all': 'Todos',
      'gitmap.filter.github': 'GitHub',
      'gitmap.filter.gitlab': 'GitLab',
      'gitmap.filter.local': 'Git local',
      'gitmap.filter.none': 'Não sincronizado',
      'gitmap.filter.managed': 'Espaço de trabalho na nuvem',
      'gitmap.filter.label': 'Filtrar espaços de trabalho',
      'gitmap.workspace.managed': 'Espaço de trabalho na nuvem',
      'gitmap.workspace.regular': 'Espaço de trabalho normal',
      'gitmap.workspace.github': 'Nuvem GitHub',
      'gitmap.workspace.gitlab': 'Nuvem GitLab',
      'gitmap.workspace.other': 'Outra nuvem',
      'gitmap.workspace.local': 'Somente Git local',
      'gitmap.workspace.none': 'Não sincronizado na nuvem',
      'gitmap.workspace.missing': 'Diretório ausente',
      'gitmap.workspace.tasks': '{n} tarefas',
      'gitmap.workspace.menu': 'Ações do espaço de trabalho',
      'gitmap.workspace.promote': 'Converter para nuvem',
      'gitmap.workspace.promoteTip': 'Converter para nuvem: inicializa o Git, grava o marcador de nuvem e cria ou vincula um repositório na nuvem conforme necessário.',
      'gitmap.workspace.promoting': 'Convertendo…',
      'gitmap.workspace.demote': 'Reverter',
      'gitmap.workspace.demoting': 'Revertendo…',
      'gitmap.workspace.sync': 'Sincronizar',
      'gitmap.workspace.syncing': 'Sincronizando…',
      'gitmap.workspace.openRepo': 'Abrir repositório',
      'gitmap.workspace.link': 'Vincular repositório',
      'gitmap.workspace.linking': 'Vinculando…',
      'gitmap.workspace.recover': 'Recuperar',
      'gitmap.repo.plugin': 'Criado pelo plugin',
      'gitmap.repo.pluginTip': 'Repositório criado pelo plugin: um repositório na nuvem criado por este plugin e que contém o marcador de nuvem.',
      'gitmap.repo.adopted': 'Adotado pelo plugin',
      'gitmap.repo.private': 'Privado',
      'gitmap.repo.linked': 'Vinculado: {name}',
      'gitmap.repo.orphan': 'Não vinculado',
      'gitmap.repo.orphanTip': 'Repositório não vinculado: nenhum espaço de trabalho local aponta atualmente para este repositório na nuvem; vincule-o a um espaço de trabalho existente ou recupere-o como um novo espaço de trabalho.',
      'gitmap.repo.previous': 'Espaço de trabalho anterior: {name}',
      'gitmap.repo.open': 'Abrir',
      'gitmap.repo.menu': 'Ações do repositório',
      'gitmap.repo.filterOrphan': 'Filtro: repositórios recuperáveis',
      'gitmap.repo.filterClear': 'Limpar filtro',
      'gitmap.repo.link': 'Vincular como espaço de trabalho',
      'gitmap.repo.linkTip': 'Vincular como espaço de trabalho: anexa este repositório a um diretório de espaço de trabalho existente sem criar um novo espaço de trabalho.',
      'gitmap.repo.recover': 'Recuperar como espaço de trabalho',
      'gitmap.repo.recoverTip': 'Recuperar como espaço de trabalho: cria um novo espaço de trabalho na nuvem a partir deste repositório e baixa o conteúdo dele.',
      'gitmap.repo.updated': 'Atualizado em {time}',
      'gitmap.repo.noRepos': 'Nenhum repositório do GitHub',
      'gitmap.repo.noToken': 'Nenhum token do GitHub configurado; a pesquisa de repositórios não está disponível',
      'gitmap.repo.error': 'Falha na pesquisa de repositórios: {message}',
      'gitmap.repo.catalogError': 'Falha ao carregar a contagem de repositórios: {message}',
      'gitmap.repo.searchPlaceholder': 'Pesquisar repositórios do GitHub (nome ou proprietário/nome)',
      'gitmap.repo.searchHint': 'Digite uma palavra-chave para pesquisar repositórios do GitHub existentes; vincule um resultado como espaço de trabalho ou recupere-o como um novo espaço de trabalho.',
      'gitmap.repo.searchEmpty': 'Nenhum repositório correspondente.',
      'gitmap.repo.searchError': 'Falha na pesquisa de repositórios: {message}',
      'gitmap.repo.searchLoading': 'Pesquisando…',
      'gitmap.tab.search': 'Encontrar repositórios na nuvem',
      'gitmap.summary.pluginReposTip': 'Repositórios criados pelo plugin: repositórios na nuvem criados por este plugin.',
      'gitmap.summary.orphanReposTip': 'Repositórios recuperáveis: repositórios na nuvem cujo espaço de trabalho foi excluído e que ainda podem ser recuperados.',
      'gitmap.link.title': 'Vincular como espaço de trabalho',
      'gitmap.link.desc': 'Escolha um espaço de trabalho para vincular “{repo}”. Espaços de trabalho vazios ou sem remoto são os mais indicados.',
      'gitmap.link.empty': 'Nenhum espaço de trabalho disponível',
      'gitmap.link.confirm': 'Vincular',
      'gitmap.link.newCloud': 'Novo espaço de trabalho na nuvem',
      'gitmap.addCloud': 'Adicionar espaço de trabalho na nuvem',
      'gitmap.openVscode': 'VS Code',
      'modal.promoting': 'Convertendo…',
    }

    // New v1.1 strings. Chinese and English are translated explicitly; the
    // other supported UI languages receive the English labels until their
    // dedicated translations are added in a follow-up locale patch.
    const NEW_LOCALE = {
      zh: {
        'workspace.openDirectory': '打开工作区所在目录',
        'workspace.hide': '隐藏工作区',
        'workspace.hideDesc': '将“{name}”的全部任务从活动列表隐藏并停止运行中的工作；不会删除分支、worktree 或文件，可随时恢复。',
        'workspace.hiddenToast': '工作区已隐藏',
        'workspace.autoReviewOn': '自动创建审查请求：已开启',
        'workspace.autoReviewOff': '自动创建审查请求：已关闭',
        'workspace.enableTaskBranches': '启用任务分支',
        'workspace.enableTaskBranchesInit': '该目录不是 Git 仓库。是否初始化 Git 并启用任务分支？',
        'workspace.autoReviewTitle': '自动创建审查请求（PR/MR）',
        'workspace.autoReviewDescription': '任务完成后自动创建或更新审查请求。不会自动合并；没有代码改动时不会创建。',
        'workspace.autoReviewUpdated': '自动审查请求设置已更新',
        'workspace.taskBranchesEnabled': '已启用任务分支',
        'workspace.finalizeArchive': '归档工作区（清理分支，只保留主分支）…',
        'workspace.finalizeArchiveConfirm': '归档将删除本工作区中已经完成并合并的任务分支，只保留主分支；此操作不可恢复。继续吗？',
        'workspace.finalizeArchiveDone': '工作区已归档，仅保留主分支',
        'toast.directoryOpened': '已打开工作区所在目录',
        'toast.directoryOpenFailed': '打开目录失败：{message}',
        'task.complete': '完成任务',
        'task.completeDirty': '任务还有未提交修改：{files}。是否将这些改动提交到任务分支并完成任务？',
        'task.completeConfirm': '完成任务后将提交当前改动并释放运行 worktree。继续吗？',
        'task.completing': '完成中…',
        'task.phaseCompleted': '已完成',
        'task.reviewOpen': '审查中',
        'task.reviewMerged': '已合并',
        'task.reviewClosed': '审查已关闭',
        'task.reviewUnknown': '审查状态未知',
        'task.reviewPending': '待审阅',
        'task.reviewFailed': '审查请求未创建',
        'task.reviewRefresh': '刷新审查状态',
        'task.reviewOpenLink': '打开审查请求',
        'task.completedToast': '任务已完成',
        'task.completedNoReviewToast': '任务已完成，但审查请求未创建：{message}',
        'task.completedAlreadyToast': '任务已经完成',
        'task.archiveFinal': '归档任务并清理分支',
        'task.archiveFinalToast': '任务已归档，分支已清理',
        'task.hide': '隐藏任务',
        'toast.taskHidden': '任务已隐藏',
        'task.reviewRefreshFailed': '刷新审查状态失败：{message}',
        'chat.editMessage': '编辑消息',
        'chat.editTitle': '编辑并重新发送',
        'chat.editDescription': '仅修改对话，不回退文件或提交。这条消息之后的所有消息会被永久删除，不保留历史。',
        'chat.editSend': '重新发送',
        'chat.editWorking': '正在重新发送…',
        'chat.editPlaceholder': '编辑这条消息',
        'chat.editWarningFiles': '以下文件不会回退：{files}',
        'chat.fileNotReverted': '文件与提交不会回退',
        'chat.clear': '清空聊天',
        'chat.clearTitle': '清空聊天',
        'chat.clearDesc': '将永久删除当前对话记录，并开启一个空白对话；无法恢复。不会切换 Git 分支，不会修改或删除文件。',
        'chat.clearConfirm': '清空并删除',
        'chat.clearWorking': '正在清空…',
        'chat.clearFailed': '清空聊天失败：{message}',
        'chat.editFailed': '编辑消息失败：{message}',
        'chat.cleanupPending': '旧会话尚未完全删除，后台会继续重试。',
        'chat.messageEdited': '已从编辑的消息开始新对话',
        'chat.cleared': '聊天已清空',
        'chat.emptyMessage': '消息内容不能为空',
        'chat.editUnavailable': '这个会话仍在运行或等待输入，请先停止',
        'calendar.todo.new': '新建 TODO',
        'calendar.todo.edit': '编辑 TODO',
        'calendar.todo.name': 'TODO 名称',
        'calendar.todo.desc': 'TODO 描述',
        'calendar.todo.namePlaceholder': '例如：整理发布清单',
        'calendar.todo.descPlaceholder': '写下下次看到它就知道要做什么的细节。',
        'calendar.todo.save': '保存 TODO',
        'calendar.todo.delete': '删除 TODO',
        'calendar.todo.deleteConfirm': '删除这个 TODO？已转化的 TODO 只删除日历记录，不会删除工作区。',
        'calendar.todo.saved': 'TODO 已保存',
        'calendar.todo.saveFailed': '保存 TODO 失败：{message}',
        'calendar.todo.deleted': 'TODO 已删除',
        'calendar.todo.sync': '同步 TODO',
        'calendar.todo.syncing': '同步 TODO 中…',
        'calendar.todo.syncLocal': '仅本地',
        'calendar.todo.syncDone': '已同步',
        'calendar.todo.syncConflicts': '{n} 个 TODO 有冲突',
        'calendar.todo.syncFailed': '同步 TODO 失败：{message}',
        'calendar.todo.converted': '已转化',
        'calendar.todo.convertRegular': '转为普通工作区',
        'calendar.todo.convertManaged': '转为大肥鱼工作区',
        'calendar.todo.convertDirPrompt': '选择要转化的目录（必须已存在）',
        'calendar.todo.convertInitConfirm': '该目录尚未初始化 Git。是否初始化 Git 并继续转化？',
        'calendar.todo.convertDone': '已转为工作区',
        'calendar.todo.convertFailed': '转化失败：{message}',
        'calendar.todo.plus': '添加 TODO',
        'calendar.todo.legend': 'TODO · 没有结束时间',
        'calendar.todo.dateHint': '日期由点击的日期决定；没有结束时间。',
        'calendar.todo.syncConflictHelp': '同一 TODO 在两台设备上同时修改时不会静默覆盖。',
        'calendar.todo.conflictBadge': '冲突',
        'calendar.todo.showConverted': '显示已转化',
      },
      en: {
        'workspace.openDirectory': 'Open workspace folder',
        'workspace.hide': 'Hide workspace',
        'workspace.hideDesc': 'Hide every task of “{name}” from the active list and stop running work. No branch, worktree, or file is deleted; it can be restored.',
        'workspace.hiddenToast': 'Workspace hidden',
        'workspace.autoReviewOn': 'Auto-create review request: On',
        'workspace.autoReviewOff': 'Auto-create review request: Off',
        'workspace.enableTaskBranches': 'Enable task branches',
        'workspace.enableTaskBranchesInit': 'This folder is not a Git repository. Initialize Git and enable task branches?',
        'workspace.autoReviewTitle': 'Auto-create review request (PR/MR)',
        'workspace.autoReviewDescription': 'Create or update a review request when a task is completed. Never auto-merge; no request when there are no code changes.',
        'workspace.autoReviewUpdated': 'Auto-review setting updated',
        'workspace.taskBranchesEnabled': 'Task branches enabled',
        'workspace.finalizeArchive': 'Archive workspace (clean branches, keep main)…',
        'workspace.finalizeArchiveConfirm': 'This removes completed and merged task branches from this workspace and keeps only the main branch. It cannot be undone. Continue?',
        'workspace.finalizeArchiveDone': 'Workspace archived; only the main branch remains',
        'toast.directoryOpened': 'Opened the workspace folder',
        'toast.directoryOpenFailed': 'Could not open the folder: {message}',
        'task.complete': 'Complete task',
        'task.completeDirty': 'Uncommitted changes: {files}. Commit these changes to the task branch and complete the task?',
        'task.completeConfirm': 'Completing the task commits its changes and releases the runtime worktree. Continue?',
        'task.completing': 'Completing…',
        'task.phaseCompleted': 'Completed',
        'task.reviewOpen': 'In review',
        'task.reviewMerged': 'Merged',
        'task.reviewClosed': 'Review closed',
        'task.reviewUnknown': 'Review status unknown',
        'task.reviewPending': 'Awaiting review',
        'task.reviewFailed': 'Review request not created',
        'task.reviewRefresh': 'Refresh review status',
        'task.reviewOpenLink': 'Open review request',
        'task.completedToast': 'Task completed',
        'task.completedNoReviewToast': 'Task completed, but the review request was not created: {message}',
        'task.completedAlreadyToast': 'Task is already complete',
        'task.archiveFinal': 'Archive task and clean branch',
        'task.archiveFinalToast': 'Task archived and branch cleaned',
        'task.hide': 'Hide task',
        'toast.taskHidden': 'Task hidden',
        'task.reviewRefreshFailed': 'Could not refresh review status: {message}',
        'chat.editMessage': 'Edit message',
        'chat.editTitle': 'Edit and resend',
        'chat.editDescription': 'Only the conversation is rewritten; files and commits are not reverted. All messages after this one are permanently deleted, with no history.',
        'chat.editSend': 'Resend',
        'chat.editWorking': 'Resending…',
        'chat.editPlaceholder': 'Edit this message',
        'chat.editWarningFiles': 'These files will not be reverted: {files}',
        'chat.fileNotReverted': 'files and commits are not reverted',
        'chat.clear': 'Clear chat',
        'chat.clearTitle': 'Clear chat',
        'chat.clearDesc': 'Permanently delete the current conversation record and start a blank conversation. This cannot be undone. It does not switch branches or change/delete files.',
        'chat.clearConfirm': 'Clear and delete',
        'chat.clearWorking': 'Clearing…',
        'chat.clearFailed': 'Could not clear chat: {message}',
        'chat.editFailed': 'Could not edit the message: {message}',
        'chat.cleanupPending': 'The old session is not fully deleted yet; cleanup will retry in the background.',
        'chat.messageEdited': 'Started a new conversation from the edited message',
        'chat.cleared': 'Chat cleared',
        'chat.emptyMessage': 'Message text cannot be empty',
        'chat.editUnavailable': 'This conversation is still running or waiting for input. Stop it first.',
        'calendar.todo.new': 'New TODO',
        'calendar.todo.edit': 'Edit TODO',
        'calendar.todo.name': 'TODO name',
        'calendar.todo.desc': 'TODO description',
        'calendar.todo.namePlaceholder': 'e.g. Prepare release checklist',
        'calendar.todo.descPlaceholder': 'Add enough detail for your future self.',
        'calendar.todo.save': 'Save TODO',
        'calendar.todo.delete': 'Delete TODO',
        'calendar.todo.deleteConfirm': 'Delete this TODO? If it was converted, only the calendar record is removed; the workspace is kept.',
        'calendar.todo.saved': 'TODO saved',
        'calendar.todo.saveFailed': 'Could not save TODO: {message}',
        'calendar.todo.deleted': 'TODO deleted',
        'calendar.todo.sync': 'Sync TODOs',
        'calendar.todo.syncing': 'Syncing TODOs…',
        'calendar.todo.syncLocal': 'Local only',
        'calendar.todo.syncDone': 'Synced',
        'calendar.todo.syncConflicts': '{n} TODO conflict(s)',
        'calendar.todo.syncFailed': 'TODO sync failed: {message}',
        'calendar.todo.converted': 'Converted',
        'calendar.todo.convertRegular': 'Convert to regular workspace',
        'calendar.todo.convertManaged': 'Convert to cloud workspace',
        'calendar.todo.convertDirPrompt': 'Choose an existing directory to convert',
        'calendar.todo.convertInitConfirm': 'This directory has no Git repository. Initialize Git and continue?',
        'calendar.todo.convertDone': 'Converted to a workspace',
        'calendar.todo.convertFailed': 'Conversion failed: {message}',
        'calendar.todo.plus': 'Add TODO',
        'calendar.todo.legend': 'TODO · no end time',
        'calendar.todo.dateHint': 'The clicked date is the TODO date. There is no end time.',
        'calendar.todo.syncConflictHelp': 'Concurrent edits on two devices are never silently overwritten.',
        'calendar.todo.conflictBadge': 'Conflict',
        'calendar.todo.showConverted': 'Show converted',
      },
    }
    Object.assign(zh, NEW_LOCALE.zh)
    Object.assign(en, NEW_LOCALE.en)
    for (const dictionary of [ja, es, fr, de, ru, pt]) Object.assign(dictionary, NEW_LOCALE.en)

    /* ------------------------------------------------------------------ */
    /* Shared stores and API                                              */
    /* ------------------------------------------------------------------ */

    function createStore(initial) {
      let value = initial
      const listeners = new Set()
      return {
        getSnapshot: () => value,
        subscribe: listener => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set: next => {
          value = typeof next === 'function' ? next(value) : next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    const stateStore = createStore({ status: 'loading', data: null, error: null, updatedAt: 0 })
    const temporaryRestoreStore = createStore(null)
    const gitmapSnapshotCache = { data: null }
    const selectionStore = createStore({ workspaceId: null })
    const toastStore = createStore(null)
    const vscodeMissingStore = createStore({ open: false, message: '' })
    const flowIntentStore = createStore(null)
    const poll = { timer: null, inFlight: false }

    function notify(text, tone = 'success') {
      toastStore.set({ text, tone, seq: Date.now() + Math.random() })
    }

    function showError(error, prefix) {
      const message = error instanceof Error ? error.message : String(error)
      notify(prefix === undefined ? message : `${prefix}${message}`, 'error')
    }

    function syncResultMessage(t, result) {
      const branches = result?.branches ?? []
      const ok = branches.filter(item => item.ok).length
      if (ok > 0) return { text: t('toast.synced', { n: ok }), tone: 'success' }
      const failure = branches.find(item => !item.ok)
      return { text: t('toast.syncFailed', { message: failure?.error ?? t('common.unknown') }), tone: 'error' }
    }

    async function api(action, params = {}) {
      const search = new URLSearchParams()
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
      }
      const response = await fetch(`${API}/${action}${search.size > 0 ? `?${search.toString()}` : ''}`, {
        headers: { accept: 'application/json' },
        cache: 'no-store',
      })
      let body
      try { body = await response.json() } catch { body = undefined }
      if (!response.ok || body?.ok === false) {
        const error = new Error(body?.error?.message ?? `HTTP ${response.status}`)
        error.code = body?.error?.code ?? `http-${response.status}`
        throw error
      }
      return body
    }

    async function postApi(action, payload = {}) {
      const response = await fetch(`${API}/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        cache: 'no-store',
        body: JSON.stringify(payload ?? {}),
      })
      let body
      try { body = await response.json() } catch { body = undefined }
      if (!response.ok || body?.ok === false) {
        const error = new Error(body?.error?.message ?? `HTTP ${response.status}`)
        error.code = body?.error?.code ?? `http-${response.status}`
        throw error
      }
      return body
    }

    function reportClientDiagnostic(message) {
      try {
        void fetch(`${API}/client-error`, { method: 'POST', body: String(message ?? '').slice(0, 8000), cache: 'no-store' })
      } catch (_ignored) { /* diagnostics only */ }
    }

    async function refreshState() {
      if (poll.inFlight) return
      poll.inFlight = true
      try {
        const data = await api('state')
        stateStore.set({ status: 'ready', data, error: null, updatedAt: Date.now() })
      } catch (error) {
        stateStore.set(current => ({
          status: current.data === null ? 'error' : 'ready',
          data: current.data,
          error: error instanceof Error ? error.message : String(error),
          updatedAt: Date.now(),
        }))
      } finally {
        poll.inFlight = false
      }
    }

    function startPolling() {
      if (poll.timer !== null) return
      void refreshState()
      poll.timer = setInterval(() => { void refreshState() }, 5_000)
    }

    function stopPolling() {
      if (poll.timer !== null) clearInterval(poll.timer)
      poll.timer = null
    }

    function useStore(store) {
      return React.useSyncExternalStore(store.subscribe, store.getSnapshot)
    }

    /* ------------------------------------------------------------------ */
    /* Formatting                                                         */
    /* ------------------------------------------------------------------ */

    function pad2(value) { return String(value).padStart(2, '0') }

    function formatDateTime(value) {
      if (value === undefined || value === null || value === '') return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
    }

    function formatDate(value) {
      if (value === undefined || value === null || value === '') return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
    }

    function daysInMonth(year, month) {
      return new Date(year, month + 1, 0).getDate()
    }

    function sameDay(a, b) {
      return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
    }

    /* ------------------------------------------------------------------ */
    /* Icons                                                              */
    /* ------------------------------------------------------------------ */

    function iconBase(children, props = {}) {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: props.size ?? 16,
        height: props.size ?? 16,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      }, children)
    }

    function CalendarIcon(props) {
      return iconBase([
        h('rect', { key: 'a', x: 3, y: 5, width: 18, height: 16, rx: 3 }),
        h('path', { key: 'b', d: 'M8 3v4M16 3v4M3 10h18' }),
        h('path', { key: 'c', d: 'M8 14h3v3H8z' }),
      ], props)
    }

    function FolderIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }),
      ], props)
    }

    function FishIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M2.8 12c2.9-4.2 6.4-5.7 9.8-4.4 2 .8 3.8 2.3 5.2 4.4-1.4 2.1-3.2 3.6-5.2 4.4-3.4 1.3-6.9-.2-9.8-4.4Z' }),
        h('path', { key: 'b', d: 'm17.8 12 3.4-3.4v6.8L17.8 12Z' }),
        h('circle', { key: 'c', cx: 7.8, cy: 11, r: .9, fill: 'currentColor', stroke: 'none' }),
      ], props)
    }

    function TodoListIcon(props) {
      return iconBase([
        h('rect', { key: 'a', x: 4, y: 4, width: 16, height: 16, rx: 3, strokeDasharray: '2.5 2.5' }),
        h('path', { key: 'b', d: 'M8 9h8M8 12h8M8 15h5' }),
      ], props)
    }

    function ChevronIcon(props) {
      const direction = props.direction ?? (props.open ? 'down' : 'right')
      const path = direction === 'left' ? 'M15 6l-6 6 6 6'
        : direction === 'up' ? 'M6 15l6-6 6 6'
          : direction === 'down' ? 'M6 9l6 6 6-6'
            : 'M9 6l6 6-6 6'
      return iconBase([h('path', { key: 'a', d: path })], props)
    }

    function VscodeIcon(props) {
      return h('svg', {
        viewBox: '0 0 24 24', width: props.size ?? 16, height: props.size ?? 16, fill: 'currentColor', 'aria-hidden': true,
      }, [
        h('path', {
          key: 'a',
          d: 'M17.5 2.5 9.8 10.2 5.6 7 3 8.3l4.4 3.7L3 15.7 5.6 17l4.2-3.2 7.7 7.7L22 20V4l-4.5-1.5zm0 4.1v10.8l-5.4-5.4 5.4-5.4z',
        }),
      ])
    }

    function BranchIcon(props) {
      return iconBase([
        h('circle', { key: 'a', cx: 6, cy: 5, r: 2 }),
        h('circle', { key: 'b', cx: 6, cy: 19, r: 2 }),
        h('circle', { key: 'c', cx: 18, cy: 8, r: 2 }),
        h('path', { key: 'd', d: 'M6 7v10M6 12a6 6 0 0 0 6-6h4' }),
      ], props)
    }

    function PlusIcon(props) {
      return iconBase([h('path', { key: 'a', d: 'M12 5v14M5 12h14' })], props)
    }

    function MoreIcon(props) {
      return h('svg', {
        viewBox: '0 0 24 24', width: props.size ?? 16, height: props.size ?? 16, fill: 'currentColor', 'aria-hidden': true,
      }, [
        h('circle', { key: 'a', cx: 5, cy: 12, r: 1.7 }),
        h('circle', { key: 'b', cx: 12, cy: 12, r: 1.7 }),
        h('circle', { key: 'c', cx: 19, cy: 12, r: 1.7 }),
      ])
    }

    function CloseIcon(props) {
      return iconBase([h('path', { key: 'a', d: 'M6 6l12 12M18 6 6 18' })], props)
    }

    function RefreshIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M20 11a8 8 0 1 0-2.3 5.7' }),
        h('path', { key: 'b', d: 'M20 5v6h-6' }),
      ], props)
    }

    function ArchiveIcon(props) {
      return iconBase([
        h('rect', { key: 'a', x: 3, y: 5, width: 18, height: 4, rx: 1 }),
        h('path', { key: 'b', d: 'M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M9 13h6' }),
      ], props)
    }

    function TrashIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6' }),
      ], props)
    }

    function EditIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M4 20h4L19 9l-4-4L4 16v4z' }),
        h('path', { key: 'b', d: 'M14 6l4 4' }),
      ], props)
    }

    function SyncIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M4 12a8 8 0 0 1 13.7-5.7M20 12a8 8 0 0 1-13.7 5.7' }),
        h('path', { key: 'b', d: 'M18 3v4h-4M6 21v-4h4' }),
      ], props)
    }

    function ExternalIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M14 4h6v6M20 4l-9 9' }),
        h('path', { key: 'b', d: 'M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5' }),
      ], props)
    }

    function CheckIcon(props) {
      return iconBase([h('path', { key: 'a', d: 'M5 12l5 5L20 7' })], props)
    }

    function GitMapIcon(props) {
      return iconBase([
        h('circle', { key: 'a', cx: 6, cy: 6, r: 2.4 }),
        h('circle', { key: 'b', cx: 18, cy: 7, r: 2.4 }),
        h('circle', { key: 'c', cx: 12, cy: 18, r: 2.4 }),
        h('path', { key: 'd', d: 'M8.2 7.2 15.6 7.8M7.2 8.3l3.9 7.6M16.4 9.2l-3.1 6.6' }),
      ], props)
    }

    function CloudIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.3 9.4 4.5 4.5 0 0 0 7 18z' }),
      ], props)
    }

    function LinkIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M10 13a4 4 0 0 0 5.7.4l3-3a4 4 0 1 0-5.7-5.7l-1.5 1.5' }),
        h('path', { key: 'b', d: 'M14 11a4 4 0 0 0-5.7-.4l-3 3a4 4 0 1 0 5.7 5.7l1.5-1.5' }),
      ], props)
    }

    function RecoverIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M4 12a8 8 0 1 0 2.3-5.7' }),
        h('path', { key: 'b', d: 'M4 5v6h6' }),
        h('path', { key: 'c', d: 'M12 8v4l3 2' }),
      ], props)
    }

    /* ------------------------------------------------------------------ */
    /* Primitive UI                                                       */
    /* ------------------------------------------------------------------ */

    function IconButton({ label, onClick, children, className = '', disabled = false, title }) {
      return h('button', {
        type: 'button',
        className: `wc-icon-btn ${className}`,
        'aria-label': label,
        title: title ?? label,
        disabled,
        onClick: event => { event.stopPropagation(); onClick?.(event) },
      }, children)
    }

    function TextButton({ children, onClick, tone = 'default', disabled = false, className = '', title }) {
      return h('button', {
        type: 'button',
        className: `wc-btn wc-btn-${tone} ${className}`,
        title,
        disabled,
        onClick: event => { event.stopPropagation(); onClick?.(event) },
      }, children)
    }

    function Spinner({ size = 14 }) {
      const dimension = `${size}px`
      return h('span', {
        className: 'wc-spinner',
        role: 'status',
        'aria-hidden': true,
        style: { width: dimension, height: dimension, borderWidth: size >= 24 ? '3px' : size <= 12 ? '1.5px' : '2px' },
      })
    }

    function Hint({ text, children, align = 'left', up = false }) {
      if (text === undefined || text === null || text === '') return children
      return h('span', { className: `wc-hint wc-hint-${align} ${up ? 'wc-hint-up' : ''}` },
        children,
        h('span', { className: 'wc-hint-bubble', role: 'tooltip' }, text),
      )
    }

    function FixedHint({ tip, className, label, children, onClick, active }) {
      const [position, setPosition] = React.useState(null)
      const ref = React.useRef(null)
      const show = () => {
        if (tip === undefined || tip === null || tip === '') return
        const rect = ref.current?.getBoundingClientRect()
        if (rect === undefined) return
        const width = Math.max(120, Math.min(260, window.innerWidth - 24))
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 12))
        setPosition({ left, top: rect.bottom + 6, width })
      }
      const hide = () => setPosition(null)
      const activate = event => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onClick?.(event)
      }
      return h(React.Fragment, null,
        h('div', {
          ref,
          className: `${className} ${onClick ? 'wc-gitmap-card-clickable' : ''} ${active ? 'wc-gitmap-card-active' : ''}`,
          'aria-label': label,
          role: onClick ? 'button' : undefined,
          tabIndex: onClick ? 0 : undefined,
          onClick,
          onKeyDown: onClick ? activate : undefined,
          onMouseEnter: show,
          onMouseLeave: hide,
        }, children),
        position === null ? null : h(Portal, null,
          h('div', {
            className: 'wc-hint-bubble wc-hint-fixed',
            role: 'tooltip',
            style: { left: `${position.left}px`, top: `${position.top}px`, width: `${position.width}px` },
          }, tip),
        ),
      )
    }

    function Modal({ open, title, description, children, footer, onClose }) {
      React.useEffect(() => {
        if (!open) return
        const onKey = event => { if (event.key === 'Escape') onClose?.() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [open, onClose])
      if (!open) return null
      return h(Portal, null,
        h('div', { className: 'wc-modal-backdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget) onClose?.() } },
          h('div', { className: 'wc-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
            h('div', { className: 'wc-modal-head' },
              h('div', null,
                h('div', { className: 'wc-modal-title' }, title),
                description ? h('div', { className: 'wc-modal-desc' }, description) : null,
              ),
              h(IconButton, { label: 'Close', onClick: onClose }, h(CloseIcon, { size: 14 })),
            ),
            h('div', { className: 'wc-modal-body' }, children),
            footer ? h('div', { className: 'wc-modal-foot' }, footer) : null,
          ),
        ),
      )
    }

    function Toast({ t }) {
      const toast = useStore(toastStore)
      React.useEffect(() => {
        if (toast === null) return
        const timer = setTimeout(() => { toastStore.set(current => current?.seq === toast.seq ? null : current) }, 4_000)
        return () => clearTimeout(timer)
      }, [toast])
      if (toast === null) return null
      return h('div', { className: `wc-toast wc-toast-${toast.tone}`, role: 'status' }, toast.text)
    }

    function VscodeMissing({ t }) {
      const missing = useStore(vscodeMissingStore)
      return h(Modal, {
        open: missing.open,
        title: t('modal.vscodeMissing'),
        description: t('modal.vscodeMissingDesc'),
        onClose: () => vscodeMissingStore.set({ open: false, message: '' }),
        footer: h(TextButton, {
          tone: 'primary',
          onClick: () => { window.open('https://code.visualstudio.com/', '_blank', 'noopener,noreferrer') },
        }, t('modal.vscodeDownload')),
      }, missing.message ? h('div', { className: 'wc-modal-note' }, missing.message) : null)
    }

    function TaskDeleteDialog({ t, open, sessionId, title, taskDeleteInfo, deleteTask, onClose, onDeleted }) {
      const [state, setState] = React.useState({ loading: false, info: null, error: null, force: false, busy: false })
      React.useEffect(() => {
        if (!open || !sessionId) return
        let cancelled = false
        setState({ loading: true, info: null, error: null, force: false, busy: false })
        void taskDeleteInfo(sessionId).then(info => {
          if (!cancelled) setState(current => ({ ...current, loading: false, info }))
        }).catch(error => {
          if (!cancelled) setState(current => ({ ...current, loading: false, error: String(error?.message ?? error) }))
        })
        return () => { cancelled = true }
      }, [open, sessionId])
      const info = state.info
      const requiresForce = info?.requiresForce === true
      const canConfirm = info?.canDelete === true && (!requiresForce || state.force) && state.busy !== true
      const confirm = () => {
        if (!canConfirm) return
        setState(current => ({ ...current, busy: true, error: null }))
        void deleteTask(sessionId, { force: state.force }).then(result => {
          onDeleted?.(result)
        }).catch(error => {
          setState(current => ({ ...current, busy: false, error: String(error?.message ?? error) }))
        })
      }
      const warnings = []
      if (info?.branch?.mergedIntoDefault === false) {
        warnings.push(t('modal.deleteTaskUnmerged', { n: info.branch.aheadCount, branch: info.branch.defaultBranch }))
      }
      if (info?.worktree?.dirty === true) warnings.push(t('modal.deleteTaskDirty'))
      if ((info?.branch?.sharedBy?.length ?? 0) > 0) warnings.push(t('modal.deleteTaskShared'))
      if (info?.branch?.isDefault === true) warnings.push(t('modal.deleteTaskDefault'))
      if (info?.session?.fileDeleteSupported === false) warnings.push(t('modal.deleteTaskSessionUnsupported'))
      const blockers = info?.blockers ?? []
      return h(Modal, {
        open,
        title: t('modal.deleteTask'),
        description: t('modal.deleteTaskDesc', { name: title ?? '' }),
        onClose,
        footer: h(React.Fragment, null,
          h(TextButton, { onClick: onClose, disabled: state.busy === true }, t('modal.cancel')),
          h(TextButton, { tone: 'danger', onClick: confirm, disabled: !canConfirm },
            state.busy === true ? h(Spinner, { size: 12 }) : null,
            t('modal.deleteTaskConfirm')),
        ),
      },
        state.loading ? h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskLoading')) : null,
        state.error ? h('div', { className: 'wc-banner wc-banner-error' }, state.error) : null,
        info ? h(React.Fragment, null,
          h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskSession', { id: info.task?.sessionId ?? sessionId })),
          h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskBranch', { branch: info.branch?.name || '—' })),
          h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskWorktree', { path: info.worktree?.path || '—' })),
          blockers.length > 0
            ? h('div', { className: 'wc-banner wc-banner-error' }, t('modal.deleteTaskBlocked', { message: blockers.map(item => item.message ?? item.code).join('; ') }))
            : null,
          warnings.length > 0
            ? h('div', { className: 'wc-modal-warning' }, warnings.map((line, index) => h('div', { key: index }, line)))
            : null,
          requiresForce
            ? h('label', { className: 'wc-checkbox' },
              h('input', { type: 'checkbox', checked: state.force, onChange: event => setState(current => ({ ...current, force: event.target.checked })) }),
              t('modal.deleteTaskForce'))
            : null,
        ) : null,
      )
    }

    function CleanupDialog({ t, open, workspaceId, title, cleanupWorkspace, onClose, onDone }) {
      const [state, setState] = React.useState({ loading: false, info: null, error: null, force: false, busy: false })
      React.useEffect(() => {
        if (!open || !workspaceId) return
        let cancelled = false
        setState({ loading: true, info: null, error: null, force: false, busy: false })
        void cleanupWorkspace(workspaceId, { dryRun: true }).then(info => {
          if (!cancelled) setState(current => ({ ...current, loading: false, info }))
        }).catch(error => {
          if (!cancelled) setState(current => ({ ...current, loading: false, error: String(error?.message ?? error) }))
        })
        return () => { cancelled = true }
      }, [open, workspaceId])
      const info = state.info
      const tasks = info?.tasks ?? []
      const summary = info?.summary ?? {}
      const forceNeeded = (summary.blocked ?? 0) > 0 || tasks.some(task => task.requiresForce === true)
      const canConfirm = info !== null && state.busy !== true
      const confirm = () => {
        if (!canConfirm) return
        setState(current => ({ ...current, busy: true, error: null }))
        void cleanupWorkspace(workspaceId, { force: state.force }).then(result => {
          onDone?.(result)
        }).catch(error => {
          setState(current => ({ ...current, busy: false, error: String(error?.message ?? error) }))
        })
      }
      return h(Modal, {
        open,
        title: t('modal.cleanupArchived'),
        description: t('modal.cleanupArchivedDesc', { name: title ?? '', n: summary.total ?? 0 }),
        onClose,
        footer: h(React.Fragment, null,
          h(TextButton, { onClick: onClose, disabled: state.busy === true }, t('modal.cancel')),
          h(TextButton, { tone: 'danger', onClick: confirm, disabled: !canConfirm },
            state.busy === true ? h(Spinner, { size: 12 }) : null,
            t('modal.cleanupArchivedConfirm')),
        ),
      },
        state.loading ? h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskLoading')) : null,
        state.error ? h('div', { className: 'wc-banner wc-banner-error' }, state.error) : null,
        info ? h(React.Fragment, null,
          h('div', { className: 'wc-modal-note' }, t('modal.cleanupArchivedSummary', {
            total: summary.total ?? 0,
            deletable: summary.deletable ?? 0,
            blocked: summary.blocked ?? 0,
          })),
          h('div', { className: 'wc-modal-list' }, tasks.slice(0, 20).map(task => h('div', {
            key: task.sessionId,
            className: 'wc-modal-list-row',
          }, h('span', { className: 'wc-modal-list-branch' }, task.branch || task.sessionId), task.canDelete === false ? h('span', { className: 'wc-badge wc-badge-error' }, t('modal.cleanupArchivedBlocked')) : null))),
          forceNeeded
            ? h('label', { className: 'wc-checkbox' },
              h('input', { type: 'checkbox', checked: state.force, onChange: event => setState(current => ({ ...current, force: event.target.checked })) }),
              t('modal.cleanupArchivedForce'))
            : null,
        ) : null,
      )
    }

    function CloudDeleteDialog({ t, open, workspaceId, title, taskCount, deleteCloudWorkspace, onClose, onDone }) {
      const [state, setState] = React.useState({ busy: null, error: null })
      React.useEffect(() => {
        if (open) setState({ busy: null, error: null })
      }, [open, workspaceId])
      const run = mode => {
        setState({ busy: mode, error: null })
        void deleteCloudWorkspace(workspaceId, mode).then(result => {
          onDone?.(mode, result)
        }).catch(error => {
          setState({ busy: null, error: String(error?.message ?? error) })
        })
      }
      const disabled = state.busy !== null
      return h(Modal, {
        open,
        title: t('modal.deleteCloudWorkspace'),
        description: t('modal.deleteCloudWorkspaceDesc'),
        onClose: disabled ? undefined : onClose,
        footer: h(TextButton, { onClick: onClose, disabled }, t('modal.cancel')),
      },
        taskCount !== undefined && taskCount !== null ? h('div', { className: 'wc-modal-note' }, t('modal.deleteCloudWorkspaceTasks', { n: taskCount })) : null,
        state.error ? h('div', { className: 'wc-banner wc-banner-error' }, state.error) : null,
        h('div', { className: 'wc-modal-option' },
          h('div', { className: 'wc-modal-option-title' }, t('modal.deleteCloudWorkspaceRevert')),
          h('div', { className: 'wc-modal-option-desc' }, t('modal.deleteCloudWorkspaceRevertDesc')),
          h(TextButton, { tone: 'primary', disabled, onClick: () => run('revert') },
            state.busy === 'revert' ? h(Spinner, { size: 12 }) : null,
            t('modal.deleteCloudWorkspaceRevert')),
        ),
        h('div', { className: 'wc-modal-option' },
          h('div', { className: 'wc-modal-option-title' }, t('modal.deleteCloudWorkspaceCleanup')),
          h('div', { className: 'wc-modal-option-desc' }, t('modal.deleteCloudWorkspaceCleanupDesc')),
          h('div', { className: 'wc-modal-option-desc' }, t('modal.deleteCloudWorkspaceCleanupForce')),
          h(TextButton, { tone: 'danger', disabled, onClick: () => run('cleanup') },
            state.busy === 'cleanup' ? h(Spinner, { size: 12 }) : null,
            t('modal.deleteCloudWorkspaceCleanup')),
        ),
        h('div', { className: 'wc-modal-note' }, t('modal.deleteCloudWorkspaceRepoRetained')),
      )
    }

    function EmptyState({ t, onAdd }) {
      return h('div', { className: 'wc-empty' },
        h('div', { className: 'wc-empty-icon' }, h(CalendarIcon, { size: 28 })),
        h('div', { className: 'wc-empty-title' }, t('browser.empty')),
        h('div', { className: 'wc-empty-hint' }, t('browser.emptyHint')),
        onAdd ? h(TextButton, { tone: 'primary', onClick: onAdd }, h(PlusIcon, { size: 14 }), t('browser.add')) : null,
      )
    }

    /* ------------------------------------------------------------------ */
    /* Workspace browser                                                  */
    /* ------------------------------------------------------------------ */

    function repoStatusLabel(t, host) {
      if (host === undefined) return t('workspace.repoPending')
      if (host.pathMissing) return t('workspace.missing')
      if (host.managed !== true) return t('browser.unmanagedHint')
      switch (host.repo?.status) {
        case 'ok': return host.repo.remoteUrl ? t('calendar.drawer.repoOk') : t('calendar.drawer.repoNone')
        case 'error': return t('workspace.repoError')
        case 'missing-path': return t('workspace.missing')
        default: return t('workspace.repoPending')
      }
    }

    function Portal({ children }) {
      if (typeof document === 'undefined' || ReactDOM === undefined || typeof ReactDOM.createPortal !== 'function') return children
      return ReactDOM.createPortal(children, document.body)
    }

    function cloudStatusOf(host) {
      if (host === undefined) return 'none'
      if (host.pathMissing || host.git?.exists === false) return 'missing'
      if (host.git?.remoteHost === 'github') return 'github'
      if (host.git?.remoteHost === 'gitlab') return 'gitlab'
      if (host.git?.remoteHost === 'other') return 'other'
      if (host.git?.hasGit === true) return 'local'
      return 'none'
    }

    function cloudStatusLabel(t, status) {
      switch (status) {
        case 'github': return t('gitmap.workspace.github')
        case 'gitlab': return t('gitmap.workspace.gitlab')
        case 'other': return t('gitmap.workspace.other')
        case 'local': return t('gitmap.workspace.local')
        case 'missing': return t('gitmap.workspace.missing')
        default: return t('gitmap.workspace.none')
      }
    }

    /**
     * The directory-flow occupant. It offers a regular or cloud workspace and,
     * for a cloud workspace without Git, links an existing cloud repository.
     * The same component serves the sidebar, the new-session hero, the reusable
     * workspace picker, and the GIT map's standalone recovery flow.
     */
    function CloudDirectoryFlow(props) {
      try {
        return CloudDirectoryFlowInner(props)
      } catch (error) {
        reportClientDiagnostic(`cloud-flow-render-error: ${String(error?.stack ?? error)}`)
        return h('div', { className: 'wc-banner wc-banner-error' }, String(error?.message ?? error))
      }
    }

    function CloudDirectoryFlowInner(props) {
      const {
        t, open, busy, onPicked, onCancel, onError,
        pickDirectory, inspectPath, prepareIntent, cloudRepos, createWorkspace, promoteWorkspace,
        standalone = false, presetRepo = null, onCreated, onClose,
      } = props
      const [step, setStep] = React.useState('type')
      const [mode, setMode] = React.useState('cloud')
      const [pathValue, setPathValue] = React.useState('')
      const [inspection, setInspection] = React.useState(null)
      const [repos, setRepos] = React.useState({ status: 'idle', items: [], error: null })
      const [repoQuery, setRepoQuery] = React.useState('')
      const [selectedRepo, setSelectedRepo] = React.useState(null)
      const [manualUrl, setManualUrl] = React.useState('')
      const [choice, setChoice] = React.useState('create')
      const [localBusy, setLocalBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const working = localBusy || busy === true

      React.useEffect(() => {
        if (!open) return
        setError(null)
        setPathValue('')
        setInspection(null)
        setRepos({ status: 'idle', items: [], error: null })
        setRepoQuery('')
        setManualUrl('')
        setSelectedRepo(presetRepo ?? null)
        if (presetRepo !== null && presetRepo !== undefined) {
          setMode('cloud')
          setChoice('repo')
          setStep('pick')
        } else {
          setMode('cloud')
          setChoice('create')
          setStep('type')
        }
      }, [open, presetRepo])

      React.useEffect(() => {
        if (step !== 'repos' || repos.status !== 'idle') return
        setRepos({ status: 'loading', items: [], error: null })
        void cloudRepos().then(result => {
          setRepos({ status: 'ready', items: result?.repos ?? [], error: result?.error ?? null })
        }).catch(cause => {
          setRepos({ status: 'ready', items: [], error: cause instanceof Error ? cause.message : String(cause) })
        })
      }, [step, repos.status, cloudRepos])

      if (!open) return null

      const close = () => {
        setError(null)
        if (standalone) onClose?.()
        else onCancel?.()
      }

      const pick = async (nextMode) => {
        setError(null)
        setLocalBusy(true)
        try {
          const picked = await pickDirectory()
          if (picked === null || picked === undefined || picked === '') {
            setStep('type')
            return
          }
          setPathValue(picked)
          if (nextMode === 'normal') {
            await finish({ mode: 'normal', path: picked }, picked)
            return
          }
          const info = await inspectPath({ path: picked })
          setInspection(info)
          if (presetRepo !== null && presetRepo !== undefined) {
            setSelectedRepo(presetRepo)
            setChoice(info?.hasGit === true && info?.remoteUrl ? 'adopt' : 'repo')
          } else if (info?.hasGit === true && info?.remoteUrl) {
            setChoice('adopt')
          } else if (info?.hasGit === true) {
            setChoice('create')
          } else {
            setChoice('create')
          }
          setStep('inspect')
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : String(cause)
          setError(message)
          onError?.(message)
          setStep('type')
        } finally {
          setLocalBusy(false)
        }
      }

      const finish = async (intent, target) => {
        setError(null)
        setLocalBusy(true)
        try {
          if (intent.mode === 'normal') {
            flowIntentStore.set(intent)
            if (standalone) {
              await prepareIntent(intent)
              const workspace = await createWorkspace({ path: target })
              onCreated?.(workspace)
              onClose?.()
            } else {
              await prepareIntent(intent)
              onPicked(target)
            }
            return
          }
          flowIntentStore.set(intent)
          if (standalone) {
            await prepareIntent(intent)
            const workspace = await createWorkspace({ path: target })
            await promoteWorkspace(workspace.workspaceId, intent)
            onCreated?.(workspace)
            onClose?.()
          } else {
            await prepareIntent(intent)
            onPicked(target)
          }
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : String(cause)
          setError(message)
          onError?.(message)
        } finally {
          setLocalBusy(false)
        }
      }

      const confirm = async () => {
        if (inspection === null) return
        const base = { mode: 'cloud', path: pathValue }
        const repoIntent = repo => ({
          ...base,
          create: false,
          localOnly: false,
          repoUrl: repo.cloneUrl ?? repo.url ?? '',
          repoFullName: repo.fullName ?? '',
          repoName: repo.name ?? '',
          origin: repo.createdByPlugin === true ? 'created' : 'adopted',
        })
        if (inspection.hasGit === true) {
          if (choice === 'adopt' && inspection.remoteUrl) {
            await finish({ ...base, create: false, localOnly: false, repoUrl: inspection.remoteUrl, origin: 'adopted' }, pathValue)
          } else if (choice === 'local') {
            await finish({ ...base, create: false, localOnly: true, origin: 'adopted' }, pathValue)
          } else if (choice === 'repo' && selectedRepo !== null) {
            await finish(repoIntent(selectedRepo), pathValue)
          } else {
            await finish({ ...base, create: true, localOnly: false, origin: 'created' }, pathValue)
          }
          return
        }
        if (choice === 'repo') {
          if (selectedRepo === null) {
            setStep('repos')
            return
          }
          await finish(repoIntent(selectedRepo), pathValue)
          return
        }
        if (choice === 'manual') {
          if (manualUrl.trim() === '') {
            setError(t('modal.linkRepoManual'))
            return
          }
          await finish({ ...base, create: false, localOnly: false, repoUrl: manualUrl.trim(), origin: 'adopted' }, pathValue)
          return
        }
        if (choice === 'local') {
          await finish({ ...base, create: false, localOnly: true, origin: 'adopted' }, pathValue)
          return
        }
        await finish({ ...base, create: true, localOnly: false, origin: 'created' }, pathValue)
      }

      const filteredRepos = repos.items.filter(repo => {
        const query = repoQuery.trim().toLowerCase()
        if (query === '') return true
        return `${repo.fullName} ${repo.name}`.toLowerCase().includes(query)
      })

      const option = (value, label, description) => h('button', {
        key: value,
        type: 'button',
        className: `wc-flow-option ${choice === value ? 'wc-flow-option-active' : ''}`,
        disabled: working,
        onClick: () => { setChoice(value); setError(null) },
      },
        h('span', { className: 'wc-flow-option-title' }, label),
        description ? h('span', { className: 'wc-flow-option-desc' }, description) : null,
      )

      const stepType = h('div', { className: 'wc-flow-step' },
        h('div', { className: 'wc-flow-step-title' }, t('flow.subtitle')),
        h('div', { className: 'wc-flow-options' },
          h('button', {
            type: 'button',
            className: `wc-flow-card ${mode === 'normal' ? 'wc-flow-card-active' : ''}`,
            disabled: working,
            onClick: () => setMode('normal'),
          },
            h('span', { className: 'wc-flow-card-icon' }, h(FolderIcon, { size: 20 })),
            h('span', { className: 'wc-flow-card-title' }, t('flow.normal')),
            h('span', { className: 'wc-flow-card-desc' }, t('flow.normalDesc')),
          ),
          h('button', {
            type: 'button',
            className: `wc-flow-card ${mode === 'cloud' ? 'wc-flow-card-active' : ''}`,
            disabled: working,
            onClick: () => setMode('cloud'),
          },
            h('span', { className: 'wc-flow-card-icon' }, h(CloudIcon, { size: 20 })),
            h('span', { className: 'wc-flow-card-title' }, t('flow.cloud')),
            h('span', { className: 'wc-flow-card-desc' }, t('flow.cloudDesc')),
          ),
        ),
      )

      const stepPick = h('div', { className: 'wc-flow-step' },
        h('div', { className: 'wc-flow-step-title' }, mode === 'normal' ? t('flow.normal') : t('flow.cloud')),
        h('div', { className: 'wc-flow-note' }, t('flow.choose')),
        h(TextButton, { tone: 'primary', disabled: working, onClick: () => { void pick(mode) } },
          h(FolderIcon, { size: 14 }), working ? t('flow.picking') : t('flow.choose')),
      )

      const inspectionView = inspection === null ? null : h('div', { className: 'wc-flow-inspect' },
        h('div', { className: 'wc-flow-kv' }, h('span', null, t('flow.inspectTitle')), h('span', { className: 'wc-flow-path' }, pathValue)),
        h('div', { className: 'wc-flow-kv' }, h('span', null, inspection.hasGit ? t('flow.hasGit') : t('flow.noGit')), h('span', null, inspection.empty ? t('flow.empty') : t('flow.nonEmpty'))),
        inspection.remoteUrl ? h('div', { className: 'wc-flow-kv' }, h('span', null, t('calendar.drawer.repo')), h('span', { className: 'wc-flow-path' }, inspection.remoteUrl)) : h('div', { className: 'wc-flow-note' }, t('flow.noRemote')),
      )

      const stepInspect = h('div', { className: 'wc-flow-step' },
        inspectionView,
        inspection?.hasGit === true
          ? h('div', { className: 'wc-flow-options' },
            inspection.remoteUrl
              ? option('adopt', t('flow.useExisting'), inspection.remoteUrl)
              : h(React.Fragment, null,
                selectedRepo ? option('repo', t('flow.useExisting'), `${selectedRepo.fullName ?? selectedRepo.name ?? ''}`) : null,
                option('create', t('flow.createNew')),
                option('local', t('flow.localOnly')),
              ),
          )
          : h('div', { className: 'wc-flow-options' },
            h('div', { className: 'wc-flow-section-title' }, t('flow.linkTitle')),
            h('div', { className: 'wc-flow-note' }, t('flow.linkDesc')),
            option('repo', t('flow.useExisting'), selectedRepo ? `${selectedRepo.fullName ?? selectedRepo.name ?? ''}` : t('flow.linkTitle')),
            option('manual', t('flow.manual')),
            option('create', t('flow.createNew')),
            option('local', t('flow.localOnly')),
          ),
      )

      const stepRepos = h('div', { className: 'wc-flow-step' },
        h('div', { className: 'wc-flow-step-title' }, t('flow.linkTitle')),
        h('input', {
          className: 'wc-input',
          type: 'search',
          value: repoQuery,
          placeholder: t('flow.repoSearch'),
          onChange: event => setRepoQuery(event.target.value),
        }),
        repos.status === 'loading' ? h('div', { className: 'wc-flow-note' }, t('flow.reposLoading')) : null,
        repos.error ? h('div', { className: 'wc-flow-error' }, t('flow.reposError', { message: repos.error })) : null,
        repos.status === 'ready' && filteredRepos.length === 0 ? h('div', { className: 'wc-flow-note' }, t('flow.reposEmpty')) : null,
        h('div', { className: 'wc-flow-repos' },
          filteredRepos.slice(0, 60).map(repo => h('button', {
            key: repo.fullName,
            type: 'button',
            className: `wc-flow-repo ${selectedRepo?.fullName === repo.fullName ? 'wc-flow-repo-active' : ''}`,
            onClick: () => { setSelectedRepo(repo); setChoice('repo'); setStep('inspect'); setError(null) },
          },
            h('span', { className: 'wc-flow-repo-name' }, repo.fullName),
            repo.private ? h('span', { className: 'wc-badge wc-badge-archived' }, t('gitmap.repo.private')) : null,
            repo.createdByPlugin ? h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.repo.plugin')) : null,
          )),
        ),
      )

      const stepManual = h('div', { className: 'wc-flow-step' },
        h('div', { className: 'wc-flow-step-title' }, t('flow.manual')),
        h('input', {
          className: 'wc-input',
          value: manualUrl,
          placeholder: 'https://github.com/owner/repo.git',
          onChange: event => setManualUrl(event.target.value),
        }),
      )

      const body = step === 'type' ? stepType
        : step === 'pick' ? stepPick
          : step === 'repos' ? stepRepos
            : step === 'manual' ? stepManual
              : stepInspect

      const footer = h(React.Fragment, null,
        h(TextButton, { onClick: close, disabled: working }, t('flow.cancel')),
        step !== 'type' && step !== 'pick' ? h(TextButton, { onClick: () => { setStep('type'); setError(null) }, disabled: working }, t('flow.back')) : null,
        step === 'type'
          ? h(TextButton, { tone: 'primary', disabled: working, onClick: () => setStep('pick') }, t('flow.next'))
          : step === 'pick'
            ? h(TextButton, { tone: 'primary', disabled: working, onClick: () => { void pick(mode) } }, t('flow.next'))
            : step === 'repos'
              ? h(TextButton, { tone: 'primary', disabled: working || selectedRepo === null, onClick: () => { setStep('inspect') } }, t('flow.next'))
              : step === 'manual'
                ? h(TextButton, { tone: 'primary', disabled: working || manualUrl.trim() === '', onClick: () => { setChoice('manual'); setStep('inspect') } }, t('flow.next'))
                : h(TextButton, { tone: 'primary', disabled: working, onClick: () => { void confirm() } },
                  working ? h(Spinner, { size: 12 }) : null,
                  working ? t('flow.preparing') : t('flow.confirm')),
      )

      return h(Portal, null,
        h('div', { className: 'wc-modal-backdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget && !working) close() } },
          h('div', { className: 'wc-modal wc-flow-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('flow.title') },
            h('div', { className: 'wc-modal-head' },
              h('div', null,
                h('div', { className: 'wc-modal-title' }, t('flow.title')),
                h('div', { className: 'wc-modal-desc' }, mode === 'normal' ? t('flow.normalDesc') : t('flow.cloudDesc')),
              ),
              h(IconButton, { label: t('flow.cancel'), onClick: close, disabled: working }, h(CloseIcon, { size: 14 })),
            ),
            h('div', { className: 'wc-modal-body' },
              body,
              error ? h('div', { className: 'wc-flow-error' }, error) : null,
              working ? h('div', { className: 'wc-flow-working' }, h(Spinner, { size: 16 }), h('span', null, standalone ? t('flow.creating') : t('flow.preparing'))) : null,
            ),
            h('div', { className: 'wc-modal-foot' }, footer),
          ),
        ),
      )
    }

    function LinkRepoModal({ t, open, workspace, repos, loading, error, busy, onConfirm, onClose }) {
      const [query, setQuery] = React.useState('')
      const [manual, setManual] = React.useState('')
      const [selected, setSelected] = React.useState(null)
      React.useEffect(() => {
        if (!open) return
        setQuery('')
        setManual('')
        setSelected(null)
      }, [open])
      if (!open) return null
      const filtered = (repos ?? []).filter(repo => {
        const value = query.trim().toLowerCase()
        if (value === '') return true
        return `${repo.fullName} ${repo.name}`.toLowerCase().includes(value)
      })
      const confirm = () => {
        if (manual.trim() !== '') {
          onConfirm({ url: manual.trim(), fullName: '', name: '', origin: 'adopted' })
          return
        }
        if (selected !== null) {
          onConfirm({
            url: selected.cloneUrl,
            fullName: selected.fullName,
            name: selected.name,
            origin: selected.createdByPlugin === true ? 'created' : 'adopted',
          })
        }
      }
      const canConfirm = !busy && (manual.trim() !== '' || selected !== null)
      const linkHasGit = workspace?.git?.hasGit ?? workspace?.hasGit
      const linkEmpty = workspace?.git?.empty ?? workspace?.empty
      return h(Portal, null,
        h('div', { className: 'wc-modal-backdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget && !busy) onClose?.() } },
          h('div', { className: 'wc-modal wc-flow-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('modal.linkRepo') },
            h('div', { className: 'wc-modal-head' },
              h('div', null,
                h('div', { className: 'wc-modal-title' }, t('modal.linkRepo')),
                h('div', { className: 'wc-modal-desc' }, t('modal.linkRepoDesc', { name: workspace?.title ?? '' })),
              ),
              h(IconButton, { label: t('modal.close'), onClick: onClose, disabled: busy }, h(CloseIcon, { size: 14 })),
            ),
            h('div', { className: 'wc-modal-body' },
              linkHasGit === true && linkEmpty === false ? h('div', { className: 'wc-banner' }, t('modal.linkRepoWarn')) : null,              h('input', {
                className: 'wc-input', type: 'search', value: query,
                placeholder: t('flow.repoSearch'),
                onChange: event => setQuery(event.target.value),
              }),
              loading ? h('div', { className: 'wc-flow-note' }, t('flow.reposLoading')) : null,
              error ? h('div', { className: 'wc-flow-error' }, t('flow.reposError', { message: error })) : null,
              !loading && filtered.length === 0 ? h('div', { className: 'wc-flow-note' }, t('modal.linkRepoNone')) : null,
              h('div', { className: 'wc-flow-repos' },
                filtered.slice(0, 80).map(repo => h('button', {
                  key: repo.fullName,
                  type: 'button',
                  className: `wc-flow-repo ${selected?.fullName === repo.fullName ? 'wc-flow-repo-active' : ''}`,
                  onClick: () => { setSelected(repo); setManual('') },
                },
                  h('span', { className: 'wc-flow-repo-name' }, repo.fullName),
                  repo.private ? h('span', { className: 'wc-badge wc-badge-archived' }, t('gitmap.repo.private')) : null,
                  repo.createdByPlugin ? h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.repo.plugin')) : null,
                )),
              ),
              h('div', { className: 'wc-flow-section-title' }, t('modal.linkRepoManual')),
              h('input', {
                className: 'wc-input', value: manual,
                placeholder: 'https://github.com/owner/repo.git',
                onChange: event => { setManual(event.target.value); setSelected(null) },
              }),
            ),
            h('div', { className: 'wc-modal-foot' },
              h(TextButton, { onClick: onClose, disabled: busy }, t('modal.cancel')),
              h(TextButton, { tone: 'primary', disabled: !canConfirm, onClick: confirm },
                busy ? h(Spinner, { size: 12 }) : null,
                busy ? t('modal.linkRepoBusy') : t('modal.linkRepoConfirm')),
            ),
          ),
        ),
      )
    }

    /** Position a workspace menu in the viewport, flipping it above the trigger when needed. */
    function fixedMenuStyle(rect) {
      const width = Math.min(200, Math.max(170, window.innerWidth - 24))
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
      const style = { left: `${left}px`, width: `${width}px` }
      const spaceBelow = window.innerHeight - rect.bottom
      const spaceAbove = rect.top
      if (spaceBelow < 280 && spaceAbove > spaceBelow) style.bottom = `${window.innerHeight - rect.top + 4}px`
      else style.top = `${rect.bottom + 4}px`
      return style
    }

    function WorkspaceBrowser(props) {
      try {
        return WorkspaceBrowserInner(props)
      } catch (error) {
        reportClientDiagnostic(`browser-render-error: renderSlot=${typeof props.renderSlot}; keys=${Object.keys(props).join(',')}; ${String(error?.stack ?? error)}`)
        return h('div', { className: 'wc-browser' },
          h('div', { className: 'wc-banner wc-banner-error' }, `${String(error?.message ?? error)}`),
        )
      }
    }

    function WorkspaceBrowserInner(props) {
      const {
        wide, expandSidebar, useWorkspaces, useSessions, useSessionStatus, usePanelInfo, useContextMenu,
        renderSlot, renderFactorySlot,
        useSectionScroller, useDirectoryFlow, t,
        openTask, startSession, createWorkspace, renameWorkspace, deleteWorkspace,
        archiveWorkspace, restoreWorkspace, syncWorkspace, syncStart, openVscode, selectCalendar, selectGitmap, refresh,
        promoteWorkspace, demoteWorkspace, linkWorkspace, cloudRepos,
        archiveTask, restoreTask,
        deleteTask, cleanupWorkspace, deleteCloudWorkspace, taskDeleteInfo,
        pickDirectory, inspectPath, prepareIntent, retryPrepare,
        completeTask, archiveTaskFinal, archiveWorkspaceFinal, setAutoReview, enableTaskBranches,
      } = props
      // A replacing occupant of a single slot does not own the shipped entry's
      // child-slot declarations, so the renderer may not provide renderSlot.
      // Fall back to direct rendering for the parts this plugin owns.
      const renderSlotSafe = typeof renderSlot === 'function' ? renderSlot : () => null
      const contextMenu = typeof useContextMenu === 'function' ? useContextMenu() : undefined
      const sessionTriggerProps = (sessionId, displayTitle) => {
        const trigger = contextMenu?.getTriggerProps?.({ kind: 'session', value: { sessionId, displayTitle } })
        return trigger ?? {}
      }
      const workspaceSnapshot = useWorkspaces(snapshot => snapshot)
      const sessionList = useSessions(snapshot => snapshot)
      const sessionStatus = typeof useSessionStatus === 'function' ? useSessionStatus(snapshot => snapshot) : undefined
      const activePanel = usePanelInfo(info => info.activePanelId)
      const calendar = useStore(stateStore)
      const selection = useStore(selectionStore)
      const flowAvailable = useDirectoryFlow(occupied => occupied)
      const [query, setQuery] = React.useState('')
      const [browserTab, setBrowserTab] = React.useState('unarchived')
      const [expanded, setExpanded] = React.useState({})
      const [flow, setFlow] = React.useState({ open: false, busy: false })
      const [menu, setMenu] = React.useState(null)
      const [modal, setModal] = React.useState(null)
      const [branchTarget, setBranchTarget] = React.useState(null)
      const [linkTarget, setLinkTarget] = React.useState(null)
      const [linkRepos, setLinkRepos] = React.useState({ loading: false, items: [], error: null })
      const [busy, setBusy] = React.useState(null)
      const [syncPending, setSyncPending] = React.useState({})
      const [draft, setDraft] = React.useState('')
      const sectionScroller = useSectionScroller?.()
      const hostById = React.useMemo(() => {
        const map = new Map()
        for (const item of calendar.data?.workspaces ?? []) map.set(item.workspaceId, item)
        return map
      }, [calendar.data])
      const temporaryRestored = useStore(temporaryRestoreStore)
      const archivedSet = React.useMemo(() => {
        const set = new Set(workspaceSnapshot.archivedSessionIds)
        // A task temporarily restored only for viewing still belongs in the
        // archived list, so it does not appear to move when the user opens it.
        if (temporaryRestored !== null) set.add(temporaryRestored)
        return set
      }, [workspaceSnapshot.archivedSessionIds, temporaryRestored])
      const currentSessionId = React.useMemo(() => {
        return Object.values(sessionList.byId).find(session => (session.retainedBy?.mainView ?? 0) > 0)?.id
      }, [sessionList.byId])
      React.useEffect(() => {
        if (currentSessionId === undefined) return
        const workspace = workspaceSnapshot.items.find(item => item.sessionIds.includes(currentSessionId))
        if (workspace === undefined) return
        setExpanded(current => current[workspace.workspaceId] ? current : { ...current, [workspace.workspaceId]: true })
      }, [currentSessionId, workspaceSnapshot.items])
      React.useEffect(() => {
        if (modal?.kind === 'rename') setDraft(modal.title)
        else if (modal?.kind === 'branch') setDraft(modal.branch ?? '')
        else setDraft('')
      }, [modal])

      const workspaces = workspaceSnapshot.items
      const normalizedQuery = query.trim().toLowerCase()
      const filtered = workspaces.filter(workspace => {
        if (normalizedQuery === '') return true
        if (workspace.title.toLowerCase().includes(normalizedQuery)) return true
        if (workspace.path.toLowerCase().includes(normalizedQuery)) return true
        return workspace.sessionIds.some(sessionId => {
          const summary = sessionList.byId[sessionId]
          return (summary?.displayTitle ?? '').toLowerCase().includes(normalizedQuery)
        })
      })
      const isWorkspaceArchived = workspace => {
        const host = hostById.get(workspace.workspaceId)
        return host?.archivedAt !== undefined && host?.archivedAt !== null
      }
      const unarchivedFiltered = filtered.filter(workspace => !isWorkspaceArchived(workspace))
      const archivedFiltered = filtered.filter(workspace => isWorkspaceArchived(workspace))
      const archivedTaskGroups = unarchivedFiltered.flatMap(workspace => {
        const host = hostById.get(workspace.workspaceId)
        const tasks = host?.tasks ?? workspace.sessionIds.map(sessionId => ({
          sessionId,
          createdAt: null,
          branch: null,
          archived: archivedSet.has(sessionId),
        }))
        const archived = tasks.filter(task => archivedSet.has(task.sessionId))
        return archived.length === 0 ? [] : [{ workspace, tasks: archived }]
      })

      const openWorkspaceModal = (kind, workspaceId, title) => setModal({ kind, workspaceId, title })
      const openTaskDeleteModal = (sessionId, title) => setModal({ kind: 'deleteTask', sessionId, title })
      const openCleanupModal = (workspaceId, title) => setModal({ kind: 'cleanup', workspaceId, title })
      const openCloudDeleteModal = (workspaceId, title, taskCount) => setModal({ kind: 'deleteCloudWorkspace', workspaceId, title, taskCount })
      const runAction = async (key, operation) => {
        setBusy(key)
        try { await operation() } finally { setBusy(current => current === key ? null : current) }
      }
      const openDirectory = workspaceId => {
        void api('open-directory', { workspaceId }).then(() => notify(t('toast.directoryOpened'))).catch(error => {
          notify(t('toast.directoryOpenFailed', { message: error instanceof Error ? error.message : String(error) }), 'error')
        })
      }
      const runSetAutoReview = async (workspaceId, enabled) => {
        await runAction(`autoReview:${workspaceId}`, async () => {
          try {
            await setAutoReview(workspaceId, enabled)
            notify(t('workspace.autoReviewUpdated'))
            void refresh()
          } catch (error) { showError(error) }
        })
      }
      const runEnableTaskBranches = async workspaceId => {
        await runAction(`taskBranches:${workspaceId}`, async () => {
          const go = async initialize => {
            try {
              await enableTaskBranches(workspaceId, { initialize })
              notify(t('workspace.taskBranchesEnabled'))
              void refresh()
            } catch (error) {
              if (!initialize && String(error?.code ?? '').endsWith('not_git_repo') && window.confirm(t('workspace.enableTaskBranchesInit'))) {
                await go(true)
                return
              }
              showError(error)
            }
          }
          await go(false)
        })
      }
      const runCompleteTask = async sessionId => {
        await runAction(`complete:${sessionId}`, async () => {
          try {
            const preview = await completeTask(sessionId, { dryRun: true })
            if (preview?.dirty && !window.confirm(t('task.completeDirty', { files: (preview.files ?? []).slice(0, 12).join(', ') }))) return
            const result = await completeTask(sessionId, { confirmDirty: true })
            if (result?.alreadyCompleted) notify(t('task.completedAlreadyToast'))
            else if (result?.reviewError) notify(t('task.completedNoReviewToast', { message: result.reviewError }), 'error')
            else notify(t('task.completedToast'))
            void refresh()
          } catch (error) { showError(error) }
        })
      }
      const runArchiveTaskFinal = async sessionId => {
        await runAction(`archiveFinal:${sessionId}`, async () => {
          try {
            await archiveTaskFinal(sessionId)
            notify(t('task.archiveFinalToast'))
            await refresh()
          } catch (error) { showError(error) }
        })
      }
      const runArchiveWorkspaceFinal = async workspaceId => {
        if (!window.confirm(t('workspace.finalizeArchiveConfirm'))) return
        await runAction(`archiveWorkspaceFinal:${workspaceId}`, async () => {
          try {
            await archiveWorkspaceFinal(workspaceId)
            notify(t('workspace.finalizeArchiveDone'))
            await refresh()
          } catch (error) { showError(error) }
        })
      }
      const handleAdd = () => {
        if (!flowAvailable) {
          notify(t('browser.add'), 'error')
          return
        }
        setFlow({ open: true, busy: false })
      }
      const flowOwner = {
        open: flow.open,
        busy: flow.busy,
        onPicked: path => {
          setFlow({ open: true, busy: true })
          const intent = flowIntentStore.getSnapshot()
          void createWorkspace({ path }).then(async workspace => {
            try {
              if (intent !== null && intent.mode === 'cloud') {
                await api('promote', {
                  workspaceId: workspace.workspaceId,
                  create: intent.create ? '1' : undefined,
                  localOnly: intent.localOnly ? '1' : undefined,
                  repoUrl: intent.repoUrl ?? undefined,
                  repoFullName: intent.repoFullName ?? undefined,
                  repoName: intent.repoName ?? undefined,
                  origin: intent.origin ?? undefined,
                })
              } else {
                await api('ensure', { workspaceId: workspace.workspaceId })
              }
            } catch (error) { showError(error, `${t('toast.addFailed')}: `) }
            flowIntentStore.set(null)
            setFlow({ open: false, busy: false })
            notify(t('toast.added'))
            void refresh()
          }).catch(error => {
            flowIntentStore.set(null)
            setFlow({ open: false, busy: false })
            showError(error, `${t('toast.addFailed')}: `)
          })
        },
        onCancel: () => setFlow({ open: false, busy: false }),
        onError: message => {
          setFlow({ open: false, busy: false })
          notify(`${t('toast.addFailed')}: ${message}`, 'error')
        },
      }

      const runPromote = async (workspaceId, intent) => {
        await runAction(`promote:${workspaceId}`, async () => {
          try {
            const result = await promoteWorkspace(workspaceId, intent)
            setModal(null)
            notify(t('toast.promoted'))
            if (result?.error) notify(`${t('toast.promoteFailed', { message: result.error })}`, 'error')
            void refresh()
          } catch (error) { showError(error, `${t('toast.promoteFailed')}: `) }
        })
      }

      const runDemote = async workspaceId => {
        await runAction(`demote:${workspaceId}`, async () => {
          try {
            const result = await demoteWorkspace(workspaceId, { deleteRepo: true })
            setModal(null)
            if (result?.deleteError) notify(t('toast.repoDeleteFailed', { message: result.deleteError }), 'error')
            else notify(t('toast.demoted'))
            void refresh()
          } catch (error) { showError(error, `${t('toast.demoteFailed')}: `) }
        })
      }

      const openLink = workspace => {
        const host = hostById.get(workspace.workspaceId)
        setLinkTarget(host ?? workspace)
        setLinkRepos({ loading: true, items: [], error: null })
        void cloudRepos().then(result => {
          setLinkRepos({ loading: false, items: result?.repos ?? [], error: result?.error ?? null })
        }).catch(error => {
          setLinkRepos({ loading: false, items: [], error: error instanceof Error ? error.message : String(error) })
        })
      }

      const runLink = async repo => {
        if (linkTarget === null) return
        await runAction(`link:${linkTarget.workspaceId}`, async () => {
          try {
            await linkWorkspace(linkTarget.workspaceId, repo)
            setLinkTarget(null)
            notify(t('toast.linked'))
            void refresh()
          } catch (error) { showError(error, `${t('toast.linkFailed')}: `) }
        })
      }

      const modalHost = modal === null ? undefined : hostById.get(modal.workspaceId)
      const modalRemote = modalHost?.git?.remoteUrl

      const handleVscode = async params => {
        try {
          await openVscode(params)
          notify(t('toast.vscodeOpened'))
        } catch (error) {
          if (error?.code === 'vscode-not-installed') {
            vscodeMissingStore.set({ open: true, message: error.message })
          } else {
            showError(error, `${t('toast.vscodeFailed')}: `)
          }
        }
      }

      const renderTask = (workspace, sessionId, hostTask) => {
        const summary = sessionList.byId[sessionId]
        const title = summary?.displayTitle || summary?.title || t('task.untitled')
        const archived = archivedSet.has(sessionId)
        const managed = hostById.get(workspace.workspaceId)?.managed === true
        const trackedTask = hostTask?.taskId !== undefined && hostTask?.taskId !== null
        const taskPhase = hostTask?.phase ?? 'active'
        const review = hostTask?.review ?? null
        const reviewLabel = review === null || review === undefined
          ? null
          : review.state === 'open' ? t('task.reviewOpen')
            : review.state === 'merged' ? t('task.reviewMerged')
              : review.state === 'closed' ? t('task.reviewClosed')
                : t('task.reviewUnknown')
        const reviewBadge = trackedTask && taskPhase === 'completed'
          ? (review !== null && review !== undefined
            ? h('a', {
              className: `wc-badge wc-badge-review wc-badge-review-${review.state ?? 'unknown'}`,
              href: review.url ?? undefined, target: '_blank', rel: 'noreferrer',
              onClick: event => event.stopPropagation(),
              title: t('task.reviewOpenLink'),
            }, reviewLabel)
            : h('span', { className: 'wc-badge wc-badge-review', title: hostTask?.reviewError ?? '' }, hostTask?.reviewError ? t('task.reviewFailed') : t('task.reviewPending')))
          : null
        const prepare = hostTask?.prepare
        const preparing = prepare?.status === 'queued' || prepare?.status === 'running'
        const prepareLabel = preparing
          ? t('task.prepare')
          : prepare?.status === 'failed'
            ? t('task.prepareFailed')
            : prepare?.status === 'cancelled'
              ? t('task.prepareCancelled')
              : null
        const status = sessionStatus?.get(sessionId)
        const running = status?.running === true || (status?.running === undefined && summary?.running === true)
        const completedUnread = status?.completionUnread === true
        const pending = status?.pendingInteraction !== undefined && status?.pendingInteraction !== null
        const leading = archived
          ? null
          : pending
            ? h('span', { className: 'wc-dot wc-dot-pending', title: t('task.statusPending') })
            : running
              ? h('span', { className: 'wc-dot wc-dot-running', title: t('task.statusRunning') })
              : completedUnread
                ? h('span', { className: 'wc-dot wc-dot-done', title: t('task.statusDone') })
                : renderSlotSafe('sidebar.session.row.leading', { sessionId })
        return h('div', {
          key: sessionId,
          ...sessionTriggerProps(sessionId, title),
          className: `wc-task ${archived ? 'wc-task-archived' : ''}`,
          role: 'treeitem',
          'aria-selected': currentSessionId === sessionId,
          onClick: () => { void openTask(sessionId, archived) },
        },
          h('span', { className: 'wc-task-leading' }, leading),
          h('span', { className: 'wc-task-title' }, title),
          h('span', { className: 'wc-task-trailing' },
            prepareLabel !== null
              ? h('span', {
                className: `wc-badge ${prepare?.status === 'failed' ? 'wc-badge-error' : preparing ? 'wc-badge-prep' : 'wc-badge-archived'}`,
                title: prepare?.error ?? prepareLabel,
              }, prepareLabel)
              : null,
            reviewBadge,
            renderSlotSafe('sidebar.session.row.trailing', { sessionId }),
          ),
          h('span', { className: 'wc-task-actions', onClick: event => { event.stopPropagation() } },
            renderFactorySlot('contextMenu.button', {
              target: { kind: 'session', value: { sessionId, displayTitle: title } },
              label: t('task.menu'),
              className: 'wc-icon-btn',
            }),
            trackedTask && taskPhase === 'active' && !archived
              ? h(IconButton, {
                label: t('task.complete'),
                disabled: busy === `complete:${sessionId}` || preparing,
                onClick: () => { void runCompleteTask(sessionId) },
              }, h(CheckIcon, { size: 15 }))
              : null,
            trackedTask && taskPhase === 'completed' && !archived
              ? h(IconButton, {
                label: t('task.archiveFinal'),
                disabled: busy === `archiveFinal:${sessionId}`,
                onClick: () => { void runArchiveTaskFinal(sessionId) },
              }, h(ArchiveIcon, { size: 15 }))
              : null,
            typeof renderSlot === 'function'
              ? renderSlot('sidebar.workspaces.session.row.action', { sessionId, displayTitle: title })
              : h(React.Fragment, null,
                h(IconButton, {
                  label: archived ? t('calendar.drawer.restoreTask') : t('task.hide'),
                  onClick: () => {
                    const operation = archived ? restoreTask(sessionId) : archiveTask(sessionId)
                    void operation.then(() => {
                      notify(t(archived ? 'toast.taskRestored' : 'toast.taskHidden'))
                      void refresh()
                    }).catch(error => showError(error))
                  },
                }, h(ArchiveIcon, { size: 15 })),
                h(IconButton, {
                  label: `${t('task.vscode')}: ${title}`,
                  disabled: preparing,
                  onClick: () => { void handleVscode({ sessionId }) },
                }, h(VscodeIcon, { size: 15 })),
              ),
            archived && managed
              ? h(IconButton, {
                label: t('task.delete'),
                onClick: () => openTaskDeleteModal(sessionId, title),
              }, h(TrashIcon, { size: 15 }))
              : null,
          ),
          h('span', { className: 'wc-task-hover' }, renderSlotSafe('sidebar.session.row.hover', { sessionId })),
        )
      }

      const renderWorkspace = (workspace, taskMode = 'unarchived') => {
        const host = hostById.get(workspace.workspaceId)
        const expandedHere = expanded[workspace.workspaceId] ?? false
        const workspaceArchived = host?.archivedAt !== undefined && host?.archivedAt !== null
        const syncing = syncPending[workspace.workspaceId] === true || (host?.background ?? []).some(task => task.kind === 'sync' && (task.status === 'queued' || task.status === 'running'))
        const rawTasks = (host?.tasks ?? workspace.sessionIds.map(sessionId => ({
          sessionId,
          createdAt: null,
          branch: null,
          archived: archivedSet.has(sessionId),
        }))).filter(task => {
          const archived = archivedSet.has(task.sessionId)
          if (taskMode === 'all') return true
          if (taskMode === 'archived') return archived
          return !archived
        })
        // Running tasks stay pinned at the top; the rest follow the latest
        // activity time, matching the shipped browser instead of creation time.
        const tasks = rawTasks.map(task => {
          const summary = sessionList.byId[task.sessionId]
          const status = sessionStatus?.get(task.sessionId)
          const running = status?.running === true || (status?.running === undefined && summary?.running === true)
          const updatedAt = summary?.updatedAt ?? task.updatedAt ?? task.createdAt ?? null
          const updatedMs = typeof updatedAt === 'number' ? updatedAt : (Date.parse(updatedAt) || 0)
          return { ...task, running, updatedMs }
        }).sort((left, right) => {
          if (left.running !== right.running) return left.running ? -1 : 1
          return right.updatedMs - left.updatedMs
        })
        const archived = workspaceArchived
        return h('div', { key: workspace.workspaceId, className: 'wc-workspace' },
          h('div', {
            className: `wc-workspace-row ${expandedHere ? 'wc-workspace-open' : ''} ${syncing ? 'wc-workspace-syncing' : ''} ${host?.managed === true ? 'wc-workspace-row-managed' : ''}`,
            role: 'treeitem',
            'aria-expanded': expandedHere,
            onClick: () => setExpanded(current => ({ ...current, [workspace.workspaceId]: !expandedHere })),
          },
            h(IconButton, {
              label: expandedHere ? t('workspace.collapse') : t('workspace.expand'),
              onClick: () => setExpanded(current => ({ ...current, [workspace.workspaceId]: !expandedHere })),
            }, h(ChevronIcon, { size: 14, open: expandedHere })),
            h('span', {
              className: 'wc-folder',
              role: 'img',
              'aria-label': host?.managed === true ? t('browser.managed') : t('browser.regular'),
              title: host?.managed === true ? t('browser.managed') : t('browser.regular'),
            }, host?.managed === true ? h(FishIcon, { size: 15 }) : h(FolderIcon, { size: 15 })),
            h('span', { className: 'wc-workspace-title' }, workspace.title),
            archived ? h('span', { className: 'wc-badge wc-badge-archived' }, t('workspace.archived')) : null,
            host?.pathMissing ? h('span', { className: 'wc-badge wc-badge-error' }, t('workspace.missing')) : null,
            h('span', { className: 'wc-workspace-actions', onClick: event => { event.stopPropagation() } },
              h(IconButton, {
                label: t('workspace.newTask'),
                onClick: () => startSession(workspace.workspaceId),
              }, h(PlusIcon, { size: 15 })),
              h(IconButton, {
                label: t('workspace.vscode'),
                onClick: () => { void handleVscode({ workspaceId: workspace.workspaceId }) },
              }, h(VscodeIcon, { size: 15 })),
              h(IconButton, {
                label: t('workspace.menu'),
                onClick: event => {
                  event.stopPropagation()
                  if (menu?.workspaceId === workspace.workspaceId) { setMenu(null); return }
                  const rect = event.currentTarget.getBoundingClientRect()
                  setMenu({
                    workspaceId: workspace.workspaceId,
                    rect: { right: rect.right, bottom: rect.bottom, top: rect.top },
                  })
                },
              }, h(MoreIcon, { size: 15 })),
            ),
          ),
          menu?.workspaceId === workspace.workspaceId ? h(Portal, null,
            h('div', { className: 'wc-menu-backdrop', onClick: () => setMenu(null) }),
            h('div', { className: 'wc-menu wc-menu-fixed', style: fixedMenuStyle(menu.rect), role: 'menu', onClick: event => event.stopPropagation() },
              h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openDirectory(workspace.workspaceId) } },
                h(FolderIcon, { size: 14 }), t('workspace.openDirectory')),
              host?.managed === true
                ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); void runSetAutoReview(workspace.workspaceId, !host.autoReviewEnabled) } },
                  h(CheckIcon, { size: 14 }), t(host.autoReviewEnabled ? 'workspace.autoReviewOn' : 'workspace.autoReviewOff'))
                : null,
              host?.managed !== true && host?.taskBranches !== true
                ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); void runEnableTaskBranches(workspace.workspaceId) } },
                  h(BranchIcon, { size: 14 }), t('workspace.enableTaskBranches'))
                : null,
              h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openWorkspaceModal('rename', workspace.workspaceId, workspace.title) } },
                h(EditIcon, { size: 14 }), t('workspace.rename')),
              h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); void handleVscode({ workspaceId: workspace.workspaceId }) } },
                h(VscodeIcon, { size: 14 }), t('workspace.vscode')),
              !archived && (host?.managed === true || host?.taskBranches === true)
                ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); void runArchiveWorkspaceFinal(workspace.workspaceId) } },
                  h(ArchiveIcon, { size: 14 }), t('workspace.finalizeArchive'))
                : null,
              archived && host?.lifecycle !== 'archived'
                ? h('button', {
                  type: 'button', className: 'wc-menu-item', disabled: busy === `restore:${workspace.workspaceId}`,
                  onClick: () => {
                    setMenu(null)
                    void runAction(`restore:${workspace.workspaceId}`, async () => {
                      try {
                        const result = await restoreWorkspace(workspace.workspaceId)
                        if (result.failures?.length > 0) notify(t('toast.restoreFailed', { n: result.failures.length }), 'error')
                        else notify(t('toast.restored'))
                        void refresh()
                      } catch (error) { showError(error) }
                    })
                  },
                }, h(ArchiveIcon, { size: 14 }), t('workspace.restore'))
                : archived
                  ? null
                  : h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openWorkspaceModal('archive', workspace.workspaceId, workspace.title) } },
                    h(ArchiveIcon, { size: 14 }), t('workspace.hide')),
              h('button', {
                type: 'button', className: 'wc-menu-item', disabled: syncing,
                onClick: () => {
                  setMenu(null)
                  setSyncPending(current => ({ ...current, [workspace.workspaceId]: true }))
                  window.setTimeout(() => {
                    setSyncPending(current => {
                      const next = { ...current }
                      delete next[workspace.workspaceId]
                      return next
                    })
                  }, 6_000)
                  void syncStart(workspace.workspaceId).then(result => {
                    notify(result?.alreadyRunning ? t('toast.syncAlreadyRunning') : t('toast.syncStarted'))
                    void refresh()
                  }).catch(error => {
                    setSyncPending(current => {
                      const next = { ...current }
                      delete next[workspace.workspaceId]
                      return next
                    })
                    showError(error, `${t('toast.syncFailed')}: `)
                  })
                },
              }, h(SyncIcon, { size: 14 }), t('workspace.sync')),
              host?.managed === true
                ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openWorkspaceModal('demote', workspace.workspaceId, workspace.title) } },
                  h(CloudIcon, { size: 14 }), t('browser.demote'))
                : h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openWorkspaceModal('promote', workspace.workspaceId, workspace.title) } },
                  h(CloudIcon, { size: 14 }), t('browser.promote')),
              host?.git?.remoteUrl === null || host?.git?.remoteUrl === undefined
                ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openLink(workspace) } },
                  h(LinkIcon, { size: 14 }), t('browser.linkRepo'))
                : null,
              host?.managed === true && (host?.tasks ?? []).some(task => task.archivedAt !== undefined && task.archivedAt !== null)
                ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openCleanupModal(workspace.workspaceId, workspace.title) } },
                  h(ArchiveIcon, { size: 14 }), t('browser.cleanupArchived'))
                : null,
              h('button', {
                type: 'button', className: 'wc-menu-item wc-menu-danger',
                onClick: () => {
                  setMenu(null)
                  if (host?.managed === true) openCloudDeleteModal(workspace.workspaceId, workspace.title, host.tasks?.length ?? 0)
                  else openWorkspaceModal('delete', workspace.workspaceId, workspace.title)
                },
              },
                h(TrashIcon, { size: 14 }), t('workspace.delete')),
            ),
          ) : null,
          expandedHere ? h('div', { className: 'wc-tasks', role: 'group' },
            tasks.length === 0
              ? h('div', { className: 'wc-tasks-empty' }, t('calendar.drawer.noTasks'))
              : tasks.map(task => renderTask(workspace, task.sessionId, task)),
          ) : null,
        )
      }

      if (!wide) {
        return h('div', { className: 'wc-rail' },
          h(IconButton, { label: t('browser.rail.calendar'), onClick: () => selectCalendar(null), className: 'wc-rail-btn' }, h(CalendarIcon, { size: 20 })),
          h(IconButton, { label: t('browser.rail.gitmap'), onClick: () => selectGitmap(null), className: 'wc-rail-btn' }, h(GitMapIcon, { size: 20 })),
          h(IconButton, { label: t('browser.rail.add'), onClick: () => { expandSidebar(); handleAdd() }, className: 'wc-rail-btn' }, h(PlusIcon, { size: 20 })),
          h(IconButton, { label: t('browser.rail.expand'), onClick: () => expandSidebar(), className: 'wc-rail-btn' }, h(FolderIcon, { size: 20 })),
        )
      }

      return h('div', { className: 'wc-browser' },
        h('div', { className: 'wc-browser-head' },
          h('div', { className: 'wc-browser-head-row' },
            h('div', { className: 'wc-browser-title' }, t('browser.title')),
            h('span', { className: 'wc-browser-count' }, workspaces.length),
            h('span', { className: 'wc-spacer' }),
            h(IconButton, { label: t('browser.calendar'), onClick: () => selectCalendar(null) }, h(CalendarIcon, { size: 15 })),
            h(IconButton, { label: t('browser.gitmap'), onClick: () => selectGitmap(null) }, h(GitMapIcon, { size: 15 })),
            h(IconButton, { label: t('browser.add'), onClick: handleAdd, disabled: !flowAvailable }, h(PlusIcon, { size: 15 })),
            h(IconButton, { label: t('common.refresh'), onClick: () => { void refresh(); notify(t('toast.refreshed')) } }, h(RefreshIcon, { size: 15 })),
          ),
          h('input', {
            className: 'wc-search',
            type: 'search',
            value: query,
            placeholder: t('browser.search'),
            'aria-label': t('browser.search'),
            onChange: event => setQuery(event.target.value),
          }),
          h('div', { className: 'wc-browser-tabs', role: 'tablist', 'aria-label': t('browser.title') },
            h('button', {
              type: 'button',
              role: 'tab',
              'aria-selected': browserTab === 'unarchived',
              className: `wc-browser-tab wc-browser-tab-unarchived ${browserTab === 'unarchived' ? 'wc-browser-tab-active' : ''}`,
              onClick: () => setBrowserTab('unarchived'),
            }, t('browser.unarchived')),
            h('button', {
              type: 'button',
              role: 'tab',
              'aria-selected': browserTab === 'archived',
              className: `wc-browser-tab wc-browser-tab-archived ${browserTab === 'archived' ? 'wc-browser-tab-active' : ''}`,
              onClick: () => setBrowserTab('archived'),
            }, t('browser.archived')),
          ),
          calendar.error ? h('div', { className: 'wc-banner wc-banner-error' }, `${t('common.error')}: ${calendar.error}`) : null,
          !flowAvailable ? h('div', { className: 'wc-banner' }, t('browser.noPicker')) : null,
        ),
        h('div', { className: 'wc-browser-scroll', ref: sectionScroller?.bindScrollerRef },
          filtered.length === 0
            ? h(EmptyState, { t, onAdd: flowAvailable ? handleAdd : undefined })
            : browserTab === 'unarchived'
              ? h('div', { className: 'wc-browser-section' },
                unarchivedFiltered.length === 0
                  ? h('div', { className: 'wc-browser-section-empty' }, t('browser.noUnarchived'))
                  : unarchivedFiltered.map(workspace => renderWorkspace(workspace, 'unarchived')),
              )
              : h(React.Fragment, null,
                archivedFiltered.length > 0
                  ? h('div', { className: 'wc-browser-section' },
                    archivedFiltered.map(workspace => renderWorkspace(workspace, 'all')),
                  )
                  : null,
                archivedTaskGroups.length > 0
                  ? h('div', { className: 'wc-browser-section' },
                    archivedTaskGroups.map(group => renderWorkspace(group.workspace, 'archived')),
                  )
                  : null,
                archivedFiltered.length === 0 && archivedTaskGroups.length === 0
                  ? h('div', { className: 'wc-browser-section-empty' }, t('browser.noArchived'))
                  : null,
              ),
          h(CloudDirectoryFlow, {
            t,
            ...flowOwner,
            pickDirectory,
            inspectPath,
            prepareIntent,
            cloudRepos,
            createWorkspace,
            promoteWorkspace,
            standalone: false,
          }),
        ),
        h(Toast, { t }),
        h(VscodeMissing, { t }),
        h(Modal, {
          open: modal?.kind === 'rename',
          title: t('modal.renameWorkspace'),
          onClose: () => setModal(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
            h(TextButton, {
              tone: 'primary',
              disabled: draft.trim() === '' || busy === 'rename',
              onClick: () => {
                const workspaceId = modal.workspaceId
                const title = draft.trim()
                void runAction('rename', async () => {
                  try { await renameWorkspace(workspaceId, title); setModal(null); notify(t('toast.renamed')) } catch (error) { showError(error) }
                })
              },
            }, t('common.save')),
          ),
        }, h('input', {
          className: 'wc-input', value: draft, autoFocus: true, 'aria-label': t('modal.workspaceName'),
          onChange: event => setDraft(event.target.value),
          onKeyDown: event => {
            if (event.key !== 'Enter' || draft.trim() === '') return
            const workspaceId = modal.workspaceId
            const title = draft.trim()
            void runAction('rename', async () => {
              try { await renameWorkspace(workspaceId, title); setModal(null); notify(t('toast.renamed')) } catch (error) { showError(error) }
            })
          },
        })),
        h(Modal, {
          open: modal?.kind === 'delete',
          title: t('modal.deleteWorkspace'),
          description: t('modal.deleteDesc', { name: modal?.title ?? '' }),
          onClose: () => setModal(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
            h(TextButton, {
              tone: 'danger',
              disabled: busy === 'delete',
              onClick: () => {
                const workspaceId = modal.workspaceId
                void runAction('delete', async () => {
                  try { await deleteWorkspace(workspaceId); setModal(null); notify(t('toast.deleted')) } catch (error) { showError(error) }
                })
              },
            }, t('common.delete')),
          ),
        }),
        h(TaskDeleteDialog, {
          t,
          open: modal?.kind === 'deleteTask',
          sessionId: modal?.sessionId,
          title: modal?.title,
          taskDeleteInfo,
          deleteTask,
          onClose: () => setModal(null),
          onDeleted: result => {
            setModal(null)
            const pending = []
            if (result?.remotePending) pending.push(t('toast.remoteCleanupPending'))
            if (result?.sessionDeletePending) pending.push(t('toast.sessionDeletePending'))
            if (pending.length > 0) notify(t('toast.taskDeletePartial', { message: pending.join(' / ') }), 'error')
            else notify(t('toast.taskDeleted'))
            void refresh()
          },
        }),
        h(CleanupDialog, {
          t,
          open: modal?.kind === 'cleanup',
          workspaceId: modal?.workspaceId,
          title: modal?.title,
          cleanupWorkspace,
          onClose: () => setModal(null),
          onDone: result => {
            setModal(null)
            const summary = result?.summary ?? {}
            if ((summary.failed ?? 0) > 0) notify(t('toast.cleanupPartial', { n: summary.failed }), 'error')
            else notify(t('toast.cleanupDone', { n: summary.deleted ?? 0 }))
            void refresh()
          },
        }),
        h(CloudDeleteDialog, {
          t,
          open: modal?.kind === 'deleteCloudWorkspace',
          workspaceId: modal?.workspaceId,
          title: modal?.title,
          taskCount: modal?.taskCount,
          deleteCloudWorkspace,
          onClose: () => setModal(null),
          onDone: () => {
            setModal(null)
            notify(t('toast.workspaceDeleted'))
            void refresh()
          },
        }),
        h(Modal, {
          open: modal?.kind === 'archive',
          title: t('workspace.hide'),
          description: t('workspace.hideDesc', { name: modal?.title ?? '' }),
          onClose: () => setModal(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
            h(TextButton, {
              tone: 'primary',
              disabled: busy === 'archive',
              onClick: () => {
                const workspaceId = modal.workspaceId
                void runAction('archive', async () => {
                  try {
                    const result = await archiveWorkspace(workspaceId)
                    setModal(null)
                    if (result.failures?.length > 0) notify(t('toast.archiveFailed', { n: result.failures.length }), 'error')
                    else notify(t('workspace.hiddenToast'))
                    void refresh()
                  } catch (error) { showError(error) }
                })
              },
            }, t('modal.confirm')),
          ),
        }),
        h(Modal, {
          open: modal?.kind === 'promote',
          title: t('modal.promoteWorkspace'),
          description: t('modal.promoteDesc', { name: modal?.title ?? '' }),
          onClose: () => setModal(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
            modalRemote
              ? h(TextButton, {
                tone: 'primary',
                disabled: busy === `promote:${modal?.workspaceId}`,
                onClick: () => { void runPromote(modal.workspaceId, { create: false, localOnly: false, origin: 'adopted', repoUrl: modalRemote }) },
              },
                busy === `promote:${modal?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
                busy === `promote:${modal?.workspaceId}` ? t('modal.promoting') : t('modal.promoteAdopt'))
              : null,
            !modalRemote && calendar.data?.config?.githubConfigured
              ? h(TextButton, {
                tone: 'primary',
                disabled: busy === `promote:${modal?.workspaceId}`,
                onClick: () => { void runPromote(modal.workspaceId, { create: true, origin: 'created' }) },
              },
                busy === `promote:${modal?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
                busy === `promote:${modal?.workspaceId}` ? t('modal.promoting') : t('modal.promoteCreate'))
              : null,
            !modalRemote
              ? h(TextButton, {
                tone: calendar.data?.config?.githubConfigured ? 'default' : 'primary',
                disabled: busy === `promote:${modal?.workspaceId}`,
                onClick: () => { void runPromote(modal.workspaceId, { create: false, localOnly: true, origin: 'adopted' }) },
              },
                busy === `promote:${modal?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
                busy === `promote:${modal?.workspaceId}` ? t('modal.promoting') : t('modal.promoteLocal'))
              : null,
          ),
        }, !modalRemote && !calendar.data?.config?.githubConfigured ? h('div', { className: 'wc-modal-note' }, t('modal.promoteNoToken')) : null),
        h(Modal, {
          open: modal?.kind === 'demote',
          title: t('modal.demoteWorkspace'),
          description: t('modal.demoteDesc', { name: modal?.title ?? '' }),
          onClose: () => setModal(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
            h(TextButton, {
              tone: 'danger',
              disabled: busy === `demote:${modal?.workspaceId}`,
              onClick: () => { void runDemote(modal.workspaceId) },
            }, t('modal.confirm')),
          ),
        }),
        h(LinkRepoModal, {
          t,
          open: linkTarget !== null,
          workspace: linkTarget,
          repos: linkRepos.items,
          loading: linkRepos.loading,
          error: linkRepos.error,
          busy: linkTarget !== null && busy === `link:${linkTarget.workspaceId}`,
          onConfirm: repo => { void runLink(repo) },
          onClose: () => setLinkTarget(null),
        }),
        h(Modal, {
          open: branchTarget !== null,
          title: t('task.branch'),
          description: branchTarget?.displayTitle ?? '',
          onClose: () => setBranchTarget(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setBranchTarget(null) }, t('modal.cancel')),
            h(TextButton, {
              tone: 'primary',
              disabled: draft.trim() === '' || busy === 'branch',
              onClick: () => {
                const target = branchTarget
                const branch = draft.trim()
                void runAction('branch', async () => {
                  try {
                    await props.assignBranch(target.sessionId, branch)
                    setBranchTarget(null)
                    notify(t('toast.branchUpdated'))
                    void refresh()
                  } catch (error) { showError(error, `${t('toast.branchFailed')}: `) }
                })
              },
            }, t('task.branchApply')),
          ),
        }, h('input', {
          className: 'wc-input', value: draft, autoFocus: true, list: 'wc-branches',
          placeholder: t('task.branchPlaceholder'), 'aria-label': t('task.branch'),
          onChange: event => setDraft(event.target.value),
          onKeyDown: event => {
            if (event.key !== 'Enter' || draft.trim() === '') return
            const target = branchTarget
            const branch = draft.trim()
            void runAction('branch', async () => {
              try {
                await props.assignBranch(target.sessionId, branch)
                setBranchTarget(null)
                notify(t('toast.branchUpdated'))
                void refresh()
              } catch (error) { showError(error, `${t('toast.branchFailed')}: `) }
            })
          },
        }), h('datalist', { id: 'wc-branches' },
          ((hostById.get(workspaces.find(item => item.sessionIds.includes(branchTarget?.sessionId))?.workspaceId)?.branches) ?? []).map(branch => h('option', { key: branch, value: branch })),
        )),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Calendar panel                                                     */
    /* ------------------------------------------------------------------ */

    function ChatUserEditAction(props) {
      const { sessionId, messageId, useChat, useSessions, t, openSession, refresh } = props
      const node = useChat(snapshot => snapshot.nodes.values().find(item => item.kind === 'user' && item.data?.messageId === messageId))
      const running = useSessions(snapshot => snapshot.byId[sessionId]?.running === true)
      const [open, setOpen] = React.useState(false)
      const [draft, setDraft] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      if (messageId === undefined || messageId === null) return null
      const content = Array.isArray(node?.data?.content) ? node.data.content : []
      const textOnly = content.every(block => block?.type === 'text')
      const originalText = content.filter(block => block?.type === 'text').map(block => block.text).join('\n')
      const openEditor = () => {
        if (node === undefined || !textOnly) return
        setDraft(originalText)
        setError(null)
        setOpen(true)
      }
      const submit = async () => {
        const text = draft.trim()
        if (text === '') { setError(t('chat.emptyMessage')); return }
        setBusy(true)
        setError(null)
        try {
          const result = await postApi('edit-message', { sessionId, messageId, text })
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
          label: t('chat.editMessage'),
          disabled: running || node === undefined || !textOnly,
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
            onChange: event => setDraft(event.target.value),
            placeholder: t('chat.editPlaceholder'),
            rows: 6,
            autoFocus: true,
          }),
          error ? h('div', { className: 'wc-chat-edit-error', role: 'alert' }, error) : null,
          h('div', { className: 'wc-chat-edit-note' }, t('chat.fileNotReverted')),
        ),
      )
    }

    function ChatClearButton(props) {
      const { sessionId, t, openSession, refresh } = props
      const [open, setOpen] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const submit = async () => {
        setBusy(true)
        setError(null)
        try {
          const result = await postApi('clear-chat', { sessionId })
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
          onClick: () => { setError(null); setOpen(true) },
          title: t('chat.clear'),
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

    function TaskCard({ t, session, task, onOpen, onVscode, onBranch, onArchive, onRestore, onDelete, onRetryPrepare }) {
      const [draft, setDraft] = React.useState(task.branch ?? '')
      React.useEffect(() => { setDraft(task.branch ?? '') }, [task.branch])
      const title = session?.displayTitle || session?.title || t('task.untitled')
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
      return h('div', { className: `wc-drawer-task ${task.archived ? 'wc-drawer-task-archived' : ''}` },
        h('div', { className: 'wc-drawer-task-head' },
          h('div', { className: 'wc-drawer-task-title' }, title),
          task.archived ? h('span', { className: 'wc-badge wc-badge-archived' }, t('calendar.drawer.archivedBadge')) : null,
          prepareBadge,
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
          prepare?.status === 'failed' || prepare?.status === 'cancelled'
            ? h(TextButton, { tone: 'default', onClick: () => onRetryPrepare?.(task.sessionId) }, t('task.prepareRetry'))
            : null,
          task.archived
            ? h(TextButton, { tone: 'default', onClick: () => onRestore(task.sessionId) }, h(ArchiveIcon, { size: 14 }), t('calendar.drawer.restoreTask'))
            : h(TextButton, { tone: 'default', onClick: () => onArchive(task.sessionId) }, h(ArchiveIcon, { size: 14 }), t('task.hide')),
          task.archived
            ? h(TextButton, { tone: 'danger', onClick: () => onDelete?.(task.sessionId) }, h(TrashIcon, { size: 14 }), t('calendar.drawer.deleteTask'))
            : null,
        ),
        task.error ? h('div', { className: 'wc-drawer-task-error' }, task.error) : null,
      )
    }

    function TodoDialog({ t, open, date, todo, error, busy, onClose, onSave, onDelete, onConvert }) {
      const [title, setTitle] = React.useState('')
      const [description, setDescription] = React.useState('')
      React.useEffect(() => {
        if (!open) return
        setTitle(todo?.title ?? '')
        setDescription(todo?.description ?? '')
      }, [open, todo?.id, todo?.revision])
      const isConverted = todo?.state === 'converted'
      const displayDate = todo?.date ?? date ?? ''
      const submit = () => {
        if (isConverted || title.trim() === '') return
        onSave?.({
          ...(todo?.id === undefined ? {} : { id: todo.id, revision: todo.revision }),
          title: title.trim(),
          description,
          date: displayDate,
        })
      }
      return h(Modal, {
        open,
        title: todo === undefined ? t('calendar.todo.new') : t('calendar.todo.edit'),
        description: t('calendar.todo.dateHint'),
        onClose: busy ? undefined : onClose,
        footer: h(React.Fragment, null,
          h(TextButton, { disabled: busy, onClick: onClose }, t('modal.cancel')),
          todo !== undefined
            ? h(TextButton, {
              tone: 'danger', disabled: busy,
              onClick: () => { if (window.confirm(t('calendar.todo.deleteConfirm'))) onDelete?.(todo) },
            }, t('calendar.todo.delete'))
            : null,
          isConverted
            ? null
            : h(TextButton, { tone: 'primary', disabled: busy || title.trim() === '', onClick: submit },
              h(CheckIcon, { size: 14 }), t('calendar.todo.save')),
        ),
      },
        h('div', { className: 'wc-todo-field' },
          h('label', { htmlFor: 'wc-todo-title' }, t('calendar.todo.name')),
          h('input', {
            id: 'wc-todo-title', className: 'wc-input', value: title, maxLength: 120,
            placeholder: t('calendar.todo.namePlaceholder'), autoFocus: true, readOnly: isConverted,
            onChange: event => setTitle(event.target.value),
            onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); submit() } },
          }),
        ),
        h('div', { className: 'wc-todo-field' },
          h('label', { htmlFor: 'wc-todo-description' }, t('calendar.todo.desc')),
          h('textarea', {
            id: 'wc-todo-description', className: 'wc-chat-edit-area', value: description, maxLength: 4000,
            placeholder: t('calendar.todo.descPlaceholder'), readOnly: isConverted,
            onChange: event => setDescription(event.target.value),
          }),
        ),
        h('div', { className: 'wc-todo-date' },
          h(CalendarIcon, { size: 15 }), h('span', { className: 'wc-todo-date-label' }, displayDate),
          h('span', null, t('calendar.todo.dateHint')),
        ),
        todo === undefined
          ? null
          : isConverted
            ? h('div', { className: 'wc-todo-converted' }, h(CheckIcon, { size: 14 }), t('calendar.todo.converted'))
            : h('div', { className: 'wc-todo-convert' },
              h('div', { className: 'wc-todo-convert-title' }, t('calendar.todo.convertRegular') + ' / ' + t('calendar.todo.convertManaged')),
              h('div', { className: 'wc-todo-convert-actions' },
                h(TextButton, { disabled: busy, onClick: () => onConvert?.('regular') }, t('calendar.todo.convertRegular')),
                h(TextButton, { disabled: busy, onClick: () => onConvert?.('managed') }, t('calendar.todo.convertManaged')),
              ),
            ),
        error ? h('div', { className: 'wc-chat-edit-error', role: 'alert' }, error) : null,
      )
    }

    function CalendarPanel(props) {
      const {
        useWorkspaces, useSessions, t,
        openTask, openVscode, archiveWorkspace, restoreWorkspace, syncWorkspace, syncStart, refresh, selectCalendar,
        startSession, archiveTask, restoreTask, assignBranch, retryPrepare, deleteTask, taskDeleteInfo,
        pickDirectory, todoSave, todoDelete, todoSync, todoConvert,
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
      const [todoEditor, setTodoEditor] = React.useState(null)
      const [todoBusy, setTodoBusy] = React.useState(false)
      const [todoError, setTodoError] = React.useState(null)
      const [todoSyncBusy, setTodoSyncBusy] = React.useState(false)
      const [showConverted, setShowConverted] = React.useState(false)
      const hostById = React.useMemo(() => {
        const map = new Map()
        for (const item of calendar.data?.workspaces ?? []) map.set(item.workspaceId, item)
        return map
      }, [calendar.data])
      const dayNames = [t('calendar.weekday.sun'), t('calendar.weekday.mon'), t('calendar.weekday.tue'), t('calendar.weekday.wed'), t('calendar.weekday.thu'), t('calendar.weekday.fri'), t('calendar.weekday.sat')]
      const now = new Date()
      const selectedHost = selection.workspaceId === null ? undefined : hostById.get(selection.workspaceId)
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
      const visibleTodos = allTodos.filter(todo => !todo.deletedAt && (showConverted || todo.state !== 'converted'))
      const todosOnDay = day => visibleTodos.filter(todo => todo.date === dateKeyOf(day))
      const todoSyncState = calendar.data?.todoSync ?? { repo: null, lastSyncAt: null, error: null, conflicts: [] }
      const openNewTodo = day => {
        setTodoError(null)
        setTodoEditor({ date: dateKeyOf(day) })
      }
      const openExistingTodo = todo => {
        setTodoError(null)
        setTodoEditor({ todo })
      }
      const saveTodoEditor = async draft => {
        setTodoBusy(true)
        setTodoError(null)
        try {
          await todoSave(draft)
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
          await todoDelete({ id: todo.id, revision: todo.revision })
          setTodoEditor(null)
          notify(t('calendar.todo.deleted'))
          await refresh()
        } catch (error) {
          setTodoError(error instanceof Error ? error.message : String(error))
        } finally { setTodoBusy(false) }
      }
      const convertTodoEditor = async (todo, kind) => {
        if (todo === undefined || todo === null) return
        let target
        try { target = await pickDirectory?.() } catch (error) { setTodoError(error instanceof Error ? error.message : String(error)); return }
        if (target === undefined || target === null || target === '') return
        setTodoBusy(true)
        setTodoError(null)
        try {
          const submit = initialize => todoConvert({ id: todo.id, kind, path: target, initialize: initialize === true })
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
          const result = await todoSync()
          const conflicts = result?.conflicts ?? []
          if (conflicts.length > 0) notify(t('calendar.todo.syncConflicts', { n: conflicts.length }), 'error')
          else notify(t('calendar.todo.syncDone'))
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
      const drawer = selectedHost !== undefined ? h('div', { className: 'wc-drawer-backdrop', onClick: () => selectionStore.set({ workspaceId: null }) },
        h('aside', { className: 'wc-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('calendar.drawer.title'), onClick: event => event.stopPropagation() },
          h('div', { className: 'wc-drawer-head' },
            h('div', null,
              h('div', { className: 'wc-drawer-title' }, selectedHost.title),
              h('div', { className: 'wc-drawer-sub' }, selectedHost.path),
            ),
            h(IconButton, { label: t('calendar.drawer.close'), onClick: () => selectionStore.set({ workspaceId: null }) }, h(CloseIcon, { size: 16 })),
          ),
          h('div', { className: 'wc-drawer-section' },
            h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.created')), h('span', null, formatDateTime(selectedHost.createdAt))),
            h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.archived')), h('span', null, selectedHost.archivedAt ? formatDateTime(selectedHost.archivedAt) : t('common.none'))),
            h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.defaultEnd')), h('span', null, formatDateTime(selectedHost.defaultArchiveAt))),
            h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.repo')), h('span', { className: 'wc-drawer-repo' }, selectedHost.repo?.remoteUrl ?? t('calendar.drawer.repoNone'))),
            h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.status')), h('span', { className: selectedHost.repo?.status === 'error' ? 'wc-error' : '' }, repoStatusLabel(t, selectedHost))),
            selectedHost.pathMissing ? h('div', { className: 'wc-banner wc-banner-error' }, t('calendar.drawer.pathMissing')) : null,
            selectedHost.repo?.error ? h('div', { className: 'wc-banner wc-banner-error' }, t('calendar.drawer.repoError', { message: selectedHost.repo.error })) : null,
          ),
          h('div', { className: 'wc-drawer-actions' },
            h(TextButton, { tone: 'primary', onClick: () => { startSession(selectedHost.workspaceId); void refresh() } }, h(PlusIcon, { size: 14 }), t('calendar.drawer.newTask')),
            h(TextButton, { tone: 'default', onClick: () => { void openVscode({ workspaceId: selectedHost.workspaceId }).then(() => notify(t('toast.vscodeOpened'))).catch(error => { if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message }); else showError(error, `${t('toast.vscodeFailed')}: `) }) } }, h(VscodeIcon, { size: 14 }), t('calendar.drawer.openVscode')),
            selectedHost.lifecycle === 'archived'
              ? null
              : h(TextButton, {
                tone: 'default', disabled: busy === 'archive',
                onClick: () => {
                  const archived = selectedHost.archivedAt !== undefined && selectedHost.archivedAt !== null
                  setBusy('archive')
                  void (archived ? restoreWorkspace(selectedHost.workspaceId) : archiveWorkspace(selectedHost.workspaceId)).then(result => {
                    if (result.failures?.length > 0) notify(t(archived ? 'toast.restoreFailed' : 'toast.archiveFailed', { n: result.failures.length }), 'error')
                    else notify(t(archived ? 'toast.restored' : 'workspace.hiddenToast'))
                    void refresh()
                  }).catch(error => showError(error)).finally(() => setBusy(null))
                },
              }, h(ArchiveIcon, { size: 14 }), t(selectedHost.archivedAt ? 'calendar.drawer.restore' : 'workspace.hide')),
            h(TextButton, {
              tone: 'default', disabled: syncing,
              onClick: () => {
                setSyncPending(true)
                window.setTimeout(() => setSyncPending(false), 6_000)
                void syncStart(selectedHost.workspaceId).then(result => {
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
            (selectedHost.tasks ?? []).length === 0
              ? h('div', { className: 'wc-tasks-empty' }, t('calendar.drawer.noTasks'))
              : (selectedHost.tasks ?? []).map(task => h(TaskCard, {
                key: task.sessionId,
                t,
                session: sessionList.byId[task.sessionId],
                task: { ...task, branches: selectedHost.branches ?? [] },
                onOpen: openTask,
                onVscode: params => { void openVscode(params).then(() => notify(t('toast.vscodeOpened'))).catch(error => { if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message }); else showError(error, `${t('toast.vscodeFailed')}: `) }) },
                onBranch: (sessionId, branch) => {
                  void assignBranch(sessionId, branch).then(() => { notify(t('toast.branchUpdated')); void refresh() }).catch(error => showError(error, `${t('toast.branchFailed')}: `))
                },
                onArchive: sessionId => { void archiveTask(sessionId).then(() => { notify(t('toast.taskHidden')); void refresh() }).catch(error => showError(error)) },
                onRestore: sessionId => { void restoreTask(sessionId).then(() => { notify(t('toast.taskRestored')); void refresh() }).catch(error => showError(error)) },
                onRetryPrepare: sessionId => {
                  void retryPrepare(sessionId).then(() => { notify(t('toast.prepareRetryStarted')); void refresh() }).catch(error => showError(error, `${t('toast.prepareRetryFailed')}: `))
                },
                onDelete: sessionId => setDeleteTarget({
                  sessionId,
                  title: sessionList.byId[sessionId]?.displayTitle || sessionList.byId[sessionId]?.title || t('task.untitled'),
                }),
              })),
          ),
        ),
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
            h(TextButton, { tone: 'default', disabled: todoSyncBusy, onClick: () => { void runTodoSync() } }, h(SyncIcon, { size: 14 }), todoSyncBusy ? t('calendar.todo.syncing') : t('calendar.todo.sync')),
          ),
        ),
        h('div', { className: 'wc-calendar-legend' },
          h('span', { className: 'wc-legend-note' }, t('calendar.legend.managed')),
          h('span', { className: 'wc-legend-note wc-todo-legend' }, h(TodoListIcon, { size: 12 }), t('calendar.todo.legend')),
          h('span', { className: 'wc-legend-note' }, todoSyncState.lastSyncAt ? `${t('calendar.todo.syncDone')} · ${formatDateTime(todoSyncState.lastSyncAt)}` : t('calendar.todo.syncLocal')),
          h('label', { className: 'wc-todo-show-converted' },
            h('input', { type: 'checkbox', checked: showConverted, onChange: event => setShowConverted(event.target.checked) }),
            t('calendar.todo.showConverted'),
          ),
          calendar.data?.config?.workRoot ? h('span', { className: 'wc-legend-note' }, `workRoot: ${calendar.data.config.workRoot}`) : null,
          calendar.data?.config?.githubConfigured ? h('span', { className: 'wc-legend-note' }, t('calendar.githubConfigured')) : h('span', { className: 'wc-legend-note' }, t('calendar.githubTokenMissing')),
        ),
        calendar.status === 'loading' ? h('div', { className: 'wc-banner' }, t('calendar.loading')) : null,
        calendar.error ? h('div', { className: 'wc-banner wc-banner-error' },
          `${t('calendar.error', { message: calendar.error })} `,
          h('button', { type: 'button', className: 'wc-link', onClick: () => { void refresh() } }, t('calendar.retry')),
        ) : null,
        todoSyncState.conflicts?.length > 0 ? h('div', { className: 'wc-banner wc-banner-error' },
          `${t('calendar.todo.syncConflicts', { n: todoSyncState.conflicts.length })} — ${t('calendar.todo.syncConflictHelp')}`,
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
                return h('div', {
                  key: dayIndex,
                  className: `wc-month-day ${weekend ? 'wc-month-day-weekend' : ''} ${today ? 'wc-month-day-today' : ''}`,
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
                      className: `wc-todo-chip ${todoSyncState.conflicts?.includes(todo.id) ? 'wc-todo-chip-conflict' : ''}`,
                      title: todo.title,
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
          onClose: () => { if (!todoBusy) setTodoEditor(null) },
          onSave: draft => { void saveTodoEditor(draft) },
          onDelete: todo => { void removeTodoEditor(todo) },
          onConvert: kind => { void convertTodoEditor(todoEditor?.todo, kind) },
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
        h(Toast, { t }),
        h(VscodeMissing, { t }),
      )
    }

    /* ------------------------------------------------------------------ */
    /* GIT map panel                                                      */
    /* ------------------------------------------------------------------ */

    function GitMapPanel(props) {
      try {
        return GitMapPanelInner(props)
      } catch (error) {
        reportClientDiagnostic(`gitmap-render-error: ${String(error?.stack ?? error)}`)
        return h('div', { className: 'wc-gitmap' },
          h('div', { className: 'wc-banner wc-banner-error' }, String(error?.message ?? error)),
        )
      }
    }

    function GitMapPanelInner(props) {
      const { t, useWorkspaces, useSessions, openVscode, startSession, pickDirectory, createWorkspace, syncStart, cancelBackgroundTask, retryPrepare } = props
      const [state, setState] = React.useState(() => gitmapSnapshotCache.data === null
        ? { status: 'loading', data: null, error: null }
        : { status: 'ready', data: gitmapSnapshotCache.data, error: null })
      const [filter, setFilter] = React.useState('managed')
      const [query, setQuery] = React.useState('')
      const [repoQuery, setRepoQuery] = React.useState('')
      const [repoResults, setRepoResults] = React.useState({ status: 'idle', items: [], error: null })
      const [activeCard, setActiveCard] = React.useState(null)
      const repoFilter = activeCard === 'orphanRepos' ? 'orphan' : null
      const [repoMenu, setRepoMenu] = React.useState(null)
      const [workspaceMenu, setWorkspaceMenu] = React.useState(null)
      const [busy, setBusy] = React.useState(null)
      const [linkTarget, setLinkTarget] = React.useState(null)
      const [linkRepos, setLinkRepos] = React.useState({ loading: false, items: [], error: null })
      const [repoLink, setRepoLink] = React.useState(null)
      const [repoLinkWorkspace, setRepoLinkWorkspace] = React.useState(null)
      const [flow, setFlow] = React.useState({ open: false, presetRepo: null })
      const [confirm, setConfirm] = React.useState(null)
      const [expandedWorkspace, setExpandedWorkspace] = React.useState(null)
      const [syncPending, setSyncPending] = React.useState({})
      const pluginState = useStore(stateStore)
      const backgroundById = React.useMemo(() => {
        const map = new Map()
        for (const item of pluginState.data?.workspaces ?? []) map.set(item.workspaceId, item.background ?? [])
        return map
      }, [pluginState.data])

      const load = React.useCallback(async (refresh = false) => {
        setState(current => ({ status: current.data === null ? 'loading' : 'ready', data: current.data, error: null }))
        try {
          const data = await api('gitmap', refresh ? { refresh: 1 } : {})
          gitmapSnapshotCache.data = data
          setState({ status: 'ready', data, error: null })
        } catch (error) {
          setState(current => ({ status: current.data === null ? 'error' : 'ready', data: current.data, error: error instanceof Error ? error.message : String(error) }))
        }
      }, [])

      React.useEffect(() => {
        void load()
        const timer = setInterval(() => { void load() }, 60_000)
        return () => clearInterval(timer)
      }, [load])

      React.useEffect(() => {
        const value = repoQuery.trim()
        if (value === '') {
          setRepoResults({ status: 'idle', items: [], error: null })
          return undefined
        }
        let cancelled = false
        const timer = setTimeout(() => {
          setRepoResults(current => ({ status: 'loading', items: current.items, error: null }))
          void api('search', { q: value }).then(result => {
            if (cancelled) return
            setRepoResults({ status: 'ready', items: result?.repos ?? [], error: result?.error ?? null })
          }).catch(error => {
            if (cancelled) return
            setRepoResults({ status: 'ready', items: [], error: error instanceof Error ? error.message : String(error) })
          })
        }, 450)
        return () => { cancelled = true; clearTimeout(timer) }
      }, [repoQuery])

      React.useEffect(() => {
        if (repoFilter === null) return undefined
        let cancelled = false
        setRepoResults({ status: 'loading', items: [], error: null })
        void api('repos').then(result => {
          if (cancelled) return
          const byFullName = new Map()
          for (const workspace of state.data?.workspaces ?? []) {
            if (typeof workspace.repoFullName === 'string' && workspace.repoFullName !== '') byFullName.set(workspace.repoFullName, workspace)
          }
          const filtered = (result?.repos ?? []).map(repo => {
            const linked = byFullName.get(repo.fullName)
            return { ...repo, workspaceId: linked?.workspaceId ?? null, workspaceTitle: linked?.title ?? null, orphan: linked === undefined }
          }).filter(repo => repoFilter === 'plugin'
            ? repo.createdByPlugin === true
            : repo.orphan && (repo.createdByPlugin || repo.markerOrigin !== null))
          setRepoResults({ status: 'ready', items: filtered, error: result?.error ?? null })
        }).catch(error => {
          if (cancelled) return
          setRepoResults({ status: 'ready', items: [], error: error instanceof Error ? error.message : String(error) })
        })
        return () => { cancelled = true }
      }, [repoFilter])

      const prepareIntent = input => api('prepare', {
        path: input.path,
        mode: input.mode,
        create: input.create ? '1' : undefined,
        localOnly: input.localOnly ? '1' : undefined,
        repoUrl: input.repoUrl,
        repoFullName: input.repoFullName,
        repoName: input.repoName,
        origin: input.origin,
      })

      const promote = async (workspaceId, intent) => {
        setBusy(`promote:${workspaceId}`)
        try {
          await api('promote', {
            workspaceId,
            create: intent.create ? '1' : undefined,
            localOnly: intent.localOnly ? '1' : undefined,
            repoUrl: intent.repoUrl,
            repoFullName: intent.repoFullName,
            repoName: intent.repoName,
            origin: intent.origin,
          })
          notify(t('toast.promoted'))
          await load(true)
        } catch (error) {
          showError(error, `${t('toast.promoteFailed')}: `)
        } finally {
          setBusy(null)
        }
      }

      const demote = async workspaceId => {
        setBusy(`demote:${workspaceId}`)
        try {
          const result = await api('demote', { workspaceId })
          if (result?.deleteError) notify(t('toast.repoDeleteFailed', { message: result.deleteError }), 'error')
          else notify(t('toast.demoted'))
          setConfirm(null)
          await load(true)
        } catch (error) {
          showError(error, `${t('toast.demoteFailed')}: `)
        } finally {
          setBusy(null)
        }
      }

      const link = async (workspaceId, repo) => {
        setBusy(`link:${workspaceId}`)
        try {
          await api('link', {
            workspaceId,
            repoUrl: repo.cloneUrl ?? repo.url,
            repoFullName: repo.fullName ?? '',
            repoName: repo.name ?? '',
            origin: repo.createdByPlugin === true ? 'created' : 'adopted',
          })
          notify(t('toast.linked'))
          setLinkTarget(null)
          setRepoLink(null)
          setRepoLinkWorkspace(null)
          await load(true)
        } catch (error) {
          showError(error, `${t('toast.linkFailed')}: `)
        } finally {
          setBusy(null)
        }
      }

      const sync = async workspaceId => {
        setSyncPending(current => ({ ...current, [workspaceId]: true }))
        window.setTimeout(() => {
          setSyncPending(current => {
            const next = { ...current }
            delete next[workspaceId]
            return next
          })
        }, 6_000)
        try {
          const result = await syncStart(workspaceId)
          notify(result?.alreadyRunning ? t('toast.syncAlreadyRunning') : t('toast.syncStarted'))
          await load(true)
        } catch (error) {
          setSyncPending(current => {
            const next = { ...current }
            delete next[workspaceId]
            return next
          })
          showError(error, `${t('toast.syncFailed')}: `)
        }
      }

      const openLink = workspace => {
        setLinkTarget(workspace)
        setLinkRepos({ loading: true, items: [], error: null })
        void api('repos').then(result => {
          setLinkRepos({ loading: false, items: result?.repos ?? [], error: result?.error ?? null })
        }).catch(error => {
          setLinkRepos({ loading: false, items: [], error: error instanceof Error ? error.message : String(error) })
        })
      }

      const data = state.data
      const workspaces = data?.workspaces ?? []
      const summary = data?.summary ?? {}
      const normalizedQuery = query.trim().toLowerCase()
      const workspaceMatches = item => {
        if (normalizedQuery === '') return true
        return `${item.title} ${item.path} ${item.repoFullName ?? ''}`.toLowerCase().includes(normalizedQuery)
      }
      const filteredWorkspaces = workspaces.filter(item => {
        if (!workspaceMatches(item)) return false
        const status = cloudStatusOf(item)
        if (filter === 'all') return true
        if (filter === 'managed') return item.managed === true
        if (filter === 'plugin') return item.createdByPlugin === true || item.markerOrigin === 'created'
        return status === filter
      })
      const linkCandidates = workspaces.filter(item => item.hasGit !== true || item.remoteUrl === null || item.remoteUrl === undefined)

      const selectCard = value => {
        if (activeCard === value) {
          setActiveCard(null)
          setRepoMenu(null)
          setWorkspaceMenu(null)
          if (value === 'orphanRepos') {
            setRepoQuery('')
            setRepoResults({ status: 'idle', items: [], error: null })
          } else {
            setFilter('managed')
          }
          return
        }
        setActiveCard(value)
        setRepoMenu(null)
        setWorkspaceMenu(null)
        setRepoQuery('')
        if (value === 'github' || value === 'gitlab' || value === 'local' || value === 'none') {
          setFilter(value)
          setRepoResults({ status: 'idle', items: [], error: null })
        } else if (value === 'pluginRepos') {
          setFilter('plugin')
          setRepoResults({ status: 'idle', items: [], error: null })
        } else if (value === 'orphanRepos') {
          setFilter('managed')
          setRepoResults({ status: 'loading', items: [], error: null })
        }
      }

      const summaryCard = (key, value, tone, tip, onClick, active) => h(FixedHint, {
        key,
        tip,
        className: `wc-gitmap-card wc-gitmap-card-${tone}`,
        label: t(`gitmap.summary.${key}`),
        onClick,
        active,
      },
        h('div', { className: 'wc-gitmap-card-value' }, String(value ?? 0)),
        h('div', { className: 'wc-gitmap-card-label' }, t(`gitmap.summary.${key}`)),
      )

      const backgroundLabel = task => task.kind === 'sync'
        ? t('gitmap.background.sync')
        : task.kind === 'prepare'
          ? t('gitmap.background.prepare')
          : task.kind === 'remote-cleanup'
            ? t('gitmap.background.remoteCleanup')
            : t('gitmap.background.sessionCleanup')

      const backgroundStatus = task => t(`gitmap.background.${task.status}`)

      const cancelBackground = task => {
        void cancelBackgroundTask(task.id).then(() => {
          notify(t('toast.backgroundCancelled'))
          setSyncPending(current => {
            const next = { ...current }
            delete next[task.workspaceId]
            return next
          })
          void load(true)
        }).catch(error => showError(error, `${t('toast.backgroundCancelFailed')}: `))
      }

      const retryBackground = task => {
        const sessionId = task.detail?.sessionId
        if (sessionId === undefined) return
        void retryPrepare(sessionId).then(() => {
          notify(t('toast.prepareRetryStarted'))
          void load(true)
        }).catch(error => showError(error, `${t('toast.prepareRetryFailed')}: `))
      }

      const backgroundTaskRow = task => {
        const total = task.progress?.total ?? 0
        const done = task.progress?.done ?? 0
        const percent = total > 0 ? Math.round((done / total) * 100) : 0
        const cancelable = task.cancelable === true && (task.status === 'queued' || task.status === 'running')
        return h('div', { key: task.id, className: 'wc-gitmap-sub-row' },
          h('div', { className: 'wc-gitmap-sub-main' },
            h('div', { className: 'wc-gitmap-sub-title' },
              backgroundLabel(task),
              h('span', { className: `wc-badge ${task.status === 'failed' ? 'wc-badge-error' : task.status === 'done' ? 'wc-badge-cloud' : task.status === 'running' ? 'wc-badge-prep' : 'wc-badge-archived'}` }, backgroundStatus(task)),
            ),
            task.detail?.branch ? h('div', { className: 'wc-gitmap-sub-detail' }, t('gitmap.background.branch', { branch: task.detail.branch })) : null,
            task.detail?.sessionId ? h('div', { className: 'wc-gitmap-sub-detail' }, t('gitmap.background.session', { id: task.detail.sessionId })) : null,
            task.kind === 'sync' ? h('div', { className: 'wc-progress' },
              h('div', { className: 'wc-progress-fill', style: { width: `${percent}%` } }),
            ) : null,
            task.kind === 'sync' ? h('div', { className: 'wc-modal-note' }, t('gitmap.background.progress', { done, total })) : null,
            task.nextRetryAt ? h('div', { className: 'wc-modal-note' }, t('gitmap.background.nextRetry', { time: formatDateTime(task.nextRetryAt) })) : null,
            task.error ? h('div', { className: 'wc-error' }, task.error) : null,
          ),
          task.kind === 'prepare' && (task.status === 'failed' || task.status === 'cancelled')
            ? h(TextButton, {
              tone: 'default',
              onClick: event => { event.stopPropagation(); retryBackground(task) },
            }, t('gitmap.background.retry'))
            : null,
          cancelable ? h(TextButton, {
            tone: 'default',
            onClick: event => { event.stopPropagation(); cancelBackground(task) },
          }, t('gitmap.background.cancel')) : null,
        )
      }

      const backgroundPanel = item => {
        const tasks = backgroundById.get(item.workspaceId) ?? []
        return h('div', { className: 'wc-gitmap-background', onClick: event => event.stopPropagation() },
          h('div', { className: 'wc-gitmap-sub-head' },
            t('gitmap.background.title'),
            h('span', { className: 'wc-gitmap-sub-count' }, String(tasks.length)),
          ),
          tasks.length === 0
            ? h('div', { className: 'wc-gitmap-sub-empty' }, t('gitmap.background.empty'))
            : tasks.map(backgroundTaskRow),
        )
      }

      const workspaceRow = item => {
        const status = cloudStatusOf(item)
        const managed = item.managed === true
        const workspaceBusy = typeof busy === 'string' && busy.endsWith(`:${item.workspaceId}`)
        const background = backgroundById.get(item.workspaceId) ?? []
        const backgroundActive = background.some(task => task.status === 'queued' || task.status === 'running')
        const syncing = backgroundActive || syncPending[item.workspaceId] === true
        const expanded = expandedWorkspace === item.workspaceId
        const repoUrl = item.webUrl ?? (item.repoFullName && item.remoteHost === 'github'
          ? `https://github.com/${item.repoFullName}`
          : item.remoteUrl)
        return h(React.Fragment, { key: item.workspaceId },
          h('div', {
            className: `wc-gitmap-row ${syncing ? 'wc-gitmap-row-busy' : ''} ${expanded ? 'wc-gitmap-row-expanded' : ''}`,
            role: 'button',
            tabIndex: 0,
            'aria-expanded': expanded,
            onClick: () => setExpandedWorkspace(current => current === item.workspaceId ? null : item.workspaceId),
            onKeyDown: event => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              setExpandedWorkspace(current => current === item.workspaceId ? null : item.workspaceId)
            },
          },
          h('div', { className: 'wc-gitmap-row-main' },
            h('div', { className: 'wc-gitmap-row-title' },
              item.title,
              managed ? h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.workspace.managed')) : h('span', { className: 'wc-badge wc-badge-regular' }, t('gitmap.workspace.regular')),
              h('span', { className: `wc-cloud-status wc-cloud-status-${status}` }, cloudStatusLabel(t, status)),
            ),
            h('div', { className: 'wc-gitmap-row-sub' }, item.path),
            h('div', { className: 'wc-gitmap-row-meta' },
              item.repoFullName ? h('span', { className: 'wc-gitmap-repo' }, item.repoFullName) : null,
              item.remoteHost === 'gitlab' ? h('span', { className: 'wc-badge wc-badge-gitlab' }, 'GitLab') : null,
              h('span', null, t('gitmap.workspace.tasks', { n: item.taskCount ?? 0 })),
              item.gitError ? h('span', { className: 'wc-error' }, item.gitError) : null,
            ),
          ),
          h('div', { className: 'wc-gitmap-row-actions' },
            h('span', { className: 'wc-gitmap-expand', 'aria-hidden': true }, expanded ? '▾' : '▸'),
            h(IconButton, {
              label: t('gitmap.workspace.menu'),
              disabled: workspaceBusy,
              onClick: event => {
                event.stopPropagation()
                setRepoMenu(null)
                setWorkspaceMenu(workspaceMenu === item.workspaceId ? null : item.workspaceId)
              },
            }, workspaceBusy ? h(Spinner, { size: 14 }) : h(MoreIcon, { size: 15 })),
            workspaceMenu === item.workspaceId ? h(React.Fragment, null,
              h('div', { className: 'wc-menu-backdrop', onClick: event => { event.stopPropagation(); setWorkspaceMenu(null) } }),
              h('div', { className: 'wc-menu', role: 'menu', onClick: event => event.stopPropagation() },
                managed
                  ? h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    disabled: workspaceBusy,
                    onClick: () => { setWorkspaceMenu(null); void sync(item.workspaceId) },
                  }, h(SyncIcon, { size: 14 }), t('gitmap.workspace.sync'))
                  : h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    disabled: workspaceBusy,
                    onClick: () => {
                      setWorkspaceMenu(null)
                      if (item.remoteUrl) void promote(item.workspaceId, { create: false, origin: 'adopted', repoUrl: item.remoteUrl })
                      else if (data?.config?.githubConfigured) void promote(item.workspaceId, { create: true, origin: 'created' })
                      else void promote(item.workspaceId, { create: false, localOnly: true, origin: 'adopted' })
                    },
                  }, h(CloudIcon, { size: 14 }), t('gitmap.workspace.promote')),
                managed
                  ? h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    disabled: workspaceBusy,
                    onClick: () => { setWorkspaceMenu(null); setConfirm({ workspaceId: item.workspaceId, title: item.title }) },
                  }, h(CloudIcon, { size: 14 }), t('gitmap.workspace.demote'))
                  : null,
                item.hasGit !== true || !item.remoteUrl
                  ? h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    title: t('gitmap.repo.linkTip'),
                    disabled: workspaceBusy,
                    onClick: () => { setWorkspaceMenu(null); openLink(item) },
                  }, h(LinkIcon, { size: 14 }), t('gitmap.workspace.link'))
                  : null,
                repoUrl ? h('button', {
                  type: 'button',
                  className: 'wc-menu-item',
                  disabled: workspaceBusy,
                  onClick: () => { setWorkspaceMenu(null); window.open(repoUrl, '_blank', 'noopener,noreferrer') },
                }, h(ExternalIcon, { size: 14 }), t('gitmap.workspace.openRepo')) : null,
                h('button', {
                  type: 'button',
                  className: 'wc-menu-item',
                  disabled: workspaceBusy,
                  onClick: () => {
                    setWorkspaceMenu(null)
                    void openVscode({ workspaceId: item.workspaceId }).then(() => notify(t('toast.vscodeOpened'))).catch(error => {
                      if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message })
                      else showError(error, `${t('toast.vscodeFailed')}: `)
                    })
                  },
                }, h(VscodeIcon, { size: 14 }), t('gitmap.openVscode')),
              ),
            ) : null,
          ),
        ),
          expanded ? backgroundPanel(item) : null,
        )
      }

      const repoRow = repo => h('div', { key: repo.fullName, className: 'wc-gitmap-row' },
        h('div', { className: 'wc-gitmap-row-main' },
          h('div', { className: 'wc-gitmap-row-title' },
            repo.fullName,
            repo.private ? h('span', { className: 'wc-badge wc-badge-archived' }, t('gitmap.repo.private')) : null,
            repo.createdByPlugin
              ? h(Hint, { text: t('gitmap.repo.pluginTip') }, h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.repo.plugin')))
              : null,
            repo.markerOrigin === 'adopted' ? h('span', { className: 'wc-badge wc-badge-regular' }, t('gitmap.repo.adopted')) : null,
          ),
          h('div', { className: 'wc-gitmap-row-sub' },
            repo.workspaceTitle
              ? t('gitmap.repo.linked', { name: repo.workspaceTitle })
              : h(Hint, { text: t('gitmap.repo.orphanTip') }, h('span', { className: 'wc-gitmap-orphan' }, t('gitmap.repo.orphan'))),
            repo.previousWorkspaceTitle && !repo.workspaceTitle ? ` · ${t('gitmap.repo.previous', { name: repo.previousWorkspaceTitle })}` : '',
          ),
          h('div', { className: 'wc-gitmap-row-meta' },
            repo.updatedAt ? h('span', null, t('gitmap.repo.updated', { time: formatDateTime(repo.updatedAt) })) : null,
          ),
        ),
        h('div', { className: 'wc-gitmap-row-actions' },
          h(IconButton, {
            label: t('gitmap.repo.menu'),
            onClick: event => {
              event.stopPropagation()
              setWorkspaceMenu(null)
              setRepoMenu(repoMenu?.fullName === repo.fullName ? null : repo)
            },
          }, h(MoreIcon, { size: 15 })),
          repoMenu?.fullName === repo.fullName ? h(React.Fragment, null,
            h('div', { className: 'wc-menu-backdrop', onClick: () => setRepoMenu(null) }),
            h('div', { className: 'wc-menu', role: 'menu', onClick: event => event.stopPropagation() },
              h('button', {
                type: 'button',
                className: 'wc-menu-item',
                onClick: () => { setRepoMenu(null); window.open(repo.htmlUrl, '_blank', 'noopener,noreferrer') },
              }, h(ExternalIcon, { size: 14 }), t('gitmap.repo.open')),
              repo.orphan
                ? h('button', {
                  type: 'button',
                  className: 'wc-menu-item',
                  title: t('gitmap.repo.linkTip'),
                  onClick: () => { setRepoMenu(null); setRepoLink(repo) },
                }, h(LinkIcon, { size: 14 }), t('gitmap.repo.link'))
                : null,
              repo.orphan
                ? h('button', {
                  type: 'button',
                  className: 'wc-menu-item',
                  title: t('gitmap.repo.recoverTip'),
                  onClick: () => { setRepoMenu(null); setFlow({ open: true, presetRepo: repo }) },
                }, h(RecoverIcon, { size: 14 }), t('gitmap.repo.recover'))
                : null,
            ),
          ) : null,
        ),
      )

      const initialLoading = state.status === 'loading' && state.data === null
      return h('div', { className: 'wc-gitmap' },
        h('div', { className: 'wc-gitmap-head' },
          h('div', null,
            h('div', { className: 'wc-gitmap-title' }, t('gitmap.title')),
            h('div', { className: 'wc-gitmap-sub' }, t('gitmap.subtitle')),
          ),
          h('div', { className: 'wc-gitmap-controls' },
            h(TextButton, { tone: 'default', onClick: () => { void load(true); notify(t('toast.gitmapRefreshed')) } }, h(RefreshIcon, { size: 14 }), t('gitmap.refresh')),
            h(TextButton, { tone: 'primary', onClick: () => setFlow({ open: true, presetRepo: null }) }, h(PlusIcon, { size: 14 }), t('gitmap.addCloud')),
          ),
        ),
        initialLoading
          ? h('div', { className: 'wc-gitmap-loading', role: 'status', 'aria-live': 'polite' },
            h(Spinner, { size: 24 }),
            h('div', { className: 'wc-gitmap-loading-title' }, t('gitmap.loading')),
            h('div', { className: 'wc-gitmap-loading-hint' }, t('gitmap.loadingHint')),
          )
          : h(React.Fragment, null,
        state.error ? h('div', { className: 'wc-banner wc-banner-error' },
          `${t('gitmap.error', { message: state.error })} `,
          h('button', { type: 'button', className: 'wc-link', onClick: () => { void load(true) } }, t('gitmap.retry')),
        ) : null,
        h('div', { className: 'wc-gitmap-summary' },
          summaryCard('github', summary.githubCloud, 'github', undefined, () => selectCard('github'), activeCard === 'github'),
          summaryCard('gitlab', summary.gitlabCloud, 'gitlab', undefined, () => selectCard('gitlab'), activeCard === 'gitlab'),
          summaryCard('local', summary.localGit, 'local', undefined, () => selectCard('local'), activeCard === 'local'),
          summaryCard('none', summary.noGit, 'none', undefined, () => selectCard('none'), activeCard === 'none'),
          summaryCard('pluginRepos', summary.pluginRepos, 'plugin', t('gitmap.summary.pluginReposTip'), () => selectCard('pluginRepos'), activeCard === 'pluginRepos'),
          summaryCard('orphanRepos', summary.orphanRepos, 'orphan', t('gitmap.summary.orphanReposTip'), () => selectCard('orphanRepos'), activeCard === 'orphanRepos'),
        ),
        h('div', { className: 'wc-gitmap-toolbar' },
          h('div', { className: 'wc-calendar-filter', role: 'group', 'aria-label': t('gitmap.filter.label') },
            ['managed', 'github', 'gitlab', 'local', 'none', 'all'].map(value => h('button', {
              key: value, type: 'button',
              className: `wc-filter-btn ${filter === value ? 'wc-filter-btn-active' : ''}`,
              onClick: () => {
                setFilter(value)
                setActiveCard(null)
                setRepoQuery('')
                setRepoResults({ status: 'idle', items: [], error: null })
                setRepoMenu(null)
                setWorkspaceMenu(null)
              },
            }, t(`gitmap.filter.${value}`))),
          ),
          h('input', {
            className: 'wc-search wc-gitmap-search',
            type: 'search',
            value: query,
            placeholder: t('browser.search'),
            onChange: event => setQuery(event.target.value),
          }),
        ),
        data?.reposError ? h('div', { className: 'wc-banner' }, data.reposError === 'GitHub token is not configured' ? t('gitmap.repo.noToken') : t('gitmap.repo.catalogError', { message: data.reposError })) : null,
        h('div', { className: 'wc-gitmap-scroll' },
          activeCard === 'orphanRepos' ? null : h('div', { className: 'wc-gitmap-section' },
            h('div', { className: 'wc-gitmap-section-title' }, t('gitmap.tab.workspaces')),
            filteredWorkspaces.length === 0
              ? h('div', { className: 'wc-timeline-empty' }, t('gitmap.noWorkspaces'))
              : filteredWorkspaces.map(workspaceRow),
          ),
          h('div', { className: 'wc-gitmap-section' },
            h('div', { className: 'wc-gitmap-section-title' }, t('gitmap.tab.search')),
            h('div', { className: 'wc-gitmap-searchbar' },
              h('input', {
                className: 'wc-search wc-gitmap-repo-search',
                type: 'search',
                value: repoQuery,
                placeholder: t('gitmap.repo.searchPlaceholder'),
                disabled: data?.config?.githubConfigured !== true,
                onChange: event => {
                  setRepoQuery(event.target.value)
                  setActiveCard(null)
                  setRepoMenu(null)
                  setWorkspaceMenu(null)
                },
              }),
              repoResults.status === 'loading'
                ? h('span', { className: 'wc-gitmap-search-status' }, h(Spinner, { size: 14 }), t('gitmap.repo.searchLoading'))
                : null,
            ),
            repoFilter !== null
              ? h('div', { className: 'wc-gitmap-filter-note' },
                h('span', null, t('gitmap.repo.filterOrphan')),
                h('button', { type: 'button', className: 'wc-link', onClick: () => selectCard('orphanRepos') }, t('gitmap.repo.filterClear')),
              )
              : null,
            data?.config?.githubConfigured !== true
              ? h('div', { className: 'wc-gitmap-hint' }, t('gitmap.repo.noToken'))
              : repoResults.status === 'idle'
                ? h('div', { className: 'wc-gitmap-hint' }, t('gitmap.repo.searchHint'))
                : null,
            repoResults.error
              ? h('div', { className: 'wc-banner wc-banner-error' }, t('gitmap.repo.searchError', { message: repoResults.error }))
              : null,
            repoResults.status === 'ready' && repoResults.error === null && repoResults.items.length === 0
              ? h('div', { className: 'wc-gitmap-hint' }, t('gitmap.repo.searchEmpty'))
              : null,
            repoResults.items.length > 0
              ? h('div', { className: 'wc-gitmap-results' }, repoResults.items.map(repoRow))
              : null,
          ),
        ),
          ),
        h(Modal, {
          open: confirm !== null,
          title: t('modal.demoteWorkspace'),
          description: t('modal.demoteDesc', { name: confirm?.title ?? '' }),
          onClose: () => setConfirm(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setConfirm(null) }, t('modal.cancel')),
            h(TextButton, { tone: 'danger', disabled: busy === `demote:${confirm?.workspaceId}`, onClick: () => { void demote(confirm.workspaceId) } },
              busy === `demote:${confirm?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
              busy === `demote:${confirm?.workspaceId}` ? t('gitmap.workspace.demoting') : t('modal.confirm')),
          ),
        }),
        h(Modal, {
          open: repoLink !== null,
          title: t('gitmap.link.title'),
          description: t('gitmap.link.desc', { repo: repoLink?.fullName ?? '' }),
          onClose: () => { setRepoLink(null); setRepoLinkWorkspace(null) },
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => { setRepoLink(null); setRepoLinkWorkspace(null) } }, t('modal.cancel')),
            h(TextButton, {
              tone: 'primary',
              disabled: repoLinkWorkspace === null || busy === `link:${repoLinkWorkspace?.workspaceId}`,
              onClick: () => { if (repoLinkWorkspace !== null) void link(repoLinkWorkspace.workspaceId, repoLink) },
            }, busy === `link:${repoLinkWorkspace?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
              busy === `link:${repoLinkWorkspace?.workspaceId}` ? t('modal.linkRepoBusy') : t('gitmap.link.confirm')),
          ),
        }, linkCandidates.length === 0
          ? h('div', { className: 'wc-flow-note' }, t('gitmap.link.empty'))
          : h('div', { className: 'wc-flow-repos' },
            linkCandidates.map(item => h('button', {
              key: item.workspaceId,
              type: 'button',
              className: `wc-flow-repo ${repoLinkWorkspace?.workspaceId === item.workspaceId ? 'wc-flow-repo-active' : ''}`,
              onClick: () => setRepoLinkWorkspace(item),
            },
              h('span', { className: 'wc-flow-repo-name' }, item.title),
              h('span', { className: 'wc-flow-repo-path' }, item.path),
            )),
          )),
        h(LinkRepoModal, {
          t,
          open: linkTarget !== null,
          workspace: linkTarget,
          repos: linkRepos.items,
          loading: linkRepos.loading,
          error: linkRepos.error,
          busy: linkTarget !== null && busy === `link:${linkTarget.workspaceId}`,
          onConfirm: repo => { if (linkTarget !== null) void link(linkTarget.workspaceId, repo) },
          onClose: () => setLinkTarget(null),
        }),
        h(CloudDirectoryFlow, {
          t,
          open: flow.open,
          busy: false,
          standalone: true,
          presetRepo: flow.presetRepo,
          onPicked: () => {},
          onCancel: () => setFlow({ open: false, presetRepo: null }),
          onError: message => notify(message, 'error'),
          pickDirectory,
          inspectPath: input => api('inspect', { path: input.path }),
          prepareIntent,
          cloudRepos: () => api('repos'),
          createWorkspace,
          promoteWorkspace: (workspaceId, intent) => api('promote', {
            workspaceId,
            create: intent.create ? '1' : undefined,
            localOnly: intent.localOnly ? '1' : undefined,
            repoUrl: intent.repoUrl,
            repoFullName: intent.repoFullName,
            repoName: intent.repoName,
            origin: intent.origin,
          }),
          onCreated: workspace => {
            void load(true)
            if (workspace?.workspaceId !== undefined && startSession !== undefined) startSession(workspace.workspaceId)
          },
          onClose: () => setFlow({ open: false, presetRepo: null }),
        }),
        h(Toast, { t }),
        h(VscodeMissing, { t }),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Plugin configuration form                                          */
    /* ------------------------------------------------------------------ */

    function ConfigForm(props) {
      const { t, loadConfig, saveConfig, view } = props
      const [state, setState] = React.useState({ status: 'loading', values: null, error: null, saving: false, saved: false })
      const [tokenDraft, setTokenDraft] = React.useState('')
      const [clearToken, setClearToken] = React.useState(false)
      const fileRef = React.useRef(null)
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
            : `${values.defaultArchiveDays ?? 90} ${t('config.days')} · ${values.workRoot || t('config.defaultRoot')}`)
      }
      if (state.status === 'loading') return h('div', { className: 'wc-config' }, t('config.loading'))
      if (state.status === 'error') return h('div', { className: 'wc-config wc-config-error' }, `${t('config.error')}: ${state.error}`)
      const update = (key, value) => setState(current => ({ ...current, values: { ...current.values, [key]: value }, saved: false }))
      const save = () => {
        setState(current => ({ ...current, saving: true, error: null, saved: false }))
        void saveConfig({ ...values, githubToken: tokenDraft, clearGithubToken: clearToken }).then(next => {
          setTokenDraft('')
          setClearToken(false)
          setState({ status: 'ready', values: next, error: null, saving: false, saved: true })
        }).catch(error => {
          setState(current => ({ ...current, saving: false, error: error instanceof Error ? error.message : String(error) }))
        })
      }
      const exportConfig = () => {
        void fetch(`${API}/config/export`, { cache: 'no-store' }).then(async response => {
          const data = await response.json()
          if (!response.ok || data?.ok === false) throw new Error(data?.error?.message ?? `HTTP ${response.status}`)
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
            void fetch(`${API}/config/import`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(parsed),
            }).then(async response => {
              const data = await response.json().catch(() => undefined)
              if (!response.ok || data?.ok === false) throw new Error(data?.error?.message ?? `HTTP ${response.status}`)
              setState({ status: 'ready', values: data.config, error: null, saving: false, saved: true })
              notify(t('toast.imported'))
            }).catch(error => showError(error, `${t('config.importFailed')}: `))
          } catch (error) {
            showError(error, `${t('config.importFailed')}: `)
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
        checkField('githubPrivate', t('config.githubPrivate')),
        numberField('defaultArchiveDays', t('config.defaultArchiveDays')),
        checkField('autoPush', t('config.autoPush')),
        checkField('prepareGate', t('config.prepareGate')),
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

    /* ------------------------------------------------------------------ */
    /* Slot components                                                    */
    /* ------------------------------------------------------------------ */

    function CalendarPanelIcon({ size = 16 }) {
      return h(CalendarIcon, { size })
    }

    function GitMapPanelIcon({ size = 16 }) {
      return h(GitMapIcon, { size })
    }

    function VscodeRowButton(props) {
      const { sessionId, displayTitle, openVscode, t } = props
      return h(IconButton, {
        label: `${t('task.vscode')}: ${displayTitle ?? sessionId}`,
        onClick: () => {
          void openVscode({ sessionId }).then(() => notify(t('toast.vscodeOpened'))).catch(error => {
            if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message })
            else showError(error, `${t('toast.vscodeFailed')}: `)
          })
        },
      }, h(VscodeIcon, { size: 15 }))
    }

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
      .wc-task-archived { opacity: .62; }
      .wc-task-leading { display: inline-flex; width: 14px; flex: 0 0 auto; }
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
      .wc-chat-edit-label { display: block; margin-bottom: 5px; color: var(--dsw-alias-label-secondary); font-size: 11px; }
      .wc-chat-edit-area { box-sizing: border-box; width: 100%; min-height: 120px; resize: vertical; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 8px 10px; font: inherit; font-size: 12px; line-height: 1.6; outline: none; }
      .wc-chat-edit-area:focus { border-color: var(--dsw-alias-brand-primary); }
      .wc-chat-edit-note { margin-top: 7px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; }
      .wc-chat-edit-error { margin-top: 7px; color: var(--dsw-alias-state-error-primary); font-size: 11px; line-height: 1.5; white-space: pre-wrap; }
      .wc-todo-field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 9px; }
      .wc-todo-field label { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
      .wc-todo-field .wc-input { height: 30px; }
      .wc-todo-date { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 7px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.45; }
      .wc-todo-date-label { font-weight: 600; color: var(--dsw-alias-label-primary); }
      .wc-todo-converted { display: flex; align-items: center; gap: 5px; margin-top: 9px; padding: 7px 8px; border-radius: 6px; background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); color: var(--dsw-alias-state-success-primary); font-size: 11px; }
      .wc-todo-convert { margin-top: 9px; padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l1); }
      .wc-todo-convert-title { font-size: 11px; color: var(--dsw-alias-label-secondary); margin-bottom: 5px; }
      .wc-todo-convert-actions { display: flex; flex-wrap: wrap; gap: 6px; }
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
      .wc-month-day-head { display: flex; align-items: center; justify-content: space-between; }
      .wc-month-day-number { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
      .wc-cal-add-todo { display: inline-grid; place-items: center; width: 18px; height: 18px; padding: 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 5px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 15px; line-height: 1; cursor: pointer; opacity: .34; }
      .wc-month-day:hover .wc-cal-add-todo, .wc-cal-add-todo:focus-visible { opacity: 1; }
      .wc-cal-add-todo:hover { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
      .wc-month-day-items { display: flex; flex-direction: column; gap: 3px; overflow: hidden; }
      .wc-cal-chip { display: flex; align-items: center; gap: 5px; width: 100%; padding: 3px 5px; border: 0; border-radius: 5px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 10px; text-align: left; cursor: pointer; }
      .wc-cal-chip:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
      .wc-todo-chip { display: flex; align-items: center; gap: 4px; box-sizing: border-box; width: 100%; padding: 3px 5px; border: 1px dashed var(--dsw-alias-state-warn-primary); border-radius: 5px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, transparent); color: var(--dsw-alias-state-warn-primary); font-size: 10px; text-align: left; cursor: pointer; }
      .wc-todo-chip:hover { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent); }
      .wc-todo-chip-conflict { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
      .wc-todo-legend { gap: 4px; }
      .wc-todo-legend::before { display: none; }
      .wc-todo-show-converted { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--dsw-alias-label-secondary); cursor: pointer; }
      .wc-cal-chip-archived { opacity: .6; }
      .wc-cal-dot { width: 6px; height: 6px; border-radius: 999px; flex: 0 0 auto; }
      .wc-cal-dot-0 { background: #4f46e5; }
      .wc-cal-dot-1 { background: #0ea5e9; }
      .wc-cal-dot-2 { background: #10b981; }
      .wc-cal-dot-3 { background: #f59e0b; }
      .wc-cal-dot-4 { background: #ef4444; }
      .wc-cal-dot-5 { background: #8b5cf6; }
      .wc-cal-chip-title { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
      .wc-drawer-backdrop { position: fixed; inset: 0; z-index: 900; background: rgba(0,0,0,.22); display: flex; justify-content: flex-end; }
      .wc-drawer { width: min(380px, 92vw); height: 100%; overflow-y: auto; background: var(--dsw-alias-bg-overlay); border-left: 1px solid var(--dsw-alias-border-l2); box-shadow: -12px 0 40px rgba(0,0,0,.2); padding: 16px; box-sizing: border-box; }
      .wc-drawer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .wc-drawer-title { font-size: 15px; font-weight: 650; }
      .wc-drawer-sub { margin-top: 3px; font-size: 10px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
      .wc-drawer-section { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1); }
      .wc-drawer-kv { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; font-size: 11px; }
      .wc-drawer-kv > span:first-child { color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
      .wc-drawer-kv > span:last-child { text-align: right; word-break: break-all; }
      .wc-drawer-repo { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .wc-drawer-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 12px; }
      .wc-drawer-section-title { font-size: 12px; font-weight: 650; margin-bottom: 8px; }
      .wc-drawer-task { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px; margin-bottom: 8px; background: var(--dsw-alias-bg-layer-1); }
      .wc-drawer-task-archived { opacity: .7; }
      .wc-drawer-task-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .wc-drawer-task-title { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
      .wc-config-row { display: flex; flex-direction: column; gap: 4px; }
      .wc-config-label { color: var(--dsw-alias-label-secondary); font-size: 11px; }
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

    /* ------------------------------------------------------------------ */
    /* Plugin registration                                                */
    /* ------------------------------------------------------------------ */

    reportClientDiagnostic('factory-ok')

    return {
      inject: ['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace', 'layout'],
      apply(ctx) {
        try {
        reportClientDiagnostic('apply-start')
        ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'workspace-calendar: dictionaries')
        const t = ctx.locale.bind(NS)

        ctx.effect(() => {
          const style = document.createElement('style')
          style.setAttribute('data-dsh-workspace-calendar', '')
          style.textContent = CSS
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'workspace-calendar: styles')

        const refresh = () => refreshState()

        // DSH cannot keep an archived Session open: its navigation watcher
        // clears the main view when the selected Session is archived. Restore
        // the Session only while it is being viewed, then archive it again when
        // the user moves on so the archive list stays intact.
        let temporaryRestoredSessionId = null
        let releasingTemporaryRestore = false
        let openingTemporaryRestore = false

        const currentMainSessionId = () => {
          const snapshot = ctx.sessions?.list?.getSnapshot()
          if (snapshot === undefined) return undefined
          return Object.values(snapshot.byId ?? {}).find(row => (row.retainedBy?.mainView ?? 0) > 0)?.id
        }

        const releaseTemporaryRestore = async () => {
          if (temporaryRestoredSessionId === null || releasingTemporaryRestore) return
          releasingTemporaryRestore = true
          const sessionId = temporaryRestoredSessionId
          temporaryRestoredSessionId = null
          temporaryRestoreStore.set(null)
          try {
            await ctx.workspaces.archiveSession(sessionId)
          } catch (_error) {
            // A running task stays unarchived; it can be archived after it settles.
          } finally {
            releasingTemporaryRestore = false
          }
        }

        const openTask = async (sessionId, archived) => {
          if (archived) {
            if (temporaryRestoredSessionId !== null && temporaryRestoredSessionId !== sessionId) {
              await releaseTemporaryRestore()
            }
            if (temporaryRestoredSessionId !== sessionId) {
              openingTemporaryRestore = true
              temporaryRestoredSessionId = sessionId
              temporaryRestoreStore.set(sessionId)
              try {
                await ctx.workspaces.unarchiveSession(sessionId)
              } catch (error) {
                temporaryRestoredSessionId = null
                temporaryRestoreStore.set(null)
                showError(error)
              } finally {
                openingTemporaryRestore = false
              }
            }
          } else if (temporaryRestoredSessionId !== null) {
            await releaseTemporaryRestore()
          }
          ctx.layout.selectPanel(null)
          ctx.uiWorkspace.openSession(sessionId)
        }

        const archiveTask = async sessionId => {
          if (temporaryRestoredSessionId === sessionId) {
            temporaryRestoredSessionId = null
            temporaryRestoreStore.set(null)
          }
          await ctx.workspaces.archiveSession(sessionId, { stopActivity: true })
        }

        const restoreTask = async sessionId => {
          if (temporaryRestoredSessionId === sessionId) {
            temporaryRestoredSessionId = null
            temporaryRestoreStore.set(null)
          }
          await ctx.workspaces.unarchiveSession(sessionId)
        }

        ctx.effect(() => {
          const sessions = ctx.sessions?.list
          if (sessions === undefined) return undefined
          return sessions.subscribe(() => {
            if (temporaryRestoredSessionId === null || openingTemporaryRestore) return
            if (currentMainSessionId() === temporaryRestoredSessionId) return
            void releaseTemporaryRestore()
          })
        }, 'workspace-calendar: temporary restore cleanup')
        const openVscode = async params => {
          const result = await api('open', params)
          return result
        }
        const assignBranch = async (sessionId, branch) => api('branch', { sessionId, branch })
        const archiveWorkspace = async workspaceId => api('archive', { workspaceId })
        const restoreWorkspace = async workspaceId => api('restore', { workspaceId })
        const syncWorkspace = async workspaceId => api('sync', { workspaceId })
        const syncStart = workspaceId => api('sync-start', { workspaceId })
        const cancelBackgroundTask = taskId => api('background-cancel', { taskId })
        const retryPrepare = sessionId => api('prepare-retry', { sessionId })
        const completeTask = (sessionId, options = {}) => postApi('complete-task', {
          sessionId,
          ...(options.dryRun === true ? { dryRun: true } : {}),
          ...(options.confirmDirty === true ? { confirmDirty: true } : {}),
        })
        const archiveTaskFinal = (sessionId, options = {}) => postApi('archive-task-final', {
          sessionId,
          ...(options.discardUnmerged === true ? { discardUnmerged: true } : {}),
        })
        const archiveWorkspaceFinal = (workspaceId, options = {}) => postApi('archive-workspace-final', {
          workspaceId,
          ...(options.discardBranches === true ? { discardBranches: true } : {}),
        })
        const setAutoReview = (workspaceId, enabled) => postApi('set-auto-review', { workspaceId, enabled: enabled === true })
        const enableTaskBranches = (workspaceId, options = {}) => postApi('enable-task-branches', {
          workspaceId, initialize: options.initialize === true,
        })
        const todoSave = input => postApi('todo-save', input)
        const todoDelete = input => postApi('todo-delete', input)
        const todoSync = () => postApi('todo-sync', {})
        const todoConvert = input => postApi('todo-convert', input)
        const taskDeleteInfo = sessionId => api('task-delete', { sessionId, dryRun: '1' })
        const deleteTask = (sessionId, options = {}) => api('task-delete', {
          sessionId,
          force: options.force ? '1' : undefined,
        })
        const cleanupWorkspace = (workspaceId, options = {}) => api('cleanup', {
          workspaceId,
          scope: 'archived',
          force: options.force ? '1' : undefined,
          dryRun: options.dryRun ? '1' : undefined,
        })
        const deleteCloudWorkspace = async (workspaceId, mode) => {
          if (mode === 'revert') {
            await demoteWorkspace(workspaceId, { deleteRepo: false })
            await ctx.workspaces.delete(workspaceId)
            return { mode, deleted: true }
          }
          if (mode === 'cleanup') {
            const archive = await archiveWorkspace(workspaceId)
            if ((archive?.failures?.length ?? 0) > 0) {
              throw new Error(`archive failed for ${archive.failures.length} task(s)`)
            }
            const cleanup = await cleanupWorkspace(workspaceId, { force: true })
            if ((cleanup?.summary?.failed ?? 0) > 0) {
              throw new Error(`cleanup failed for ${cleanup.summary.failed} task(s)`)
            }
            await ctx.workspaces.delete(workspaceId)
            return { mode, deleted: true, cleanup }
          }
          throw new Error(`unknown workspace delete mode: ${mode}`)
        }
        const loadConfig = async () => {
          const result = await api('config')
          return result.config
        }
        const saveConfig = async values => {
          const response = await fetch(`${API}/config`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(values),
          })
          let body
          try { body = await response.json() } catch { body = undefined }
          if (!response.ok || body?.ok === false) {
            const error = new Error(body?.error?.message ?? `HTTP ${response.status}`)
            error.code = body?.error?.code ?? `http-${response.status}`
            throw error
          }
          return body.config
        }
        const selectCalendar = workspaceId => {
          if (workspaceId !== undefined && workspaceId !== null) selectionStore.set({ workspaceId })
          ctx.layout.selectPanel(PANEL_ID)
        }
        const selectGitmap = workspaceId => {
          if (workspaceId !== undefined && workspaceId !== null) selectionStore.set({ workspaceId })
          ctx.layout.selectPanel(GITMAP_PANEL_ID)
        }
        const promoteWorkspace = (workspaceId, intent = {}) => api('promote', {
          workspaceId,
          create: intent.create ? '1' : undefined,
          localOnly: intent.localOnly ? '1' : undefined,
          repoUrl: intent.repoUrl,
          repoFullName: intent.repoFullName,
          repoName: intent.repoName,
          origin: intent.origin,
        })
        const demoteWorkspace = (workspaceId, options = {}) => api('demote', {
          workspaceId,
          deleteRepo: options.deleteRepo === false ? '0' : undefined,
        })
        const linkWorkspace = (workspaceId, repo) => api('link', {
          workspaceId,
          repoUrl: repo.cloneUrl ?? repo.url,
          repoFullName: repo.fullName,
          repoName: repo.name,
          origin: repo.origin ?? (repo.createdByPlugin === true ? 'created' : 'adopted'),
        })
        const cloudRepos = () => api('repos')
        const pickDirectory = () => ctx.uiWorkspace.pickDirectory()
        const inspectPath = input => api('inspect', { path: input.path })
        const prepareIntent = intent => api('prepare', {
          path: intent.path,
          mode: intent.mode,
          create: intent.create ? '1' : undefined,
          localOnly: intent.localOnly ? '1' : undefined,
          repoUrl: intent.repoUrl,
          repoFullName: intent.repoFullName,
          repoName: intent.repoName,
          origin: intent.origin,
        })

        const flowSource = {
          getSnapshot: () => ctx.slots.entries('sidebar.workspaces.directoryFlow').length > 0,
          subscribe: listener => ctx.slots.subscribe('sidebar.workspaces.directoryFlow', listener),
        }

        const browserInjected = () => ({
          openTask,
          startSession: workspaceId => { ctx.uiWorkspace.startSession(workspaceId) },
          createWorkspace: input => ctx.workspaces.create(input),
          renameWorkspace: (workspaceId, title) => ctx.workspaces.rename(workspaceId, title),
          deleteWorkspace: workspaceId => ctx.workspaces.delete(workspaceId),
          archiveWorkspace,
          restoreWorkspace,
          archiveTask,
          restoreTask,
          deleteTask,
          cleanupWorkspace,
          deleteCloudWorkspace,
          taskDeleteInfo,
          syncWorkspace,
          syncStart,
          openVscode,
          selectCalendar,
          selectGitmap,
          refresh,
          assignBranch,
          retryPrepare,
          completeTask,
          archiveTaskFinal,
          archiveWorkspaceFinal,
          setAutoReview,
          enableTaskBranches,
          promoteWorkspace,
          demoteWorkspace,
          linkWorkspace,
          cloudRepos,
          pickDirectory,
          inspectPath,
          prepareIntent,
          hooks: { directoryFlow: flowSource },
        })

        // Register this first so the runner's per-package priority counter has
        // moved on before the browser replaces the shipped occupant. The
        // dynamic runner assigns priorities from 0 downward; registering the
        // browser first would collide with the shipped occupant at 0.
        ctx.slots.inject('sidebar.workspaces.session.row.action', () => ctx.slots.register({
          name: 'sidebar.workspaces.session.row.action',
          id: 'workspace-calendar.vscode',
          order: 300,
          locale: NS,
          inject: () => ({ openVscode }),
        }, VscodeRowButton))

        // The shipped ui-workspace entry already declares the browser's child
        // slots (directoryFlow, session row action, leading/trailing/hover).
        // A replacing occupant must not declare them again: the slot core
        // rejects an already-declared child slot instead of transferring it.
        ctx.slots.inject('sidebar.workspaces', () => ctx.slots.register({
          name: 'sidebar.workspaces',
          priority: -1,
          locale: NS,
          inject: browserInjected,
        }, WorkspaceBrowser))

        // Replace the shipped directory picker occupant so the add-workspace
        // interaction offers a regular or a cloud workspace. The same occupant
        // serves the sidebar, the new-session hero, and the reusable picker.
        const directoryFlowInjected = () => ({
          pickDirectory,
          inspectPath,
          prepareIntent,
          cloudRepos,
          createWorkspace: input => ctx.workspaces.create(input),
          promoteWorkspace,
        })
        for (const slotName of ['sidebar.workspaces.directoryFlow', 'conversation.hero.workspace.directoryFlow', 'workspace.picker.directoryFlow']) {
          ctx.slots.inject(slotName, () => ctx.slots.register({
            name: slotName,
            priority: -1,
            locale: NS,
            inject: directoryFlowInjected,
          }, CloudDirectoryFlow))
        }

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 15,
          locale: NS,
          label: () => t('panel.title'),
        }, CalendarPanelIcon))

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: GITMAP_PANEL_ID,
          order: 16,
          locale: NS,
          label: () => t('panel.gitmap'),
        }, GitMapPanelIcon))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: GITMAP_PANEL_ID,
          locale: NS,
          inject: () => ({
            openVscode,
            startSession: workspaceId => { ctx.uiWorkspace.startSession(workspaceId) },
            pickDirectory,
            createWorkspace: input => ctx.workspaces.create(input),
            syncStart,
            cancelBackgroundTask,
            retryPrepare,
            refresh,
          }),
        }, GitMapPanel))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({
            openTask,
            openVscode,
            archiveWorkspace,
            restoreWorkspace,
            syncWorkspace,
            syncStart,
            assignBranch,
            retryPrepare,
            refresh,
            selectCalendar,
            startSession: workspaceId => { ctx.uiWorkspace.startSession(workspaceId) },
            archiveTask: async sessionId => { await ctx.workspaces.archiveSession(sessionId, { stopActivity: true }) },
            restoreTask: async sessionId => { await ctx.workspaces.unarchiveSession(sessionId) },
            deleteTask,
            taskDeleteInfo,
            pickDirectory,
            todoSave,
            todoDelete,
            todoSync,
            todoConvert,
          }),
        }, CalendarPanel))

        // The Plugin Manager renders plugins.row.config only for rows whose
        // bundle registers a component for the exact `<package>#<row>` key.
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          key: `${PLUGIN_NAME}#workspace-calendar`,
          locale: NS,
          inject: () => ({ loadConfig, saveConfig }),
        }, ConfigForm))

        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'workspace-calendar.clear-chat',
          order: 200,
          locale: NS,
          inject: () => ({
            openSession: sessionId => ctx.uiWorkspace.openSession(sessionId),
            refresh,
          }),
        }, ChatClearButton))

        ctx.slots.inject('conversation.chat.user-actions', () => ctx.slots.register({
          name: 'conversation.chat.user-actions',
          id: 'workspace-calendar.edit-user-message',
          order: 200,
          locale: NS,
          inject: () => ({
            openSession: sessionId => ctx.uiWorkspace.openSession(sessionId),
            refresh,
          }),
        }, ChatUserEditAction))

        startPolling()
        ctx.effect(() => () => { stopPolling() }, 'workspace-calendar: polling')
        reportClientDiagnostic('apply-ok')
        } catch (error) {
          reportClientDiagnostic(`apply-error: ${String(error?.stack ?? error)}`)
          throw error
        }
      },
    }
  },
})
