import { type Rectangle } from "../../../shared/types/papers";
import { type PageViewport } from "./pdfjs";

type Point = { x: number; y: number };
type Bounds = { left: number; top: number; width: number; height: number };
type AreaViewport = Pick<PageViewport, "width" | "height" | "convertToPdfPoint" | "convertToViewportPoint">;
type Surface = { bounds: Bounds; viewport: AreaViewport };
type Draw = (page: number, rectangle: Rectangle | null) => void;

function pagePoint(point: Point, { bounds, viewport }: Surface): number[] {
    const x = Math.max(0, Math.min(bounds.width, point.x - bounds.left));
    const y = Math.max(0, Math.min(bounds.height, point.y - bounds.top));
    return viewport.convertToPdfPoint(x * viewport.width / bounds.width, y * viewport.height / bounds.height);
}

export function regionRectangle(start: Point, end: Point, surface: Surface, minimum = 4): Rectangle | null {
    const { bounds } = surface;
    if (!bounds.width || !bounds.height) return null;
    const clipped = {
        x: Math.max(bounds.left, Math.min(bounds.left + bounds.width, end.x)),
        y: Math.max(bounds.top, Math.min(bounds.top + bounds.height, end.y))
    };
    if (Math.abs(start.x - clipped.x) < minimum || Math.abs(start.y - clipped.y) < minimum) return null;
    const [x1, y1] = pagePoint(start, surface), [x2, y2] = pagePoint(clipped, surface);
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
}

type RegionSelection = {
    start: (event: PointerEvent, host: HTMLElement) => boolean;
    move: (event: PointerEvent) => boolean;
    finish: (event: PointerEvent) => boolean;
    cancel: (event?: PointerEvent) => boolean;
};

export function regionSelection(surfaceFor: (page: number) => Surface | null, draw: Draw,
    complete: (page: number, rectangle: Rectangle) => void): RegionSelection {
    let active: { page: number; host: HTMLElement; pointer: number; origin: number[] } | null = null;

    function start(event: PointerEvent, host: HTMLElement): boolean {
        if (active || event.button !== 0) return false;
        const page = Number((event.target as Element)?.closest?.(".page")?.getAttribute("data-page-number"));
        const surface = surfaceFor(page);
        if (!surface) return false;
        const { left, top, width, height } = surface.bounds, { clientX: x, clientY: y } = event;
        if (!width || !height || x < left || x > left + width || y < top || y > top + height) return false;
        event.preventDefault();
        host.setPointerCapture(event.pointerId);
        active = { page, host, pointer: event.pointerId, origin: pagePoint({ x, y }, surface) };
        return true;
    }

    function at(event: PointerEvent, minimum: number): Rectangle | null {
        const surface = active && surfaceFor(active.page);
        if (!active || !surface) return null;
        const { bounds, viewport } = surface;
        const [x, y] = viewport.convertToViewportPoint(active.origin[0], active.origin[1]);
        return regionRectangle(
            { x: bounds.left + x * bounds.width / viewport.width, y: bounds.top + y * bounds.height / viewport.height },
            { x: event.clientX, y: event.clientY }, surface, minimum
        );
    }

    function move(event: PointerEvent): boolean {
        if (active?.pointer !== event.pointerId) return false;
        const rectangle = at(event, 0);
        draw(active.page, rectangle?.width && rectangle.height ? rectangle : null);
        return true;
    }

    function cancel(event?: PointerEvent): boolean {
        if (!active || event && active.pointer !== event.pointerId) return false;
        const { page, host, pointer } = active;
        active = null;
        if (host.hasPointerCapture(pointer)) host.releasePointerCapture(pointer);
        draw(page, null);
        return true;
    }

    function finish(event: PointerEvent): boolean {
        if (active?.pointer !== event.pointerId) return false;
        const page = active.page, rectangle = at(event, 4);
        cancel();
        if (rectangle) complete(page, rectangle);
        return true;
    }

    return { start, move, finish, cancel };
}