<ReferenceCard
    kind={target.kind}
    value={targetValue}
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
        hover?: boolean;
        // The page being edited, followed by every expanded target around this card.
        path?: string[];
    };
    const maxDepth = 3, systemFields = new Set(["deleted", "independent", "pinned"]);
    let { target, session, display = {}, hover = false, path = [] }: Props = $props();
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
    const mountNested: MountCard = (element, inner, innerDisplay) => {
        const component = mount(ReferenceView, { target: element, props: { target: inner, session, display: innerDisplay, path: [...path, target.id] } });
        return () => {
            void unmount(component);
        };
    };
    $effect(() => {
        const current: Target = { kind: target.kind, id: target.id }, { expanded, properties } = display;
        const shown: ReferenceDisplay = { ...(expanded && !limit ? { expanded } : {}), ...(properties ? { properties } : {}) };
        let active = true;
        async function load(): Promise<void> {
            try {
                const value = await window.api.pages.resolve(current, shown);
                if (active) targetValue = value ?? { title: "", text: "", status: "deleted" };
            }
            finally {
                if (active) pending = false;
            }
        }
        pending = true;
        const owner = session;
        const off = untrack(() => owner.watchObject(current.id, load, true));
        return () => {
            active = false;
            off();
        };
    });
</script>