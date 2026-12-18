import { type BrowserWindow } from "electron";
import typia from "typia";
import { operationsChanged, operationsChannels, type OperationsAPI } from "../../shared/operations/ipc";
import { invalid, register, route, type Routes } from "../ipc";
import { cancel, clearFinished, list, subscribe } from "../operations";
import { workspaceSpace } from "../workspace/space";

type Args<Key extends keyof typeof operationsChannels> = Parameters<OperationsAPI[Key]>;
const routes = {
    list: route(typia.createAssert<Args<"list">>(invalid), list),
    clearFinished: route(typia.createAssert<Args<"clearFinished">>(invalid), clearFinished),
    cancel: route(typia.createAssert<Args<"cancel">>(invalid), cancel),
    space: route(typia.createAssert<Args<"space">>(invalid), workspaceSpace)
} satisfies Routes<OperationsAPI>;
export function registerOperationsIPCs(window: BrowserWindow): void {
    const contents = window.webContents;
    register(contents, operationsChannels, routes);
    const unsubscribe = subscribe(rows => {
        if (!contents.isDestroyed()) contents.send(operationsChanged, rows);
    });
    contents.once("destroyed", unsubscribe);
}