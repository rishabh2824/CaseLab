import { describe, expect, it } from "vitest";
import { newTestConvex, startRun } from "../tests/support/convexHelpers";
import { caseStructure } from "../tests/support/factories";

// Inserts a turn row as the given fields, bypassing the app's functions, so only the schema decides whether it is valid.
async function insertTurn(
	t: ReturnType<typeof newTestConvex>,
	fields: Record<string, unknown>,
) {
	const state = await startRun(t, caseStructure());
	return t.run((ctx) =>
		ctx.db.insert("turns", {
			runId: state.runId,
			personaId: "A",
			studentMessage: "hello",
			...fields,
		} as never),
	);
}

describe("the turns table", () => {
	// Tests that each state accepts exactly the fields that belong to it.
	it.each([
		["pending", { status: "pending" }],
		["pending with a delivery time", { status: "pending", deliverAt: 5 }],
		["done", { status: "done", reply: "hi" }],
		[
			"flagged",
			{
				status: "flagged",
				reply: "Please be respectful.",
				flagReason: "abuse",
			},
		],
		["failed", { status: "failed" }],
	])("accepts a %s turn", async (_label, fields) => {
		await expect(insertTurn(newTestConvex(), fields)).resolves.toBeDefined();
	});

	// Tests that a state cannot hold fields from another state, or lack the ones it needs.
	it.each([
		["a pending turn with a reply", { status: "pending", reply: "" }],
		["a done turn without a reply", { status: "done" }],
		[
			"a done turn with a delivery time",
			{ status: "done", reply: "hi", deliverAt: 5 },
		],
		["a flagged turn without a reason", { status: "flagged", reply: "No." }],
		[
			"a flagged turn without a reply",
			{ status: "flagged", flagReason: "abuse" },
		],
		["a failed turn with a reply", { status: "failed", reply: "" }],
	])("refuses %s", async (_label, fields) => {
		await expect(insertTurn(newTestConvex(), fields)).rejects.toThrow();
	});
});
