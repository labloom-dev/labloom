import { secondsToMinute } from "../../../shared/content/time";
import * as i18n from "../../i18n.svelte";
import * as preferences from "../layout/preferences.svelte";

export function formatDate(time: number | null): string {
    return time === null ? i18n.t("feed.noTime") : secondsToMinute(time / 1000, preferences.currentTimeZone());
}

export function intervalLabel(minutes: number): string {
    return minutes % 60 === 0 ? i18n.t("feed.hours", { count: minutes / 60 }) : i18n.t("feed.minutes", { count: minutes });
}