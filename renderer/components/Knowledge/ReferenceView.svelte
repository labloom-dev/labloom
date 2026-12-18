<ReferenceCard
    kind={target.kind}
    value={targetValue?.status === "deleted" && fallbackLabel ? { ...targetValue, title: fallbackLabel } : targetValue}
    {pending}
    {hover}
    {display}
    stopped={limit}
    properties={fields}
    nested={mountNested}
    onopen={open}
/>


<script lang="ts">
    import ReferenceCard from "../Editor/ReferenceCard.svelte";
    import { t, currentLanguage } from "../../i18n.svelte";
    import { mount, unmount, untrack } from "svelte";
    import { referenceDependencies } from "../../../shared/content/referenceDependencies";
    import { attributeTargetKind, isEmpty } from "../../../shared/attrs/values";
    import { libraryText } from "../../../shared/attrs/format";
    import { type ReferenceDisplay, type Target, type ResolvedTarget } from "../../../shared/types/content";
    import { openTarget } from "../layout/navigation";
    import { currentTimeZone } from "../layout/preferences.svelte";
    import { type MountCard } from "../Editor/documentView.svelte";
    import ReferenceView from "./ReferenceView.svelte";
    import { propertyName, propertyText } from "./attributeLabels";
    import { type PageSession } from "./pageSession.svelte";
    import { perform } from "./feedback.svelte";

    type Props = {
        target: Target;
        session: PageSession;
        display?: ReferenceDisplay;
        fallbackLabel?: string;
        hover?: boolean;
        // The page being edited, followed by every expanded target around this card.
        path?: string[];
    };
    const maxDepth = 3, systemFields = new Set(["deleted", "independent", "pinned"]);
    let { target, session, display = {}, fallbackLabel, hover = false, path = [] }: Props = $props();
    let targetValue = $state.raw<ResolvedTarget | null>(null);
    let pending = $state(true);
    const limit = $derived(!display.expanded ? undefined : path.includes(target.id) ? "cycle" : path.length > maxDepth ? "depth" : undefined);
    const fields = $derived.by(() => {
        const properties = targetValue?.properties;
        if (!properties) return [];
        return session.state.definitions.flatMap(definition => {
            const value = properties.values[definition.id];
            if (value == null || definition.hidden || systemFields.has(definition.id) || isEmpty(definition.type, value)) return [];
            const text = attributeTargetKind(definition.type) ? libraryText(definition, value, currentLanguage(), currentTimeZone(), t, properties.names)
                : propertyText(definition, value, currentTimeZone());
            return text ? [{ id: definition.id, name: propertyName(definition), text }] : [];
        });
    });
    function open(): void {
        void perform(() => openTarget(target));
    }
    const mountNested: MountCard = (element, inner, innerDisplay, label) => {
        const component = mount(ReferenceView, { target: element, props: { target: inner, session, display: innerDisplay, fallbackLabel: label, path: [...path, target.id] } });
        return () => {
            void unmount(component);
        };
    };
    $effect(() => {
        const current: Target = { kind: target.kind, id: target.id }, { expanded, properties } = display;
        const shown: ReferenceDisplay = { ...(expanded && !limit ? { expanded } : {}), ...(properties ? { properties } : {}) };
        const owner = session;
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- Subscription bookkeeping.
        const subscriptions = new Map<string, () => void>();
        let active = true, request = 0;
        async function load(): Promise<void> {
            if (!active) return;
            const revision = ++request;
            try {
                // Read again after adding subscriptions so a change during the first read cannot be missed.
                while (active && revision === request) {
                    const value = await window.api.pages.resolve(current, shown);
                    if (!active || revision !== request) return;
                    const dependencies = referenceDependencies(current, value);
                    let added = false;
                    for (const id of dependencies) {
                        if (subscriptions.has(id)) continue;
                        subscriptions.set(id, owner.watchObject(id, load, true, false));
                        added = true;
                    }
                    if (added) continue;
                    for (const [id, off] of subscriptions) {
                        if (dependencies.has(id)) continue;
                        off();
                        subscriptions.delete(id);
                    }
                    targetValue = value ?? { title: "", text: "", status: "deleted" };
                    break;
                }
            }
            finally {
                if (active && revision === request) pending = false;
            }
        }
        pending = true;
        subscriptions.set(current.id, untrack(() => owner.watchObject(current.id, load, true)));
        return () => {
            active = false;
            for (const off of subscriptions.values()) off();
        };
    });
</script>