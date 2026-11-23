// Pure persona-graph helpers shared by the Convex backend and the browser. The only import is a type, so the client bundle stays small.
import type { CaseStructure, PersonaPayload } from "./validators";

export type GraphEdge = { fromId: string; toId: string };

// Returns every persona id reachable from the start ids by following referrals, safely handling cycles. Self-contained, because the exported case form embeds its source.
export const reachableFrom = (
	startIds: string[],
	referrals: { fromId: string; toId: string }[],
): Set<string> => {
	const reachable = new Set(startIds);
	const queue = [...startIds];
	while (queue.length > 0) {
		const currentId = queue.shift() as string;
		for (const referral of referrals) {
			if (referral.fromId === currentId && !reachable.has(referral.toId)) {
				reachable.add(referral.toId);
				queue.push(referral.toId);
			}
		}
	}
	return reachable;
};

// Returns the ids nobody refers to: the root personas, available from the start. In a graph without cycles every other persona is reachable from one of them.
export function rootIds(ids: string[], edges: GraphEdge[]): string[] {
	const referred = new Set(edges.map((edge) => edge.toId));
	return ids.filter((id) => !referred.has(id));
}

// Whether the referrals contain a cycle, by repeatedly peeling off personas nobody refers to: anything left over sits on or behind a loop. Every edge must join two of the given ids.
export function hasCycle(ids: string[], edges: GraphEdge[]): boolean {
	const incoming = new Map(ids.map((id) => [id, 0]));
	for (const edge of edges)
		incoming.set(edge.toId, (incoming.get(edge.toId) ?? 0) + 1);
	const ready = rootIds(ids, edges);
	let peeled = 0;
	while (ready.length > 0) {
		const currentId = ready.pop() as string;
		peeled += 1;
		for (const edge of edges) {
			if (edge.fromId !== currentId) continue;
			const remaining = (incoming.get(edge.toId) as number) - 1;
			incoming.set(edge.toId, remaining);
			if (remaining === 0) ready.push(edge.toId);
		}
	}
	return peeled < ids.length;
}

export type PersonaIndex = {
	byId: Map<string, PersonaPayload>;
	referrals: CaseStructure["referrals"];
	roots: string[];
};

// Indexes a case structure for lookups: personas by id, the referral edges, and the name-sorted roots (the personas nobody refers to). The structure is already validated on write.
export function indexPersonas(structure: CaseStructure): PersonaIndex {
	const byId = new Map(structure.personas.map((p) => [p.id, p]));
	const roots = rootIds(
		structure.personas.map((p) => p.id),
		structure.referrals,
	).sort((a, b) => byId.get(a)!.name.localeCompare(byId.get(b)!.name));
	return { byId, referrals: structure.referrals, roots };
}
