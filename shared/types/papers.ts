import { type AnnotationColor } from "../content/annotations";
export type Rectangle = {
    x: number;
    y: number;
    width: number;
    height: number;
};
/** Unrotated PDF user-space coordinates: x/y are the lower-left corner, in PDF units. */
export type AnnotationInput = {
    fileId: string;
    pageNumber: number;
    rectangles: Rectangle[];
    quote: string;
    context: string;
    extractorVersion: string;
};
export type AnnotationPosition = Pick<AnnotationInput, "fileId" | "pageNumber" | "rectangles">;
export type AnnotationMode = "text" | "area";
export type PaperAnnotation = AnnotationInput & {
    id: string;
    title: string;
    color: AnnotationColor;
    excerpt: string;
    hasText: boolean;
};
export type RemovedPaperAnnotation = Omit<PaperAnnotation, "fileId" | "context" | "extractorVersion" | "title">;
export type AnnotationPaper = {
    paper: { id: string; title: string; recycled: boolean } | null;
    attachment: {
        id: string;
        name: string | null;
        readable: boolean;
    } | {
        id: null;
        name: null;
        readable: false;
    };
    annotation: { pageNumber: number; excerpt: string; color: AnnotationColor; status: "active" | "manual" | "unreachable" };
};
export type Attachment = {
    id: string;
    originalName: string;
    mediaType: string;
    size: number;
};
export type PaperResources = { files: Attachment[]; annotations: PaperAnnotation[]; removedAnnotations: RemovedPaperAnnotation[] };
export type ReadingPosition = {
    page: number;
    scale: string | number;
    rotation: number;
    left: number;
    top: number;
};