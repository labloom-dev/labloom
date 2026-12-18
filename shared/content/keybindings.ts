import { type ShortcutPlatform } from "../app/platform";
import { commandIds, defaultShortcuts, isCommand, isFixedCommand, type Command } from "./commands";
import { normalizeShortcut, validFirstStep } from "./keys";

export type UserKeybindings = Partial<Record<Command, string[]>>;
export type KeybindingSettings = Record<ShortcutPlatform, UserKeybindings>;
export type KeybindingRow = { shortcut: string; source: "default" | "user"; conflict: boolean };
export type EffectiveKeybindings = Record<Command, KeybindingRow[]>;
const platforms = ["win", "mac", "linux"] as const;

function record(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

export function fixedEditingSteps(platform: ShortcutPlatform): Set<string> {
    return new Set(commandIds.filter(isFixedCommand).flatMap(id => defaultShortcuts(id, platform)));
}

export function repairUserKeybindings(value: unknown, platform: ShortcutPlatform): UserKeybindings {
    if (!record(value)) return {};
    const repaired: UserKeybindings = {};
    const fixed = fixedEditingSteps(platform);
    for (const [key, bindings] of Object.entries(value)) {
        if (key === "mergeGroup" && Object.hasOwn(value, "closeTabGroup")) continue;
        const id = key === "mergeGroup" ? "closeTabGroup" : key;
        if (!isCommand(id) || isFixedCommand(id) || !Array.isArray(bindings)) continue;
        const keys = bindings.flatMap(binding => {
            const normalized = typeof binding === "string" && normalizeShortcut(binding, platform);
            return normalized && validFirstStep(normalized, platform) && !normalized.split(" ").some(step => fixed.has(step)) ? [normalized] : [];
        });
        if (keys.length || !bindings.length) repaired[id] = [...new Set(keys)];
    }
    return repaired;
}

export function repairKeybindings(value: unknown): KeybindingSettings {
    const repaired: KeybindingSettings = { win: {}, mac: {}, linux: {} };
    if (record(value)) {
        for (const platform of platforms) repaired[platform] = repairUserKeybindings(value[platform], platform);
    }
    return repaired;
}

export function shortcutConflict(a: string, b: string): boolean {
    return a === b || a.startsWith(b + " ") || b.startsWith(a + " ");
}

export function resolveKeybindings(platform: ShortcutPlatform, user: UserKeybindings): EffectiveKeybindings {
    const rows = {} as EffectiveKeybindings;
    const active: string[] = [];
    // Resolve overrides first, with command table order as the tie-breaker.
    for (const source of ["user", "default"] as const) {
        for (const id of commandIds) {
            const override = !isFixedCommand(id) ? user[id] : undefined;
            if ((override !== undefined) !== (source === "user")) continue;
            rows[id] = (override ?? defaultShortcuts(id, platform)).map(shortcut => {
                const conflict = active.some(other => shortcutConflict(other, shortcut));
                if (!conflict) active.push(shortcut);
                return { shortcut, source, conflict };
            });
        }
    }
    return rows;
}

export function conflictsFor(rows: EffectiveKeybindings, id: Command, shortcut: string, previous?: string): { id: Command; shortcut: string }[] {
    return commandIds.flatMap(command => rows[command].filter(row => !(command === id && row.shortcut === previous) &&
        shortcutConflict(row.shortcut, shortcut)).map(row => ({ id: command, shortcut: row.shortcut })));
}

export function replaceKeybinding(user: UserKeybindings, rows: EffectiveKeybindings, id: Command, shortcut?: string, previous?: string): UserKeybindings {
    const next = { ...user };
    for (const command of commandIds) {
        if (isFixedCommand(command)) continue;
        const before = rows[command].map(row => row.shortcut);
        const kept = before.filter(key => !(command === id && key === previous) && !(shortcut && shortcutConflict(key, shortcut)));
        if (command === id && shortcut) {
            const index = previous === undefined ? kept.length : before.slice(0, before.indexOf(previous)).filter(key => kept.includes(key)).length;
            kept.splice(index, 0, shortcut);
        }
        if (command === id || kept.length !== before.length) next[command] = kept;
    }
    return next;
}

type Branch = { children: Map<string, Branch>; command?: Command };
type Pending = { branch: Branch; sequence: string };
type Dispatch =
    | { kind: "ignored" | "cancelled" }
    | { kind: "waiting"; pending: Pending }
    | { kind: "command"; command: Command };

export function shortcutTree(rows: EffectiveKeybindings): Branch {
    const root: Branch = { children: new Map() };
    for (const id of commandIds) {
        if (isFixedCommand(id)) continue;
        for (const row of rows[id]) {
            if (row.conflict) continue;
            let branch = root;
            for (const step of row.shortcut.split(" ")) {
                let next = branch.children.get(step);
                if (!next) {
                    next = { children: new Map() };
                    branch.children.set(step, next);
                }
                branch = next;
            }
            branch.command = id;
        }
    }
    return root;
}

// During a sequence, even an unmatched key belongs to the dispatcher.
export function dispatchShortcut(root: Branch, pending: Pending | undefined, step: string | undefined): Dispatch {
    const branch = pending && step === "Escape" ? undefined : (pending?.branch ?? root).children.get(step ?? "");
    if (!branch) return { kind: pending ? "cancelled" : "ignored" };
    if (branch.command) return { kind: "command", command: branch.command };
    return { kind: "waiting", pending: { branch, sequence: pending ? pending.sequence + " " + step : step! } };
}