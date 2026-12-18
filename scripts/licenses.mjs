import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = join(root, "renderer/assets/licenses.json");
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const licenseFile = /^(?:licen[cs]es?|copying|unlicense)(?:[._ -].*)?$/i;
const noticeFile = /^(?:notice|copyright)(?:[._ -].*)?$/i;

function text(path) {
    const source = readFileSync(path, "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
    const normalize = value => value.replaceAll("\\", "/").toLowerCase();
    const checked = normalize(source);
    if ([root, homedir(), tmpdir()].map(normalize).some(directory => directory !== "/" && checked.includes(directory + "/"))) {
        throw new Error("Local path found in license text: " + basename(path));
    }
    return source;
}

function packageManifest(name, from) {
    // An exports map can hide package.json, and names such as buffer also name Node built-ins.
    const find = createRequire(from).resolve.paths(name + "/package.json");
    for (const directory of find ?? []) {
        const path = join(directory, name, "package.json");
        if (existsSync(path)) return realpathSync(path);
    }
}

function contents(dir) {
    const entries = readdirSync(dir, { withFileTypes: true })
        .filter(file => file.isFile() && !/chromium/i.test(file.name)).map(file => file.name).sort(compare);
    const licenses = entries.filter(file => licenseFile.test(file));
    if (!licenses.length) return "";
    const files = [...licenses, ...entries.filter(file => noticeFile.test(file))];
    return files.length === 1 ? text(join(dir, files[0])) : files.map(file => file + "\n\n" + text(join(dir, file))).join("\n\n");
}

function declaredLicense(value) {
    if (typeof value === "string") return value.trim();
    if (value && typeof value.type === "string") return value.type.trim();
    return "";
}

function inferredLicense(value) {
    if (/permission is hereby granted, free of charge/i.test(value) && /the software is provided "as is"/i.test(value)) return "MIT";
    if (/apache license/i.test(value) && /version 2\.0/i.test(value)) return "Apache-2.0";
    if (/redistribution and use in source and binary forms/i.test(value)) return /may be used to endorse/i.test(value) ? "BSD-3-Clause" : "BSD-2-Clause";
    if (/permission to use, copy, modify, and\/or distribute/i.test(value)) return "ISC";
    return "";
}

function fontVersion(path) {
    const font = readFileSync(path);
    const count = font.readUInt16BE(4);
    for (let i = 0; i < count; i++) {
        const entry = 12 + i * 16;
        if (font.toString("ascii", entry, entry + 4) !== "name") continue;
        const table = font.readUInt32BE(entry + 8), records = font.readUInt16BE(table + 2);
        const strings = table + font.readUInt16BE(table + 4);
        for (let j = 0; j < records; j++) {
            const record = table + 6 + j * 12, platform = font.readUInt16BE(record);
            if (font.readUInt16BE(record + 6) !== 5 || platform !== 0 && platform !== 3) continue;
            const start = strings + font.readUInt16BE(record + 10), length = font.readUInt16BE(record + 8);
            const value = Buffer.from(font.subarray(start, start + length)).swap16().toString("utf16le");
            const version = /\bVersion\s+([\d.]+)/i.exec(value)?.[1];
            if (version) return version;
        }
    }
    throw new Error("No version found in " + basename(path));
}

const pdfItems = [
    ["PDF.js Adobe CMaps", "BSD-3-Clause", "cmaps/LICENSE"],
    ["PDF.js ICC profiles", "CC0-1.0", "iccs/LICENSE"],
    ["PDF.js Foxit standard fonts", "BSD-3-Clause", "standard_fonts/LICENSE_FOXIT"],
    ["PDF.js Liberation Sans", "GPL-2.0 with font exception", "standard_fonts/LICENSE_LIBERATION"],
    ["PDF.js JBIG2 decoder", "BSD-3-Clause AND Apache-2.0", "wasm/LICENSE_JBIG2", "wasm/LICENSE_PDFJS_JBIG2"],
    ["PDF.js OpenJPEG decoder", "BSD-2-Clause", "wasm/LICENSE_OPENJPEG", "wasm/LICENSE_PDFJS_OPENJPEG"],
    ["PDF.js QCMS", "MIT", "wasm/LICENSE_QCMS", "wasm/LICENSE_PDFJS_QCMS"]
];

export function collectLicenses() {
    const manifest = join(root, "package.json"), entries = new Map(), knownPaths = new Set();
    const project = JSON.parse(readFileSync(manifest, "utf8"));
    const patchSet = new Set(readdirSync(join(root, "patches"))
        .filter(file => file.endsWith(".patch")).map(file => basename(file, ".patch").replace(/^(@[^+]+)\+/, "$1/")));
    const platformVariants = new Map();
    function add(entry) {
        entries.set(entry.name + "\0" + entry.version, entry);
    }
    function visit(name, from, optional = false, follow = true) {
        const path = packageManifest(name, from);
        if (!path) {
            if (optional) return;
            throw new Error("Missing installed license dependency: " + name);
        }
        if (knownPaths.has(path)) return;
        knownPaths.add(path);
        const data = JSON.parse(readFileSync(path, "utf8")), dir = dirname(path);
        if (platformVariants.has(name) && (!data.main || !existsSync(join(dir, data.main))))
            throw new Error("Missing installed license binary: " + name);
        let fullText = contents(dir), license = declaredLicense(data.license);
        if (!license && Array.isArray(data.licenses)) license = data.licenses.map(declaredLicense).filter(Boolean).join(" OR ");
        if (!license) license = inferredLicense(fullText) || "No license declared";
        if (name === "electron") {
            const binaryLicense = join(dir, "dist/LICENSE");
            if (existsSync(binaryLicense)) fullText = text(binaryLicense);
        }
        const assets = join(root, "renderer/assets/fonts");
        if (name === "@vscode/codicons") {
            license = "MIT AND CC-BY-4.0";
            fullText = ["codicons-MIT.txt", "codicons-CC-BY-4.0.txt"].map(file => text(join(assets, file))).join("\n\n");
        }
        if (name === "@fluentui/svg-icons") fullText = text(join(assets, "fluentui-system-icons-MIT.txt"));
        if (name === "katex" && from === manifest) {
            fullText = [...new Set([fullText, text(join(assets, "katex-MIT.txt"))])].filter(Boolean).join("\n\n");
        }
        if (name === "pdfjs-dist") for (const [component, kind, ...files] of pdfItems)
            add({ name: component, version: data.version, license: kind, text: files.map(file => text(join(dir, file))).join("\n\n") });
        if (name === "@napi-rs/canvas") for (const [variant, version] of Object.entries(data.optionalDependencies ?? {}))
            platformVariants.set(variant, version);
        const modified = patchSet.has(data.name + "@" + data.version);
        add({ name: data.name, version: data.version, license, text: fullText, ...(modified ? { modified: true } : {}) });
        if (!follow) return;
        for (const child of Object.keys(data.dependencies ?? {})) visit(child, path, Object.hasOwn(data.optionalDependencies ?? {}, child));
        for (const child of Object.keys(data.optionalDependencies ?? {})) visit(child, path, true);
    }
    for (const name of Object.keys(project.dependencies)) visit(name, manifest);
    visit("svelte", manifest);
    visit("electron", manifest, false, false);
    visit("@fluentui/svg-icons", manifest);
    const assets = join(root, "renderer/assets/fonts");
    add({ name: "JetBrains Mono", version: fontVersion(join(assets, "jetbrains-mono.ttf")), license: "OFL-1.1", text: text(join(assets, "jetbrains-mono-OFL.txt")) });
    const rows = [...entries.values()].sort((a, b) => compare(a.name, b.name) || compare(a.version, b.version));
    return { rows, platformVariants };
}

function canonical(rows) {
    return JSON.stringify(rows, null, 2);
}

export function checkLicenses(stored, { rows, platformVariants }) {
    const portable = items => items.filter(item => !platformVariants.has(item.name));
    if (canonical(portable(stored)) !== canonical(portable(rows))) return false;
    const native = rows.filter(item => platformVariants.has(item.name));
    const previous = stored.filter(item => platformVariants.has(item.name));
    // Electron distributions include only the canvas binary installed for the host.
    // On another host, allow a sibling from the same release with the same license.
    if (native.length !== previous.length || native.length !== new Set(native.map(item => item.name)).size
        || previous.length !== new Set(previous.map(item => item.name)).size) return false;
    const installed = new Map(native.map(item => [item.name, item]));
    return native.every(item => item.version === platformVariants.get(item.name)) && previous.every(item => {
        if (item.version !== platformVariants.get(item.name)) return false;
        const local = installed.get(item.name);
        return local ? canonical(local) === canonical(item)
            : native.some(other => other.version === item.version && other.license === item.license && other.text === item.text);
    });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const inventory = collectLicenses();
    if (process.argv.includes("--check")) {
        const stored = JSON.parse(readFileSync(output, "utf8"));
        if (!checkLicenses(stored, inventory)) {
            console.error("The third-party license inventory is out of date. Run npm run licenses:generate.");
            process.exitCode = 1;
        }
    }
    else {
        const generated = canonical(inventory.rows);
        if (!existsSync(output) || readFileSync(output, "utf8") !== generated) writeFileSync(output, generated, "utf8");
    }
}