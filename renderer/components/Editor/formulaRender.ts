import { ParseError, renderToString } from "katex";
import "katex/dist/katex.css";

export type FormulaResult = { html: string } | { error: string };
const cache = new Map<string, FormulaResult>();

function cacheKey(source: string, displayMode: boolean): string {
    return (displayMode ? "display:" : "inline:") + source;
}

export function renderFormula(source: string, displayMode: boolean): FormulaResult {
    const key = cacheKey(source, displayMode);
    const cached = cache.get(key);
    if (cached) {
        cache.delete(key);
        cache.set(key, cached);
        return cached;
    }
    let result: FormulaResult;
    try {
        result = { html: renderToString(source, { displayMode, trust: false, output: "htmlAndMathml" }) };
    }
    catch (error) {
        if (!(error instanceof ParseError)) throw error;
        result = { error: error.message };
    }
    if (cache.size >= 4096) cache.delete(cache.keys().next().value!);
    cache.set(key, result);
    return result;
}

type Job = { source: string; display: boolean; accept: (result: FormulaResult) => void };
const pending = new Map<Element, Job>();
const visible = new Set<Element>(), nearby = new Set<Element>();
let frame = 0, idle = 0;

function observePriority(group: Set<Element>, rootMargin: string): IntersectionObserver {
    return new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (entry.isIntersecting && pending.has(entry.target)) group.add(entry.target);
            else group.delete(entry.target);
        }
        schedule();
    }, { scrollMargin: rootMargin });
}

const viewport = observePriority(visible, "0px");
const ahead = observePriority(nearby, "400px 0px");

function remove(target: Element): void {
    if (!pending.delete(target)) return;
    viewport.unobserve(target);
    ahead.unobserve(target);
    visible.delete(target);
    nearby.delete(target);
}

function paint(target: Element): void {
    const job = pending.get(target);
    if (!job) return;
    remove(target);
    job.accept(renderFormula(job.source, job.display));
}

function schedule(): void {
    if ((visible.size || nearby.size) && !frame) {
        frame = requestAnimationFrame(() => {
            frame = 0;
            const start = performance.now();
            for (const group of [visible, nearby]) {
                for (const target of group) {
                    paint(target);
                    if (performance.now() - start >= 6) {
                        schedule();
                        return;
                    }
                }
            }
            schedule();
        });
    }
    if (!pending.size || idle || frame) return;
    idle = requestIdleCallback(deadline => {
        idle = 0;
        if (!frame) {
            const start = performance.now();
            for (const target of pending.keys()) {
                paint(target);
                if (performance.now() - start >= 8 || deadline.timeRemaining() < 2) break;
            }
        }
        schedule();
    }, { timeout: 100 });
}

export function formulaRenderTask(target: Element): { submit: (job: Job) => void; cancel: () => void } {
    return { submit(job) {
        if (cache.has(cacheKey(job.source, job.display))) {
            remove(target);
            job.accept(renderFormula(job.source, job.display));
            return;
        }
        const observed = pending.has(target);
        pending.set(target, job);
        if (!observed) {
            viewport.observe(target);
            ahead.observe(target);
        }
        schedule();
    }, cancel: () => remove(target) };
}