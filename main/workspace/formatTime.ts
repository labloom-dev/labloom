import { resolveTimeZone, secondsToSecond } from "../../shared/content/time";
import { get } from "../settings/store";

export function formatWorkspaceTime(timestamp: number): string {
    const timeZone = resolveTimeZone(get().settings.appearance.timeZone);
    return secondsToSecond(timestamp / 1000, timeZone);
}