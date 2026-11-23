import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	internalMutation,
	mutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import { flaggedCounts, isChatEnded } from "./model/flags";
import { loadRun } from "./model/runs";
import { loadTranscript, toChatMessages } from "./model/transcript";
import { indexPersonas } from "./shared/caseGraph";
import { appError, ERROR_CODE } from "./shared/errors";
import { normalizeAccessCode } from "./shared/rules";
import type { FileRefPayload, PersonaPayload } from "./shared/validators";

// Extra time after a case's duration before its run stops accepting messages.
export const GRACE_PERIOD_MINUTES = 15;

// How long a run without a time limit lasts. Longer than the longest allowed duration plus the grace period.
export const RUN_LIFETIME_MINUTES = 240;

// How long a run and its messages are kept after it starts, for admins to review. The weekly cleanup deletes older ones.
export const RETENTION_DAYS = 90;

// How many documents one cleanup batch deletes before scheduling the next.
const DELETE_BATCH_SIZE = 500;

// Computes when a run expires: duration plus grace period, or the full run lifetime when the case has no time limit.
function computeExpiresAt(
	startTime: number,
	durationMinutes: number | undefined,
): number {
	const ttlMinutes = durationMinutes
		? durationMinutes + GRACE_PERIOD_MINUTES
		: RUN_LIFETIME_MINUTES;
	return startTime + ttlMinutes * 60_000;
}

// Builds the student-facing contact for a persona, without exposing its secret fields.
function toContactOut(
	persona: PersonaPayload,
	photoUrl: string | null,
	isReferred: boolean,
	availableAfterMs: number,
	flagCount: number,
) {
	return {
		id: persona.id,
		name: persona.name,
		role: persona.role,
		profilePhotoUrl: photoUrl,
		availabilityDuration: persona.availabilityMinutes ?? null,
		availableAfterMs,
		isReferred,
		chatEnded: isChatEnded(flagCount),
	};
}

// Builds the contact list from root personas followed by unlocked referred personas. Each contact says how long after the run began it became available, so the browser can judge availability on its own clock without depending on the server's.
async function buildContacts(
	ctx: QueryCtx,
	flagged: Map<string, number>,
	run: Doc<"runs">,
	rootPersonas: PersonaPayload[],
	referredPersonas: PersonaPayload[],
) {
	const entries = [
		...rootPersonas.map((persona) => ({
			persona,
			availableAfterMs: 0,
			isReferred: false,
		})),
		...referredPersonas.map((persona) => ({
			persona,
			availableAfterMs: run.unlockedAt[persona.id]! - run._creationTime,
			isReferred: true,
		})),
	];
	return await Promise.all(
		entries.map(async ({ persona, availableAfterMs, isReferred }) =>
			toContactOut(
				persona,
				persona.profilePhoto
					? await ctx.storage.getUrl(persona.profilePhoto.storageId)
					: null,
				isReferred,
				availableAfterMs,
				flagged.get(persona.id) ?? 0,
			),
		),
	);
}

// Builds the student-facing shared file with its URL.
async function toSharedFileOut(ctx: QueryCtx, file: FileRefPayload) {
	return {
		fileId: file.storageId,
		fileName: file.fileName,
		contentType: file.contentType ?? null,
		url: await ctx.storage.getUrl(file.storageId),
	};
}

// Returns the name and email of each of a case's authors: the owner first, then collaborators with edit access.
async function listCaseAuthors(
	ctx: QueryCtx,
	c: Doc<"cases">,
): Promise<{ name: string; email: string }[]> {
	const rows = await ctx.db
		.query("collaborators")
		.withIndex("by_case_and_admin", (q) => q.eq("caseId", c._id))
		.collect();
	const adminIds = [
		c.ownerAdminId,
		...rows.filter((row) => row.access === "edit").map((row) => row.adminId),
	];
	const admins = await Promise.all(
		adminIds.map((id) => ctx.db.get("admins", id)),
	);
	return admins.flatMap((admin) =>
		admin ? [{ name: admin.name, email: admin.email }] : [],
	);
}

// Loads a persona's turns for a run, oldest first.
async function queryPersonaTurns(
	ctx: QueryCtx,
	runId: Id<"runs">,
	personaId: string,
): Promise<Doc<"turns">[]> {
	return await ctx.db
		.query("turns")
		.withIndex("by_run_persona", (q) =>
			q.eq("runId", runId).eq("personaId", personaId),
		)
		.collect();
}

// Starts a simulation run for an access code and returns its id.
export const start = mutation({
	args: { accessCode: v.string() },
	handler: async (ctx, args) => {
		const accessCode = normalizeAccessCode(args.accessCode);
		if (!accessCode)
			throw appError(
				ERROR_CODE.ACCESS_CODE_REQUIRED,
				"Access code is required.",
			);
		const c = await ctx.db
			.query("cases")
			.withIndex("by_access_code", (q) => q.eq("accessCode", accessCode))
			.first();
		if (!c)
			throw appError(ERROR_CODE.INVALID_ACCESS_CODE, "Invalid access code.");

		const runId = await ctx.db.insert("runs", {
			caseId: c._id,
			expiresAt: computeExpiresAt(Date.now(), c.duration),
			unlockedAt: {},
			sharedFiles: [],
			personas: Object.fromEntries(
				c.structure.personas.map(({ id, name, role }) => [id, { name, role }]),
			),
		});
		return { runId };
	},
});

// Returns the current state of a run for the student view: its case summary, contacts and shared files.
export const get = query({
	args: { runId: v.id("runs") },
	handler: async (ctx, { runId }) => {
		const { run, c } = await loadRun(ctx, runId);
		const graph = indexPersonas(c.structure);
		const contacts = await buildContacts(
			ctx,
			await flaggedCounts(ctx, runId),
			run,
			graph.roots.map((id) => graph.byId.get(id)!),
			Object.keys(run.unlockedAt).map((id) => graph.byId.get(id)!),
		);
		const fileRefs = new Map(
			c.structure.personas.flatMap((persona) =>
				persona.files.map(
					(entry) => [entry.file.storageId, entry.file] as const,
				),
			),
		);
		const sharedFiles = await Promise.all(
			run.sharedFiles.map((storageId) =>
				toSharedFileOut(ctx, fileRefs.get(storageId)!),
			),
		);

		return {
			runId,
			case: {
				id: c._id,
				name: c.name,
				brief: c.brief,
				duration: c.duration ?? null,
				authors: await listCaseAuthors(ctx, c),
			},
			contacts,
			sharedFiles,
		};
	},
});

// Returns one contact's chat history, the state of its latest reply, and the student's last message when its reply failed.
export const getPersonaHistory = query({
	args: { runId: v.id("runs"), personaId: v.string() },
	handler: async (ctx, { runId, personaId }) => {
		const turns = await queryPersonaTurns(ctx, runId, personaId);
		const last = turns.at(-1);
		return {
			messages: toChatMessages(turns, true),
			reply: last
				? {
						id: last._id,
						status: last.status,
						sentAt: last._creationTime,
						deliverAt:
							last.status === "pending" ? (last.deliverAt ?? null) : null,
					}
				: null,
			failedMessage: last?.status === "failed" ? last.studentMessage : null,
		};
	},
});

// Returns the transcript of every persona the student talked to, for export.
export const exportRun = query({
	args: { runId: v.id("runs") },
	handler: async (ctx, { runId }) => {
		const { run, c } = await loadRun(ctx, runId);
		return {
			case: { id: c._id, name: c.name },
			personas: await loadTranscript(ctx, run),
		};
	},
});

// Deletes runs with their turns in batches, rescheduling itself until done: a deleted case's runs when given a case, otherwise runs older than the retention period (the weekly cleanup).
export const deleteRuns = internalMutation({
	args: { caseId: v.optional(v.id("cases")) },
	handler: async (ctx, { caseId }) => {
		const runs = caseId
			? ctx.db.query("runs").withIndex("by_case", (q) => q.eq("caseId", caseId))
			: ctx.db
					.query("runs")
					.withIndex("by_creation_time", (q) =>
						q.lt("_creationTime", Date.now() - RETENTION_DAYS * 86_400_000),
					);
		let budget = DELETE_BATCH_SIZE;
		for await (const run of runs) {
			const turns = await ctx.db
				.query("turns")
				.withIndex("by_run_persona", (q) => q.eq("runId", run._id))
				.take(budget);
			for (const turn of turns) await ctx.db.delete("turns", turn._id);
			budget -= turns.length;
			// Out of budget: the run may still have turns, so the next batch finishes it.
			if (budget === 0) break;
			await ctx.db.delete("runs", run._id);
			budget -= 1;
			if (budget === 0) break;
		}
		if (budget === 0)
			await ctx.scheduler.runAfter(0, internal.runs.deleteRuns, { caseId });
	},
});
