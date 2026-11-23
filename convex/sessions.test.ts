import { describe, expect, it } from "vitest";
import {
	newTestConvex,
	withAdmin,
	withStranger,
} from "../tests/support/convexHelpers";
import {
	caseStructure,
	personaPayload,
	uniqueAccessCode,
} from "../tests/support/factories";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { CollaboratorAccess } from "./shared/validators";

type T = ReturnType<typeof newTestConvex>;

const FIRST_PAGE = { numItems: 10, cursor: null };

// Inserts a case owned by the admin, returning its id and access code.
async function seedCase(t: T, ownerAdminId: Id<"admins">, name = "Sterling") {
	const accessCode = uniqueAccessCode();
	const caseId = await t.run((ctx) =>
		ctx.db.insert("cases", {
			name,
			brief: "Brief",
			commonInformation: "",
			accessCode,
			ownerAdminId,
			isTemplate: false,
			structure: caseStructure(),
		}),
	);
	return { caseId, accessCode };
}

// Starts a run on the case as a student and returns its id.
async function startRun(t: T, accessCode: string): Promise<Id<"runs">> {
	return (await t.mutation(api.runs.start, { accessCode })).runId;
}

// Adds an admin as a collaborator on a case.
async function addCollaborator(
	t: T,
	caseId: Id<"cases">,
	adminId: Id<"admins">,
	access: CollaboratorAccess,
) {
	await t.run((ctx) =>
		ctx.db.insert("collaborators", { caseId, adminId, access }),
	);
}

// Seeds an owner, a case with one run whose persona A answered one message, and returns them.
async function seedSession(t: T) {
	const owner = await withAdmin(t);
	const { caseId, accessCode } = await seedCase(t, owner.adminId);
	const runId = await startRun(t, accessCode);
	await t.run((ctx) =>
		ctx.db.insert("turns", {
			runId,
			personaId: "A",
			studentMessage: "hello",
			reply: "hi there",
			status: "done",
		}),
	);
	return { owner, caseId, runId };
}

describe("who can see a case's sessions", () => {
	// Tests that the owner, an edit collaborator and a super admin can list and read a session.
	it("lists and returns sessions to the owner, edit collaborators and super admins", async () => {
		const t = newTestConvex();
		const { owner, caseId, runId } = await seedSession(t);
		const editor = await withAdmin(t);
		await addCollaborator(t, caseId, editor.adminId, "edit");
		const superAdmin = await withAdmin(t, { role: "super" });

		for (const { asUser } of [owner, editor, superAdmin]) {
			const list = await asUser.query(api.sessions.list, {
				paginationOpts: FIRST_PAGE,
			});
			expect(list.page).toEqual([
				{ runId, caseName: "Sterling", startedAt: expect.any(Number) },
			]);
			const log = await asUser.query(api.sessions.get, { runId });
			expect(log.personas.map((p) => p.messages.map((m) => m.content))).toEqual(
				[["hello", "hi there"]],
			);
		}
	});

	// Tests that a view-only collaborator, an admin with no access and a stranger see nothing.
	it("hides sessions from view-only collaborators, other admins and strangers", async () => {
		const t = newTestConvex();
		const { caseId, runId } = await seedSession(t);
		const viewer = await withAdmin(t);
		await addCollaborator(t, caseId, viewer.adminId, "view");
		const outsider = await withAdmin(t);

		for (const { asUser } of [viewer, outsider]) {
			const list = await asUser.query(api.sessions.list, {
				paginationOpts: FIRST_PAGE,
			});
			expect(list.page).toEqual([]);
			await expect(asUser.query(api.sessions.get, { runId })).rejects.toThrow();
			await expect(
				asUser.query(api.sessions.exportPage, { paginationOpts: FIRST_PAGE }),
			).resolves.toMatchObject({ page: [], isDone: true });
		}
		const stranger = await withStranger(t);
		await expect(stranger.query(api.sessions.get, { runId })).rejects.toThrow(
			"Your account is not authorized.",
		);
	});
});

describe("listing sessions", () => {
	// Tests that sessions from every editable case come back newest first, ten at a time.
	it("merges the admin's cases newest first and pages through them", async () => {
		const t = newTestConvex();
		const owner = await withAdmin(t);
		const a = await seedCase(t, owner.adminId, "Case A");
		const b = await seedCase(t, owner.adminId, "Case B");
		const started: Id<"runs">[] = [];
		for (let i = 0; i < 12; i++)
			started.push(await startRun(t, i % 2 ? a.accessCode : b.accessCode));
		const newestFirst = [...started].reverse();

		const first = await owner.asUser.query(api.sessions.list, {
			paginationOpts: FIRST_PAGE,
		});
		const second = await owner.asUser.query(api.sessions.list, {
			paginationOpts: { numItems: 10, cursor: first.continueCursor },
		});

		expect(first.page.map((row) => row.runId)).toEqual(
			newestFirst.slice(0, 10),
		);
		expect(second.page.map((row) => row.runId)).toEqual(newestFirst.slice(10));
		expect(second.isDone).toBe(true);
		expect(first.page[0]?.caseName).toBe("Case A");
	});

	// Tests that the list returns only row details, never messages.
	it("returns no messages in the list", async () => {
		const t = newTestConvex();
		const { owner } = await seedSession(t);

		const list = await owner.asUser.query(api.sessions.list, {
			paginationOpts: FIRST_PAGE,
		});

		expect(Object.keys(list.page[0]!).sort()).toEqual([
			"caseName",
			"runId",
			"startedAt",
		]);
	});
});

describe("a session's log", () => {
	// Tests that persona names come from the run's snapshot after the case's persona is renamed or removed.
	it("keeps the persona names and roles the session started with", async () => {
		const t = newTestConvex();
		const { owner, caseId, runId } = await seedSession(t);
		await t.run((ctx) =>
			ctx.db.patch("cases", caseId, {
				structure: caseStructure({ personas: [personaPayload("B")] }),
			}),
		);

		const log = await owner.asUser.query(api.sessions.get, { runId });

		expect(log.personas).toEqual([
			{
				id: "A",
				name: personaPayload("A").name,
				role: personaPayload("A").role,
				messages: [
					{ role: "user", content: "hello", sentAt: expect.any(Number) },
					{
						role: "assistant",
						content: "hi there",
						sentAt: expect.any(Number),
					},
				],
			},
		]);
	});

	// Tests that opening a session that has since been deleted says so.
	it("refuses a session that no longer exists", async () => {
		const t = newTestConvex();
		const { owner, runId } = await seedSession(t);
		await t.run((ctx) => ctx.db.delete("runs", runId));

		await expect(
			owner.asUser.query(api.sessions.get, { runId }),
		).rejects.toThrow("Run not found.");
	});

	// Tests that flagged turns show their warning, while failed and pending turns are left out.
	it("shows flagged turns and hides failed and pending ones", async () => {
		const t = newTestConvex();
		const { owner, runId } = await seedSession(t);
		await t.run(async (ctx) => {
			await ctx.db.insert("turns", {
				runId,
				personaId: "A",
				studentMessage: "rude",
				reply: "Please keep it professional.",
				status: "flagged",
				flagReason: "abuse",
			});
			await ctx.db.insert("turns", {
				runId,
				personaId: "A",
				studentMessage: "lost",
				status: "failed",
			});
			await ctx.db.insert("turns", {
				runId,
				personaId: "A",
				studentMessage: "waiting",
				status: "pending",
			});
		});

		const log = await owner.asUser.query(api.sessions.get, { runId });

		expect(log.personas[0]?.messages.map((m) => m.content)).toEqual([
			"hello",
			"hi there",
			"rude",
			"Please keep it professional.",
		]);
	});

	// Tests that the export batch carries each session's messages.
	it("exports each session with its messages", async () => {
		const t = newTestConvex();
		const { owner, runId } = await seedSession(t);

		const batch = await owner.asUser.query(api.sessions.exportPage, {
			paginationOpts: FIRST_PAGE,
		});

		expect(batch.page).toMatchObject([
			{
				runId,
				caseName: "Sterling",
				personas: [
					{
						id: "A",
						messages: [{ content: "hello" }, { content: "hi there" }],
					},
				],
			},
		]);
	});
});
