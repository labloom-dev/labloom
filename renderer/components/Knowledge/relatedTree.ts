import { type RelatedPage } from "../../../shared/types/content";

export type RelatedNode = { page: RelatedPage; mark: "cycle" | "duplicate" | "first" };

export function relatedTree(root: string, pages: (id: string) => readonly RelatedPage[] | undefined): Map<string, RelatedNode[]> {
    const queue = [{ id: root, path: [root] }], seen = new Set([root]);
    const branches = new Map<string, RelatedNode[]>();
    // Direct children are listed before any deeper branch is opened.
    for (const { id, path } of queue) {
        const children = pages(id);
        if (!children) continue;
        branches.set(id, children.map(page => {
            if (path.includes(page.id)) return { page, mark: "cycle" };
            if (seen.has(page.id)) return { page, mark: "duplicate" };
            seen.add(page.id);
            if (page.status !== "active") queue.push({ id: page.id, path: [...path, page.id] });
            return { page, mark: "first" };
        }));
    }
    return branches;
}