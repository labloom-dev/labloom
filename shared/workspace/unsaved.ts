import { type EditCommit } from "../types/content";
import { type WorkspaceNavigation } from "../settings/workspace";
import { type SavedTabs } from "./SavedTabs";

export type SaveAction = "quit" | "close" | "switch" | "backup" | "restart";
export type BufferedInput = { text: string } | { key: "Enter" | "Backspace" | "Delete" | "Tab"; shift: boolean };
export type UnsavedBatch = Pick<EditCommit, "blocks" | "pageChildren" | "attributes" | "detach"> & { batch?: number };
export type UnsavedPage = {
    id: string;
    title: string;
    properties: { name: string; value: string }[];
    body: { depth: number; text: string }[];
    batches: UnsavedBatch[];
    input: BufferedInput[];
};
export type UnsavedContent = {
    pages: UnsavedPage[];
    layout?: { tabs: SavedTabs; navigation: WorkspaceNavigation };
};