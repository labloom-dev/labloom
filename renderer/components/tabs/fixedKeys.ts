import { annotationShortcuts, attributeShortcuts, blockShortcuts, calendarShortcuts, clockInputShortcuts, comboboxShortcuts, datePickerShortcuts,
    feedShortcuts, imageViewerShortcuts, readerShortcuts, settingsShortcuts, tableShortcuts, tabShortcuts, webLinkShortcut,
    commandIds, defaultShortcuts, isFixedCommand } from "../../../shared/content/commands";
import { type Translate } from "../../../shared/i18n";
import { platform } from "../../keys";

type Area = "editor" | "table" | "calendar" | "feed" | "reader" | "annotations" | "imageViewer" | "combobox" | "attributes" |
    "settings" | "datePicker" | "clockInput" | "tabs" | "textEditing";
type Action = "navigation" | "movement" | "selection" | "open" | "openSide" | "context" | "remove" | "apply" | "cancel" |
    "collapse" | "switchPage" | "editTitle" | "pin" | "restore" | "cell" | "today" | "zoom" | "search" | "edit" |
    "fold" | "language" | "colors" | "toolbar" | "lineBreak" | "webLink";
const groups = {
    editor: {
        fold: [blockShortcuts.fold], language: [blockShortcuts.language], colors: [blockShortcuts.colors], toolbar: [blockShortcuts.toolbar],
        selection: [blockShortcuts.select, blockShortcuts.extendUp, blockShortcuts.extendDown], context: [blockShortcuts.context, blockShortcuts.menu],
        movement: [blockShortcuts.up, blockShortcuts.down, blockShortcuts.indent, blockShortcuts.outdent], remove: [blockShortcuts.remove, blockShortcuts.backspace],
        lineBreak: [blockShortcuts.lineBreak], webLink: [webLinkShortcut]
    },
    table: {
        navigation: [tableShortcuts.previous, tableShortcuts.next, tableShortcuts.first, tableShortcuts.last, tableShortcuts.screenUp, tableShortcuts.screenDown],
        selection: [tableShortcuts.selectAll, tableShortcuts.extendUp, tableShortcuts.extendDown],
        open: [tableShortcuts.open], openSide: [tableShortcuts.openSide], pin: [tableShortcuts.pin], restore: [tableShortcuts.restore],
        remove: [tableShortcuts.trash], editTitle: [tableShortcuts.editTitle], context: [tableShortcuts.menu, tableShortcuts.context],
        collapse: [tableShortcuts.collapse, tableShortcuts.expand], apply: [tableShortcuts.apply], cancel: [tableShortcuts.cancel],
        cell: [tableShortcuts.nextCell, tableShortcuts.previousCell]
    },
    calendar: {
        navigation: [calendarShortcuts.left, calendarShortcuts.right, calendarShortcuts.up, calendarShortcuts.down],
        switchPage: [calendarShortcuts.previousPage, calendarShortcuts.nextPage], today: [calendarShortcuts.today], cancel: [calendarShortcuts.cancel],
        open: [calendarShortcuts.open], openSide: [calendarShortcuts.openSide], remove: [calendarShortcuts.trash],
        context: [calendarShortcuts.context, calendarShortcuts.menu]
    },
    feed: {
        navigation: [feedShortcuts.previous, feedShortcuts.next, feedShortcuts.first, feedShortcuts.last, feedShortcuts.screenUp, feedShortcuts.screenDown],
        context: [feedShortcuts.context, feedShortcuts.menu], openSide: [feedShortcuts.openSide], remove: [feedShortcuts.trash]
    },
    reader: {
        search: [readerShortcuts.find], zoom: [readerShortcuts.zoomIn, readerShortcuts.zoomInEqual, readerShortcuts.zoomInShifted, readerShortcuts.zoomInNumpad,
            readerShortcuts.zoomOut, readerShortcuts.zoomOutNumpad], cancel: [readerShortcuts.clearSelection]
    },
    annotations: {
        navigation: [annotationShortcuts.next, annotationShortcuts.previous], edit: [annotationShortcuts.edit], openSide: [annotationShortcuts.openTab],
        remove: [annotationShortcuts.remove], context: [annotationShortcuts.menu, annotationShortcuts.context]
    },
    imageViewer: { navigation: [imageViewerShortcuts.previous, imageViewerShortcuts.next], cancel: [imageViewerShortcuts.close] },
    combobox: { navigation: [comboboxShortcuts.previous, comboboxShortcuts.next], apply: [comboboxShortcuts.select] },
    attributes: { navigation: [attributeShortcuts.previous, attributeShortcuts.next] },
    settings: { apply: [settingsShortcuts.apply] },
    datePicker: {
        navigation: [datePickerShortcuts.left, datePickerShortcuts.right, datePickerShortcuts.up, datePickerShortcuts.down],
        switchPage: [datePickerShortcuts.previousPage, datePickerShortcuts.nextPage], today: [datePickerShortcuts.today], apply: [datePickerShortcuts.select]
    },
    clockInput: {
        navigation: [clockInputShortcuts.left, clockInputShortcuts.right, clockInputShortcuts.up, clockInputShortcuts.down], apply: [clockInputShortcuts.apply]
    },
    tabs: { context: [tabShortcuts.menu, tabShortcuts.context] }
} satisfies Record<Exclude<Area, "textEditing">, Partial<Record<Action, readonly string[]>>>;

type FixedGroup = { area: Area; actions: { label: Parameters<Translate>[0]; keys: readonly string[] }[] };
export const fixedKeyGroups: FixedGroup[] = [
    { area: "textEditing", actions: commandIds.filter(isFixedCommand).map(id => ({ label: "command." + id as Parameters<Translate>[0], keys: defaultShortcuts(id, platform) })) },
    ...Object.entries(groups).map(([area, group]) => ({
        area: area as Area,
        actions: Object.entries(group).map(([action, keys]) => ({ label: "keybindings.action." + action as `keybindings.action.${Action}`, keys }))
    }))
];