import { type FailureInfo } from "../failure";
import { type Channels } from "../ipc/contract";
import { type AttachmentProblem } from "../workspace/backup";
import { type ExternalLink } from "./types";

export type PackageSelection = { ids: string[]; depth: 0 | 1 | 2 | "all"; excluded: string[] };
export type PackageRange = {
    pages: { id: string; title: string; selected: boolean; required: boolean }[];
    attachments: number;
    size: number;
};
export type ExportResult = { status: "missing"; missing: AttachmentProblem[] } | { status: "saved" | "cancelled" };
export type PackagePreview = {
    status: "preview";
    token: string;
    name: string;
    exportedAt: number;
    pages: { id: string; title: string }[];
    attachments: number;
    size: number;
    added: { original: string; name: string }[];
    external: ExternalLink[];
    reminders: number;
};
export type PackageImportResult = PackagePreview | { status: "invalid"; errors: FailureInfo[] } | { status: "cancelled" } | {
    status: "imported";
    roots: string[];
    removed: { page: string; attribute: string; target: string }[];
};
export type PagePackageAPI = {
    range(input: PackageSelection): Promise<PackageRange>;
    save(input: PackageSelection, readingOnly: boolean): Promise<ExportResult>;
    open(): Promise<PackageImportResult>;
    confirm(token: string): Promise<PackageImportResult>;
    discard(token: string): Promise<void>;
};
export const packageChannels = {
    range: "page-package:range",
    save: "page-package:save",
    open: "page-package:open",
    confirm: "page-package:confirm",
    discard: "page-package:discard"
} satisfies Channels<PagePackageAPI>;