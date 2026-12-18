import { type Rectangle } from "../../../shared/types/papers";

export function highlightHits<T extends { id: string; rectangles: Rectangle[] }>(items: readonly T[], x: number, y: number): T[] {
    const hits = new Map<string, T>();
    for (const item of items) {
        if (item.rectangles.some(rect => x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height)) hits.set(item.id, item);
    }
    return [...hits.values()];
}