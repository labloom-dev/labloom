import { type ShortcutPlatform } from "../app/platform";

const modifiers = ["Ctrl", "Alt", "Shift", "Mod"] as const;
type Modifier = typeof modifiers[number];
type Step = { key: string; modifiers: Set<Modifier> };
type Modified = Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;
type KeyEvent = Modified & Pick<KeyboardEvent, "code" | "key" | "keyCode" | "isComposing" | "getModifierState">;
type Layout = { get: (code: string) => string | undefined };
const functionKey = /^F(?:[1-9]|1[0-9]|2[0-4])$/;
const namedKeys = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", "Tab", "Space", "Backspace", "Delete", "Home",
    "End", "PageUp", "PageDown", "Insert", "Escape", "ContextMenu"]);
const numpadKey = /^Numpad(?:[0-9]|Add|Subtract|Multiply|Divide|Decimal|Enter|Equal|Comma|ParenLeft|ParenRight|Backspace|Clear|ClearEntry|Hash|Star)$/;
const punctuation: Record<string, string> = {
    Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\",
    IntlBackslash: "\\", IntlRo: "\\", IntlYen: "¥", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/"
};

function keyName(value: string): string | undefined {
    if (namedKeys.has(value) || functionKey.test(value) || numpadKey.test(value)) return value;
    if (!/^[\p{L}\p{N}\p{P}\p{S}]$/u.test(value)) return;
    const upper = value.toUpperCase();
    return Array.from(upper).length === 1 ? upper : value;
}

function parseStep(value: string, platform: ShortcutPlatform): Step | undefined {
    const pressed = new Set<Modifier>();
    let key = value;
    while (key.includes("+") && key !== "+") {
        const separator = key.indexOf("+");
        const modifier = key.slice(0, separator) as Modifier;
        if (!modifiers.includes(modifier) || pressed.has(modifier)) return;
        pressed.add(modifier);
        key = key.slice(separator + 1);
    }
    const name = keyName(key);
    if (!name) return;
    if (platform !== "mac" && pressed.delete("Ctrl")) pressed.add("Mod");
    return { key: name, modifiers: pressed };
}

function serialize(step: Step): string {
    return [...modifiers.filter(modifier => step.modifiers.has(modifier)), step.key].join("+");
}

export function normalizeShortcut(value: string, platform: ShortcutPlatform): string | undefined {
    const steps = value.split(" ").map(part => parseStep(part, platform));
    if (steps.some(step => !step)) return;
    return steps.map(step => serialize(step!)).join(" ");
}

export function validFirstStep(value: string, platform: ShortcutPlatform): boolean {
    const step = parseStep(value.split(" ", 1)[0], platform);
    return !!step && (functionKey.test(step.key) || step.modifiers.has("Mod") || step.modifiers.has(platform === "mac" ? "Ctrl" : "Alt"));
}

const arrows: Record<string, string> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓" };
const macModifiers: Record<Modifier, string> = { Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Mod: "⌘" };
export function formatShortcut(value: string, platform: ShortcutPlatform): string {
    if (value === "Mod") return platform === "mac" ? macModifiers.Mod : "Ctrl";
    return value.split(" ").flatMap(part => {
        const step = parseStep(part, platform);
        if (!step) return [];
        const key = arrows[step.key] ?? (step.key === "Escape" ? "Esc" : step.key);
        const order: readonly Modifier[] = platform === "mac" ? modifiers : ["Mod", "Alt", "Shift"];
        const pressed = order.filter(modifier => step.modifiers.has(modifier));
        return platform === "mac" ? pressed.map(modifier => macModifiers[modifier]).join("") + key
            : [...pressed.map(modifier => modifier === "Mod" ? "Ctrl" : modifier), key].join("+");
    }).join(" ");
}

export function ariaShortcut(value: string, platform: ShortcutPlatform): string | undefined {
    const step = parseStep(value, platform);
    if (!step) return;
    return [...modifiers.filter(modifier => step.modifiers.has(modifier)).map(modifier => {
        if (modifier === "Mod") return platform === "mac" ? "Meta" : "Control";
        return modifier === "Ctrl" ? "Control" : modifier;
    }), step.key === "+" ? "Plus" : step.key].join("+");
}

export function isComposingKey(event: Pick<KeyboardEvent, "key" | "keyCode" | "isComposing">): boolean {
    return event.isComposing || event.key === "Process" || event.keyCode === 229;
}

export function hasPrimaryModifier(event: Pick<Modified, "ctrlKey" | "metaKey">, platform: ShortcutPlatform): boolean {
    return platform === "mac" ? event.metaKey : event.ctrlKey;
}

export function hasOtherModifier(event: Pick<Modified, "ctrlKey" | "metaKey">, platform: ShortcutPlatform): boolean {
    return platform === "mac" ? event.ctrlKey : event.metaKey;
}

export function isAltGraph(event: Pick<KeyEvent, "getModifierState">, platform: ShortcutPlatform): boolean {
    return platform === "win" && event.getModifierState("AltGraph");
}

export function isModifierKey(key: string): boolean {
    return key === "Control" || key === "Alt" || key === "AltGraph" || key === "Shift" || key === "Meta";
}

function physicalKey(code: string, layout?: Layout): string | undefined {
    if (namedKeys.has(code) || functionKey.test(code) || numpadKey.test(code)) return code;
    const mapped = layout?.get(code);
    const name = mapped && keyName(mapped);
    if (name) return name;
    if (/^(?:Key[A-Z]|Digit[0-9])$/.test(code)) return code.slice(-1);
    return Object.hasOwn(punctuation, code) ? punctuation[code] : undefined;
}

export function keyStep(event: KeyEvent, platform: ShortcutPlatform, layout?: Layout): string | undefined {
    if (isComposingKey(event) || isAltGraph(event, platform) || platform !== "mac" && event.metaKey) return;
    const key = event.code && event.code !== "Unidentified" ? physicalKey(event.code, layout) : keyName(event.key === " " ? "Space" : event.key);
    if (!key) return;
    const pressed = new Set<Modifier>();
    if (platform === "mac" && event.ctrlKey) pressed.add("Ctrl");
    if (event.altKey) pressed.add("Alt");
    if (event.shiftKey) pressed.add("Shift");
    if (hasPrimaryModifier(event, platform)) pressed.add("Mod");
    return serialize({ key, modifiers: pressed });
}