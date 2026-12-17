export const attributeTypes = ["string", "number", "boolean", "minute", "hour", "day", "month", "year", "select", "status", "multiselect", "url", "page-link", "page-links", "file", "files", "recurrence", "repeat-rule", "json"] as const;
export type AttributeType = typeof attributeTypes[number];
export type AttributeValue = string | number | boolean | null | AttributeValue[] | { [key: string]: AttributeValue };
type AttributeOption = { id: string; name: string; group?: "incomplete" | "complete" };
export type AttributeMetadata = {
    options?: AttributeOption[];
};
export type AttributeDefinition = {
    id: string;
    type: AttributeType;
    name: string;
    metadata: AttributeMetadata;
    hidden?: boolean;
    readonly?: boolean;
};
export type AttributeImpact = {
    token: string;
    pages: { id: string; title: string; recycled?: boolean }[];
    recycled?: { id: string; title: string }[];
    conversion?: {
        mode: "preserve" | "reset";
        from: AttributeDefinition;
        to: AttributeDefinition;
        values: { from: AttributeValue; to: AttributeValue }[];
        names: Record<string, string>;
        backupName?: string;
        reminders?: number;
        repeatRules?: number;
    };
};

export type AttributeDefinitionMode = "preview" | "backup";

export type AttributeFormat = (definition: AttributeDefinition, value: AttributeValue, context: { zone?: string; fileName?: (id: string) => string | undefined }) => string;