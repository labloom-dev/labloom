import { randomUUID } from "node:crypto";
import { editableBuiltinMetadata, isBuiltin } from "../../shared/attrs/builtins";
import { type AttributeDefinition } from "../../shared/types/attributes";
import { definitions, fingerprint, prepareDefinitionChange } from "../knowledge/attributes";
import { t } from "../ui/i18n";

type Option = NonNullable<AttributeDefinition["metadata"]["options"]>[number];
type ImportDefinition = { local: AttributeDefinition; options: Map<string, string> };
export type ImportDefinitions = {
    mapped: Map<string, ImportDefinition>;
    added: { original: string; name: string }[];
    changes: AttributeDefinition[];
    token: string;
};

function mergeOptions(incoming: Option[], existing: Option[], editable: boolean): { options: Map<string, string>; appended: Option[] } {
    const byId = new Map(existing.map(option => [option.id, option]));
    const byName = new Map(existing.map(option => [option.name, option]));
    const options = new Map<string, string>(), appended: Option[] = [];
    for (const option of incoming) {
        const match = byId.get(option.id) ?? byName.get(option.name);
        if (match) options.set(option.id, match.id);
        else if (editable) {
            options.set(option.id, option.id);
            appended.push(option);
        }
    }
    return { options, appended };
}

export function mapImportDefinitions(incoming: AttributeDefinition[]): ImportDefinitions {
    const existing = definitions(), byId = new Map(existing.map(definition => [definition.id, definition]));
    const usedNames = new Set(existing.map(definition => definition.name));
    const reservedNames = new Set(incoming.filter(definition => byId.get(definition.id)?.type !== definition.type).map(definition => definition.name));
    const occupiedIds = new Set([...byId.keys(), ...incoming.map(definition => definition.id)]);
    const mapped = new Map<string, ImportDefinition>(), added: ImportDefinitions["added"] = [], changes: AttributeDefinition[] = [];
    for (const local of existing) mapped.set(local.id, { local, options: new Map() });
    for (const definition of incoming) {
        const previous = byId.get(definition.id);
        if (previous?.type === definition.type) {
            const editable = !isBuiltin(previous.id) || editableBuiltinMetadata(previous.id);
            const { options, appended } = mergeOptions(definition.metadata.options ?? [], previous.metadata.options ?? [], editable);
            const local = appended.length ? { ...previous, metadata: { ...previous.metadata, options: [...(previous.metadata.options ?? []), ...appended] } } : previous;
            if (appended.length) changes.push(local);
            mapped.set(definition.id, { local, options });
            continue;
        }
        let id = definition.id, name = definition.name;
        if (previous) {
            do id = "custom:" + randomUUID();
            while (occupiedIds.has(id));
            occupiedIds.add(id);
        }
        if (usedNames.has(name)) {
            let number = 2;
            do name = t("pagePackage.numberedAttributeName", { name: definition.name, number: number++ });
            while (usedNames.has(name) || reservedNames.has(name));
        }
        usedNames.add(name);
        const local = { id, name, type: definition.type, metadata: definition.metadata };
        changes.push(local);
        added.push({ original: definition.name, name });
        mapped.set(definition.id, { local, options: new Map() });
    }
    const correspondence = incoming.map(source => {
        const { local, options } = mapped.get(source.id)!;
        return { source: source.id, local: { ...local, id: local.id === source.id ? local.id : null }, options: [...options] };
    });
    return { mapped, added, changes, token: fingerprint({ correspondence, added }) };
}

export function writeImportDefinitions(changes: AttributeDefinition[], changed: (id: string) => void): void {
    for (const definition of changes) {
        prepareDefinitionChange(definition.id, definition, "page-package").persist();
        changed(definition.id);
    }
}