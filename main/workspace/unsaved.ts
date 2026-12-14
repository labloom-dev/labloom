import { open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { type UnsavedContent } from "../../shared/workspace/unsaved";
import { t } from "../ui/i18n";
import { formatWorkspaceTime } from "./formatTime";

export async function writeUnsavedCopy(folder: string, content: UnsavedContent): Promise<{ text: string; json: string }> {
    const stamp = formatWorkspaceTime(Date.now()).replaceAll(":", "-");
    const prefix = join(folder, "unsaved-" + stamp + "-" + randomUUID());
    const text = prefix + ".txt", json = prefix + ".json";
    const sections = content.pages.map(page => {
        const properties = page.properties.map(({ name, value }) => name + ": " + value);
        const body = page.body.map(({ depth, text }) => {
            const indent = "  ".repeat(depth);
            return text.split("\n").map(line => indent + line).join("\n");
        });
        const pending = page.input.length ? [
            "", t("unsaved.bufferedInput"),
            page.input.map(input => "text" in input ? input.text : input.key === "Enter" ? "\n" : input.key === "Tab" && !input.shift ? "\t" : "[" + (input.shift ? "Shift+" : "") + input.key + "]").join("")
        ] : [];
        return [page.title, ...properties, "", ...body, ...pending].join("\n");
    });
    if (content.layout) sections.push(t("unsaved.layoutInJSON"));
    const pages = content.pages.map(({ id, title, batches, input }) => ({ id, title, batches, input }));
    const created: string[] = [];
    try {
        for (const [path, data] of [[text, sections.join("\n\n")], [json, JSON.stringify({ pages, layout: content.layout }, null, 2)]]) {
            const file = await open(path, "wx");
            created.push(path);
            try {
                await file.writeFile(data, "utf8");
            }
            finally {
                await file.close();
            }
        }
        return { text, json };
    }
    catch (error) {
        await Promise.allSettled(created.map(path => unlink(path)));
        throw error;
    }
}