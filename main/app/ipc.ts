import { hostPlatform } from "../../shared/app/hostPlatform";
import { app, dialog, shell, type BrowserWindow } from "electron";
import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { LabloomError } from "../../shared/failure";
import { machine, type as osType } from "node:os";
import typia from "typia";
import { appChannels, appQueryChannels, spelling, type AppMessages, type AppQueries } from "../../shared/app/ipc";
import { invalid, on, register, route, type Messages, type Routes } from "../ipc";
import * as settings from "../settings/store";
import * as lifecycle from "../lifecycle";
import { writeUnsavedCopy } from "../workspace/unsaved";
import { t } from "../ui/i18n";

async function chromiumLicense(): Promise<string | undefined> {
    const folders = [dirname(process.execPath), process.resourcesPath];
    if (process.platform === "darwin") folders.push(join(process.resourcesPath, "../Frameworks/Electron Framework.framework/Resources"));
    for (const folder of folders) {
        if (!folder) continue;
        const path = join(folder, "LICENSES.chromium.html");
        const file = await stat(path).catch(() => undefined);
        if (file?.isFile()) return path;
    }
    return undefined;
}

type Args<Key extends keyof AppMessages> = Parameters<AppMessages[Key]>;
export function registerAppIPCs(window: BrowserWindow): void {
    const contents = window.webContents;
    contents.on("context-menu", (_event, params) => {
        if (settings.get().settings.editor.spellcheck) contents.send(spelling, params.misspelledWord, params.dictionarySuggestions);
    });
    register(contents, appQueryChannels, {
        getInfo: route(typia.createAssert<Parameters<AppQueries["getInfo"]>>(invalid), () => ({
            version: app.getVersion(),
            electron: process.versions.electron,
            chromium: process.versions.chrome,
            node: process.versions.node,
            v8: process.versions.v8,
            os: { type: osType(), arch: machine(), version: process.getSystemVersion() }
        })),
        hasChromiumLicense: route(typia.createAssertEquals<Parameters<AppQueries["hasChromiumLicense"]>>(invalid), async () =>
            !!await chromiumLicense()),
        openChromiumLicense: route(typia.createAssertEquals<Parameters<AppQueries["openChromiumLicense"]>>(invalid), async () => {
            const path = await chromiumLicense();
            if (!path) throw new LabloomError({ kind: "chromium-license-unavailable" });
            const diagnostic = await shell.openPath(path);
            if (diagnostic) throw new LabloomError({ kind: "chromium-license-unavailable", diagnostic });
        }),
        savePrompt: route(typia.createAssert<Parameters<AppQueries["savePrompt"]>>(invalid), id => lifecycle.savePrompt(contents, id)),
        saveCopy: route(typia.createAssert<Parameters<AppQueries["saveCopy"]>>(invalid), async content => {
            const choice = await dialog.showOpenDialog(window, { title: t("unsaved.copy"), properties: ["openDirectory", "createDirectory"] });
            return choice.canceled || !choice.filePaths[0] ? null : writeUnsavedCopy(choice.filePaths[0], content);
        })
    } satisfies Routes<AppQueries>);
    register(contents, appChannels, {
        addToDictionary: route(typia.createAssert<Args<"addToDictionary">>(invalid), word => {
            if (settings.get().settings.editor.spellcheck && /^[a-z]+(?:['’][a-z]+)*$/i.test(word)) contents.session.addWordToSpellCheckerDictionary(word);
        }),
        openDevTools: route(typia.createAssert<Args<"openDevTools">>(invalid), () => {
            if (contents.isDevToolsOpened()) contents.closeDevTools();
            else contents.openDevTools({ mode: "undocked" });
        }),
        toggleFullscreen: route(typia.createAssert<Args<"toggleFullscreen">>(invalid), () => window.setFullScreen(!window.isFullScreen())),
        quit: route(typia.createAssert<Args<"quit">>(invalid), () => app.quit()),
        setFrameColors: route(typia.createAssert<Args<"setFrameColors">>(invalid), (color, symbolColor) => {
            if (hostPlatform === "mac" || window.isDestroyed()) return;
            window.setTitleBarOverlay(hostPlatform === "win" ? { symbolColor } : { color, symbolColor });
        }),
        editorStarted: route(typia.createAssert<Args<"editorStarted">>(invalid), () => lifecycle.editorStarted(contents)),
        beforeQuitResult: route(typia.createAssert<Args<"beforeQuitResult">>(invalid), (id, blocked) => lifecycle.saveResult(contents, id, blocked))
    } satisfies Messages<AppMessages>, on);
}