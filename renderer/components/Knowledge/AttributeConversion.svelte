<div class="note">{t(conversion.mode === "preserve" ? "attributes.preservePreview" : "attributes.resetPreview", {
    count: impact.pages.length, type: t(`attributeType.${conversion.to.type}`)
})}</div>
{#if impact.pages.length}
    <details>
        <summary>{t("attributes.conversionValues")}</summary>
        <div class="values">
            <table>
                <thead>
                    <tr>
                        <th scope="col">{t("attributes.conversionPage")}</th>
                        <th scope="col">{t("attributes.conversionBefore")}</th>
                        <th scope="col">{t("attributes.conversionAfter")}</th>
                    </tr>
                </thead>
                <tbody>
                    {#each impact.pages as page, index (page.id)}
                        <tr>
                            <th scope="row">{page.title || t("dialog.untitled")}{page.recycled ? t("attributes.conversionRecycled") : ""}</th>
                            <td>{format(conversion.from, conversion.values[index].from)}</td>
                            <td>{format(conversion.to, conversion.values[index].to)}</td>
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>
    </details>
{/if}
{#if conversion.mode === "reset"}
    <div class="note">{t("attributes.backupPreview", { name: conversion.backupName })}</div>
    {#if conversion.values.some(entry => !isEmpty(conversion.from.type, entry.from))}
        {#if conversion.from.type === "page-link" || conversion.from.type === "page-links"}
            <div class="note">{t("attributes.conversionLinks")}</div>
        {:else if conversion.from.type === "file" || conversion.from.type === "files"}
            <div class="note">{t("attributes.conversionFiles")}</div>
        {:else if conversion.from.type === "status"}
            <div class="note">{t("attributes.conversionStatus")}</div>
        {/if}
    {/if}
    {#if conversion.reminders}
        <div class="note">{t(isTimeType(conversion.to.type) ? "attributes.conversionDatePrecision" : "attributes.conversionDates", { count: conversion.reminders })}</div>
    {/if}
    {#if conversion.repeatRules}
        <div class="note">{t("attributes.conversionRepeats", { count: conversion.repeatRules })}</div>
    {/if}
{/if}
{#if impact.recycled?.length}
    <div class="note">{t("dialog.attributeRecycle", { count: impact.recycled.length })}</div>
    <ul>
        {#each impact.recycled as page (page.id)}
            <li>{page.title || t("dialog.untitled")}</li>
        {/each}
    </ul>
{/if}


<style>
    .note, details, ul {
        margin: 0 0 var(--ui-space-3);
        overflow-wrap: anywhere;
    }
    summary {
        cursor: pointer;
    }
    .values {
        max-height: calc(10 * var(--ui-row-height));
        overflow: auto;
        margin-top: var(--ui-space-2);
    }
    table {
        width: 100%;
        border-collapse: collapse;
        text-align: start;
    }
    th, td {
        padding: var(--ui-space-2);
        border-bottom: var(--ui-stroke) solid var(--ui-border);
        text-align: start;
        vertical-align: top;
    }
    td {
        white-space: pre-wrap;
    }
</style>


<script lang="ts">
    import { libraryText } from "../../../shared/attrs/format";
    import { isEmpty } from "../../../shared/attrs/values";
    import { isTimeType } from "../../../shared/content/time";
    import { type AttributeDefinition, type AttributeImpact, type AttributeValue } from "../../../shared/types/attributes";
    import { currentLanguage, t } from "../../i18n.svelte";
    import { currentTimeZone } from "../layout/preferences.svelte";

    let { impact, conversion }: { impact: AttributeImpact; conversion: NonNullable<AttributeImpact["conversion"]> } = $props();

    function format(definition: AttributeDefinition, value: AttributeValue): string {
        if (isEmpty(definition.type, value)) return t("attributes.conversionEmpty");
        return libraryText(definition, value, currentLanguage(), currentTimeZone(), t, conversion.names) || String(value);
    }
</script>