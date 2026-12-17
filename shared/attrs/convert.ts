import { type AttributeDefinition, type AttributeType, type AttributeValue } from "../types/attributes";
import { defaultValue, isEmpty } from "./values";

export function retainsValues(from: AttributeType, to: AttributeType): boolean {
    return to === "string" && (from === "number" || from === "boolean" || from === "url")
        || from === "select" && to === "multiselect"
        || from === "page-link" && to === "page-links"
        || from === "file" && to === "files";
}

export function convertValue(before: AttributeDefinition, target: AttributeDefinition, value: AttributeValue): AttributeValue {
    if (before.type === target.type) {
        const options = target.metadata.options;
        if (target.type === "multiselect" && Array.isArray(value)) return value.filter(id => options?.some(option => option.id === id));
        if ((target.type === "select" || target.type === "status") && !options?.some(option => option.id === value)) return null;
        return value;
    }
    if (!retainsValues(before.type, target.type) || isEmpty(before.type, value)) return defaultValue(target.type);
    return target.type === "string" ? String(value) : [value];
}