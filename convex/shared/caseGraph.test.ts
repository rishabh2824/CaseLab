import { describe, expect, it } from "vitest";
import {
	caseStructure,
	personaPayload,
	referralEdge,
} from "../../tests/support/factories";
import { hasCycle, indexPersonas, reachableFrom, rootIds } from "./caseGraph";

const edge = (fromId: string, toId: string) => ({ fromId, toId });

describe("hasCycle", () => {
	// Tests that chains and diamonds, where two parents share a child, are not cycles.
	it("accepts chains and diamonds", () => {
		expect(hasCycle(["A", "B", "C"], [edge("A", "B"), edge("B", "C")])).toBe(
			false,
		);
		expect(
			hasCycle(
				["A", "B", "C", "D"],
				[edge("A", "B"), edge("A", "C"), edge("B", "D"), edge("C", "D")],
			),
		).toBe(false);
	});

	// Tests that a loop is found whether it is a self-referral, a long loop or one hanging off a sound branch.
	it.each([
		["a self-referral", ["A"], [edge("A", "A")]],
		[
			"a three-persona loop",
			["A", "B", "C"],
			[edge("A", "B"), edge("B", "C"), edge("C", "A")],
		],
		[
			"a loop below an acyclic start",
			["A", "B", "C"],
			[edge("A", "B"), edge("B", "C"), edge("C", "B")],
		],
	])("finds %s", (_label, ids, edges) => {
		expect(hasCycle(ids, edges)).toBe(true);
	});
});

describe("reachableFrom", () => {
	const referrals = [edge("p1", "p2"), edge("p2", "p3")];

	// Tests that a linear chain is followed to its end.
	it("follows a linear chain to its end", () => {
		expect(reachableFrom(["p1"], referrals)).toEqual(
			new Set(["p1", "p2", "p3"]),
		);
	});

	// Tests that a diamond node is reachable from either parent alone.
	it.each([["p2"], ["p3"]])(
		"reaches a diamond node when starting from only %s",
		(start) => {
			const diamond = [edge("p2", "p4"), edge("p3", "p4")];
			expect(reachableFrom([start!], diamond)).toEqual(new Set([start, "p4"]));
		},
	);

	// Tests that a cycle does not make the walk loop forever.
	it("terminates on a cycle instead of looping forever", () => {
		const cycle = [edge("p1", "p2"), edge("p2", "p3"), edge("p3", "p1")];
		expect(reachableFrom(["p1"], cycle)).toEqual(new Set(["p1", "p2", "p3"]));
	});

	// Tests that no start ids reach nothing, and an unknown start id reaches only itself.
	it("returns an empty set for no start ids, and just the id for an unknown one", () => {
		expect(reachableFrom([], referrals)).toEqual(new Set());
		expect(reachableFrom(["ghost"], referrals)).toEqual(new Set(["ghost"]));
	});
});

describe("rootIds", () => {
	// Tests that the roots are exactly the personas nobody refers to, in the given order.
	it("returns the ids with no incoming referral", () => {
		expect(
			rootIds(["A", "B", "C", "D"], [edge("A", "C"), edge("B", "C")]),
		).toEqual(["A", "B", "D"]);
	});

	// Tests that a persona referred by a root is not a root, and that no edges means every persona is one.
	it("treats a referred persona as not a root, and every persona as a root without edges", () => {
		expect(rootIds(["A", "B"], [edge("A", "B")])).toEqual(["A"]);
		expect(rootIds(["A", "B"], [])).toEqual(["A", "B"]);
	});

	// Tests that a graph where everyone is referred has no roots.
	it("returns nothing when every persona is referred", () => {
		expect(rootIds(["A", "B"], [edge("A", "B"), edge("B", "A")])).toEqual([]);
	});
});

describe("indexPersonas", () => {
	// Tests that persona secrets are carried through unchanged.
	it("carries persona secrets through unchanged", () => {
		const structure = caseStructure({
			personas: [
				personaPayload("A", {
					name: "Mary",
					role: "CFO",
					knownFacts: "secret facts",
					personalityTraits: "calm",
					availabilityMinutes: 30,
				}),
			],
		});
		const mary = indexPersonas(structure).byId.get("A")!;
		expect(mary.knownFacts).toBe("secret facts");
		expect(mary.personalityTraits).toBe("calm");
		expect(mary.availabilityMinutes).toBe(30);
	});

	// Tests that root rows are sorted by name.
	it("sorts root rows by name", () => {
		const graph = indexPersonas(
			caseStructure({
				personas: [
					personaPayload("A", { name: "Zed" }),
					personaPayload("B", { name: "Alice" }),
				],
			}),
		);
		expect(graph.roots.map((id) => graph.byId.get(id)!.name)).toEqual([
			"Alice",
			"Zed",
		]);
	});

	// Tests that every referral is kept as an edge, with an empty condition left as an empty string.
	it("keeps every referral, including an empty condition", () => {
		const graph = indexPersonas(
			caseStructure({
				personas: [personaPayload("A"), personaPayload("B")],
				referrals: [referralEdge("A", "B", "")],
			}),
		);
		expect(graph.referrals).toEqual([
			{ fromId: "A", toId: "B", conditions: "" },
		]);
	});

	// Tests that roots are the personas nobody refers to, and a persona referred by two parents is indexed once.
	it("computes the roots as the personas nobody refers to", () => {
		const graph = indexPersonas(
			caseStructure({
				personas: [
					personaPayload("A"),
					personaPayload("B"),
					personaPayload("C"),
					personaPayload("D"),
				],
				referrals: [referralEdge("A", "C"), referralEdge("B", "C")],
			}),
		);
		expect([...graph.roots].sort()).toEqual(["A", "B", "D"]);
		expect([...graph.byId.keys()].sort()).toEqual(["A", "B", "C", "D"]);
	});
});
