import { rename } from "node:fs/promises";
import { dirname } from "node:path";
import { references } from "../../shared/content/blocks";
import { type PaperBibliography, type PaperExportScope } from "../../shared/papers/import";
import { stageFile } from "../attachments/download";
import { bibliographies } from "../knowledge/bibliography";
import * as data from "../knowledge/records";

export function exportScope(scope: PaperExportScope): PaperBibliography[] {
    if (scope.kind === "papers") return bibliographies(scope.ids);
    const page = data.get(scope.pageId), ids = new Set<string>(), visited = new Set<string>();
    const pending = [...page.children].reverse();
    while (pending.length) {
        const id = pending.pop()!, block = page.blocks[id];
        if (!block || visited.has(id)) continue;
        visited.add(id);
        for (const target of references(block)) {
            if (target.kind === "page") ids.add(target.id);
            if (target.kind === "block") for (const owner of data.owners(target.id)) ids.add(owner);
        }
        for (let i = block.children.length - 1; i >= 0; i--) pending.push(block.children[i]);
    }
    return bibliographies([...ids], true);
}

export async function saveBibliographyFile(path: string, content: string): Promise<void> {
    async function* utf8(): AsyncGenerator<Uint8Array> {
        yield Buffer.from(content, "utf8");
    }
    const temporary = await stageFile(dirname(path), utf8());
    try {
        await rename(temporary.path, path);
    }
    finally {
        await temporary.discard();
    }
}