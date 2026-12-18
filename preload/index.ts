import { contextBridge, ipcRenderer, webFrame, webUtils } from "electron";
import { type Channels, type InvokeKeys } from "../shared/ipc/contract";
import { hostPlatform } from "../shared/app/hostPlatform";
import { type SaveAction } from "../shared/workspace/unsaved";
import { workspaceRecovery, workspaceTransfer } from "../shared/startup/ipc";
import { saveReleased } from "../shared/app/ipc";
import { appChannels, appQueryChannels, attachmentProgress, beforeQuit, nativeCommand, spelling, feedChanged, operationsChanged, operationsChannels, packageChannels, savedViewsChanged, historyChanged, pagesChanged, pageRepeatsDue, settingsChanged, openReminderPage, pagesChannels, attachmentsChannels, attributesChannels, historyChannels, papersChannels, timersChannels, workspaceChannels, settingsChannels, startupChannels, feedChannels, type AppAPI, type AppCommands, type AppQueries, type BridgeAPI } from "../shared/ipc";

const documentId = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");

function send(channel: string, ...args: unknown[]): void {
    ipcRenderer.send(channel, documentId, ...args);
}
function methods<API>(channels: Record<keyof API, string>, call: (channel: string, ...args: unknown[]) => unknown): API {
    return Object.fromEntries(Object.entries<string>(channels).map(([key, channel]) => [key, (...args: unknown[]) => call(channel, ...args)])) as API;
}
function invokes<API>(channels: Channels<API>): Pick<BridgeAPI<API>, InvokeKeys<API>> {
    return methods(channels, (channel, ...args) => ipcRenderer.invoke(channel, documentId, ...args));
}
function subscribe<Args extends unknown[]>(channel: string, listener: (...args: Args) => void): () => void {
    const handler = (_event: unknown, ...args: Args): void => listener(...args);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
}

const { beforeQuitResult, ...commands } = appChannels;
const api: BridgeAPI<AppAPI> = {
    app: {
        ...invokes<AppQueries>(appQueryChannels),
        ...methods<Omit<AppCommands, "beforeQuit" | "onCommand" | "onSpelling">>(commands, send),
        onSpelling: listener => subscribe(spelling, listener),
        onCommand: listener => subscribe(nativeCommand, listener),
        beforeQuit(check, release) {
            const listener = (_event: unknown, id: string, action: SaveAction): void => {
                Promise.resolve().then(() => check(action, id)).then(block => send(beforeQuitResult, id, block !== false))
                    .catch(error => {
                        console.error(error);
                        send(beforeQuitResult, id, true);
                    });
            };
            ipcRenderer.on(beforeQuit, listener);
            const stopRelease = subscribe(saveReleased, release);
            return () => {
                ipcRenderer.removeListener(beforeQuit, listener);
                stopRelease();
            };
        }
    },
    pages: {
        ...invokes<AppAPI["pages"]>(pagesChannels), onChanged: listener => subscribe(pagesChanged, listener),
        onRepeatsDue: listener => subscribe(pageRepeatsDue, listener)
    },
    attributes: invokes<AppAPI["attributes"]>(attributesChannels),
    history: { ...invokes<AppAPI["history"]>(historyChannels), onChanged: listener => subscribe(historyChanged, listener) },
    papers: invokes<AppAPI["papers"]>(papersChannels),
    attachments: { ...invokes<AppAPI["attachments"]>(attachmentsChannels), onTransferProgress: listener => subscribe(attachmentProgress, listener) },
    timers: { ...invokes<AppAPI["timers"]>(timersChannels), onOpenNotice: listener => subscribe(openReminderPage, listener) },
    pagePackage: invokes<AppAPI["pagePackage"]>(packageChannels),
    operations: { ...invokes<AppAPI["operations"]>(operationsChannels), onChange: listener => subscribe(operationsChanged, listener) },
    workspace: { ...invokes<AppAPI["workspace"]>(workspaceChannels), onSavedViewsChanged: listener => subscribe(savedViewsChanged, listener) },
    settings: { ...invokes<AppAPI["settings"]>(settingsChannels), onChanged: listener => subscribe(settingsChanged, listener) },
    startup: {
        ...invokes<AppAPI["startup"]>(startupChannels),
        onTransfer: listener => subscribe(workspaceTransfer, listener),
        onRecovery: listener => subscribe(workspaceRecovery, listener)
    },
    feed: { ...invokes<AppAPI["feed"]>(feedChannels), onChanged: listener => subscribe(feedChanged, listener) }
};

contextBridge.exposeInMainWorld("spellingSuggestions", (word: string) =>
    webFrame.isWordMisspelled(word) ? webFrame.getWordSuggestions(word) : null);
contextBridge.exposeInMainWorld("bridge", api);
contextBridge.exposeInMainWorld("labloomPlatform", hostPlatform);
contextBridge.exposeInMainWorld("getPathForFile", (file: File) => webUtils.getPathForFile(file));