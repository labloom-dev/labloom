import { omit } from "../../shared/utils/omit";
import { type Database } from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { emptyValue, encodeValue } from "../../shared/attrs/values";
import { secondsPerDay, startOfWeek } from "../../shared/content/time";
import { defaultCalendar, type CalendarParams } from "../../shared/workspace/calendar";
import { type AttributeDefinition, type AttributeValue } from "../../shared/types/attributes";
import { columnField, type TableParams } from "../../shared/workspace/table";
import { payload } from "../../shared/content/blocks";
import { defaultBlockView, type BlockView } from "../../shared/workspace/viewBlock";
import { type ContentBlock } from "../../shared/types/content";
import { type fixture } from "./fixture";
import { seedLibrary } from "./library-fixture";

export const viewFields = {
    status: "custom:20000000-0000-4000-8000-000000000001",
    category: "custom:20000000-0000-4000-8000-000000000002",
    multiple: "custom:20000000-0000-4000-8000-000000000003",
    date: "custom:20000000-0000-4000-8000-000000000004",
    project: "custom:20000000-0000-4000-8000-000000000005",
    text: "custom:20000000-0000-4000-8000-000000000006"
};

const options = [
    { id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }, { id: "d", name: "D" }, { id: "e", name: "E" }
];
const defs: AttributeDefinition[] = [
    { id: viewFields.status, name: "Study status", type: "status", metadata: { options: [
        { id: "done", name: "Done", group: "complete" }, { id: "new", name: "To do", group: "incomplete" }, { id: "doing", name: "In progress", group: "incomplete" }
    ] } },
    { id: viewFields.category, name: "Category", type: "select", metadata: { options } },
    { id: viewFields.multiple, name: "Study method", type: "multiselect", metadata: { options } },
    { id: viewFields.date, name: "Study date", type: "day", metadata: {} },
    { id: viewFields.project, name: "Project", type: "page-link", metadata: {} },
    { id: viewFields.text, name: "Study notes", type: "string", metadata: {} }
];

export function seedViews(sql: Database, referenceDay: number): void {
    seedLibrary(sql);
    const ids = sql.prepare("SELECT id FROM pages ORDER BY id").pluck().all() as string[];
    const projects = sql.prepare("SELECT id FROM pages WHERE kind='editable' ORDER BY id LIMIT 50").pluck().all() as string[];
    const attr = sql.prepare("INSERT INTO page_attrs(page_id,attr_id,value) VALUES(?,?,?)");
    const meta = sql.prepare("INSERT INTO attrs_meta(id,type,name,metadata) VALUES (?,?,?,?)");
    const link = sql.prepare("INSERT INTO link_refs(source_kind,source_id,source_field,target_kind,target_id) VALUES ('page',?,?,'page',?)");
    sql.transaction(() => {
        for (const def of defs) meta.run(def.id, def.type, def.name, JSON.stringify(def.metadata));
        for (const [i, id] of ids.entries()) {
            const project = i % 13 ? projects[i * 7 % projects.length] : null;
            const chosen = options[i % options.length].id;
            const several = Array.from({ length: i % 3 + 1 }, (_, j) => options[(i * 3 + j) % options.length].id);
            const values: AttributeValue[] = [
                i % 11 ? defs[0].metadata.options![i % 3].id : null, i % 7 ? chosen : null, i % 17 ? several : [],
                i % 19 ? referenceDay + (i * 79 % 361 - 180) * secondsPerDay : null,
                project, i % 5 ? "Study protocol " + i : "Other protocol " + i
            ];
            for (const [j, def] of defs.entries()) {
                if (i % 31 === 0) continue;
                const value = encodeValue(def, values[j] ?? emptyValue(def.type));
                attr.run(id, def.id, typeof value === "number" ? BigInt(value) : value);
            }
            if (project && i % 31) link.run(id, viewFields.project, project);
        }
    })();
}

export function viewFixtureParams(): TableParams {
    const [status, category, multiple, date, project, text] = defs.map(def => def.id);
    return { columns: ["title", status, category, multiple, date, project, text].map(id => ({ id })), showProperties: false, query: {
        conditions: [
            { field: columnField(date), operator: "equals", values: [{ kind: "relative", period: "past-days", days: 180 }] },
            { field: columnField(text), operator: "contains", values: ["study"] },
            { field: columnField(multiple), operator: "any", values: ["a"] }
        ],
        sort: [{ field: columnField(date), direction: "desc" }, { field: columnField("title"), direction: "asc" }],
        group: { field: columnField(status), collapsed: [] }
    } };
}

export function seedEmbeddedViews(f: ReturnType<typeof fixture>): { plain: string; large: string; panel: string; blocks: string[] } {
    const [plain, large, panel] = f.sql.transaction(() => [
        f.makePage(10000, "Large page"), f.makePage(10000, "Large page with views"), f.makePage(1, "Embedded views")
    ])();
    const table = viewFixtureParams();
    const first: BlockView = { type: "table", query: table.query, columns: table.columns! };
    const board = defaultBlockView("board");
    board.query.group = { field: columnField(viewFields.status), collapsed: [] };
    const views: BlockView[] = [first, board, ...Array.from({ length: 8 }, (_, i) => {
        const type = i % 2 === 0 ? "table" : "board";
        const view = defaultBlockView(type);
        view.name = "View " + String.fromCharCode(67 + i);
        view.query.conditions = i < 2 ? [{ field: columnField(viewFields.project), operator: "in", values: [{ kind: "current-page" }] }]
            : [{ field: columnField(viewFields.category), operator: "in", values: [options[(i - 2) % options.length].id] },
                { field: columnField("title"), operator: "contains", values: [i % 2 === 0 ? "Coastal" : "海洋"] }];
        if (type === "board") view.query.group = board.query.group;
        return view;
    })];
    function block(view: BlockView): ContentBlock {
        return { id: randomUUID(), type: "view", children: [], payload: { ...payload("view"), view } };
    }
    const blocks = views.map(block), middle = [first, board, views[2]].map(block), children = [...large.children];
    for (let i = middle.length - 1; i >= 0; i--) children.splice((i + 1) * 2500, 0, middle[i].id);
    f.service.commitEdit({ pageId: panel.id, batch: 0, blocks, pageChildren: blocks.map(block => block.id) }, false);
    f.service.commitEdit({ pageId: large.id, batch: 0, blocks: middle, pageChildren: children }, false);
    return { plain: plain.id, large: large.id, panel: panel.id, blocks: blocks.map(block => block.id) };
}

export function seedCalendarViews(f: ReturnType<typeof fixture>, today: number): {
    monday: number; month: CalendarParams; week: CalendarParams; timeline: CalendarParams; panel: string; blocks: string[];
    monthEvent: string; timedEvent: string;
} {
    const { sql } = f, monday = startOfWeek(today, 1);
    const monthStart = new Date(today * 1000);
    monthStart.setUTCDate(1);
    const span = new Date(monthStart), after = new Date(monthStart);
    span.setUTCMonth(span.getUTCMonth() - 2);
    after.setUTCMonth(after.getUTCMonth() + 3);
    const spanDays = (after.getTime() - span.getTime()) / 1000 / secondsPerDay;
    const weekDate = "custom:20000000-0000-4000-8000-000000000007";
    const ids = sql.prepare("SELECT id FROM pages ORDER BY id LIMIT 3000").pluck().all() as string[];
    const attr = sql.prepare("INSERT INTO page_attrs(page_id,attr_id,value) VALUES(?,?,?) ON CONFLICT(page_id,attr_id) DO UPDATE SET value=excluded.value");
    sql.transaction(() => {
        sql.prepare("INSERT INTO attrs_meta(id,type,name,metadata) VALUES (?,'day','Week date','{}')").run(weekDate);
        for (let i = 0; i < ids.length; i++) {
            const id = ids[i], date = monday + i % 7 * secondsPerDay;
            attr.run(id, "schedule_date", BigInt(span.getTime() / 1000 + i % spanDays * secondsPerDay));
            attr.run(id, "task_status", ["todo", "doing", "done"][i % 3]);
            if (i >= 2000) continue;
            const start = date + (i % 13 === 0 ? 1425 : 540 + i * 11 % 48 * 15) * 60;
            attr.run(id, weekDate, BigInt(date));
            attr.run(id, "schedule_start", BigInt(start));
            attr.run(id, "schedule_end", BigInt(start + (i % 6 + 1) * 1800));
        }
    })();
    const month: CalendarParams = { ...defaultCalendar, anchor: today, conditions: [
        { field: columnField("task_status"), operator: "in", values: ["todo", "doing"] },
        { field: columnField(viewFields.text), operator: "contains", values: ["Study"] }
    ] };
    const week: CalendarParams = { ...defaultCalendar, layout: "week", date: { kind: "attribute", type: "day", id: weekDate }, anchor: today };
    const timeline: CalendarParams = { ...defaultCalendar, date: defaultCalendar.start!, anchor: today, scroll: 7 * 80,
        end: { kind: "attribute", type: "minute", id: "schedule_end" } };
    const panel = f.makePage(1, "Calendar views"), monthEvent = f.makePage(0, "0000 Calendar test"), timedEvent = f.makePage(0, "0000 Timed test");
    const dragDate = Math.min(Math.max(monday, monthStart.getTime() / 1000), today);
    const panelRows = sql.prepare("SELECT page_id FROM page_attrs WHERE attr_id=? AND value=? LIMIT 6").pluck()
        .all(weekDate, BigInt(monday)) as string[];
    sql.transaction(() => {
        attr.run(monthEvent.id, "schedule_date", BigInt(dragDate));
        attr.run(monthEvent.id, "task_status", "todo");
        attr.run(monthEvent.id, viewFields.text, "Study calendar drag");
        attr.run(timedEvent.id, weekDate, BigInt(monday));
        attr.run(timedEvent.id, "schedule_start", BigInt(monday + 8 * 3600));
        attr.run(timedEvent.id, "schedule_end", BigInt(monday + 8.5 * 3600));
        for (const id of [timedEvent.id, ...panelRows]) attr.run(id, viewFields.project, panel.id);
    })();
    const views = [month, week, timeline].map((settings, i) => {
        const view = defaultBlockView("calendar");
        view.height = 204;
        view.calendar = omit(settings, "anchor", "conditions", "scroll");
        view.query.conditions = i === 1 ? [{ field: columnField(viewFields.project), operator: "in", values: [{ kind: "current-page" }] }] : settings.conditions;
        return view;
    });
    for (let i = 0; i < 7; i++) {
        const view = defaultBlockView(i % 2 ? "board" : "table");
        view.query.conditions = [{ field: columnField(viewFields.category), operator: "in", values: [options[i % options.length].id] }];
        views.push(view);
    }
    const blocks: ContentBlock[] = views.map(view => ({ id: randomUUID(), type: "view", children: [], payload: { ...payload("view"), view } }));
    f.service.commitEdit({ pageId: panel.id, batch: 0, blocks, pageChildren: blocks.map(block => block.id) }, false);
    return { monday, month, week, timeline, panel: panel.id, blocks: blocks.map(block => block.id), monthEvent: monthEvent.id, timedEvent: timedEvent.id };
}