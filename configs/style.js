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
        },
        "attribute-lines": {
            meta: {
                type: "layout",
                fixable: "whitespace",
                schema: [],
                messages: { layout: "Put the attributes of a long or multiline tag on separate lines." }
            },
            create(context) {
                const source = context.sourceCode;
                const newline = source.text.includes("\r\n") ? "\r\n" : "\n";
                return {
                    SvelteStartTag(node) {
                        if (node.parent.type !== "SvelteElement" || !node.attributes.length) return;
                        if (node.loc.start.line === node.loc.end.line && node.range[1] - node.range[0] <= 120) return;
                        const indent = source.lines[node.loc.start.line - 1].match(/^[ \t]*/u)[0];
                        const gaps = [];
                        let end = node.parent.name.range[1];
                        for (const attribute of node.attributes) {
                            gaps.push([end, attribute.range[0], indent + "    "]);
                            end = attribute.range[1];
                        }
                        gaps.push([end, node.range[1] - (node.selfClosing ? 2 : 1), indent]);
                        const packed = gaps.filter(([start, stop]) => /^[ \t]*$/u.test(source.text.slice(start, stop)));
                        if (packed.length) {
                            context.report({
                                node,
                                messageId: "layout",
                                fix: fixer => packed.map(([start, stop, spaces]) => fixer.replaceTextRange([start, stop], newline + spaces))
                            });
                        }
                    }
                };
            }
        },
        "binding-indent": {
            meta: {
                type: "layout",
                fixable: "whitespace",
                schema: [],
                messages: { indent: "Indent the body of a function binding by four spaces." }
            },
            create(context) {
                const source = context.sourceCode;
                function check(position, indent) {
                    const prefix = source.lines[position.line - 1].slice(0, position.column);
                    if (prefix === indent || prefix.trim()) return;
                    const end = source.getIndexFromLoc(position);
                    context.report({
                        loc: position,
                        messageId: "indent",
                        fix: fixer => fixer.replaceTextRange([end - prefix.length, end], indent)
                    });
                }
                return {
                    "SvelteFunctionBindingsExpression BlockStatement"(node) {
                        const line = node.parent.type === "BlockStatement" ? node.loc.start.line : node.parent.loc.start.line;
                        const indent = source.lines[line - 1].match(/^[ \t]*/u)[0];
                        for (const statement of node.body) check(statement.loc.start, indent + "    ");
                        check(source.getLastToken(node).loc.start, indent);
                    }
                };
            }
        }
    }
};