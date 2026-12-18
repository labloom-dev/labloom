import { type AttributeDefinition, type AttributeValue } from "../types/attributes";
import { type ContentBlock, type PageKind, type Target } from "../types/content";
import { type ReminderTiming } from "../types/knowledge";
import { type Attachment } from "../types/papers";

export type PackagePage = {
    id: string;
    title: string;
    kind: PageKind;
    titleBlockId: string;
    children: string[];
    attributes: Record<string, AttributeValue>;
};
export type PackageData = {
    pages: PackagePage[];
    blocks: ContentBlock[];
    definitions: AttributeDefinition[];
    attachments: (Attachment & { path: string })[];
    reminders: { pageId: string; attrId: string; timing: ReminderTiming; enabled: boolean }[];
};
export type ExternalLink = Target & { name: string; url?: string };
export type PackageManifest = {
    type: "labloom-page-package";
    version: 1;
    appVersion: string;
    exportedAt: number;
    restorable: boolean;
    roots: string[];
    external: ExternalLink[];
    files: { path: string; size: number; sha256: string }[];
};
export type PackageFile = { manifest: PackageManifest; data: PackageData };