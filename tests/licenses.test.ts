import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkLicenses, collectLicenses } from "../scripts/licenses.mjs";

const source = readFileSync(new URL("../renderer/assets/licenses.json", import.meta.url), "utf8");
const stored = JSON.parse(source) as ReturnType<typeof collectLicenses>["rows"];
const inventory = collectLicenses();

test("third-party inventory matches installed dependencies and loads notices for distributed assets", () => {
    assert.ok(checkLicenses(stored, inventory));
    assert.deepEqual(collectLicenses().rows, inventory.rows);
    assert.deepEqual(stored.filter(row => row.modified).map(row => row.name), ["bits-ui", "pdfjs-dist"]);
    for (const asset of ["electron", "svelte", "JetBrains Mono", "@fluentui/svg-icons", "@vscode/codicons", "PDF.js OpenJPEG decoder"]) {
        const row = stored.find(item => item.name === asset);
        assert.ok(row?.version && row.license && row.text, asset);
    }
    assert.ok(stored.every(item => item.name && item.version && item.license));
    const font = readFileSync(new URL("../renderer/assets/fonts/jetbrains-mono-OFL.txt", import.meta.url), "utf8").replace(/\r\n?/g, "\n").trim();
    assert.equal(stored.find(row => row.name === "JetBrains Mono")?.text, font);
    assert.ok(font.includes("https://github.com/JetBrains/JetBrainsMono"));
    assert.ok(!source.includes("htt[path]"));
    assert.ok(!source.includes("LICENSES.chromium.html"));
    assert.ok(!stored.some(row => /(?<!\w)[A-Z]:\\(?:Users|Projects|Github)\\|(?:\/Users\/|\/home\/)[^\s]+\/(?:node_modules|labloom)\//i.test(row.text)));
});

test("inventory check rejects obsolete package versions, missing entries and stale native binaries", () => {
    assert.equal(checkLicenses(stored.filter(row => row.name !== "electron"), inventory), false);
    assert.equal(checkLicenses(stored.map(row => row.name === "svelte" ? { ...row, version: "0.0.0" } : row), inventory), false);
    const native = inventory.rows.find(row => inventory.platformVariants.has(row.name));
    assert.ok(native, "PDF.js has an installed canvas binary for the host");
    const sibling = [...inventory.platformVariants].find(([name, version]) => name !== native.name && version === native.version);
    assert.ok(sibling);
    const siblingInventory = inventory.rows.map(row => row.name === native.name ? { ...row, name: sibling[0] } : row);
    assert.equal(checkLicenses(siblingInventory, inventory), true);
    assert.equal(checkLicenses(siblingInventory.map(row => row.name === sibling[0] ? { ...row, version: "0.0.0" } : row), inventory), false);
    assert.equal(checkLicenses(siblingInventory.map(row => row.name === sibling[0] ? { ...row, license: "Apache-2.0" } : row), inventory), false);
});