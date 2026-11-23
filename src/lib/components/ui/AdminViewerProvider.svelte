<script lang="ts">
import type { Snippet } from "svelte";
import { type AdminViewer, setViewerContext } from "#lib/adminViewer.js";

type Props = { admin: AdminViewer["admin"]; children: Snippet };

let { admin, children }: Props = $props();

setViewerContext({
	get admin() {
		return admin;
	},
	get isSuper() {
		return admin.role === "super";
	},
});
</script>

{@render children()}
