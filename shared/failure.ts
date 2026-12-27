import zhCN from "../locales/zh-CN.json";
import { type Translate } from "./i18n";
import { type AttachmentProblem } from "./workspace/backup";
import { type Language } from "./locale";
import { formatSize } from "./utils/formatSize";

export type FailureKind = keyof typeof zhCN.failure;
type Details = {
    "page-package-invalid-path": { entry: string };
    "page-package-duplicate": { entry: string };
    "page-package-file-missing": { entry: string };
    "page-package-file-extra": { entry: string };
    "page-package-file-size": { entry: string };
    "page-package-file-hash": { entry: string };
    "page-package-invalid-record": { entry: string };
    "page-package-containment-cycle": { entry: string };
    "page-package-reference-missing": { entry: string; target: string };
    "page-package-version": { version: number };
    "workspace-format-newer": { version: number; supported: number };
    "workspace-format-unsupported": { version: number; supported: number };
    "workspace-format-schema": { version: number; supported: number };
    "workspace-not-workspace": { path: string };
    "workspace-folder-missing": { path: string };
    "workspace-create-exists": { path: string };
    "workspace-create-remains": { path: string };
    "file-missing": { path: string };
    "attribute-invalid-value": { attrId: string; name: string; type: string };
    "attribute-invalid-metadata": { type: string };
    "attribute-builtin-missing": { attrId: string };
    "attribute-builtin-storage": { attrId: string };
    "attribute-builtin-metadata-storage": { attrId: string };
    "chromium-license-unavailable": { diagnostic?: string };
    "paper-invalid-bibtex": { line?: number };
    "feed-denied": { status: number };
    "feed-address-missing": { status: number };
    "feed-unavailable": { status: number };
    "feed-http": { status: number };
    "download-http": { status: number };
    "download-type-mismatch": { expected: string; actual: string };
    "block-missing": { blockId: string };
    "backup-location-inside": { path: string };
    "backup-space": { needed: number; available: number };
    "backup-file-size": { file: string; expected: number; actual: number };
    "backup-file-changed": { file: string };
    "backup-file-invalid": { file: string };
    "backup-file-extra": { file: string };
    "backup-attachments-missing": { files: AttachmentProblem[] };
    "backup-cleanup-failed": { path: string; reason: string };
};
export type FailureInfo = { [K in FailureKind]: { kind: K; diagnostic?: string } & (K extends keyof Details ? Details[K] : object) }[FailureKind];

/** Application errors contain identifiers and data. Only external exceptions supply diagnostic text. */
export class LabloomError extends Error {
    constructor(readonly failure: FailureInfo, options?: ErrorOptions) {
        super(failure.kind, options);
    }
}

export function diagnostic(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function isFailureInfo(value: unknown): value is FailureInfo {
    return !!value && typeof value === "object" && "kind" in value && typeof value.kind === "string" && Object.hasOwn(zhCN.failure, value.kind);
}

const seriousSQLiteCodes = ["SQLITE_CORRUPT", "SQLITE_NOTADB", "SQLITE_IOERR", "SQLITE_FULL", "SQLITE_READONLY", "SQLITE_CANTOPEN"] as const;
export function sqliteFaultCode(error: unknown): string | undefined {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === "string" && seriousSQLiteCodes.some(base => code === base || code.startsWith(base + "_")) ? code : undefined;
}

/** Filesystem/SQLite/PDF exceptions are classified once at the process or operation boundary. */
export function toFailureInfo(error: unknown): FailureInfo {
    if (error instanceof LabloomError) return error.failure;
    if (isFailureInfo(error)) return error;
    const native = error as { code?: string | number; name?: string; path?: string } | null;
    const detail = diagnostic(error);
    if (native?.name === "PasswordException") return { kind: native.code === 2 ? "pdf-password-incorrect" : "pdf-password-required", diagnostic: detail };
    if (native?.name === "InvalidPDFException" || native?.name === "MissingPDFException") return { kind: "pdf-unavailable", diagnostic: detail };
    const nativeCode = native?.code;
    const base = typeof nativeCode === "string" && seriousSQLiteCodes.find(code => nativeCode === code || nativeCode.startsWith(code + "_"));
    switch (base || nativeCode) {
        case "ENOENT": case "ENOTDIR": return { kind: "file-missing", path: native?.path ?? "", diagnostic: detail };
        case "EACCES": case "EPERM": return { kind: "file-access-denied", diagnostic: detail };
        case "SQLITE_CANTOPEN": return { kind: "file-access-denied", diagnostic: detail };
        case "SQLITE_READONLY": return { kind: "database-readonly", diagnostic: detail };
        case "SQLITE_IOERR": return { kind: "database-io", diagnostic: detail };
        case "ENOSPC": case "SQLITE_FULL": return { kind: "disk-full", diagnostic: detail };
        case "SQLITE_NOTADB": case "SQLITE_CORRUPT": return { kind: "database-corrupt", diagnostic: detail };
        default: return { kind: "unexpected", diagnostic: detail };
    }
}

export function failureText(t: Translate, failure: FailureInfo, language: Language): string {
    if (failure.kind === "backup-space") {
        return t("failure.backup-space", { needed: formatSize(failure.needed, language), available: formatSize(failure.available, language) });
    }
    return t(`failure.${failure.kind}`, { ...failure });
}