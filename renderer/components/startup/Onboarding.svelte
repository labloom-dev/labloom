<TitleBar class="startup-titlebar">
    <img src={icon} alt="" draggable="false" />
    <span>{t("app.name")}</span>
</TitleBar>

<main class="onboarding">
    <div class="content">
        {#if startup?.status === "needs-workspace"}
            <div class="name">{t("app.name")}</div>
            <section>
                <h2>{t("startup.start")}</h2>
                <div class="actions" aria-busy={pending}>
                    <TextButton
                        class="workspace-link"
                        icon="add"
                        text={t("startup.newWorkspace")}
                        disabled={pending || !startup.canChoose}
                        onclick={beginCreate}
                    />
                    <TextButton
                        class="workspace-link"
                        icon="folder-opened"
                        text={t("startup.openWorkspace")}
                        disabled={pending || !startup.canChoose}
                        onclick={() => choose("open")}
                    />
                    <TextButton
                        class="workspace-link"
                        icon="folder-opened"
                        text={t("command.openBackup")}
                        disabled={pending || !startup.canChoose}
                        onclick={onbackup}
                    />
                </div>
            </section>
            {#if startup.recentWorkspaces.length}
                <section class="recents">
                    <h2>{t("startup.recentWorkspaces")}</h2>
                    <RecentWorkspaces items={startup.recentWorkspaces} pending={pending || !startup.canChoose} {onselect} {onremove} />
                </section>
            {/if}
            {#if startup.notice}
                <div class="message" role="status">{t("startup.configBackup")}&nbsp;<span class="path">{startup.notice.path}</span></div>
            {/if}
            {#if startup.error && !createOpen && !startup.creationFailed}
                {@const path = startup.attemptedPath}
                <div class="message" role="alert">
                    <div class="error-heading">{t(startup.initializedWorkspace ? "startup.createdOpenFailed" : "startup.failed")}</div>
                    <div>{message(startup.error)}</div>
                    {#if path}<div class="path">{path}</div>{/if}
                    {#if startup.error.diagnostic}
                        <TextButton
                            text={t("dialog.details")}
                            icon={details ? "chevron-down" : "chevron-right"}
                            aria-expanded={details}
                            aria-controls={detailsId}
                            onclick={() => details = !details}
                        />
                        <div class="diagnostic" id={detailsId} hidden={!details}>{startup.error.diagnostic}</div>
                    {/if}
                    {#if startup.fallback}
                        <div class="error-heading">{t("startup.reopenFailed")}</div>
                        <div>{message(startup.fallback.error)}</div>
                        <div class="path">{startup.fallback.path}</div>
                        {#if startup.fallback.error.diagnostic}<div class="diagnostic">{startup.fallback.error.diagnostic}</div>{/if}
                    {/if}
                    <div><Button disabled={pending} onclick={retry}>{t(startup.initializedWorkspace ? "startup.createRetry" : "dialog.retry")}</Button></div>
                </div>
            {/if}
        {:else}
            <div role="status">{t("startup.opening")}</div>
        {/if}
    </div>
</main>

<Dialog bind:open={createOpen} title={t("startup.createTitle")} locked={pending || browsing} wide>
    <form onsubmit={submit}>
        <label>
            <span>{t("startup.createName")}</span>
            <span class="ui-field"><input class="ui-field-input" bind:value={name} oninput={clearCreateError} disabled={pending || browsing} /></span>
        </label>
        <div class="location">
            <label>
                <span>{t("startup.createLocation")}</span>
                <span class="ui-field"><input class="ui-field-input" bind:value={parent} oninput={clearCreateError} disabled={pending || browsing} /></span>
            </label>
            <Button disabled={pending || browsing} onclick={browse}>{t("startup.createBrowse")}</Button>
        </div>
        <div class="path">
            <div>{t("startup.createPreview")}</div>
            <output>{preview ?? ""}</output>
        </div>
        {#if createError}
            <div class="error-heading">{message(createError)}</div>
            {#if createError.diagnostic}
                <details>
                    <summary>{t("dialog.details")}</summary>
                    <div class="diagnostic">{createError.diagnostic}</div>
                </details>
            {/if}
        {/if}
        <div class="footer">
            <Button disabled={pending || browsing} onclick={() => createOpen = false}>{t("dialog.cancel")}</Button>
            <Button type="submit" variant="primary" disabled={pending || browsing}>{t("startup.createSubmit")}</Button>
        </div>
    </form>
</Dialog>


<style>
    form, label {
        display: grid;
        gap: var(--ui-space-2);
    }
    form {
        gap: var(--ui-space-4);
    }
    .location {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: end;
        gap: var(--ui-space-2);
    }
    .footer {
        display: flex;
        justify-content: flex-end;
        gap: var(--ui-space-2);
    }
    :global(.startup-titlebar) {
        display: flex;
        gap: var(--ui-space-3);
        padding-inline-end: var(--system-controls);
        font-size: var(--ui-font-small);
    }
    img {
        width: var(--ui-icon-normal);
        height: var(--ui-icon-normal);
    }
    .onboarding {
        flex: 1;
        min-height: 0;
        overflow: auto;
        background: var(--ui-surface-window);
        color: var(--ui-text);
        font-size: var(--ui-font-body);
    }
    .content {
        max-width: var(--ui-editor-content-width);
        padding: clamp(var(--ui-space-6), 12vh, calc(4 * var(--ui-space-6))) clamp(var(--ui-space-6), 7vw, calc(4 * var(--ui-space-6)));
    }
    .name {
        margin-bottom: var(--ui-space-6);
        font-size: var(--ui-font-title);
        font-weight: 600;
    }
    h2 {
        margin: 0 0 var(--ui-space-2);
        font-size: var(--ui-font-body);
        font-weight: 600;
    }
    .actions {
        display: grid;
        justify-items: start;
        gap: var(--ui-space-1);
    }
    .actions :global(.workspace-link:enabled) {
        color: var(--ui-text-match);
    }
    .actions :global(.workspace-link) {
        padding-inline: 0 var(--ui-space-3);
    }
    .recents {
        margin-top: var(--ui-space-5);
    }
    .message {
        margin-top: var(--ui-space-5);
    }
    .message > div + div, .message > div + :global(.ui-control) {
        margin-top: var(--ui-space-2);
    }
    .error-heading {
        color: var(--ui-text-danger);
        font-weight: 600;
    }
    .path, .diagnostic {
        user-select: text;
        overflow-wrap: anywhere;
    }
    .path {
        color: var(--ui-text-secondary);
    }
    .path > output {
        display: block;
        min-block-size: 1lh;
    }
    .diagnostic {
        white-space: pre-wrap;
        font-family: var(--ui-font-mono);
    }
</style>


<script lang="ts">
    import { type RecentWorkspaceRef, type StartupState, type WorkspaceAction } from "../../../shared/types/startup";
    import { message, t } from "../../i18n.svelte";
    import { toFailureInfo, type FailureInfo } from "../../../shared/failure";
    import Dialog from "../base/Dialog.svelte";
    import Button from "../base/Button.svelte";
    import TextButton from "../base/TextButton.svelte";
    import TitleBar from "../layout/TitleBar.svelte";
    import icon from "../../assets/icon.png";
    import RecentWorkspaces from "./RecentWorkspaces.svelte";

    type Props = {
        state: StartupState | null;
        pending: boolean;
        onchoose: (action: WorkspaceAction) => void;
        oncreate: (parent: string, name: string) => Promise<void>;
        onbackup: () => void;
        onretry: () => void;
        onselect: (item: RecentWorkspaceRef) => void;
        onremove: (item: RecentWorkspaceRef) => void;
    };

    let { state: startup, pending, onchoose, oncreate, onbackup, onretry, onselect, onremove }: Props = $props();

    const detailsId = $props.id();
    let details = $state(false);

    let createOpen = $state(false);
    let browsing = $state(false);
    let name = $state("");
    let parent = $state("");
    let preview = $state<string | null>(null);
    let createError = $state<FailureInfo>();

    $effect(() => {
        const location = parent, title = name;
        if (!createOpen) return;
        let current = true;
        void window.api.startup.previewCreateWorkspace(location, title).then(path => {
            if (current) preview = path;
        }).catch(error => {
            if (current) {
                preview = null;
                createError = toFailureInfo(error);
            }
        });
        return () => {
            current = false;
        };
    });

    function clearCreateError(): void {
        createError = undefined;
    }

    async function beginCreate(): Promise<void> {
        name = "";
        parent = "";
        preview = null;
        createError = undefined;
        createOpen = true;
        try {
            const location = await window.api.startup.createLocation();
            if (createOpen && !parent) parent = location;
        }
        catch (error) {
            if (createOpen) createError = toFailureInfo(error);
        }
    }

    async function browse(): Promise<void> {
        browsing = true;
        try {
            const location = await window.api.startup.browseCreateLocation(parent);
            if (location) {
                parent = location;
                clearCreateError();
            }
        }
        catch (error) {
            createError = toFailureInfo(error);
        }
        finally {
            browsing = false;
        }
    }

    async function submit(event: SubmitEvent): Promise<void> {
        event.preventDefault();
        if (pending || browsing) return;
        createError = undefined;
        await oncreate(parent, name);
        if (startup?.status === "needs-workspace") {
            if (startup.initializedWorkspace) createOpen = false;
            else createError = startup.error;
        }
    }

    function choose(action: WorkspaceAction): void {
        details = false;
        onchoose(action);
    }
    function retry(): void {
        details = false;
        onretry();
    }
</script>