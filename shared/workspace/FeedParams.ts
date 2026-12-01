import { type tags } from "typia";
import { type FeedOrder, type FeedRead } from "../types/feed";
import { type UUIDString } from "../types/UUIDString";

export type FeedScope = "all" | "followed" | UUIDString;
export type FeedParams = {
    scope?: FeedScope;
    read?: FeedRead;
    order?: FeedOrder;
    sourcesWidth?: number & tags.Minimum<1>;
    listWidth?: number & tags.Minimum<1>;
};