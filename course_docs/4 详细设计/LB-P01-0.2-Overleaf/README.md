# 知织（Labloom）界面表示包详细设计说明书

本目录是 LB-P01 的 0.3 版独立分册，文档编号为 LB-DDD-0001-P01。主文件为 `LB-P01.tex`。正文采用课程 CSCI 详细设计说明书模板的六章结构，另有术语和公开接口两个附录。

## 编译

在 Overleaf 中将 ZIP 导入为新项目，主文档选 `LB-P01.tex`，编译器选 XeLaTeX。中文使用 Fandol 字体。插图、封面、目录样式和各章源文件随项目提供。

本地可在本目录执行以下命令。生成的 PDF 和 SyncTeX 文件位于 `../../../.local/course-docs/LB-P01/`。

```sh
latexmk -xelatex -synctex=1 -interaction=nonstopmode -halt-on-error -outdir=../../../.local/course-docs/LB-P01 LB-P01.tex
```

若直接使用 XeLaTeX，请重复编译到页码、交叉引用和长表列宽稳定。源文件使用 UTF-8。编译需要含 ctex、Fandol、TeX Gyre、Latin Modern、TikZ 和 latexmk 的 TeX Live 环境。

## 编辑与核对

| 文件 | 用途 |
| --- | --- |
| `LB-P01.tex` | 设置文档编号、版本、编制单位、日期和源码版本 |
| `frontmatter/` | 封面、修改记录、场景索引。批准者按实际签署情况填写 |
| `chapters/01-*`、`02-*` | 范围、依据和界面示例数据说明 |
| `chapters/03-*` | 单元分配、接口、运行顺序、性能和约束 |
| `chapters/04-*` | 7 组共 28 个设计单元的界面和处理方法 |
| `chapters/05-data.tex` | 窗口内部状态与跨包交换的数据 |
| `chapters/06-trace.tex`、`trace-*.tex`、`check-*.tex` | 需求、参与单元、测试用例及核对场景 |
| `chapters/appendix*.tex` | 术语和 AppAPI 接口索引 |
| `figures/`、`styles/` | 7 张 TikZ 设计图、22 张界面预览及通用排版定义 |

第 3 章按设计单元列需求，第 6 章按需求反查单元。修改功能分配时，请同步核对 `03-allocation.tex` 与 `trace-p01.tex`。PDF 中的目录、场景索引页码、单元标识和核对用例均可点击。

## 资料范围

分册采用需求 0.6、概要设计 1.9、系统测试用例及记录表 0.7 和仓库提交 `5d5163a`。第 6 章追踪 68 项功能需求及 43 项非功能要求。5-4、7-13、8-3 和 7-4 的 PDF 全文检索列入后续版本。附录 B 按 13 组列出 173 个方法。

章节写法参考仓库 `course_docs/4 详细设计/示例/` 中王浩立和李天夫的界面包分册。沿用 0.2 版的界面预览，使用知织的 Svelte 组件在 Chromium 中渲染，采用模拟的 AppAPI、演示工作区和示例 PDF。为完整呈现恢复对话框的列表圆点，截图时将列表起始缩进调到 24 像素。操作截图与核对场景用于解释设计，实际测试结果以系统测试记录为准。

更新图后应先查看导出 PDF 中的整图，再放大核对文字、图标、连线、箭头及边框。