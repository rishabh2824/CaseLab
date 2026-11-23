import { describe, expect, it, vi } from "vitest";
import {
	deleteCase,
	insertPendingReply,
	newTestConvex,
	sendTurn,
	updateCase,
} from "../../tests/support/convexHelpers";
import { caseStructure, personaPayload } from "../../tests/support/factories";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { RETENTION_DAYS } from "../runs";
import type { CaseStructure } from "../shared/validators";

type T = ReturnType<typeof newTestConvex>;

// Inserts an admin and a case they own, returning both.
async function seedCase(
	t: T,
	overrides: Partial<{
		accessCode: string;
		duration: number;
		structure: CaseStructure;
	}> = {},
): Promise<{ caseId: Id<"cases">; admin: Doc<"admins"> }> {
	const adminId = await t.run((ctx) =>
		ctx.db.insert("admins", {
			name: "Test Admin",
			email: `owner-${Math.random().toString(36).slice(2)}@test.caselab.invalid`,
			role: "admin",
		}),
	);
	const caseId = await t.run((ctx) =>
		ctx.db.insert("cases", {
			commonInformation: "",
			isTemplate: false,
			name: "Sterling Industries",
			brief: "Reduce office supply costs.",
			duration: overrides.duration,
			accessCode: overrides.accessCode ?? "sterling",
			ownerAdminId: adminId,
			structure: overrides.structure ?? caseStructure(),
		}),
	);
	const admin = (await t.run((ctx) => ctx.db.get("admins", adminId)))!;
	return { caseId, admin };
}

// Builds a valid case payload with optional overrides.
function payload(overrides: Record<string, unknown> = {}) {
	return {
		name: "Sterling Industries",
		brief: "Reduce office supply costs.",
		commonInformation: "",
		accessCode: "sterling",
		structure: {
			personas: [personaPayload("A")],
			referrals: [],
		},
		collaborators: [],
		...overrides,
	};
}

describe("editing or deleting a case does not wait for its live runs", () => {
	// Tests that a case can be updated and deleted while a run is in progress.
	it("allows update and delete while a run is in progress", async () => {
		const t = newTestConvex();
		const { caseId, admin } = await seedCase(t);
		await t.mutation(api.runs.start, { accessCode: "sterling" });

		await expect(
			updateCase(t, caseId, payload({ name: "Renamed" }), admin),
		).resolves.toBeUndefined();
		await expect(deleteCase(t, caseId, admin)).resolves.toBeUndefined();
	});
});

// Returns every run and turn left in the database.
const leftovers = (t: T) =>
	t.run(async (ctx) => ({
		runs: await ctx.db.query("runs").collect(),
		turns: await ctx.db.query("turns").collect(),
	}));

// Inserts a finished turn for persona A in a run.
const insertDoneTurn = (t: T, runId: Id<"runs">) =>
	t.run((ctx) =>
		ctx.db.insert("turns", {
			runId,
			personaId: "A",
			studentMessage: "hello",
			reply: "hi there",
			status: "done",
		}),
	);

describe("runs are kept for the retention period, then deleted with their turns", () => {
	// Tests that starting a run snapshots its personas and schedules nothing: runs outlive their expiry.
	it("start snapshots persona names and roles and schedules no deletion", async () => {
		const t = newTestConvex();
		await seedCase(t, { duration: 5 });
		const { runId } = await t.mutation(api.runs.start, {
			accessCode: "sterling",
		});

		const run = await t.run((ctx) => ctx.db.get("runs", runId));
		expect(run?.personas).toEqual({
			A: { name: personaPayload("A").name, role: personaPayload("A").role },
		});
		expect(
			await t.run((ctx) =>
				ctx.db.system.query("_scheduled_functions").collect(),
			),
		).toEqual([]);
	});

	// Tests that the cleanup deletes runs older than the retention period with all their turns, including pending ones, and keeps newer runs.
	it("deletes only runs older than the retention period, with their turns", async () => {
		vi.useFakeTimers();
		try {
			const t = newTestConvex();
			await seedCase(t);
			const old = await t.mutation(api.runs.start, { accessCode: "sterling" });
			await insertDoneTurn(t, old.runId);
			await insertPendingReply(t, old.runId, "A", "hi");
			vi.advanceTimersByTime((RETENTION_DAYS - 10) * 86_400_000);
			const recent = await t.mutation(api.runs.start, {
				accessCode: "sterling",
			});
			await insertDoneTurn(t, recent.runId);
			vi.advanceTimersByTime(11 * 86_400_000);

			await t.mutation(internal.runs.deleteRuns, {});

			const { runs, turns } = await leftovers(t);
			expect(runs.map((run) => run._id)).toEqual([recent.runId]);
			expect(turns.map((turn) => turn.runId)).toEqual([recent.runId]);
		} finally {
			vi.useRealTimers();
		}
	});

	// Tests that a run with more turns than one batch deletes is finished by a scheduled continuation.
	it("continues in a scheduled batch when a run has more turns than one batch", async () => {
		vi.useFakeTimers();
		try {
			const t = newTestConvex();
			const { caseId } = await seedCase(t);
			const { runId } = await t.mutation(api.runs.start, {
				accessCode: "sterling",
			});
			for (let i = 0; i < 501; i++) await insertDoneTurn(t, runId);

			await t.mutation(internal.runs.deleteRuns, { caseId });
			expect((await leftovers(t)).runs).toHaveLength(1);

			await t.finishAllScheduledFunctions(vi.runAllTimers);
			expect(await leftovers(t)).toEqual({ runs: [], turns: [] });
		} finally {
			vi.useRealTimers();
		}
	});

	// Tests that a batch running out exactly as it deletes a run still schedules the next batch, which then finds nothing left.
	it("schedules another batch when the budget runs out on a run's deletion", async () => {
		vi.useFakeTimers();
		try {
			const t = newTestConvex();
			const { caseId } = await seedCase(t);
			const { runId } = await t.mutation(api.runs.start, {
				accessCode: "sterling",
			});
			for (let i = 0; i < 499; i++) await insertDoneTurn(t, runId);

			await t.mutation(internal.runs.deleteRuns, { caseId });
			expect(await leftovers(t)).toEqual({ runs: [], turns: [] });
			const scheduled = await t.run((ctx) =>
				ctx.db.system.query("_scheduled_functions").collect(),
			);
			expect(scheduled.map((job) => job.name)).toEqual(["runs:deleteRuns"]);

			await t.finishAllScheduledFunctions(vi.runAllTimers);
			expect(await leftovers(t)).toEqual({ runs: [], turns: [] });
		} finally {
			vi.useRealTimers();
		}
	});

	// Tests that deleting a case deletes its runs and their turns, however recent.
	it("deleting a case deletes its runs and their turns", async () => {
		vi.useFakeTimers();
		try {
			const t = newTestConvex();
			const { caseId, admin } = await seedCase(t);
			const { runId } = await t.mutation(api.runs.start, {
				accessCode: "sterling",
			});
			await insertDoneTurn(t, runId);

			await deleteCase(t, caseId, admin);
			await t.finishAllScheduledFunctions(vi.runAllTimers);

			expect(await leftovers(t)).toEqual({ runs: [], turns: [] });
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("reads against a run that has gone away", () => {
	// Tests that the student-scoped queries return gracefully instead of throwing on a deleted run.
	it("the scoped student queries degrade gracefully rather than throwing on a deleted run", async () => {
		const t = newTestConvex();
		await seedCase(t);
		const state = await t.mutation(api.runs.start, {
			accessCode: "sterling",
		});
		await t.run((ctx) => ctx.db.delete("runs", state.runId));

		await expect(
			t.query(api.runs.getPersonaHistory, {
				runId: state.runId,
				personaId: "A",
			}),
		).resolves.toEqual({ messages: [], reply: null, failedMessage: null });
		await expect(
			t.mutation(api.turns.sendMessage, {
				runId: state.runId,
				personaId: "A",
				message: "hi",
			}),
		).rejects.toThrow(/Run not found/);
	});

	// Tests that reads do not look at the clock, while sending a message still refuses an expired run.
	it("reads an expired run, while sending to it is refused", async () => {
		const t = newTestConvex();
		await seedCase(t);
		const state = await t.mutation(api.runs.start, {
			accessCode: "sterling",
		});
		await t.run((ctx) =>
			ctx.db.patch("runs", state.runId, { expiresAt: Date.now() - 1 }),
		);

		await expect(
			t.query(api.runs.get, { runId: state.runId }),
		).resolves.toMatchObject({ runId: state.runId });
		await expect(
			t.query(api.runs.exportRun, { runId: state.runId }),
		).resolves.toMatchObject({ personas: expect.any(Array) });
		await expect(sendTurn(t, state.runId, "A", "hi")).rejects.toThrow(
			"Run expired.",
		);
		expect(
			await t.run((ctx) => ctx.db.get("runs", state.runId)),
		).not.toBeNull();
	});
});
