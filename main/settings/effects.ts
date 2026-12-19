import { type BrowserWindow, type Session } from "electron";
import { hostPlatform } from "../../shared/app/hostPlatform";
import { minWindowHeight, minWindowWidth } from "../../shared/settings/defaults";
import { setLocale } from "../ui/i18n";
import * as workspace from "../workspaceState";
import * as timers from "../knowledge/timers";
import * as settings from "./store";
let unsubscribe: (() => void) | undefined;
let stopSpelling: (() => void) | undefined;
export function initialize(): void {
    unsubscribe?.();
    let previous = settings.saved().appearance;
    setLocale(settings.get().settings.appearance.language);
    unsubscribe = settings.subscribe(snapshot => {
        const next = settings.saved().appearance;
        setLocale(snapshot.settings.appearance.language);
        const recalculate = next.timeZone !== previous.timeZone || next.dateReminderTime !== previous.dateReminderTime;
        previous = next;
        if (recalculate && workspace.ready()) timers.recalculateAll();
    });
}
export function initializeSpelling(session: Session): void {
    const apply = (): void => {
        const enabled = settings.get().settings.editor.spellcheck;
        if (enabled && hostPlatform !== "mac" && session.getSpellCheckerLanguages().join() !== "en-US")
            session.setSpellCheckerLanguages(["en-US"]);
        if (session.spellCheckerEnabled !== enabled) session.setSpellCheckerEnabled(enabled);
    };
    stopSpelling?.();
    const failed = (_event: Electron.Event, language: string): void => {
        console.warn("Spellcheck dictionary download failed:", language);
    };
    session.on("spellcheck-dictionary-download-failure", failed);
    apply();
    const stop = settings.subscribe(apply);
    stopSpelling = () => {
        stop();
        session.off("spellcheck-dictionary-download-failure", failed);
    };
}

export function windowScale(): { factor: number; titleHeight: number; minWidth: number; minHeight: number } {
    const factor = settings.get().settings.appearance.zoom / 100;
    const titlebarHeight = 40;
    // Nine activity buttons, eight gaps and two padding edges.
    const shellHeight = titlebarHeight + 9 * 40 + 10 * 4;
    return {
        factor, titleHeight: Math.round(titlebarHeight * factor),
        minWidth: Math.ceil(minWindowWidth * Math.max(1, factor)),
        minHeight: Math.ceil(Math.max(minWindowHeight, shellHeight) * Math.max(1, factor))
    };
}

export function applyWindowSettings(window: BrowserWindow): void {
    const contents = window.webContents;
    const applyZoom = (): void => {
        const { factor } = windowScale();
        contents.setZoomFactor(factor);
    };
    function resizeFrame(): void {
        const { titleHeight, minWidth, minHeight } = windowScale();
        const [width, height] = window.getSize();
        const minimum = minHeight + height - window.getContentSize()[1];
        window.setMinimumSize(minWidth, minimum);
        if (!window.isMaximized() && !window.isFullScreen() && (width < minWidth || height < minimum))
            window.setSize(Math.max(width, minWidth), Math.max(height, minimum));
        if (hostPlatform !== "mac") window.setTitleBarOverlay({ height: titleHeight });
    }
    contents.on("did-navigate", applyZoom);
    window.once("ready-to-show", () => {
        applyZoom();
        resizeFrame();
    });
    const stop = settings.subscribe(() => {
        if (Math.abs(contents.getZoomFactor() - windowScale().factor) < 1e-6) return;
        applyZoom();
        resizeFrame();
    });
    contents.once("destroyed", stop);
}

export function release(): void {
    unsubscribe?.();
    unsubscribe = undefined;
    stopSpelling?.();
    stopSpelling = undefined;
}