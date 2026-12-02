import { type ConversionKind } from "./commands";
import { blockKinds } from "../types/content";
import { isMediaKind } from "./blocks";

export const convertibleKinds = blockKinds.filter((kind): kind is ConversionKind => kind !== "title" && kind !== "blocked_reference" && kind !== "view" && !isMediaKind(kind));