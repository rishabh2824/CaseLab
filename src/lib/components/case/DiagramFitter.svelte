<script lang="ts">
import { useSvelteFlow } from "@xyflow/svelte";
import { tick } from "svelte";

// Refits the diagram to its boxes whenever the shape changes. Lives inside the diagram because only its children can reach the flow.
let { shape }: { shape: string } = $props();

const { fitView } = useSvelteFlow();

$effect(() => {
	void shape;
	// Waits for the flow to take in the new boxes before fitting to them.
	void tick().then(() => fitView({ maxZoom: 1 }));
});
</script>
