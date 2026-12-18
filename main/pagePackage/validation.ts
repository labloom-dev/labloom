import { builtinAttrs, builtinAttrsByPageKind, editableBuiltinMetadata, isBuiltin } from "../../shared/attrs/builtins";
import { attributeTargetKind, jsonValue, record, validUUID, validateDefinition, validateValue } from "../../shared/attrs/values";
import { references, validTarget, validateBlock } from "../../shared/content/blocks";
import { type FailureInfo } from "../../shared/failure";
import { type ExternalLink, type PackageData, type PackageManifest, type PackagePage } from "../../shared/pagePackage/types";
import { type AttributeDefinition, type AttributeValue } from "../../shared/types/attributes";
import { bodylessPageKinds, pageKinds, type ContentBlock } from "../../shared/types/content";
import { type ViewField } from "../../shared/workspace/query";
import { isStarterAttribute } from "../storage/builtinAttrs";

type Report = (failure: FailureInfo) => void;
const manifestPath = "manifest.json";
const dataPath = "data.json";

export function safePackagePath(path: string): boolean {
    const hasControl = [...path].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
    return !!path && !hasControl && !/[\\:]/u.test(path)
        && path.split("/").every(part => !!part && part !== "." && part !== "..");
}

function natural(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function uuidList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(validUUID);
}

function validExternal(value: unknown): value is ExternalLink {
    if (!record(value)) return false;
    const { name, url } = value;
    if (typeof name !== "string" || !validTarget(value)) return false;
    if (url === undefined) return true;
    if (typeof url !== "string") return false;
    try {
        return ["http:", "https:"].includes(new URL(url).protocol);
    }
    catch {
        return false;
    }
}

function validInventoryPath(path: string): boolean {
    return path === dataPath || /^reading\/[^/]+\.md$/u.test(path) || /^attachments\/[^/]+$/u.test(path);
}

export function validateManifest(value: unknown, report: Report, allowReading: boolean): PackageManifest | null {
    if (!record(value) || value.type !== "labloom-page-package") {
        report({ kind: "page-package-not-package" });
        return null;
    }
    if (typeof value.version === "number" && value.version > 1) {
        report({ kind: "page-package-version", version: value.version });
        return null;
    }
    if (value.version !== 1 || typeof value.appVersion !== "string" || !natural(value.exportedAt) || typeof value.restorable !== "boolean"
        || !uuidList(value.roots) || !value.roots.length || !Array.isArray(value.files) || !Array.isArray(value.external)) {
        report({ kind: "page-package-invalid-record", entry: manifestPath });
        return null;
    }
    if (!value.restorable && !allowReading) {
        report({ kind: "page-package-reading-only" });
        return null;
    }
    const files: PackageManifest["files"] = [], external: ExternalLink[] = [];
    const paths = new Set<string>([manifestPath]), targets = new Set<string>();
    for (const [index, entry] of value.files.entries()) {
        if (!record(entry) || typeof entry.path !== "string" || !natural(entry.size)
            || typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(entry.sha256)) {
            report({ kind: "page-package-invalid-record", entry: `${manifestPath}/files[${index}]` });
            continue;
        }
        if (!safePackagePath(entry.path) || !validInventoryPath(entry.path)) {
            report({ kind: "page-package-invalid-path", entry: entry.path });
            continue;
        }
        const key = entry.path.toLowerCase();
        if (paths.has(key)) {
            report({ kind: "page-package-duplicate", entry: entry.path });
            continue;
        }
        paths.add(key);
        files.push({ path: entry.path, size: entry.size, sha256: entry.sha256 });
    }
    for (const [index, item] of value.external.entries()) {
        if (!validExternal(item)) {
            report({ kind: "page-package-invalid-record", entry: `${manifestPath}/external[${index}]` });
            continue;
        }
        const key = item.kind + ":" + item.id;
        if (targets.has(key)) report({ kind: "page-package-duplicate", entry: key });
        else external.push(item);
        targets.add(key);
    }
    if (new Set(value.roots).size !== value.roots.length) report({ kind: "page-package-duplicate", entry: `${manifestPath}/roots` });
    if (value.restorable && !files.some(entry => entry.path === dataPath)) report({ kind: "page-package-file-missing", entry: dataPath });
    if (!value.restorable && files.some(entry => entry.path === dataPath)) report({ kind: "page-package-file-extra", entry: dataPath });
    return { type: "labloom-page-package", version: 1, appVersion: value.appVersion, exportedAt: value.exportedAt,
        roots: value.roots, restorable: value.restorable, files, external };
}

function readCollection<T extends { id: string }>(value: unknown, field: string, valid: (item: unknown) => item is T, report: Report): Map<string, T> {
    const result = new Map<string, T>();
    if (!Array.isArray(value)) {
        report({ kind: "page-package-invalid-record", entry: `${dataPath}/${field}` });
        return result;
    }
    for (const [index, item] of value.entries()) {
        const label = `${dataPath}/${field}[${index}]`;
        try {
            if (!valid(item)) report({ kind: "page-package-invalid-record", entry: label });
            else if (result.has(item.id)) report({ kind: "page-package-duplicate", entry: `${label} (${item.id})` });
            else result.set(item.id, item);
        }
        catch {
            report({ kind: "page-package-invalid-record", entry: label });
        }
    }
    return result;
}

function validPage(value: unknown): value is PackagePage {
    return record(value) && validUUID(value.id) && typeof value.title === "string" && pageKinds.includes(value.kind as never)
        && value.kind !== "feed" && validUUID(value.titleBlockId) && uuidList(value.children)
        && record(value.attributes) && jsonValue(value.attributes) && value.attributes.deleted !== true
        && (!bodylessPageKinds.includes(value.kind as never) || !value.children.length);
}

function validAttachment(value: unknown): value is PackageData["attachments"][number] {
    return record(value) && validUUID(value.id) && typeof value.originalName === "string" && !!value.originalName
        && typeof value.mediaType === "string" && /^[\w.+-]+\/[\w.+-]+$/iu.test(value.mediaType)
        && natural(value.size) && typeof value.path === "string" && safePackagePath(value.path)
        && value.path.startsWith("attachments/" + value.id) && /^(?:\.[^/]+)?$/u.test(value.path.slice("attachments/".length + value.id.length));
}

function block(value: unknown): value is ContentBlock {
    try {
        validateBlock(value);
        return true;
    }
    catch {
        return false;
    }
}

function definition(value: unknown): value is AttributeDefinition {
    try {
        validateDefinition(value);
        if (isBuiltin(value.id)) return builtinAttrs[value.id].type === value.type;
        return (isStarterAttribute(value.id) || value.id.startsWith("custom:") && validUUID(value.id.slice("custom:".length)))
            && value.hidden === undefined && value.readonly === undefined;
    }
    catch {
        return false;
    }
}

function validReminder(value: unknown): value is PackageData["reminders"][number] {
    return record(value) && validUUID(value.pageId) && typeof value.attrId === "string" && typeof value.enabled === "boolean"
        && record(value.timing) && (value.timing.kind === "relative" && natural(value.timing.leadSeconds)
            || value.timing.kind === "absolute" && Number.isSafeInteger(value.timing.at));
}

function validPosition(value: unknown): boolean {
    return record(value) && natural(value.page) && value.page > 0 && Array.isArray(value.rects) && value.rects.length > 0
        && (value.attachmentRemoved === undefined || value.attachmentRemoved === true)
        && value.rects.every(rectangle => record(rectangle)
            && [rectangle.x, rectangle.y, rectangle.width, rectangle.height].every(v => typeof v === "number" && Number.isFinite(v))
            && Number(rectangle.width) > 0 && Number(rectangle.height) > 0);
}

function checkCycles(blocks: Map<string, ContentBlock>, report: Report): void {
    const colors = new Map<string, "visiting" | "complete">();
    for (const root of blocks.values()) {
        if (colors.has(root.id)) continue;
        const stack = [{ node: root, index: 0 }];
        colors.set(root.id, "visiting");
        while (stack.length) {
            const entry = stack[stack.length - 1];
            if (entry.index === entry.node.children.length) {
                colors.set(entry.node.id, "complete");
                stack.pop();
                continue;
            }
            const child = entry.node.children[entry.index++], next = blocks.get(child);
            if (colors.get(child) === "visiting") report({ kind: "page-package-containment-cycle", entry: entry.node.id + "/" + child });
            else if (next && !colors.has(child)) {
                colors.set(child, "visiting");
                stack.push({ node: next, index: 0 });
            }
        }
    }
}

export function validateData(value: unknown, manifest: PackageManifest, report: Report): PackageData | null {
    if (!record(value)) {
        report({ kind: "page-package-invalid-record", entry: dataPath });
        return null;
    }
    const pages = readCollection(value.pages, "pages", validPage, report);
    const blocks = readCollection(value.blocks, "blocks", block, report);
    const definitions = readCollection(value.definitions, "definitions", definition, report);
    const attachments = readCollection(value.attachments, "attachments", validAttachment, report);
    const reminders: PackageData["reminders"] = [];
    const reminderKeys = new Set<string>();
    const manifestFiles = new Map(manifest.files.map(entry => [entry.path, entry]));
    const external = new Set(manifest.external.map(link => link.kind + ":" + link.id));
    const relatedPapers = new Map<string, PackagePage>();
    const titleBlocks = new Set<string>();
    const attachmentPaths = new Set<string>();
    const missing = (entry: string, target: string): void => report({ kind: "page-package-reference-missing", entry, target });
    function getDefinition(id: string): AttributeDefinition | undefined {
        if (!isBuiltin(id)) return definitions.get(id);
        const base = { id, ...builtinAttrs[id] };
        return editableBuiltinMetadata(id) ? definitions.get(id) ?? base : base;
    }

    function checkLink(entry: string, kind: "page" | "block" | "file", id: string): void {
        if (kind === "file" ? !attachments.has(id) : !(kind === "page" ? pages.has(id) : blocks.has(id)) && !external.has(kind + ":" + id))
            missing(entry, id);
    }

    function checkValue(entry: string, id: string, value: AttributeValue): void {
        const field = getDefinition(id);
        if (!field) {
            missing(entry, id);
            return;
        }
        try {
            validateValue(field, value);
        }
        catch {
            report({ kind: "page-package-invalid-record", entry });
            return;
        }
        const kind = attributeTargetKind(field.type);
        if (kind) for (const target of Array.isArray(value) ? value : [value])
            if (typeof target === "string" && target) checkLink(entry, kind, target);
    }

    function checkField(entry: string, field: ViewField): void {
        if (field.kind === "attribute" && !getDefinition(field.id)) missing(entry, field.id);
    }

    for (const id of manifest.roots) if (!pages.has(id)) missing(`${manifestPath}/roots`, id);
    for (const item of attachments.values()) {
        const declared = manifestFiles.get(item.path);
        if (!declared) report({ kind: "page-package-file-missing", entry: item.path });
        else if (declared.size !== item.size) report({ kind: "page-package-file-size", entry: item.path });
        attachmentPaths.add(item.path);
    }
    for (const entry of manifest.files) if (entry.path.startsWith("attachments/") && !attachmentPaths.has(entry.path))
        report({ kind: "page-package-file-extra", entry: entry.path });

    for (const page of pages.values()) {
        if (blocks.get(page.titleBlockId)?.type !== "title") missing(page.id, page.titleBlockId);
        if (titleBlocks.has(page.titleBlockId)) report({ kind: "page-package-duplicate", entry: page.titleBlockId });
        titleBlocks.add(page.titleBlockId);
        for (const id of page.children) if (!blocks.has(id) || blocks.get(id)?.type === "title") missing(page.id, id);
        const allowed: readonly string[] = builtinAttrsByPageKind[page.kind];
        for (const [id, attribute] of Object.entries(page.attributes)) {
            const entry = page.id + "/" + id;
            if (isBuiltin(id) && !allowed.includes(id)) report({ kind: "page-package-invalid-record", entry });
            else checkValue(entry, id, attribute);
        }
        if (page.kind !== "paper" || !Array.isArray(page.attributes.paper_annotations)) continue;
        for (const id of page.attributes.paper_annotations) {
            if (typeof id !== "string" || pages.get(id)?.kind !== "annotation") missing(page.id + "/paper_annotations", String(id));
            else if (relatedPapers.has(id)) report({ kind: "page-package-duplicate", entry: page.id + "/paper_annotations/" + id });
            else relatedPapers.set(id, page);
        }
    }
    for (const page of pages.values()) if (page.kind === "annotation") {
        const paper = relatedPapers.get(page.id), file = page.attributes.annotation_file, position = page.attributes.annotation_position;
        if (!paper) missing(page.id, "paper_annotations");
        if (record(position) && position.attachmentRemoved === true) {
            if (file !== null) report({ kind: "page-package-invalid-record", entry: page.id + "/annotation_file" });
        }
        else if (typeof file !== "string" || !attachments.has(file) || !Array.isArray(paper?.attributes.paper_files) || !paper.attributes.paper_files.includes(file))
            missing(page.id, typeof file === "string" ? file : "annotation_file");
        if (!validPosition(position))
            report({ kind: "page-package-invalid-record", entry: page.id + "/annotation_position" });
    }
    for (const item of blocks.values()) {
        for (const id of item.children) if (!blocks.has(id) || blocks.get(id)?.type === "title") missing(item.id, id);
        for (const target of references(item)) checkLink(item.id, target.kind, target.id);
        const view = item.payload.view;
        if (!view) continue;
        for (const condition of view.query.conditions) {
            checkField(item.id, condition.field);
            if (condition.field.kind !== "attribute") continue;
            const def = getDefinition(condition.field.id);
            if (!def) continue;
            const kind = attributeTargetKind(def.type);
            for (const operand of condition.values) {
                if (typeof operand !== "string") continue;
                if (kind) checkLink(item.id + "/" + def.id, kind, operand);
                if (["select", "multiselect", "status"].includes(def.type)
                    && !def.metadata.options?.some(option => option.id === operand)) missing(item.id + "/" + def.id, operand);
            }
        }
        for (const sort of view.query.sort) checkField(item.id, sort.field);
        if (view.query.group) checkField(item.id, view.query.group.field);
        for (const field of Object.values(view.calendar ?? {})) if (record(field) && field.kind === "attribute" && typeof field.id === "string")
            checkField(item.id, { kind: "attribute", id: field.id });
        for (const column of view.columns) if (column.id !== "title" && column.id !== "kind" && !getDefinition(column.id)) missing(item.id, column.id);
    }
    checkCycles(blocks, report);

    if (!Array.isArray(value.reminders)) report({ kind: "page-package-invalid-record", entry: `${dataPath}/reminders` });
    else for (const [index, reminder] of value.reminders.entries()) {
        const entry = `${dataPath}/reminders[${index}]`;
        if (!validReminder(reminder)) {
            report({ kind: "page-package-invalid-record", entry });
            continue;
        }
        const key = JSON.stringify([reminder.pageId, reminder.attrId, reminder.timing.kind,
            reminder.timing.kind === "relative" ? reminder.timing.leadSeconds : reminder.timing.at]);
        if (reminderKeys.has(key)) report({ kind: "page-package-duplicate", entry });
        reminderKeys.add(key);
        if (!pages.has(reminder.pageId)) missing(entry, reminder.pageId);
        if (!getDefinition(reminder.attrId)) missing(entry, reminder.attrId);
        reminders.push(reminder);
    }

    return { pages: [...pages.values()], blocks: [...blocks.values()], definitions: [...definitions.values()], attachments: [...attachments.values()], reminders };
}