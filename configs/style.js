import { existsSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

export default {
    rules: {
        "svelte-module-import": {
            meta: {
                type: "suggestion",
                schema: [],
                messages: {
                    namespace: "Import this module with import * as {{name}}.",
                    named: "Use named imports so Knip can track members used in the template."
                }
            },
            create(context) {
                return {
                    ImportDeclaration(node) {
                        const source = node.source.value;
                        if (!source.endsWith(".svelte.ts") && !(source.endsWith(".svelte")
                            && existsSync(resolve(dirname(context.filename), source + ".ts")))) return;
                        const name = basename(source).replace(/\.svelte(?:\.ts)?$/u, "");
                        if (context.filename.endsWith(".svelte")) {
                            if (!node.specifiers.length || node.specifiers.some(item => item.type !== "ImportSpecifier")) {
                                context.report({ node, messageId: "named" });
                            }
                        }
                        else if (node.specifiers.length !== 1 || node.specifiers[0].type !== "ImportNamespaceSpecifier"
                            || node.specifiers[0].local.name !== name || node.importKind === "type") {
                            context.report({ node, messageId: "namespace", data: { name } });
                        }
                    }
                };
            }
        },
        "component-order": {
            meta: {
                type: "layout",
                fixable: "whitespace",
                schema: [],
                messages: {
                    order: "Place markup first, followed by style and script blocks.",
                    gap: "Leave two blank lines between component sections."
                }
            },
            create(context) {
                return {
                    Program(node) {
                        let previous = 0;
                        let end;
                        const source = context.sourceCode;
                        const newline = source.text.includes("\r\n") ? "\r\n" : "\n";
                        for (const part of node.body) {
                            if (part.type === "SvelteText" && !part.value.trim()) continue;
                            if (part.type === "SvelteHTMLComment") {
                                end = part.range[1];
                                continue;
                            }
                            const order = part.type === "SvelteScriptElement" ? 2 : part.type === "SvelteStyleElement" ? 1 : 0;
                            if (order < previous) context.report({ node: part, messageId: "order" });
                            if (order && end !== undefined) {
                                const range = [end, part.range[0]];
                                const gap = source.text.slice(...range);
                                if (!gap.trim() && gap !== newline.repeat(3)) {
                                    context.report({
                                        node: part,
                                        messageId: "gap",
                                        fix: fixer => fixer.replaceTextRange(range, newline.repeat(3))
                                    });
                                }
                            }
                            previous = Math.max(previous, order);
                            end = part.type === "SvelteText" ? part.range[0] + source.getText(part).trimEnd().length : part.range[1];
                        }
                    }
                };
            }
        }
    }
};