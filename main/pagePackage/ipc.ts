import { app, dialog, type BrowserWindow } from "electron";
import typia from "typia";
import { validUUID } from "../../shared/attrs/values";
import { packageChannels, type PagePackageAPI, type PackageSelection } from "../../shared/pagePackage/ipc";
import { invalid, register, route, type Routes } from "../ipc";
import { title } from "../knowledge/records";
import { t } from "../ui/i18n";
import { isCurrent, requireWorkspace } from "../workspaceState";
import * as service from "./service";

type Args<K extends keyof PagePackageAPI> = Parameters<PagePackageAPI[K]>;

function selection(input: PackageSelection): PackageSelection {
    if (!input.ids.length || !input.ids.every(validUUID) || !input.excluded.every(validUUID))
        throw invalid({ expected: "page UUIDs" });
    return input;
}

export function registerPagePackageIPCs(window: BrowserWindow): void {
    const routes = {
        range: route(typia.createAssertEquals<Args<"range">>(invalid), input => service.range(selection(input))),
        save: route(typia.createAssertEquals<Args<"save">>(invalid), async (input, readingOnly) => {
            const session = requireWorkspace(), checked = selection(input);
            const raw = checked.ids.length === 1 ? title(checked.ids[0], "") : "";
            const base = raw.replace(/[<>:"/\\|?*\p{Cc}]/gu, "_").replace(/[. ]+$/, "").trim() || "Labloom";
            const name = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(base) ? "_" + base : base;
            const suffix = readingOnly ? t("pagePackage.packageReading") : "";
            const chosen = await dialog.showSaveDialog(window, {
                title: t("command.exportPagePackage"),
                defaultPath: name + suffix + ".zip",
                properties: ["showOverwriteConfirmation"],
                filters: [{ name: t("pagePackage.fileType"), extensions: ["zip"] }]
            });
            if (chosen.canceled || !chosen.filePath || !isCurrent(session)) return { status: "cancelled" } as const;
            return service.save(chosen.filePath, checked, readingOnly, app.getVersion());
        }),
        open: route(typia.createAssertEquals<Args<"open">>(invalid), async () => {
            const session = requireWorkspace();
            const chosen = await dialog.showOpenDialog(window, {
                title: t("command.importPagePackage"),
                filters: [{ name: t("pagePackage.fileType"), extensions: ["zip"] }],
                properties: ["openFile"]
            });
            const path = chosen.filePaths[0];
            if (chosen.canceled || !path || !isCurrent(session)) return { status: "cancelled" } as const;
            return service.open(path);
        }),
        confirm: route(typia.createAssertEquals<Args<"confirm">>(invalid), service.confirm),
        discard: route(typia.createAssertEquals<Args<"discard">>(invalid), service.discard)
    } satisfies Routes<PagePackageAPI>;
    register(window.webContents, packageChannels, routes);
}