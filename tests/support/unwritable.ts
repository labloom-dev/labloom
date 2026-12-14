import { execFileSync } from "node:child_process";
import { chmodSync } from "node:fs";

export function denyFileCreation(directory: string): () => void {
    if (process.platform !== "win32") {
        chmodSync(directory, 0o500);
        return () => {
            chmodSync(directory, 0o700);
        };
    }
    const options = { encoding: "utf8", windowsHide: true } as const;
    const output = execFileSync("whoami.exe", ["/user", "/fo", "csv", "/nh"], options);
    const sid = /S-1-(?:\d+-)+\d+/.exec(output)?.[0];
    if (!sid) throw new Error("Could not identify the Windows account for the test fixture");
    const account = "*" + sid;
    execFileSync("icacls.exe", [directory, "/deny", account + ":(WD,AD)"], options);
    return () => {
        execFileSync("icacls.exe", [directory, "/remove:d", account], options);
    };
}