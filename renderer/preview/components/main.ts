import "../../styles/global.css";
import { mount } from "svelte";
import "./catalog.css";
import Catalog from "./Catalog.svelte";
import EditorExample from "./EditorExample.svelte";
import StateTable from "./StateTable.svelte";
import OverlayExample, { overlayNames } from "./OverlayExample.svelte";
import * as i18n from "../../i18n.svelte";

const target = document.querySelector<HTMLElement>("#catalog")!;
const params = new URLSearchParams(location.search);
if (params.get("lang") === "en") i18n.setLocale("en");
const sample = overlayNames.find(name => name === params.get("sample"));
if (sample || params.get("sample") === "editor" || params.get("sample") === "button-states") {
    document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";
    document.documentElement.dataset.motion = params.get("motion") === "off" ? "off" : "on";
    document.body.classList.add("specimen");
    if (sample) mount(OverlayExample, { target, props: { sample, expanded: true } });
    else if (params.get("sample") === "button-states") mount(StateTable, { target, props: { buttonPairs: true } });
    else mount(EditorExample, { target, props: { focusOnOpen: true } });
}
else {
    mount(Catalog, { target });
}