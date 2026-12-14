import { type Language } from "../locale";

const units = ["B", "KB", "MB", "GB", "TB", "PB"];

export function formatSize(bytes: number, language: Language): string {
    const unit = bytes ? Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1000))) : 0;
    return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(bytes / 1000 ** unit) + " " + units[unit];
}