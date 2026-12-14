{#if startup?.status === "ready"}
    <NavBar
        collapsed={shell.collapsed}
        oncommand={nativeMenuCommand}
        disabled={commandDisabled}
        onremember={prepareCommands}
    ><GSLauncher /></NavBar>
    <div class="container">
        <Sidebar />
        <Main />
    </div>
    <Dialogs />
{:else}
    <Onboarding state={startup} {pending} onchoose={chooseWorkspace} onretry={retryStartup} />
{/if}


<style>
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
    import { shell } from "./shell.svelte";
    import { openPage } from "./navigation";
    import GSLauncher from "../globalSearch/GSLauncher.svelte";
    import { onMount, tick, untrack } from "svelte";
    import { type UUIDString } from "../../../shared/types/UUIDString";
    import { type StartupState, type WorkspaceAction } from "../../../shared/types/startup";

    import NavBar from "./NavBar.svelte";
    import Sidebar from "./Sidebar.svelte";
    import Main from "./Main.svelte";
    import Onboarding from "../startup/Onboarding.svelte";
    import { finishPreferences, initializeAppearance } from "./preferences.svelte";
    import Dialogs from "../Knowledge/Dialogs.svelte";
    import { syncInspected, closeSession, saveAll, write } from "../Knowledge/pageSessions";
    import { knowledgeState } from "../Knowledge/feedback.svelte";
    import { tabState } from "../Tab/state.svelte";
    import { tabLifecycle } from "../Tab/lifecycle";
    import { persistTabs, recordOpen, restoreTabs, navigationState } from "../Tab/persistence.svelte";
    import { focusTab, notifyViews } from "../Tab/activity.svelte";
    import { toFailureInfo } from "../../../shared/failure";
    import { failure } from "../../i18n.svelte";

    let startup = $state<StartupState | null>(null);
    let reminderPage = $state<string>();
    $effect(() => {
        if (startup?.status !== "ready" || !reminderPage) return;
        const id = reminderPage;
        reminderPage = undefined;
        untrack(() => openPage(id));
    });
    let pending = $state(true);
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
        if (startup?.status !== "ready" || repeatRunning) return;
        const id = startup.workspace.id as UUIDString;
        repeatRunning = true;
        // A failed flush will be retried on the next scheduler signal.
        void write(() => window.api.pages.processRepeats(id)).catch(() => {})
            .finally(() => {
                repeatRunning = false;
            });
    }

    async function run(action: () => Promise<StartupState>): Promise<void> {
        pending = true;
        try {
            const next = await action();
            if (next.status === "ready" && startup?.status !== "ready") await restoreTabs();
            startup = next;
            if (next.status === "ready") {
                await tick();
                processRepeats();
            }
        }
        catch (error) {
            startup = {
                status: "needs-workspace",
                lastWorkspace: startup?.status === "needs-workspace" ? startup.lastWorkspace : null,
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

    function retryStartup(): void {
        if (!pending) void run(() => window.api.startup.retry());
    }

    onMount(() => {
        const stopAppearance = initializeAppearance();
        const keyboard = (event: KeyboardEvent): void => {
            if (startup?.status === "ready") globalShortcut(event);
        };
        const capture = (event: KeyboardEvent): void => {
            if (startup?.status === "ready") captureShortcut(event);
        };
        const mouse = (event: MouseEvent): void => {
            if (startup?.status === "ready") pointerNavigate(event);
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
            if (startup?.status === "ready") nativeMenuCommand(id);
        });
        tabLifecycle.close = async id => {
            try {
                return await closeSession(id);
            }
            catch (error) {
                knowledgeState.error = failure(error);
                return false;
            }
        };
        const stopChanges = window.api.pages.onChanged(change => {
            notifyViews(change);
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
        const stopClose = window.api.app.beforeQuit(async () => {
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            await finishPreferences();
            if (!await saveAll()) {
                knowledgeState.error = { kind: "workspace-close-unsaved" };
                return true;
            }
            try {
                await persistTabs();
                return false;
            }
            catch (error) {
                knowledgeState.error = failure(error);
                return true;
            }
        });
        void run(() => window.api.startup.getState());
        return () => {
            window.removeEventListener("keydown", capture, true);
            window.removeEventListener("keydown", keyboard);
            window.removeEventListener("auxclick", mouse);
            window.removeEventListener("focusin", focusIn);
            stopCommands();
            stopAppearance();
            stopChanges();
            stopReminders();
            stopRepeats();
            stopClose();
            tabLifecycle.close = undefined;
            window.removeEventListener("blur", blur);
            window.removeEventListener("focus", focus);
        };
    });
    $effect(() => {
        if (startup?.status !== "ready") return;
        const tabs = copyData(tabState), navigation = copyData(navigationState);
        const timer = setTimeout(() => {
            void window.api.workspace.saveTabs(tabs, navigation).catch(error => knowledgeState.error = failure(error));
        }, 300);
        return () => clearTimeout(timer);
    });
</script>