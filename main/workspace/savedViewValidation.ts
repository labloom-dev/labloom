import typia from "typia";
import { type SavedView } from "../../shared/workspace/table";

export function decodeSavedView(input: unknown): SavedView | undefined {
    const text = typia.json.isStringify<SavedView>(input);
    if (text === null) return;
    const view = JSON.parse(text) as SavedView;
    view.name = view.name.trim();
    if (!view.name) return;
    if (view.query.group) view.query.group.collapsed = [];
    return view;
}