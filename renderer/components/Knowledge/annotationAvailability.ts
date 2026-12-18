import { type AnnotationPaper } from "../../../shared/types/papers";

export function annotationUnavailable(source: AnnotationPaper):
    "property.sourcePaperDeleted" | "reader.originalAttachmentUnavailable" | "reader.annotationRecycled" | undefined {
    if (!source.paper) return "property.sourcePaperDeleted";
    if (!source.attachment.readable) return "reader.originalAttachmentUnavailable";
    if (source.annotation.status === "manual" || source.annotation.status === "unreachable" && !source.paper.recycled) return "reader.annotationRecycled";
    return undefined;
}