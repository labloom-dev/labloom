import { command as c, label as l, type HelpChapter } from "./content";

export const chapters: readonly HelpChapter[] = [
    {
        id: "pages",
        heading: "页面、独立保留和回收",
        intro: ["设为", l("attributeName.independent"), "的页面可以单独保留。关闭后，页面要能从某个独立保留的页面沿链接到达，否则会进入回收站。"],
        steps: [
            ["在", l("menu.file"), "菜单选择", c("newPage", true), "，输入标题和正文。在页面属性中勾选或取消", l("attributeName.independent"), "。"],
            ["要主动回收页面，右键该页并选择", l("pageAction.trash"), "。在", c("trash"), "选中该页，右键选择", l("pageAction.restore"), "。"],
            ["如果恢复会影响其他页面，先查看会一起恢复的页面。勾选要一同恢复的手动回收页面，再点", l("pageAction.restore"), "。"]
        ]
    },
    {
        id: "links",
        heading: "链接、块引用和同步块",
        intro: ["链接用于跳转。行内引用嵌在文字里，块引用以卡片显示目标并可展开内容。同步块是同一块内容的多个位置，编辑一处会更新其他位置。"],
        steps: [
            ["选择文字，在", l("menu.format"), "菜单选择", c("link", true), "来插入网址。链接到工作区内的内容时，可用", l("editor.inline"), "，或从", c("blockMenu", true), "选择", l("editor.reference"), "。"],
            ["复制整个块后，在同一工作区粘贴时可选择", c("paste", true), "创建副本，或选择", l("editor.pasteSynced"), "共享原块。也可从块菜单选择", l("editor.sync"), "，再挑选目标块。"],
            ["要去掉一个同步位置，在块菜单选择", l("editor.removeHere"), "。要删除共享内容的所有位置，选择", l("editor.deleteEverywhere"), "，查看受影响的页面后确认。"]
        ]
    },
    {
        id: "papers",
        heading: "导入文献、阅读和批注",
        intro: ["可以从 PDF、本地 BibTeX 文件或文献标识符建立资料。批注保存在工作区中，打开批注可以回到文献的原位置。"],
        steps: [
            ["在", l("menu.file"), "菜单选择", c("importPDF"), "、", c("importBibTeX"), "或", c("addByIdentifier"), "。检查导入预览或识别结果并确认。"],
            ["打开文献和附件。选中文字后选一个高亮颜色，或打开工具栏的", l("reader.areaHighlight"), "，在同一页画出矩形后选色。"],
            ["点击 PDF 中的高亮可打开批注。同一点有多条高亮时先选一条。独立打开批注页后，点击", l("reader.locateOriginal"), "，可切回相应的附件和位置。"]
        ]
    },
    {
        id: "feeds",
        heading: "订阅和导入文章",
        intro: ["订阅用来跟踪新文章。把文章导入文献库后，可在文献页整理书目信息和附件。"],
        steps: [
            ["打开", c("feed"), "，选择", l("feed.addSource"), "。填写订阅地址，点击", l("feed.validateAndSave"), "。"],
            ["要更新单个订阅，右键订阅源并选择", l("feed.refresh"), "。要更新启用的订阅，使用工具栏的", l("feed.refreshAll"), "。"],
            ["打开文章，选择", l("feed.importPaper"), "并核对结果。导入后可从订阅读者打开对应文献。"]
        ]
    },
    {
        id: "planning",
        heading: "任务、日程、提醒和重复",
        intro: ["使用页面的状态属性跟踪任务，用日期与时间属性安排日程。总览能列出未完成任务。日历按选定的日期属性显示页面。"],
        steps: [
            ["在页面属性中填写状态和日期。打开", c("overview"), "查看", l("overview.todo"), "，或打开", c("calendar"), "，在日历菜单用", l("calendar.chooseDate"), "选中要显示的日期属性。"],
            ["点击日期属性旁的铃铛设置提醒。选择提前量或指定时间，检查提醒触发时间后保存。"],
            ["点击支持重复的日期属性旁的重复图标，设定间隔、下一次和结束条件后点击", l("repeat.save"), "。要停止后续重复，返回同一处选择", l("repeat.stop"), "。"]
        ]
    },
    {
        id: "views",
        heading: "视图",
        intro: ["活动栏里的", c("library"), "、", c("papers"), "、", c("calendar"), "、", c("feed"), "和", c("overview"), "是内置视图。你还可以保存一套视图设置，或在页面中插入视图块。"],
        steps: [
            ["内置视图不属于任何页面。例如，点击活动栏的", c("calendar"), "可查看工作区里有日期的页面。"],
            ["已保存视图属于它的内置视图。例如，在", c("library"), "筛选未完成任务，点击工具栏左侧的“视图：全部”，选择", l("savedView.save"), "并命名为“待办”。选择", l("savedView.pin"), "后，就能从侧栏的", l("shell.pinned"), "打开它。"],
            ["表格、看板和日历块跟随所在页面。例如，在项目页插入一个只显示该项目任务的看板，在项目页里编辑或删除这个看板。"],
            ["保存的视图会记住条件、排序、分组和列设置。打开同一视图的标签共享这些设置，各自保留搜索词、选中项和分组折叠。"],
            ["要试用另一套设置，在视图菜单选择", l("savedView.temporary"), "。要保存一个可独立修改的副本，使用", l("savedView.copy"), "。"]
        ]
    },
    {
        id: "packages",
        heading: "导出和导入页面包",
        intro: ["页面包用来分享选中的页面及相关附件。ZIP 中带有可直接阅读的 Markdown，正常导出还带有可导入的页面数据。"],
        steps: [
            ["选择要导出的页面，右键选择", c("exportPagePackage"), "。用", l("pagePackage.includeLinked"), "控制链接范围，并在列表中取消不需要随包带出的页面。"],
            ["检查页面和附件后导出。如果发现附件缺失，可取消，或选择", l("pagePackage.readingOnly"), "保存可用的阅读副本。"],
            ["在", l("menu.file"), "菜单选择", c("importPagePackage"), "。检查预览中的页面、附件、属性和包外链接，再点", l("pagePackage.import"), "。导入后，新副本会出现在当前工作区。"]
        ]
    },
    {
        id: "backups",
        heading: "备份和打开备份",
        intro: ["工作区备份包含全部正文、已保存的附件、最近访问记录和历史通知。只存了链接的资源不会复制进备份。页面包适合分享选定页面，备份用于保留整个工作区。"],
        steps: [
            ["在", l("menu.file"), "菜单选择", c("backupWorkspace"), "并指定保存位置。可打开", c("showOperations"), "查看复制和校验进度。"],
            ["要打开备份，在", l("menu.file"), "菜单选择", c("openBackup"), "，选中备份，再指定一个空文件夹作为新工作区。"]
        ]
    }
];