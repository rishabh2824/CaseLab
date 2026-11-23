import { Graph, layout } from "@dagrejs/dagre";

// The size of a persona's box in the diagram. Matches the card in PersonaNode, so dagre lays out what is drawn.
export const NODE_WIDTH = 200;
export const NODE_HEIGHT = 56;

// Works out where each persona's box goes, left to right in referral order, as the position of its top-left corner. Only the ids and who refers to whom matter, so it needs rerunning only when those change.
export function layoutPersonas(
	ids: string[],
	links: [string, string][],
): Map<string, { x: number; y: number }> {
	const dagreGraph = new Graph()
		.setGraph({ rankdir: "LR", nodesep: 24, ranksep: 72 })
		.setDefaultEdgeLabel(() => ({}));
	for (const id of ids) {
		dagreGraph.setNode(id, { width: NODE_WIDTH, height: NODE_HEIGHT });
	}
	for (const [fromId, toId] of links) {
		dagreGraph.setEdge(fromId, toId);
	}
	layout(dagreGraph);
	return new Map(
		ids.map((id) => {
			const { x, y } = dagreGraph.node(id);
			return [id, { x: x - NODE_WIDTH / 2, y: y - NODE_HEIGHT / 2 }];
		}),
	);
}
