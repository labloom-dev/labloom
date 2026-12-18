import { type tags } from "typia";
import { type UUIDString } from "../types/UUIDString";
import { type AttributeType } from "../types/attributes";

import { type FeedParams } from "./FeedParams";
import { type TableParams, type TrashParams } from "./table";
import { type GroupValue } from "./query";
import { type CalendarLocation, type CalendarParams } from "./calendar";
import { type OverviewDateType } from "./overview";

type ReferenceId = string & tags.MinLength<1>;
type AttributeRef<T extends AttributeType> = { kind: "attribute"; type: T; id: ReferenceId };
type NoParams = Record<string, never>;
type ViewPosition = { id?: UUIDString; index: number & tags.Minimum<0>; offset: number & tags.Minimum<0> };
export type BoardPosition = { left: number & tags.Minimum<0>; groups: { group: GroupValue; top: ViewPosition }[] };
export type ViewBlockLocation = {
    keyword?: string;
    selected?: UUIDString[];
    top?: ViewPosition & { key?: string };
    boardPosition?: BoardPosition;
    calendar?: CalendarLocation;
};
export type ViewParams = {
    page: {
        page: { kind: "page"; id: UUIDString };
        fileId?: UUIDString;
        showProperties?: boolean;
        infoWidth?: number & tags.Minimum<1>;
        paperSidebar?: "info" | "annotations";
    };
    library: TableParams;
    "view-block": ViewBlockLocation & { pageId: UUIDString; blockId: UUIDString; showProperties?: boolean; infoWidth?: number & tags.Minimum<1> };
    papers: TableParams;
    trash: TrashParams;
    calendar: CalendarParams;
    overview: { status?: AttributeRef<"status">; date?: AttributeRef<OverviewDateType> };
    attributes: { listWidth?: number & tags.Minimum<1> };
    feed: FeedParams;
    settings: NoParams;
    keybindings: NoParams;
    about: NoParams;
    help: NoParams;
    licenses: NoParams;
};
export type View = { [K in keyof ViewParams]: { type: K; params: ViewParams[K] } }[keyof ViewParams];