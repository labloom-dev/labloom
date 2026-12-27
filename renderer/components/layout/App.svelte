{#if startup?.status === "ready"}
    <div class="workspace" inert={holdingSave}>
        <NavBar
            collapsed={shell.collapsed}
            oncommand={nativeMenuCommand}
            disabled={commandDisabled}
            onremember={prepareCommands}
        ><GSLauncher /></NavBar>
        {#if recoveryState.current}
            <Button class="recovery-banner" onclick={() => showRecovery = true}>{t("recovery.title")}</Button>
        {/if}
        <div class="container">
            <Sidebar />
            <Main />
        </div>
    </div>
    <Dialogs />
    {#if showRecents}
        <Dialog bind:open={showRecents} title={t("command.openRecentWorkspace")} wide>
            <RecentWorkspaces
                items={startup.recentWorkspaces}
                currentPath={startup.workspace.path}
                search
                {pending}
                onselect={openRecent}
                onremove={removeRecent}
            />
        </Dialog>
    {/if}
{:else}
    <Onboarding
        state={startup}
        {pending}
        onchoose={chooseWorkspace}
        oncreate={(parent, name) => run(() => window.api.startup.createWorkspace(parent, name))}
        onbackup={openBackup}
        onretry={retryStartup}
        onselect={openRecent}
        onremove={removeRecent}
    />
{/if}
{#if transfer}
    <TransferNotice {transfer} onclose={() => transfer = null} />
{/if}
{#if recoveryState.current && showRecovery}
    <RecoveryDialog recovery={recoveryState.current} onclose={() => showRecovery = false} />
{/if}
{#if unsaved}
    <UnsavedDialog
        action={unsaved.action}
        reason={unsaved.reason}
        pages={unsaved.pages}
        snapshot={unsaved.snapshot}
        onfinish={finishSave}
    />
{/if}


<style>
    .workspace {
        display: contents;
    }
    .workspace :global(.recovery-banner) {
        align-self: stretch;
        border-radius: 0;
        color: var(--ui-text-danger);
    }
    .container {
        display: flex;
        flex-direction: row;
        flex: 1;
        min-height: 0;
    }
</style>


<script lang="ts">
    import { copyData } from "../copyData";
    import { cancelShortcut, captureShortcut, commandDisabled, globalShortcut, nativeMenuCommand, pointerNavigate, prepareCommands, rememberFocus } from "./commands";
    import { refreshKeyboardLayout } from "../../keys";
    import { shell, showNotices, workspaceCommands } from "./shell.svelte";
    import { openPage } from "./navigation";
    import { resetPagePackage } from "../Knowledge/pagePackage.svelte";
    import { listenOperations, readOperations, resetOperations } from "./operations.svelte";
    import GSLauncher from "../globalSearch/GSLauncher.svelte";
    import { onMount, tick, untrack } from "svelte";
    import { type UUIDString } from "../../../shared/types/UUIDString";
    import { type RecentWorkspaceRef, type StartupState, type WorkspaceAction } from "../../../shared/types/startup";
    import { type WorkspaceCommand } from "../../../shared/content/commands";
    import { type SaveAction, type UnsavedContent } from "../../../shared/workspace/unsaved";
    import { type WorkspaceTransfer } from "../../../shared/workspace/backup";
    import { type WorkspaceRecovery } from "../../../shared/workspace/recovery";

    import NavBar from "./NavBar.svelte";
    import Sidebar from "./Sidebar.svelte";
    import Main from "./Main.svelte";
    import Onboarding from "../startup/Onboarding.svelte";
    import RecentWorkspaces from "../startup/RecentWorkspaces.svelte";
    import TransferNotice from "../startup/TransferNotice.svelte";
    import RecoveryDialog from "../startup/RecoveryDialog.svelte";
    import Button from "../base/Button.svelte";
    import Dialog from "../base/Dialog.svelte";
    import { finishPreferences, initializeAppearance } from "./preferences.svelte";
    import Dialogs from "../Knowledge/Dialogs.svelte";
    import UnsavedDialog from "../Knowledge/UnsavedDialog.svelte";
    import { syncInspected, closeSession, reschedulePages, saveAll, unsavedPages, write } from "../Knowledge/pageSessions";
    import { knowledgeState, notify } from "../Knowledge/feedback.svelte";
    import { tabState } from "../Tab/state.svelte";
    import { listenSavedViews, readSavedViews, resetSavedViews } from "../Knowledge/savedViews.svelte";
    import { tabLifecycle } from "../Tab/lifecycle";
    import { pendingLayout, persistTabs, recordOpen, restoreTabs, navigationState } from "../Tab/persistence.svelte";
    import { focusTab, notifyViews } from "../Tab/activity.svelte";
    import { toFailureInfo, type FailureInfo } from "../../../shared/failure";
    import { failure, t } from "../../i18n.svelte";
    import { recoveryState } from "./recoveryState.svelte";

    let startup = $state<StartupState | null>(null);
    let workspaceError: FailureInfo | undefined;
    let transfer = $state.raw<WorkspaceTransfer | null>(null);
    let showRecovery = $state(false);
    let saving = $state.raw<{ id: string; action: SaveAction; focus: HTMLElement | null }>();
    const holdingSave = $derived(!!saving && saving.action !== "backup");
    let unsaved = $state.raw<{
        id: string;
        action: SaveAction | "tab";
        reason: FailureInfo;
        pages: string[];
        snapshot: () => UnsavedContent;
        resolve: (blocked: boolean) => void;
    }>();
    function finishSave(blocked: boolean): void {
        const prompt = unsaved;
        if (!prompt) return;
        unsaved = undefined;
        prompt.resolve(blocked);
    }
    function releaseSave(id: string): void {
        const request = saving;
        if (request?.id !== id) return;
        saving = undefined;
        if (unsaved?.id === id) finishSave(true);
        if (request.action === "backup") return;
        reschedulePages();
        void tick().then(() => {
            if (!saving) request.focus?.focus({ preventScroll: true });
        });
    }
    function receiveRecovery(next: WorkspaceRecovery | null): void {
        const previous = recoveryState.current;
        if (next && !previous && document.activeElement instanceof HTMLElement) document.activeElement.blur();
        recoveryState.current = next;
        if (next?.id === previous?.id) return;
        reschedulePages();
        showRecovery = !!next;
        if (next) setTimeout(() => {
            if (recoveryState.current?.id !== next.id) return;
            void window.api.startup.submitRecovery(next.id, { pages: unsavedPages(), layout: pendingLayout() })
                .catch(error => knowledgeState.error = failure(error));
        }, 32);
        else {
            knowledgeState.error = "";
            processRepeats();
        }
    }
    async function saveBefore(action: SaveAction, id: string): Promise<boolean> {
        const focus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (unsaved?.action === "tab") finishSave(true);
        saving = { id, action, focus };
        focus?.blur();
        let reason: FailureInfo | undefined;
        let layout: UnsavedContent["layout"];
        try {
            await finishPreferences();
            if (saving?.id !== id) return true;
            if (recoveryState.current) {
                layout = pendingLayout();
                if (layout || unsavedPages().length) reason = { kind: "workspace-saving-stopped" };
            }
            else {
                if (!await saveAll()) reason = knowledgeState.error || { kind: "page-unsaved" };
                if (saving?.id !== id) return true;
                await persistTabs();
            }
        }
        catch (error) {
            reason ??= failure(error);
            layout = pendingLayout();
        }
        if (saving?.id !== id) return true;
        if (!reason) return false;
        if (!await window.api.app.savePrompt(id) || saving?.id !== id) return true;
        const cause = reason;
        const snapshot = (): UnsavedContent => ({ pages: unsavedPages(), layout });
        return new Promise(resolve => unsaved = {
            id, action, reason: cause, pages: unsavedPages().map(page => page.title), snapshot, resolve
        });
    }
    let reminderPage = $state<string | null>();
    $effect(() => {
        if (startup?.status !== "ready" || reminderPage === undefined) return;
        const id = reminderPage;
        reminderPage = undefined;
        untrack(() => id === null ? showNotices() : openPage(id));
    });
    let pending = $state(true);
    let showRecents = $state(false);
    $effect(() => {
        const current = startup;
        workspaceCommands.busy = pending || holdingSave;
        workspaceCommands.hasRecent = current?.status === "ready" && current.recentWorkspaces.some(item => item.path !== current.workspace.path);
        workspaceCommands.backingUp = !!recoveryState.current || transfer !== null && "progress" in transfer;
    });
    let windowFocused = $state(document.hasFocus());
    const focusedTab = $derived(tabState.groups.find(group => group.id === tabState.focusedGroupId)?.activeTabId ?? null);
    const activePage = $derived.by(() => {
        const group = tabState.groups.find(item => item.id === tabState.focusedGroupId);
        const view = group?.tabs.find(item => item.id === group.activeTabId)?.view;
        return view?.type === "page" ? view.params.page.id : null;
    });
    $effect(() => {
        const page = activePage;
        void focusedTab;
        if (page && startup?.status === "ready") untrack(() => recordOpen(page));
    });
    let previousTab: string | null = null;
    $effect.pre(() => {
        const id = windowFocused && startup?.status === "ready" ? focusedTab : null;
        untrack(() => {
            if (previousTab && previousTab !== id) {
                const control = document.activeElement;
                if (control instanceof HTMLElement && control.closest<HTMLElement>("[data-tabs-content]")?.dataset.value === previousTab) control.blur();
                window.dispatchEvent(new Event("workspace-flush"));
            }
            previousTab = id;
            focusTab(id);
        });
    });

    let repeatRunning = false;
    function processRepeats(): void {
        if (startup?.status !== "ready" || repeatRunning || recoveryState.current) return;
        const id = startup.workspace.id as UUIDString;
        repeatRunning = true;
        // A failed flush will be retried on the next scheduler signal.
        void write(() => window.api.pages.processRepeats(id)).catch(() => {})
            .finally(() => {
                repeatRunning = false;
            });
    }

    function clearWorkspaceError(): void {
        if (workspaceError && knowledgeState.error === workspaceError) knowledgeState.error = "";
        workspaceError = undefined;
    }
    function showWorkspaceError(error: FailureInfo, attemptedPath?: string): void {
        knowledgeState.error = { ...error, attemptedPath };
        workspaceError = knowledgeState.error;
    }
    async function run(action: () => Promise<StartupState>): Promise<void> {
        if (startup?.status === "ready") clearWorkspaceError();
        pending = true;
        try {
            const next = await action();
            const previous = startup?.status === "ready" ? startup.workspace.id : undefined;
            const current = next.status === "ready" ? next.workspace.id : undefined;
            const opening = !!current && previous !== current;
            if (previous && previous !== current) {
                resetOperations();
                resetPagePackage();
                shell.operationsOpen = false;
            }
            if (opening) {
                void readOperations().catch(error => knowledgeState.error = failure(error));
                await restoreTabs();
                await readSavedViews().catch(error => knowledgeState.error = failure(error));
            }
            if (next.status !== "ready") resetSavedViews();
            startup = next;
            if (next.status === "ready") {
                await tick();
                if (opening) {
                    window.api.app.editorStarted();
                    processRepeats();
                }
                if (next.error) showWorkspaceError(next.error, next.attemptedPath);
            }
        }
        catch (error) {
            if (startup?.status === "ready") showWorkspaceError(failure(error));
            else startup = {
                status: "needs-workspace",
                recentWorkspaces: startup?.recentWorkspaces ?? [],
                canChoose: false,
                error: toFailureInfo(error)
            };
        }
        finally {
            pending = false;
        }
    }

    function chooseWorkspace(action: WorkspaceAction): void {
        if (!pending) void run(() => window.api.startup.chooseWorkspace(action));
    }
    function openBackup(): void {
        if (!pending) void run(() => window.api.startup.openBackup());
    }
    function openRecent(item: RecentWorkspaceRef): void {
        if (pending) return;
        showRecents = false;
        void run(() => window.api.startup.openRecent(item));
    }
    function removeRecent(item: RecentWorkspaceRef): void {
        if (!pending) void run(() => window.api.startup.removeRecent(item));
    }
    function workspaceCommand(id: WorkspaceCommand): void {
        if (pending) return;
        if (id === "openRecentWorkspace") showRecents = true;
        else if (id === "openBackup") openBackup();
        else if (id === "backupWorkspace") {
            clearWorkspaceError();
            void window.api.startup.backup().catch(error => showWorkspaceError(failure(error)));
        }
        else if (id === "closeWorkspace") void run(() => window.api.startup.closeWorkspace());
        else chooseWorkspace("open");
    }

    function retryStartup(): void {
        if (!pending) void run(() => window.api.startup.retry());
    }

    onMount(() => {
        workspaceCommands.run = workspaceCommand;
        const stopAppearance = initializeAppearance();
        const stopOperations = listenOperations();
        const stopSavedViews = listenSavedViews();
        const keyboard = (event: KeyboardEvent): void => {
            if (startup?.status === "ready" && !holdingSave) globalShortcut(event);
        };
        const capture = (event: KeyboardEvent): void => {
            if (startup?.status === "ready" && !holdingSave) captureShortcut(event);
        };
        const mouse = (event: MouseEvent): void => {
            if (startup?.status === "ready" && !holdingSave) pointerNavigate(event);
        };
        const focusIn = (event: FocusEvent): void => {
            if (event.target instanceof Element) rememberFocus(event.target);
        };
        window.addEventListener("keydown", capture, true);
        window.addEventListener("keydown", keyboard);
        window.addEventListener("auxclick", mouse);
        window.addEventListener("focusin", focusIn);
        void refreshKeyboardLayout();
        const stopCommands = window.api.app.onCommand(id => {
            if (startup?.status === "ready" && !holdingSave) nativeMenuCommand(id);
        });
        tabLifecycle.close = async id => {
            try {
                if (saving || unsaved) return false;
                return await closeSession(id, reason => {
                    if (saving || unsaved) return Promise.resolve(true);
                    const snapshot = (): UnsavedContent => ({ pages: unsavedPages(id) });
                    return new Promise(resolve => unsaved = {
                        id, action: "tab", reason, pages: snapshot().pages.map(page => page.title), snapshot, resolve
                    });
                });
            }
            catch (error) {
                knowledgeState.error = failure(error);
                return false;
            }
        };
        const stopChanges = window.api.pages.onChanged(change => {
            notifyViews(change);
            if (change.expiredReminders?.length) notify(t("notice.expired"));
            syncInspected(change.pages);
            knowledgeState.change = { ...change, seq: knowledgeState.change.seq + 1 };
        });
        const stopRepeats = window.api.pages.onRepeatsDue(processRepeats);
        const stopReminders = window.api.timers.onOpenNotice(id => reminderPage = id);
        function blur(): void {
            cancelShortcut();
            if (document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur();
            window.dispatchEvent(new Event("workspace-flush"));
            windowFocused = false;
            focusTab(null);
        }
        function focus(): void {
            void refreshKeyboardLayout();
            windowFocused = true;
            focusTab(focusedTab);
        }
        window.addEventListener("blur", blur);
        window.addEventListener("focus", focus);
        const stopClose = window.api.app.beforeQuit(saveBefore, releaseSave);
        const stopTransfer = window.api.startup.onTransfer(result => transfer = result);
        let recoveryEvent = false;
        const stopRecovery = window.api.startup.onRecovery(result => {
            recoveryEvent = true;
            receiveRecovery(result);
        });
        void window.api.startup.getRecovery().then(result => {
            if (!recoveryEvent) receiveRecovery(result);
        }).catch(error => knowledgeState.error = failure(error));
        void run(() => window.api.startup.getState());
        return () => {
            workspaceCommands.run = undefined;
            window.removeEventListener("keydown", capture, true);
            window.removeEventListener("keydown", keyboard);
            window.removeEventListener("auxclick", mouse);
            window.removeEventListener("focusin", focusIn);
            stopCommands();
            stopAppearance();
            stopOperations();
            resetOperations();
            stopSavedViews();
            stopChanges();
            stopReminders();
            stopRepeats();
            stopClose();
            stopTransfer();
            stopRecovery();
            finishSave(true);
            tabLifecycle.close = undefined;
            window.removeEventListener("blur", blur);
            window.removeEventListener("focus", focus);
        };
    });
    $effect(() => {
        if (startup?.status !== "ready" || recoveryState.current || holdingSave) return;
        const tabs = copyData(tabState), navigation = copyData(navigationState);
        const timer = setTimeout(() => {
            void persistTabs({ tabs, navigation }).catch(error => knowledgeState.error = failure(error));
        }, 300);
        return () => clearTimeout(timer);
    });
</script>