<script lang="ts">
import { Background, type Edge, MarkerType, SvelteFlow } from "@xyflow/svelte";
import "@xyflow/svelte/dist/style.css";
import {
	layoutPersonas,
	NODE_HEIGHT,
	NODE_WIDTH,
} from "#lib/case/diagramLayout.js";
import { pathKey, personaOf } from "#lib/case/fieldPath.js";
import type { CaseGraph } from "#lib/case/graph.svelte.js";
import { type CaseIssue, referralPath } from "#shared/rules.js";
import DiagramFitter from "./DiagramFitter.svelte";
import PersonaNode, { type PersonaFlowNode } from "./PersonaNode.svelte";

type Props = {
	graph: CaseGraph;
	selectedId: string | undefined;
	issues: CaseIssue[];
	disabled: boolean;
	onSelect: (personaId: string) => void;
	onSelectReferral: (fromId: string, toId: string) => void;
};

let { graph, selectedId, issues, disabled, onSelect, onSelectReferral }: Props =
	$props();

const nodeTypes = { persona: PersonaNode };

let nodes = $state.raw<PersonaFlowNode[]>([]);
let edges = $state.raw<Edge[]>([]);

// Who is in the diagram and who refers to whom. Typing in a persona's fields doesn't touch it, so the layout below only runs when the shape of the graph changes.
const structure = $derived({
	ids: graph.personas.map((persona) => persona.id),
	links: graph.referrals.map((referral): [string, string] => [
		referral.fromId,
		referral.toId,
	]),
});

// Where each persona sits. Recomputed only when the structure changes.
const positions = $derived(layoutPersonas(structure.ids, structure.links));

// Draws the boxes and arrows from the graph, in the positions worked out above. Runs before the DOM updates, so the diagram never shows a stale layout.
$effect.pre(() => {
	nodes = graph.personas.map((persona) => ({
		id: persona.id,
		type: "persona",
		position: positions.get(persona.id)!,
		width: NODE_WIDTH,
		height: NODE_HEIGHT,
		data: {
			name: persona.name,
			role: persona.role,
			isRoot: graph.roots.includes(persona.id),
			isSelected: persona.id === selectedId,
			hasErrors: issues.some((issue) => personaOf(issue.path) === persona.id),
		},
	}));
	edges = graph.referrals.map((referral) => {
		const key = pathKey(referralPath(referral.fromId, referral.toId));
		const hasIssue = issues.some((issue) => pathKey(issue.path) === key);
		return {
			id: `${referral.fromId}->${referral.toId}`,
			source: referral.fromId,
			target: referral.toId,
			markerEnd: {
				type: MarkerType.ArrowClosed,
				color: hasIssue ? "var(--color-brand)" : undefined,
			},
			// A referral with no condition is drawn dashed, as a nudge to fill it in, and red once it is stopping a save.
			style: referral.conditions.trim()
				? undefined
				: `stroke-dasharray: 5 4${hasIssue ? "; stroke: var(--color-brand)" : ""}`,
		};
	});
});
</script>

<div class="h-80 overflow-hidden rounded-xl border border-line-soft bg-cream/40">
	<SvelteFlow
		bind:nodes
		bind:edges
		{nodeTypes}
		fitView
		fitViewOptions={{ maxZoom: 1 }}
		proOptions={{ hideAttribution: true }}
		zoomOnScroll={false}
		preventScrolling={false}
		nodesDraggable={false}
		elementsSelectable={false}
		nodesConnectable={!disabled}
		deleteKey={null}
		isValidConnection={(connection) => graph.canLink(connection.source, connection.target)}
		onconnect={(connection) => graph.link(connection.source, connection.target)}
		onnodeclick={({ node }) => onSelect(node.id)}
		onedgeclick={({ edge }) => onSelectReferral(edge.source, edge.target)}
	>
		<Background />
		<DiagramFitter shape={JSON.stringify(structure)} />
	</SvelteFlow>
</div>
