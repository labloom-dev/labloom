import { type AnnotationInput, type AnnotationPosition } from "../../../shared/types/papers";
import { type ReaderAnchor } from "../Reader/defs";
import * as pageSession from "./pageSession.svelte";

export type OpenAnnotation = {
    id: string;
    fileId: string;
    anchor: ReaderAnchor;
    position: { x: number; y: number } | null;
};
export type AdjustmentMode = "text" | "region";
type Adjustment = {
    id: string;
    original: AnnotationPosition;
    mode: AdjustmentMode;
    input: AnnotationInput | null;
    applying: boolean;
    note: OpenAnnotation | null;
    returnTabId?: string;
};
type AnnotationSlot = { note: OpenAnnotation | null; adjustment: Adjustment | null; startingAdjustment: boolean };

// A split can rebuild the group while its tab and page session survive.
const slots = new WeakMap<pageSession.PageSession, AnnotationSlot>();
export function slotFor(session: pageSession.PageSession): AnnotationSlot {
    const existing = slots.get(session);
    if (existing) return existing;
    const slot = $state<AnnotationSlot>({ note: null, adjustment: null, startingAdjustment: false });
    slots.set(session, slot);
    return slot;
}