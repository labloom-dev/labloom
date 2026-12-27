import { LabloomError } from "../../../shared/failure";
import { builtinAttrs } from "../../../shared/attrs/builtins";
import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import { baselineSql, baselineVersion } from "./generated";

let expectedSchema: string | undefined;
// The schema shipped before reminders and notifications were split.
const versionOneSchemaHash = "0c6b04376649aef7976035666d29286e4f8c58c16870bef47bf69f84fdd6b8d0";

const versionTwoSchemaHash = "2b08fdc457ce030858eb176f06a13d7cee3eae462509bd28a36c8b5dcc35e7d3";

function schemaDefinition(database: Database.Database): string {
    return JSON.stringify(database.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY type, name").all());
}

export function createBaseline(database: Database.Database): void {
    if (database.pragma("user_version", { simple: true }) !== 0
        || database.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
        // Internal assertion: only the baseline initializer calls this on a newly reserved database.
        throw new Error("The workspace baseline requires an empty database.");
    }
    database.transaction(() => {
        database.exec(baselineSql);
        database.pragma(`user_version = ${baselineVersion}`);
        if ((database.pragma("foreign_key_check") as unknown[]).length) {
            throw new LabloomError({ kind: "workspace-foreign-key-check" });
        }
    })();
}

export function supportsDatabaseVersion(version: unknown): boolean {
    return version === 1 || version === 2 || version === baselineVersion;
}

export function unsupportedDatabaseVersion(version: number): LabloomError {
    return new LabloomError({
        kind: version > baselineVersion ? "workspace-format-newer" : "workspace-format-unsupported",
        version, supported: baselineVersion
    });
}

export function validateBaseline(database: Database.Database, allowUpgrade = false): void {
    const version = Number(database.pragma("user_version", { simple: true }));
    if (allowUpgrade && (version === 1 || version === 2)) {
        const hash = createHash("sha256").update(schemaDefinition(database)).digest("hex");
        if (hash !== (version === 1 ? versionOneSchemaHash : versionTwoSchemaHash)) throw new LabloomError({ kind: "workspace-format-schema", version, supported: baselineVersion });
        return;
    }
    if (version !== baselineVersion) throw unsupportedDatabaseVersion(version);
    if (expectedSchema === undefined) {
        const reference = new Database(":memory:");
        try {
            createBaseline(reference);
            expectedSchema = schemaDefinition(reference);
        }
        finally {
            reference.close();
        }
    }
    if (schemaDefinition(database) !== expectedSchema) throw new LabloomError({ kind: "workspace-format-schema", version, supported: baselineVersion });
}

export function upgradeDatabase(database: Database.Database): void {
    if (database.pragma("user_version", { simple: true }) === baselineVersion) return;
    database.transaction(() => {
        validateBaseline(database, true);
        if (database.pragma("user_version", { simple: true }) === 1) upgradeReminders(database);
        const schedule = baselineSql.split("\n--> statement-breakpoint\n").find(statement => statement.startsWith("CREATE TABLE `feed_schedule`"));
        // Internal assertion: the generated baseline always contains the schedule table.
        if (!schedule) throw new Error("Missing feed schedule baseline");
        database.exec(schedule);
        // Formats 1 and 2 represented manual refresh by discarding the interval.
        database.exec(`INSERT INTO feed_schedule(source_id,automatic)
            SELECT page_id,value IS NOT NULL FROM page_attrs WHERE attr_id='feed_refresh';
            UPDATE page_attrs SET value='{"every":60,"unit":"minute"}' WHERE attr_id='feed_refresh' AND value IS NULL;`);
        database.pragma(`user_version = ${baselineVersion}`);
        validateBaseline(database);
        if ((database.pragma("foreign_key_check") as unknown[]).length) throw new LabloomError({ kind: "workspace-foreign-key-check" });
    }).immediate();
}

function upgradeReminders(database: Database.Database): void {
    database.exec(`CREATE TEMP TABLE legacy_timers AS SELECT * FROM timers;
        DROP TABLE timers;`);
    for (const statement of baselineSql.split("\n--> statement-breakpoint\n")) {
        if (/^CREATE (?:TABLE|(?:UNIQUE )?INDEX) `(?:timers|notifications)(?:`|_)/.test(statement)) database.exec(statement);
    }
    database.exec(`INSERT INTO timers(page_id,attr_id,lead_seconds,planned_at,due_at,pending)
        SELECT page_id,attr_id,lead_seconds,due_at,due_at,due_at IS NOT NULL FROM legacy_timers;`);
    const names = JSON.stringify(Object.fromEntries(Object.entries(builtinAttrs).map(([id, definition]) => [id, definition.name])));
    database.prepare(`INSERT INTO notifications(timer_id,page_id,attr_id,attr_name,attr_type,attr_value,lead_seconds,fired_at,seen)
        SELECT CASE WHEN l.due_at IS NULL THEN t.id ELSE lower(hex(randomblob(16))) END,
        l.page_id,l.attr_id,coalesce(a.name,b.value,a.id),a.type,v.value,l.lead_seconds,l.fired_at,l.seen
        FROM legacy_timers l JOIN timers t ON t.page_id=l.page_id AND t.attr_id=l.attr_id AND t.lead_seconds=l.lead_seconds
        JOIN attrs_meta a ON a.id=l.attr_id JOIN page_attrs v ON v.page_id=l.page_id AND v.attr_id=l.attr_id
        JOIN page_attrs d ON d.page_id=l.page_id AND d.attr_id='deleted' AND d.value=0
        LEFT JOIN json_each(?) b ON b.key=a.id
        WHERE l.fired_at IS NOT NULL AND a.type IN ('minute','hour','day','month','year')`).run(names);
    database.exec("DROP TABLE legacy_timers");
}