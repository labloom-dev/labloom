import { type BrowserWindow } from "electron";
import typia from "typia";
import { pagesChannels, pagesChanged, pageRepeatsDue, type PagesAPI } from "../../shared/pages/ipc";
import { invalid, register, route, type Routes } from "../ipc";
import * as records from "../knowledge/records";
import { calendarIndex, releaseView, trashIndex, viewIndex } from "../knowledge/query";
import { moveViewCards } from "../knowledge/board";
import * as picker from "../knowledge/blockList";
import * as edits from "../knowledge/edits";
import { duplicate } from "../knowledge/copyPage";
import { processRepeats, readRepeat, saveRepeat, stopRepeat } from "../knowledge/repeat";
import * as papers from "../knowledge/papers";
import * as purge from "../knowledge/purge";
import * as events from "../knowledge/events";

type Args<Key extends keyof typeof pagesChannels> = Parameters<PagesAPI[Key]>;

export const routes = {
    list: route(typia.createAssert<Args<"list">>(invalid), records.list),
    search: route(typia.createAssert<Args<"search">>(invalid), records.searchPages),
    viewIndex: route(typia.createAssert<Args<"viewIndex">>(invalid), viewIndex),
    releaseView: route(typia.createAssert<Args<"releaseView">>(invalid), releaseView),
    viewBlock: route(typia.createAssert<Args<"viewBlock">>(invalid), records.viewBlock),
    moveViewCards: route(typia.createAssert<Args<"moveViewCards">>(invalid), moveViewCards),
    trashIndex: route(typia.createAssert<Args<"trashIndex">>(invalid), trashIndex),
    listUpdates: route(typia.createAssert<Args<"listUpdates">>(invalid), records.listUpdates),
    blockList: route(typia.createAssert<Args<"blockList">>(invalid), picker.blockList),
    overviewIndex: route(typia.createAssert<Args<"overviewIndex">>(invalid), records.overviewIndex),
    overviewRows: route(typia.createAssert<Args<"overviewRows">>(invalid), records.overviewRows),
    calendarIndex: route(typia.createAssert<Args<"calendarIndex">>(invalid), calendarIndex),
    get: route(typia.createAssert<Args<"get">>(invalid), papers.get),
    readObjects: route(typia.createAssert<Args<"readObjects">>(invalid), records.readObjects),
    syncBlocks: route(typia.createAssert<Args<"syncBlocks">>(invalid), edits.syncBlocks),
    create: route(typia.createAssert<Args<"create">>(invalid), edits.create),
    processRepeats: route(typia.createAssert<Args<"processRepeats">>(invalid), processRepeats),
    repeatState: route(typia.createAssert<Args<"repeatState">>(invalid), readRepeat),
    saveRepeat: route(typia.createAssert<Args<"saveRepeat">>(invalid), saveRepeat),
    stopRepeat: route(typia.createAssert<Args<"stopRepeat">>(invalid), stopRepeat),
    duplicate: route(typia.createAssert<Args<"duplicate">>(invalid), duplicate),
    rename: route(typia.createAssert<Args<"rename">>(invalid), edits.rename),
    commitEdit: route(typia.createAssert<Args<"commitEdit">>(invalid), edits.commitEdit),
    deleteBlock: route(typia.createAssert<Args<"deleteBlock">>(invalid), edits.deleteBlock),
    place: route(typia.createAssert<Args<"place">>(invalid), edits.place),
    trash: route(typia.createAssert<Args<"trash">>(invalid), edits.trash),
    restoreRelated: route(typia.createAssert<Args<"restoreRelated">>(invalid), edits.restoreRelated),
    restore: route(typia.createAssert<Args<"restore">>(invalid), edits.restore),
    purge: route(typia.createAssert<Args<"purge">>(invalid), purge.purge),
    emptyTrash: route(typia.createAssert<Args<"emptyTrash">>(invalid), (...args) => purge.purge(null, ...args)),
    backlinks: route(typia.createAssert<Args<"backlinks">>(invalid), records.backlinks),
    relatedPages: route(typia.createAssert<Args<"relatedPages">>(invalid), records.relatedPages),
    resolve: route(typia.createAssert<Args<"resolve">>(invalid), records.resolve)
} satisfies Routes<PagesAPI>;
export function registerPagesIPCs(window: BrowserWindow): void {
    const contents = window.webContents;
    register(contents, pagesChannels, routes);
    const unsubscribe = events.subscribe(event => {
        if (contents.isDestroyed()) return;
        if (event.type === "knowledge") contents.send(pagesChanged, event.change);
        else if (event.type === "repeats-due") contents.send(pageRepeatsDue);
    });
    contents.once("destroyed", unsubscribe);
}