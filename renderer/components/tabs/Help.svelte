<div class="help">
    <div class="layout">
        <nav class="contents">
            {#each chapters as chapter (chapter.id)}
                <Button variant="text" class="chapter-link" onclick={() => showChapter(chapter.id)}>{chapter.heading}</Button>
            {/each}
        </nav>
        <article class="guide">
            {#each chapters as chapter (chapter.id)}
                <section id={instanceId + chapter.id} class="chapter" tabindex="-1">
                    <h2>{chapter.heading}</h2>
                    <div class="intro" data-paragraph>{@render text(chapter.intro)}</div>
                    <ol>
                        {#each chapter.steps as step, index (index)}
                            <li>{@render text(step)}</li>
                        {/each}
                    </ol>
                </section>
            {/each}
        </article>
    </div>
</div>

{#snippet text(parts: readonly HelpPart[])}
    {#each parts as part, index (index)}
        {#if typeof part === "string"}{part}
        {:else if "label" in part}<strong>{t(part.label)}</strong>
        {:else}
            <strong>{commandLabel(part.command)}</strong>
            {#if part.shortcut}
                {@const shortcut = commandShortcut(part.command)}
                {#if shortcut} <kbd class="ui-shortcut">{shortcut}</kbd>{/if}
            {/if}
        {/if}
    {/each}
{/snippet}


<style>
    .help {
        container-type: inline-size;
        height: 100%;
        overflow: auto;
        color: var(--ui-text);
        background: var(--ui-surface-window);
    }
    .layout {
        display: grid;
        grid-template-columns: minmax(10em, 16em) minmax(0, 1fr);
        align-items: start;
        gap: var(--ui-space-6);
        max-width: max-content;
        margin-inline: auto;
        padding: var(--ui-space-6);
    }
    .contents {
        position: sticky;
        top: var(--ui-space-6);
        max-height: calc(100vh - var(--ui-tabbar-height) - 2 * var(--ui-space-6));
        overflow: auto;
        display: grid;
        gap: var(--ui-space-1);
        padding-inline-end: var(--ui-space-3);
        border-inline-end: var(--ui-stroke) solid var(--ui-divider);
    }
    .contents :global(.chapter-link) {
        height: auto;
        min-height: var(--ui-row-height);
        justify-content: start;
        padding-block: var(--ui-space-1);
        text-align: start;
        white-space: normal;
    }
    .guide {
        max-width: 65ch;
        line-height: 1.6;
        user-select: text;
    }
    .chapter {
        scroll-margin-block: var(--ui-space-5);
    }
    .chapter + .chapter {
        margin-block-start: var(--ui-space-6);
        padding-block-start: var(--ui-space-4);
        border-block-start: var(--ui-stroke) solid var(--ui-divider);
    }
    h2 {
        margin: 0;
        font-size: var(--ui-font-title);
    }
    .intro, ol {
        margin-block: var(--ui-space-2) 0;
    }
    ol {
        padding-inline-start: var(--ui-space-5);
    }
    li + li {
        margin-block-start: var(--ui-space-1);
    }
    kbd {
        color: var(--ui-text-secondary);
    }
    @container (max-width: 42em) {
        .layout {
            grid-template-columns: minmax(0, 1fr);
        }
        .contents {
            position: static;
            max-height: none;
            padding-inline-end: 0;
            padding-block-end: var(--ui-space-3);
            border-inline-end: 0;
            border-block-end: var(--ui-stroke) solid var(--ui-divider);
        }
    }
</style>


<script lang="ts">
    import { commandLabel, currentLanguage, t } from "../../i18n.svelte";
    import { commandShortcut } from "../../keybindings.svelte";
    import Button from "../base/Button.svelte";
    import { type HelpPart } from "./help/content";
    import { chapters as english } from "./help/en";
    import { chapters as chinese } from "./help/zh-CN";

    const instanceId = $props.id();
    const chapters = $derived(currentLanguage() === "zh-CN" ? chinese : english);

    function showChapter(id: string): void {
        const section = document.getElementById(instanceId + id);
        section?.focus({ preventScroll: true });
        section?.scrollIntoView({ block: "start" });
    }
</script>