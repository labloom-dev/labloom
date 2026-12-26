English | [中文](README.chs.md)

<p align="center"><img alt="Labloom Logo" width="150" src="resources/labloom-1x-trs.png" /></p>

<h1 align="center">Labloom</h1>

<p align="center">Where ideas take root.</p>

An all-in-one AI research workspace for the entire research lifecycle.

## Features

1. **Subscriptions**: Follow research feeds and keep up with new papers.
2. **Reading, annotations and citations**: Read papers, highlight and annotate, and cite passages in notes with links back to the source.
3. **Knowledge base**: Keep your notes, research products and papers at one place, with links between them.
4. **AI features**: Filter and recommend papers in feeds, summarize papers, explain, and manage your knowledge base with AI.

## Development

### Requirements

- Node.js 22.x or later
- pnpm
- Git

### Starting the development server

```shell
pnpm install
pnpm dev
```

### Checks

Run `pnpm typecheck`, `pnpm lint` and `pnpm test` before pushing. CI runs the same checks on pull requests and on `main`.

### Database development

Use `pnpm db:generate` to regenerate the SQL baseline after changing the definitions, `pnpm db:check` to check that the definitions and the baseline match, and `pnpm db:diagram` to view the schema. Run `pnpm test:db` for database tests.

Workspace commands require an explicit `--workspace <directory>`: `db:init` creates a development workspace, and `db:status` reads its version. The app upgrades older workspaces when it opens them. See the [database development guide](docs/数据库开发.md) for the full workflow.

### Packaging the application

```shell
pnpm build
```

## Authors

<a href="https://github.com/ljm12914"><img src="https://wsrv.nl/?url=github.com/ljm12914.png&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle&amp;output=png" width="64" height="64" alt="@ljm12914" title="@ljm12914" /></a>
<a href="https://github.com/assumeengagetry"><img src="https://wsrv.nl/?url=github.com/assumeengagetry.png&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle&amp;output=png" width="64" height="64" alt="@assumeengagetry" title="@assumeengagetry" /></a>
<a href="https://github.com/AlanRosston"><img src="https://wsrv.nl/?url=github.com/AlanRosston.png&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle&amp;output=png" width="64" height="64" alt="@AlanRosston" title="@AlanRosston" /></a>
<a href="https://github.com/Hanxu-Yan"><img src="https://wsrv.nl/?url=github.com/Hanxu-Yan.png&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle&amp;output=png" width="64" height="64" alt="@Hanxu-Yan" title="@Hanxu-Yan" /></a>
<a href="https://github.com/hamburtab"><img src="https://wsrv.nl/?url=github.com/hamburtab.png&amp;w=128&amp;h=128&amp;fit=cover&amp;mask=circle&amp;output=png" width="64" height="64" alt="@hamburtab" title="@hamburtab" /></a>