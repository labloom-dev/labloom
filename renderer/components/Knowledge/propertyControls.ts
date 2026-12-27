import { getContext, setContext } from "svelte";
import { type AttributeDefinition } from "../../../shared/types/attributes";
import { type ReminderTiming } from "../../../shared/types/knowledge";
import * as confirmation from "./confirmation.svelte";
import * as sessions from "./pageSessions";
import * as navigation from "../layout/navigation";
import * as picker from "../globalSearch/pageSearch";

const defaults = {
    picker,
    open: (id: string) => navigation.openPage(id),
    manage: () => {
        navigation.openDestination("attributes");
    },
    saveDefinition: (value: AttributeDefinition, expected?: AttributeDefinition) => sessions.write(() => confirmation.define(value.id, value, expected)),
    files: (ids?: string[]) => window.api.papers.files(ids),
    openFile: (id: string) => window.api.papers.openFile(id),
    reminders: (page: string) => window.api.timers.settings(page),
    previewReminder: (page: string, attribute: string, timing: ReminderTiming) =>
        sessions.write(() => window.api.timers.preview(page, attribute, timing)),
    removeReminder: (page: string, attribute: string, id: string) =>
        sessions.write(() => window.api.timers.remove(page, attribute, id)),
    setReminder: (page: string, attribute: string, timing: ReminderTiming, enabled: boolean, id?: string, dueAt?: number) =>
        sessions.write(() => window.api.timers.set(page, attribute, timing, enabled, id, dueAt))
};
const context = Symbol("property controls");
export function propertyControls(): typeof defaults {
    return getContext<typeof defaults>(context) ?? defaults;
}
export function providePropertyControls(value: typeof defaults): void {
    setContext(context, value);
}