# Feed 实现说明

Feed 用于追踪论文和实验室博客，完成“添加来源 → 自动抓取更新 → 阅读正文或摘要 → 加入文献库”的流程。支持 RSS、Atom、JSON Feed、arXiv 查询以及 Anthropic 官网列表页，内容和阅读状态保存在工作区的 SQLite 数据库中。每个来源是工作区里的一个订阅源页面，抓到的文章保存在单独的条目表里。

本模块对应用户需求 LB-USR-1-1 至 1-22、1-28 和 1-29，其中订阅分组（LB-USR-1-4 和其他条目中涉及分组的部分）未实现。

## 使用方式

进入工作区后，点击活动栏的订阅图标打开 Feed。左边是来源，中间是条目列表，右边是阅读区。拖动分隔条可以调整来源栏和列表的宽度。窗口变窄时，来源栏收进工具栏的选择框。再窄时，打开条目后切到阅读区，可返回列表。

点击订阅工具栏或总览的“添加来源”，在对话框内选择添加方式并保存。保存时会立即抓取并校验来源。名称可以留空，此时使用来源自带的标题。

| 添加方式 | 抓取方式 | 每次导入范围 |
| --- | --- | --- |
| 订阅地址（RSS、Atom、JSON Feed） | 下载后按格式解析 | 本次返回的全部条目，去重并按日期排序 |
| 网站地址 | 读取网页声明的订阅地址，再按订阅地址处理 | 同上 |
| arXiv 仅填写领域 | 使用领域对应的 Atom 每日公告 | 来源返回的全部公告条目，可能超过 10 篇 |
| arXiv 填写关键词 | 调用 arXiv 查询接口，返回 Atom | 最近提交的最多 10 篇匹配论文 |
| OpenAI News | 使用 `https://openai.com/news/rss.xml` | 本次返回的全部文章 |
| Anthropic News、Engineering | 解析官网列表页 | 本次返回的全部文章 |

每次刷新都会保留已保存的文章和阅读状态。arXiv 的查询条件见[下文](#arxiv)。

每个来源可以单独设置是否自动刷新和刷新间隔（15 分钟至 24 小时，按分钟填写）。新来源默认自动刷新，间隔取设置中的默认值，初始为 1 小时。关闭自动刷新后，来源只在手动刷新时抓取，原来的间隔仍会保留。来源有三种状态：

| 状态 | 抓取 | 内容 |
| --- | --- | --- |
| 启用 | 按间隔自动刷新，也可手动刷新 | 出现在“全部内容”和未读数中 |
| 已暂停 | 不抓取；恢复前先抓取并校验来源，确认恢复后更新条目 | 仍出现在“全部内容”和未读数中 |
| 已取消 | 不抓取 | 保留在“已取消”分组下，不计入“全部内容”和未读数；重新订阅或再次添加同一地址会接续原来的历史 |

列表可按来源、阅读状态、发布时间排序方向或标题与摘要的搜索词查看。列表滚动时按需读取可见行，滚动条反映全部结果。来源、阅读状态、排序方向和栏宽随订阅标签页保存。“关注关键词”保存在工作区中，匹配任一关键词的条目集中显示。未提供发布时间的条目在两种排序下都排在最后。条目发布时间和来源上次刷新时间按设置中的时区显示，格式为 `yyyy-MM-dd HH:mm`。

打开条目会标为已读，当前条目在筛选条件不变时仍留在列表中。连续使用方向键浏览时，停在某一条才打开正文。来源右键菜单和标签栏的更多菜单可刷新、编辑、修改刷新设置、暂停或取消订阅，也可以确认将某个来源或全部来源标为已读。条目右键菜单可更改阅读状态、打开原文、复制链接或加入文献库。阅读区沿用编辑器的正文字号，显示来源提供的正文并标明仅摘要的条目。工具栏可切换前后篇，再次打开同一条目时恢复阅读位置。

“加入文献库”为条目创建文献页，条目显示“已入库”并可直接打开该页。文献库中可能已有同一篇文献时，会先让用户选择沿用已有文献还是新建。文献移入回收站、恢复或永久删除时，订阅只更新关联条目的标记、菜单和阅读区状态。条目有可用的 PDF 地址，且设置中开启了自动下载 PDF 时，新建文献后会在后台下载 PDF，挂到文献的“附件”上，详见[加入文献库](#加入文献库)。

### 来源即页面

订阅源是一种页面类型，来源名称就是页面标题，订阅地址、状态、刷新间隔和刷新结果都是它的属性，是否自动刷新另存在 `feed_schedule` 表中：

- 订阅源页面和其他页面一样出现在知识库的列表和搜索中，类型筛选里有“订阅源”。在标签页里打开它，来源名称和反向链接显示在上方，订阅列表固定在该来源。属性栏和页面操作仍可使用，标签栏的更多菜单也包含订阅操作。订阅地址、状态和刷新间隔要通过订阅对话框修改。正文不能写内容。
- 删除来源就是把页面移进回收站：它不再刷新，它和它的条目也不在 Feed 中显示。从回收站恢复后，照原来的设置继续。
- 永久删除来源页面时，它的条目一并删除；已经加入文献库的文献不受影响。
- 订阅地址在回收站以外的来源之间唯一。重新添加一个“已取消”来源的地址，会恢复那个来源。如果回收站里的来源与现有来源地址相同，则不能恢复。

## 模块组织

```mermaid
flowchart TD
    UI[FeedView 和 SourceForm] --> API[window.api.feed]
    API --> IPC[preload 与 feed IPC]
    Timer[会话内的定时检查] --> Timers[定时表]
    Timers -- 到期的来源 --> Service
    IPC --> Service[订阅服务模块]
    Service --> Fetch[fetchFeed]
    Fetch --> XML[RSS 和 Atom]
    Fetch --> JSON[JSON Feed]
    Fetch --> Web[Anthropic 页面]
    XML --> Entry[统一的 FeedEntry]
    JSON --> Entry
    Web --> Entry
    Entry --> Merge[归并到已保存条目]
    Merge --> Commit[统一提交入口]
    Service --> Library[文献模块]
    Library --> Commit
    Commit --> DB[(SQLite)]
    Commit --> Events[改动通知]
    Events -- feed:changed --> UI
```

| 文件 | 职责 |
| --- | --- |
| [FeedView.svelte](../renderer/components/Feed/FeedView.svelte) | 订阅视图：组合下列组件，处理查询、筛选、刷新、阅读状态和入库 |
| [FeedSources.svelte](../renderer/components/Feed/FeedSources.svelte)、[FeedToolbar.svelte](../renderer/components/Feed/FeedToolbar.svelte)、[FeedStatus.svelte](../renderer/components/Feed/FeedStatus.svelte) 和 [FeedReader.svelte](../renderer/components/Feed/FeedReader.svelte) | 来源栏、工具栏、来源状态与关注关键词、阅读区的界面 |
| [SourceDialog.svelte](../renderer/components/Feed/SourceDialog.svelte) | 添加、编辑、暂停、恢复、取消和重新订阅的对话框 |
| [SourceForm.svelte](../renderer/components/Feed/SourceForm.svelte) | 来源表单、博客预设、arXiv 查询条件和刷新设置 |
| [operations.ts](../renderer/components/Feed/operations.ts) | 解析并保存来源，下载 PDF 后挂到文献页 |
| [content.ts](../renderer/components/Feed/content.ts) | 把来源的 HTML 转成可安全显示的节点 |
| [labels.ts](../renderer/components/Feed/labels.ts) | 订阅时间和刷新间隔的显示，时间格式复用 [shared/content/time.ts](../shared/content/time.ts) |
| [shared/utils/feed.ts](../shared/utils/feed.ts) | URL 校验、原文地址规范化和 arXiv 地址生成 |
| [shared/types/feed.ts](../shared/types/feed.ts) 和 [shared/feed/ipc.ts](../shared/feed/ipc.ts) | 前后端共享的数据结构与 `FeedAPI` 接口 |
| [main/feed/ipc.ts](../main/feed/ipc.ts) | 注册桌面端接口：校验参数后调用订阅服务 |
| [main/feed/service.ts](../main/feed/service.ts) | 来源管理、刷新排队、条目归并、查询、阅读状态、入库和 PDF 下载 |
| [main/feed/schedule.ts](../main/feed/schedule.ts) | 来源的设置变化时更新它在定时表里的那一行，并递增来源的修订号 |
| [main/feed/parser.ts](../main/feed/parser.ts) | 网络请求、格式识别与解析、PDF 地址识别、错误分类及 arXiv 请求排队 |
| [main/feed/anthropic.ts](../main/feed/anthropic.ts) | Anthropic News 和 Engineering 页面适配 |
| [main/attachments/download.ts](../main/attachments/download.ts) | 流式下载附件，按调用者要求校验文件类型 |
| [main/attachments/service.ts](../main/attachments/service.ts) | 保存工作区附件、保护等待挂上的文件并回收未引用的附件 |
| [main/knowledge/scheduler.ts](../main/knowledge/scheduler.ts) | 每 15 秒检查一次到期的来源，另为提醒按时刻定时；由工作区会话启停 |
| [main/knowledge/events.ts](../main/knowledge/events.ts) | 统一的改动通知，订阅相关的改动在这里发出 `feed:changed` |

订阅服务是一个单例模块，属于当前打开的工作区会话（[main/session.ts](../main/session.ts)）。关闭工作区时，排队和进行中的抓取、PDF 下载都被中止，返回的结果不会写进库。订阅条目和刷新状态通过知识库的统一提交入口更新。下载模块保存附件后，由订阅视图将其挂到文献页，这次编辑同时进入工作区和文献页的撤销历史。

`FeedView` 接受一个 `FeedAPI` 参数，桌面端默认使用 `window.api.feed`。`pnpm dev:feed` 启动的浏览器预览传入使用 HTTP 的实现，与桌面端复用同一套页面和服务逻辑。预览在 `.local/feed-preview/workspace` 打开一个完整的工作区，所以“加入文献库”和 PDF 下载也能用；页面靠轮询一个版本号代替桌面端的变化通知。预览中入库直接新建文献页，不检查重复。

## 抓取与解析

### 请求

桌面端使用 Electron 的 `net.fetch`，沿用系统的代理设置；浏览器预览的服务端使用 Node.js 的 `fetch`。请求超时 30 秒，响应体最多读取 10 MB，不带 Cookie。

来源返回的 `ETag` 和 `Last-Modified` 随来源保存，下次请求原样放进 `If-None-Match` 和 `If-Modified-Since`。来源回答 304 时不下载也不解析，只记录本次检查成功。

编码依次取字节序标记、XML 声明中的 `encoding`、`Content-Type` 中的 `charset`，都没有时按 UTF-8。GBK、GB2312 等声明了编码的来源可以正常显示。

失败分为两类，界面显示对应的原因：

| 类别 | 情况 | 之后 |
| --- | --- | --- |
| 临时 | 超时、无法连接、响应为空、HTTP 408、425、429 和 5xx | 30 秒、2 分钟、10 分钟后各重试一次，仍失败则等下一个刷新间隔 |
| 不会自行恢复 | HTTP 401、403、404、407、410 等其他错误状态，证书无效，内容不是订阅，超过 10 MB | 等下一个刷新间隔 |

关闭了自动刷新的来源不会自动重试。

来源在 HTTP 408、425、429 和 5xx 响应中通过 `Retry-After` 要求的等待时间（秒数或日期，最长按 24 小时）优先于更短的本地间隔。等待结束前也不能手动刷新，“刷新全部”会跳过该来源。网络类失败的底层原因和来源的主机名写入应用日志。失败不会删除已保存的内容，也不影响其他来源。

### RSS、Atom 和 JSON Feed

内容以 `{` 开头或类型为 JSON 时按 JSON Feed 1.x 解析，其余交给 `rss-parser`。XML 根元素之前出现 `DOCTYPE` 声明时拒绝解析，因为它可以定义外部实体；文章正文里出现的同样文字属于内容，照常保存（有的博客把每篇文章作为完整的 HTML 文档发布）。各格式统一转换成 `FeedEntry`：

| 字段 | 内容 |
| --- | --- |
| `externalId` | RSS `guid`、Atom `id` 或 JSON Feed `id`；来源没有提供时为 `null` |
| `title` | 标题，合并多余空白；缺失时取摘要开头 80 个字符 |
| `url` | 可用的原文 HTTP 或 HTTPS 地址，缺失或不安全时为 `null` |
| `authors` | 来源提供的全部作者 |
| `summary` | 纯文本摘要 |
| `content` | 来源提供的 HTML，原样保存，显示时再处理；纯文本来源为空 |
| `fullContent` | 来源是否给出了正文。RSS 看 `content:encoded`，Atom 看 `content`，JSON Feed 看 `content_html` 或 `content_text` |
| `publishedAt` | 发布时间的毫秒时间戳，缺失或无效时为 `null` |

非 arXiv 来源先去重，再按日期从新到旧保存全部条目，缺失日期的条目排在后面。

### 从网站地址发现订阅

保存来源时，如果地址返回的是网页，会读取其中 `<link rel="alternate">` 声明的 RSS、Atom 或 JSON Feed 地址，采用第一个，并把来源地址保存为该订阅地址。网页没有声明订阅地址时提示改填订阅地址。发现只在保存时进行；已保存的来源在刷新时返回网页会按格式错误处理。

### arXiv

添加 arXiv 来源时，例如填写领域 `cs.AI, cs.LG`、关键词 `large language model`，会生成以下查询条件：

```text
(cat:cs.AI OR cat:cs.LG) AND (ti:"large language model" OR abs:"large language model")
```

多个领域之间取“或”，领域条件与关键词条件之间取“且”；关键词按完整短语匹配标题或摘要。接口参数使用 `sortBy=submittedDate`、`sortOrder=descending`、`start=0` 和 `max_results=10`。只有领域时生成的地址形如 `https://rss.arxiv.org/atom/cs.AI+cs.LG`。

查询接口返回的错误条目会作为失败处理。发往 `arxiv.org` 及其子域的请求共用串行队列，上一个请求结束后至少等待 3 秒再开始下一个。带版本号的条目标识会被保留，不同版本不会自动合并。

### Anthropic

适配器只识别 Anthropic 的 `/news` 和 `/engineering` 列表地址。它从 HTML 中提取 `self.__next_f.push` 携带的公开 JSON 数据，合并数据分片并遍历其中的 `article` 对象，不执行网页脚本。

同一篇文章会在页面数据里出现多次，每次带的字段不同，适配器按 `slug` 合并后再取标题、日期和摘要。页面数据还包含全站导航菜单里的文章，所以需要挑出属于本页的：

| 页面 | 选取规则 | 原文地址 |
| --- | --- | --- |
| News | `articleType` 为 `news` | `/news/<slug>` |
| Engineering | `articleType` 为 `research`，且分类为 Engineering 或页面中有指向它的链接 | `/research/<slug>` |

文章带 `linkedUrl` 时以它为原文地址。条目标识沿用 `https://www.anthropic.com/<页面>/<slug>` 的形式，与原文地址无关，这样官网调整地址后已保存的条目仍能对上。合并后按日期排序，保存列表中的全部文章。页面中没有识别出文章时刷新会报错并保留旧数据。

这个适配器依赖官网的页面数据结构。2026 年 11 月官网把文章类型从 `post`、`engineeringArticle` 统一成 `article`，适配器随之重写过一次；今后结构再变时需要再次调整。

## 数据保存与刷新

表结构由工作区的唯一基线定义，旧版本工作区的升级见[数据库开发说明](数据库开发.md)。

**来源**是 `feed` 类型的页面，名称是页面标题，其余都是内置属性：

| 属性 | 类型 | 作用 |
| --- | --- | --- |
| `feed_url` | 网址 | 订阅地址 |
| `feed_status` | 单选 | 启用、暂停、已取消 |
| `feed_refresh` | 重复 | 刷新间隔，例如“每 60 分钟”；是否自动刷新由 `feed_schedule` 表决定 |
| `feed_last_refreshed`、`feed_last_checked` | 时间（分） | 上次成功刷新、上次尝试刷新 |
| `feed_last_added` | 数字 | 上次新增的条目数 |
| `feed_error`、`feed_failures` | 文本、数字 | 上次失败的原因、连续失败次数 |
| `feed_etag`、`feed_last_modified` | 文本 | 条件请求用的 `ETag` 和 `Last-Modified` |

除了地址、状态和间隔，其余属性都是隐藏、只读的，由刷新写入。

**刷新设置**保存在 `feed_schedule` 表，每个来源一行，永久删除来源时级联删除：

| 字段 | 作用 |
| --- | --- |
| `source_id` | 来源页面 |
| `automatic` | 是否自动刷新 |
| `revision` | 修订号。来源的地址、状态、间隔、自动刷新开关变化，以及移入回收站或恢复时递增，用来识别过期的请求和对话框 |
| `retry_after` | 来源通过 `Retry-After` 要求等到的时间，没有要求时为空 |

**条目**保存在 `feed_items` 表：

| 分组 | 字段 |
| --- | --- |
| 归属 | `id`；`source_id` 指向来源页面，永久删除来源时级联删除 |
| 判断是否同一篇 | `external_id`、`normalized_url`、`content_fingerprint` |
| 来源给的内容 | `title`、`url`、`authors`、`summary`、`raw_content`、`has_full_content`、`published_at`、`pdf_url` |
| 个人状态，刷新不覆盖 | `is_read`、`reading_position`、`paper_id` |

`paper_id` 故意不加外键：文献被永久删除后，条目仍能显示“已删除”并允许重新入库。关注关键词保存在 `workspace_meta.settings.feedKeywords`。

### 自动刷新

自动刷新和提醒共用工作区的定时表。来源处于启用状态且开启自动刷新时，定时表里有一行 `(来源页面, feed_refresh, 0)`，它的 `due_at` 就是下次刷新的时间。暂停、取消或关闭自动刷新时，这一行被删掉；恢复、重新订阅或重新开启时再加上。来源移入回收站后这一行保留，但不会触发刷新；从回收站恢复时沿用原来的时间，已到期的立即刷新。

工作区会话每 15 秒检查一次，把到期的来源交给订阅服务抓取；提醒另按各自的时刻派发。打开工作区时会立即检查一次，所以应用关闭期间到期的来源会在打开后马上补抓。手动“刷新全部”抓取所有启用的来源，不看是否到期，但会跳过仍在 `Retry-After` 等待期内的来源。

抓取成功后，下次刷新时间是“现在 + 间隔”；失败时按上文的重试规则写回。取消一次自动刷新只跳过这一次，下次刷新时间同样是“现在 + 间隔”。

手动和自动刷新共用一个队列，最多同时抓取 4 个来源；排队中的来源在界面上同样显示为刷新中。同一来源的并发刷新共用一个请求。

请求在事务外进行。排队中的来源轮到它时、以及结果返回时，都会重新检查：来源已被暂停、取消或删除，或者修订号已经变化，就跳过或作废这次结果。

### 条目归并

抓到的条目按以下顺序寻找已保存的同一条目，找到则更新，找不到才新增：

1. 来源条目标识 `external_id`。
2. 规范化后的原文地址：统一为 HTTPS，去掉片段、`utm_*` 等跟踪参数和末尾斜杠，查询参数排序。
3. 内容指纹：标题、作者和发布时间的 SHA-256。只用于有发布时间或没有原文地址的条目，避免把同名的不同文章合并。

两个条目的标识都存在且不同时，视为不同条目，不再比较地址和指纹。

更新已有条目时补全或采用来源的最新标题、地址、作者、摘要、正文和 PDF 地址；本地 UUID、已读状态、阅读位置、文献关联和首次记录的发布时间保持不变。导入文献时，来源记录使用订阅源当前的地址，以及条目的 `external_id`。去重以来源为单位，同一文章出现在两个来源中时仍会保存两份。

添加来源、修改来源地址和恢复已暂停的来源时，先抓取并校验，成功后在同一事务中保存配置和条目，失败不会替换原有配置；已保存的条目全部保留。只修改名称或刷新设置时不重新抓取。

### 查询

查询通过 SQLite 完成。每次查询返回全部匹配条目的有序 ID，以及锚点附近最多 96 行；滚动时再按 ID 批量读取其余行。列表行不含摘要和正文，它们在打开条目时读取。未读数从保存的条目实时计算。

## 正文显示

来源的 HTML 不可信。[content.ts](../renderer/components/Feed/content.ts) 在不会加载和执行任何内容的文档中解析它，再只用允许的元素重建节点：

- 保留段落、标题、列表、引用、代码、表格、图片和链接等排版元素，不复制来源的任何属性。
- `script`、`style`、`iframe`、表单、`svg` 等连同其内容一起丢弃。
- 链接只保留 HTTP 和 HTTPS 地址，点击后由主进程交给系统浏览器。
- 图片只通过 HTTPS 加载，延迟加载且不发送来源页面信息；声明尺寸不超过 2 像素的图片视为跟踪像素，不显示。

应用的内容安全策略为此允许加载 HTTPS 图片，脚本仍只允许应用自身的。

## 加入文献库

入库前先在文献库中查找可能重复的文献，依据是订阅条目 ID、DOI 和标题。有匹配时由用户选择沿用已有文献或新建；沿用时可以用条目的信息补充已有文献，条目随后关联到该文献。

新建文献页时写入标题、作者、原文地址、摘要（超过 4000 字符时截断）和发布日期。能从原文地址或条目标识中识别出 DOI 或 arXiv 编号时，同时写入 DOI，arXiv 论文的类型设为预印本。`source_snapshot` 隐藏属性记录入库时的完整条目、来源名称和来源当前的订阅地址。文献页的创建和条目 `paper_id` 的写入在同一次提交中完成。

`paper_id` 是条目到文献页的唯一关联。已入库的条目再次入库或被重新抓到时，仍指向原来的文献页。文献页进入回收站或不存在时，条目会提示，用户确认后直接新建文献页，不再检查重复。

### PDF

解析时会识别条目的 PDF 地址，存进 `pdf_url`：

- arXiv 的摘要页地址（`/abs/<编号>`）换算成 `https://arxiv.org/pdf/<编号>`；
- 其他来源取类型为 `application/pdf` 的第一个附件：RSS 的 `enclosure`、Atom 的 `link`、JSON Feed 的 `attachments`。

设置中的自动下载 PDF 默认开启。开启时，如果新建了文献，并且条目有 PDF 地址，或能由 arXiv 编号得出地址，订阅视图会在入库完成后发起下载。沿用已有文献时不自动下载。收到附件 ID 后，界面先保存页面编辑缓冲，再把附件追加到文献的“附件”属性上。每次下载都是独立的新附件，不和已有文件比对。下载时使用响应或地址提供的文件名。连续 30 秒收不到数据会超时，文件内容必须以 `%PDF-` 开头。

条目带有 PDF 地址而文献还没有 PDF 时，阅读区显示“重新获取 PDF”按钮，下载中显示进度状态，失败时显示原因。没有自动下载，或用户把 PDF 从文献的附件里移除后，也用这个按钮获取。同一条目同时只有一个下载。

## 前后端接口

接口定义在 `FeedAPI` 中，由 preload 映射到 `feed:*` IPC 通道。主进程校验调用来自应用窗口的主框架，并检查参数类型，业务规则由订阅服务检查。

| API | 作用 |
| --- | --- |
| `getState(query, around?)` | 返回匹配的完整排序 ID、锚点附近的一批行、来源及聚合未读数、匹配总数和关注关键词 |
| `getRows(ids)` | 读取指定 ID 的列表行，供订阅和总览按需补读 |
| `getItem(id)` | 返回单个条目的完整内容、阅读位置和文献状态 |
| `resolveSource(input)` | 检查来源设置，需要时抓取并校验地址，返回本次会话的一次性凭据。用于添加、编辑、恢复和重新订阅来源，以及修改刷新设置 |
| `saveSource(resolution)` | 用凭据保存来源、刷新设置和已抓取的条目，返回来源 ID |
| `discardSource(resolution)` | 放弃未保存的解析结果 |
| `setSourceStatus(id, action, revision?)` | 暂停或取消订阅；恢复要通过 `resolveSource` 和 `saveSource` |
| `refresh(sourceId?)` | 刷新单个来源，省略 ID 时刷新全部启用的来源；抓取失败记录在来源上 |
| `setRead(id, isRead)`、`markAllRead(sourceId?)` | 保存已读或未读状态 |
| `setPosition(id, progress)` | 保存条目的阅读位置 |
| `setKeywords(keywords)` | 保存关注关键词 |
| `preparePaperImport(id, replace?)` | 返回条目对应的候选文献，供界面检查重复；已入库时返回文献页 ID |
| `importItem(id, replace?, input?)` | 按用户的选择加入文献库，返回文献页 ID 和本次是否需要自动下载 PDF |
| `fetchPDF(id)` | 为已入库的条目下载 PDF，成功时返回文献页 ID 和附件 ID，供界面挂上 |
| `openItem(id)` | 从数据库读取原文地址，校验后调用系统浏览器 |
| `onChanged(listener)` | 订阅 `feed:changed` 通知。后台刷新、PDF 下载和订阅源页面变化通过它通知订阅读取最新数据。文献的回收、恢复和永久删除通过页面变化通知更新已读取的关联条目 |

## 测试

- `pnpm test:feed`：解析、编码、条件请求、网页发现、PDF 地址识别与下载、错误分类、重试间隔、调度与排队、归并、筛选和入库规则。
- `pnpm test:db` 中的 `tests/feed.test.ts`：订阅源页面、刷新设置、定时行和条目在工作区里的保存，暂停、恢复和取消，过期结果的作废，以及与真实文献库的入库和 PDF 下载对接。

## 当前限制

- 未实现订阅分组和自动入库。
- 博客只导入来源本次返回的文章。两次刷新之间已从来源移除的文章无法补回。
- 只显示来源自己提供的正文，不抓取原文网页提取全文。只支持 HTTPS 图片。
- Anthropic 适配器随官网页面结构变化而失效，届时该来源会报“未找到 Anthropic 文章”，需要更新适配器。
- 调度只使用用户设置的间隔，不读取来源的 `Cache-Control` 或 `ttl`；来源永久重定向后不会自动改写保存的地址。
- 从订阅入库时，只使用来源提供的 PDF 地址或由 arXiv 编号得出的地址，不从原文网页里找 PDF。
- 同一文章出现在多个来源中时，订阅列表里会有多个条目，入库时才检查重复。
- 订阅条目尚未接入全局搜索。