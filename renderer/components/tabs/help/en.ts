import { command as c, label as l, type HelpChapter } from "./content";

export const chapters: readonly HelpChapter[] = [
    {
        id: "pages",
        heading: "Pages, independent retention, and recycling",
        intro: ["A page marked ", l("attributeName.independent"), " can stay on its own. Without that setting, the page goes to the Recycle Bin if no independently kept page can reach it through links."],
        steps: [
            ["In the ", l("menu.file"), " menu, choose ", c("newPage", true), " and enter a title and body. In the page properties, turn ", l("attributeName.independent"), " on or off."],
            ["To recycle a page yourself, right-click it and choose ", l("pageAction.trash"), ". To bring it back, right-click it in the ", c("trash"), " and choose ", l("pageAction.restore"), "."],
            ["If restoring the page affects other pages, review the ones that will come back with it. Check any manually recycled pages you also want back, then choose ", l("pageAction.restore"), "."]
        ]
    },
    {
        id: "links",
        heading: "Links, block references, and synced blocks",
        intro: ["Links take you to another location. Inline references sit in the text, and block reference cards can show the target’s content. A synced block appears in multiple places, and edits to it show up in each place."],
        steps: [
            ["Select text and use ", c("link", true), " in the ", l("menu.format"), " menu to add a web address. To point to something in the workspace, use ", l("editor.inline"), " or open the ", c("blockMenu", true), " and choose ", l("editor.reference"), "."],
            ["After copying a whole block, choose ", c("paste", true), " in the same workspace to make a copy or ", l("editor.pasteSynced"), " to share the original. You can also choose ", l("editor.sync"), " in the block menu and pick a target block."],
            ["To remove one synced placement, choose ", l("editor.removeHere"), " in the block menu. To remove the shared content everywhere, choose ", l("editor.deleteEverywhere"), ", review the affected pages, and confirm."]
        ]
    },
    {
        id: "papers",
        heading: "Import papers, read, and annotate",
        intro: ["You can add papers from PDFs, local BibTeX files, or publication identifiers. Annotations are saved in the workspace and can take you back to the original location."],
        steps: [
            ["In the ", l("menu.file"), " menu, choose ", c("importPDF"), ", ", c("importBibTeX"), ", or ", c("addByIdentifier"), ". Check the import preview or lookup results and confirm."],
            ["Open a paper and its attachment. Select text and choose a color, or turn on ", l("reader.areaHighlight"), " in the toolbar, draw a rectangle on one page, and choose a color."],
            ["Click a PDF highlight to open its annotation. If highlights overlap, pick one from the list. When an annotation is open as its own page, choose ", l("reader.locateOriginal"), " to return to the attachment and location."]
        ]
    },
    {
        id: "feeds",
        heading: "Subscribe to feeds and import articles",
        intro: ["Feeds help you keep up with new articles. Once you import an article to the paper library, you can organize its metadata and attachments on the paper page."],
        steps: [
            ["Open ", c("feed"), " and choose ", l("feed.addSource"), ". Enter the feed address and choose ", l("feed.validateAndSave"), "."],
            ["To update one feed, right-click its source and choose ", l("feed.refresh"), ". To update enabled feeds, choose ", l("feed.refreshAll"), " in the toolbar."],
            ["Open an article, choose ", l("feed.importPaper"), ", and review the result. After import, you can open the paper from the feed reader."]
        ]
    },
    {
        id: "planning",
        heading: "Tasks, schedules, reminders, and repeats",
        intro: ["Use page status properties to track tasks and date or time properties to schedule them. Overview lists unfinished tasks, and Calendar displays pages by the selected date property."],
        steps: [
            ["Fill in a status and date in the page properties. Open ", c("overview"), " to see ", l("overview.todo"), ", or open ", c("calendar"), " and use ", l("calendar.chooseDate"), " in the calendar menu to choose a date property."],
            ["Click the bell next to a date property to set a reminder. Choose a lead time or a specific time, check when it will fire, and save."],
            ["Click the repeat icon next to a supported date property, set the interval, next occurrence, and end condition, and choose ", l("repeat.save"), ". To stop future occurrences, return to the same menu and choose ", l("repeat.stop"), "."]
        ]
    },
    {
        id: "views",
        heading: "Views",
        intro: [c("library"), ", ", c("papers"), ", ", c("calendar"), ", ", c("feed"), ", and ", c("overview"), " are built-in views in the activity bar. You can also save a view's settings or insert a view block into a page."],
        steps: [
            ["Built-in views are outside individual pages. For example, open ", c("calendar"), " in the activity bar to see dated pages in the workspace."],
            ["A saved view belongs to its built-in view. For example, filter ", c("library"), " to show unfinished tasks, open “View: All” on the toolbar, and choose ", l("savedView.save"), " to name it “To do.” Choose ", l("savedView.pin"), " to find it under ", l("shell.pinned"), " in the sidebar."],
            ["Table, board, and calendar blocks belong to the page where you insert them. For example, add a board to a project page to show its tasks, then edit or delete the board on that page."],
            ["A saved view remembers its filters, sorting, grouping, and columns. Tabs bound to that view share those settings and each keep their own search terms, selection, and collapsed groups."],
            ["To try out different settings, choose ", l("savedView.temporary"), " from the view menu. To keep an independently editable copy, choose ", l("savedView.copy"), "."]
        ]
    },
    {
        id: "packages",
        heading: "Export and import page packages",
        intro: ["A page package shares selected pages and related attachments. The ZIP contains Markdown you can read directly, and a regular export also includes data you can import."],
        steps: [
            ["Select the pages to export, right-click, and choose ", c("exportPagePackage"), ". Use ", l("pagePackage.includeLinked"), " to choose how far to follow links, and clear the pages you do not need."],
            ["Review the pages and attachments, then export. If any attachments are missing, cancel or choose ", l("pagePackage.readingOnly"), " to keep the available reading copies."],
            ["In the ", l("menu.file"), " menu, choose ", c("importPagePackage"), ". Review the pages, attachments, attributes, and external links in the preview, then choose ", l("pagePackage.import"), " to create new copies in your workspace."]
        ]
    },
    {
        id: "backups",
        heading: "Back up and open a backup",
        intro: ["A workspace backup includes all page content, stored attachments, recent visits, and notification history. Resources stored only as links are left out. Use a page package to share selected pages and a backup to preserve the whole workspace."],
        steps: [
            ["In the ", l("menu.file"), " menu, choose ", c("backupWorkspace"), " and select a destination. Open ", c("showOperations"), " to check copying and verification progress."],
            ["To open a backup, choose ", c("openBackup"), " in the ", l("menu.file"), " menu. Select the backup, then choose an empty folder for the new workspace."]
        ]
    }
];