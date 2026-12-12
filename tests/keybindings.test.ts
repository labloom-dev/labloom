import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { commandIds, commandMenus, defaultShortcuts, zoomTarget } from "../shared/content/commands";
import { dispatchShortcut, repairKeybindings, replaceKeybinding, resolveKeybindings, shortcutConflict, shortcutTree } from "../shared/content/keybindings";
import { formatShortcut, keyStep, normalizeShortcut, validFirstStep } from "../shared/content/keys";
import { ignoreNativeShortcut, nativeMenu } from "../shared/content/nativeMenu";
import { defaultSettings } from "../shared/settings/defaults";
import { mergeSettings } from "../shared/settings/merge";
import { validPatch } from "../shared/settings/validate";
import { readSettings } from "../main/settings/file";

const platforms = ["win", "mac", "linux"] as const;

test("zoom supports punctuation and number pad shortcuts and stops at both bounds", () => {
    for (const platform of platforms) {
        const tree = shortcutTree(resolveKeybindings(platform, {}));
        for (const [id, steps] of Object.entries({
            zoomIn: ["Mod+=", "Mod++", "Shift+Mod+=", "Mod+NumpadAdd"], zoomOut: ["Mod+-", "Mod+NumpadSubtract"], resetZoom: ["Mod+0", "Mod+Numpad0"]
        })) for (const step of steps) {
            const result = dispatchShortcut(tree, undefined, step);
            assert.ok(result.kind === "command" && result.command === id);
        }
    }
    assert.equal(zoomTarget("zoomOut", 80), 80);
    assert.equal(zoomTarget("zoomIn", 150), 150);
    assert.equal(zoomTarget("resetZoom", 150), 100);
    assert.equal(zoomTarget("resetZoom", 100), 100);
});

test("key notation normalizes Ctrl on Windows and displays modifiers using the current platform", () => {
    assert.equal(normalizeShortcut("Shift+Ctrl+k Mod+w", "win"), "Shift+Mod+K Mod+W");
    assert.equal(normalizeShortcut("Mod+Ctrl+Alt+f", "mac"), "Ctrl+Alt+Mod+F");
    assert.equal(normalizeShortcut("Alt+Mod++", "linux"), "Alt+Mod++");
    assert.equal(normalizeShortcut("Mod+  K", "mac"), undefined);
    assert.equal(normalizeShortcut("Mod+Mod+K", "mac"), undefined);
    assert.equal(normalizeShortcut("Meta+J", "win"), undefined);
    assert.equal(formatShortcut("Shift+Mod+P Alt+ArrowLeft", "win"), "Ctrl+Shift+P Alt+←");
    assert.equal(formatShortcut("Ctrl+Alt+Shift+Mod+P ArrowRight", "mac"), "⌃⌥⇧⌘P →");
    assert.equal(formatShortcut("Mod+J S", "mac"), "⌘J S");
    assert.equal(validFirstStep("Alt+Z", "mac"), false);
    assert.equal(validFirstStep("Alt+Z", "linux"), true);
    assert.equal(validFirstStep("Ctrl+Z", "mac"), true);
    assert.equal(validFirstStep("Shift+K", "win"), false);
    assert.equal(validFirstStep("F24", "mac"), true);
    assert.equal(validFirstStep("F25", "mac"), false);
});

type Keyboard = Parameters<typeof keyStep>[0];
const event = (key: string, code: string, overrides: Partial<Keyboard> = {}): Keyboard => ({
    key, code, keyCode: 0, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, getModifierState: () => false, ...overrides
});
test("physical keys use their unmodified layout characters and ignore IME and AltGr input", () => {
    const azerty = new Map([["KeyW", "z"], ["Digit8", "_"]]);
    assert.equal(keyStep(event("z", "KeyW", { ctrlKey: true }), "win", azerty), "Mod+Z");
    assert.equal(keyStep(event("z", "KeyW", { ctrlKey: true }), "win"), "Mod+W");
    assert.equal(keyStep(event("8", "Digit8", { ctrlKey: true, shiftKey: true }), "win", azerty), "Shift+Mod+_");
    assert.equal(keyStep(event("å", "KeyA", { metaKey: true, altKey: true }), "mac"), "Alt+Mod+A");
    assert.equal(keyStep(event("*", "Digit8", { shiftKey: true, ctrlKey: true }), "win"), "Shift+Mod+8");
    assert.equal(keyStep(event("+", "NumpadAdd", { ctrlKey: true }), "win"), "Mod+NumpadAdd");
    assert.equal(keyStep(event("@", "KeyQ", { ctrlKey: true, altKey: true, getModifierState: state => state === "AltGraph" }), "win"), undefined);
    assert.equal(keyStep(event("j", "KeyJ", { metaKey: true }), "win"), undefined);
    assert.equal(keyStep(event("Process", "KeyJ", { ctrlKey: true, keyCode: 229 }), "win"), undefined);
});

test("all platform defaults are canonical and disjoint, and Mod+J remains free", () => {
    for (const platform of platforms) {
        const defaults = commandIds.flatMap(id => defaultShortcuts(id, platform));
        for (const [index, shortcut] of defaults.entries()) {
            assert.equal(shortcut, normalizeShortcut(shortcut, platform));
            assert.equal(validFirstStep(shortcut, platform), true);
            assert.notEqual(shortcut.split(" ")[0], "Mod+J");
            assert.equal(defaults.slice(0, index).some(other => shortcutConflict(other, shortcut)), false);
        }
    }
    assert.deepEqual(defaultShortcuts("nextTab", "mac"), ["Ctrl+Tab"]);
    assert.deepEqual(defaultShortcuts("redo", "win"), ["Mod+Y", "Shift+Mod+Z"]);
});

test("user precedence, full-list overrides, command order and disabled prefixes", () => {
    const rows = resolveKeybindings("win", { redo: ["Mod+K Mod+Y", "F2"], bold: [], italic: ["F2"] });
    assert.deepEqual(rows.bold, []);
    assert.deepEqual(rows.redo.map(({ source, conflict }) => [source, conflict]), [["user", false], ["user", false]]);
    assert.equal(rows.link[0].conflict, true);
    assert.equal(rows.italic[0].conflict, true);
    const next = replaceKeybinding({}, resolveKeybindings("win", {}), "newPage", "Mod+K Mod+Y", "Mod+N");
    assert.deepEqual(next, { newPage: ["Mod+K Mod+Y"], link: [] });
    const undo = replaceKeybinding(next, resolveKeybindings("win", next), "undo", "Mod+K", "Mod+Z");
    assert.deepEqual(undo, { newPage: [], undo: ["Mod+K"], link: [] });
});

test("only well-formed keybinding overrides survive repair and other settings load unchanged", t => {
    assert.deepEqual(repairKeybindings([]), { win: {}, mac: {}, linux: {} });
    const keybindings = {
        win: { absent: ["F3"], bold: [], redo: ["Ctrl+Y", "Shift+K", "Win+K"], undo: ["K"], cut: [], link: ["F10 Mod+V"] },
        mac: { find: ["Alt+F"], redo: ["Mod+E"], undo: "Mod+Y" },
        linux: null
    };
    const repaired = { win: { bold: [], redo: ["Mod+Y"] }, mac: { redo: ["Mod+E"] }, linux: {} };
    assert.deepEqual(repairKeybindings(keybindings), repaired);
    assert.equal(validPatch({ keybindings: { win: { undo: ["Mod+J W"] } } }, defaultSettings), true);
    assert.equal(validPatch({ keybindings: { win: { undo: ["Ctrl+J W"] } } }, defaultSettings), false);
    assert.deepEqual(mergeSettings({ ...defaultSettings, keybindings: repaired }, { keybindings: { win: {} } }).keybindings,
        { ...repaired, win: {} });
    const root = mkdtempSync(join(tmpdir(), "labloom-keybindings-"));
    const path = join(root, "settings.json");
    t.after(() => {
        // Only the known file is removed from this test's freshly created directory.
        unlinkSync(path);
        rmdirSync(root);
    });
    const text = JSON.stringify({ ...defaultSettings, appearance: { ...defaultSettings.appearance, theme: "dark" }, keybindings });
    writeFileSync(path, text);
    const result = readSettings(path);
    assert.deepEqual(result.settings.keybindings, repaired);
    assert.equal(result.settings.appearance.theme, "dark");
    assert.equal(result.notice, undefined);
    assert.equal(readFileSync(path, "utf8"), text);
});

test("a pending sequence consumes a mismatch, supports more than two steps and can be cancelled with Escape", () => {
    const tree = shortcutTree(resolveKeybindings("win", { find: ["Mod+J S Mod+W"] }));
    const first = dispatchShortcut(tree, undefined, "Mod+J");
    assert.equal(first.kind, "waiting");
    if (first.kind !== "waiting") return;
    assert.equal(first.pending.sequence, "Mod+J");
    assert.deepEqual(dispatchShortcut(tree, first.pending, "Q"), { kind: "cancelled" });
    assert.deepEqual(dispatchShortcut(tree, first.pending, "Escape"), { kind: "cancelled" });
    assert.deepEqual(dispatchShortcut(tree, undefined, "S"), { kind: "ignored" });
    const second = dispatchShortcut(tree, first.pending, "S");
    assert.equal(second.kind, "waiting");
    if (second.kind === "waiting") {
        assert.equal(second.pending.sequence, "Mod+J S");
        assert.deepEqual(dispatchShortcut(tree, second.pending, "Mod+W"), { kind: "command", command: "find" });
    }
});

test("native menus share the command table and resolved single-step accelerators", () => {
    const translate: Parameters<typeof nativeMenu>[3] = key => key;
    const rows = resolveKeybindings("mac", { settings: ["Mod+J S"], redo: ["Ctrl+Mod+Y"] });
    assert.deepEqual(nativeMenu("win", rows, "Labloom", translate), []);
    const [app, file, edit, format, view, go, window, help] = nativeMenu("mac", rows, "Labloom", translate);
    assert.equal(app.submenu?.find(item => item.command === "settings")?.accelerator, undefined);
    assert.equal(app.submenu?.at(-1)?.role, "quit");
    assert.equal(file.submenu?.some(item => item.command === "settings"), false);
    assert.equal(edit.submenu?.find(item => item.role === "copy")?.accelerator, "Command+C");
    const redo = edit.submenu?.find(item => item.command === "redo");
    assert.equal(redo?.accelerator, "Ctrl+Command+Y");
    assert.equal(redo?.registerAccelerator, false);
    assert.equal(format.submenu?.at(-1)?.submenu?.some(item => item.command === "convert:paragraph"), true);
    assert.equal(view.label, "menu.view");
    assert.equal(go.submenu?.find(item => item.command === "back")?.accelerator, "Command+[");
    assert.equal(window.role, "windowMenu");
    assert.equal(help.submenu?.some(item => item.command === "about"), false);
    assert.equal(commandMenus("linux")[0].items.includes("settings"), true);
    const text = { key: "c", meta: true, control: false, alt: false, shift: false, isComposing: false };
    assert.equal(ignoreNativeShortcut("mac", text), false);
    assert.equal(ignoreNativeShortcut("mac", { ...text, key: "w" }), true);
    assert.equal(ignoreNativeShortcut("mac", { ...text, isComposing: true }), true);
    assert.equal(ignoreNativeShortcut("win", text), false);
});