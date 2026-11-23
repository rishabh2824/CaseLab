import { type PaginationOptions, paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { mergedStream, stream } from "convex-helpers/server/stream";
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { loadCaseForAccess } from "./model/caseAccess";
import { listCases } from "./model/caseLists";
import { adminQuery } from "./model/functions";
import { loadTranscript } from "./model/transcript";
import schema from "./schema";
import { appError, ERROR_CODE } from "./shared/errors";

// Pages through the runs of every case the admin can edit, newest first, each with its case name.
async function paginateEditableRuns(
	ctx: QueryCtx,
	admin: Doc<"admins">,
	paginationOpts: PaginationOptions,
) {
	const cases = (await listCases(ctx, admin)).filter((c) => c.canEdit);
	if (cases.length === 0) return { page: [], isDone: true, continueCursor: "" };
	const caseNames = new Map(cases.map((c) => [c._id, c.name]));
	const result = await mergedStream(
		cases.map((c) =>
			stream(ctx.db, schema)
				.query("runs")
				.withIndex("by_case", (q) => q.eq("caseId", c._id))
				.order("desc"),
		),
		["_creationTime"],
	).paginate(paginationOpts);
	return {
		...result,
		page: result.page.map((run) => ({
			run,
			runId: run._id,
			caseName: caseNames.get(run.caseId)!,
			startedAt: run._creationTime,
		})),
	};
}

// Lists the sessions of every case the admin can edit, newest first, without their messages.
export const list = adminQuery({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, { paginationOpts }) => {
		const result = await paginateEditableRuns(ctx, ctx.admin, paginationOpts);
		return {
			...result,
			page: result.page.map(({ runId, caseName, startedAt }) => ({
				runId,
				caseName,
				startedAt,
			})),
		};
	},
});

// Returns one session's chat history, for an admin who can edit its case.
export const get = adminQuery({
	args: { runId: v.id("runs") },
	handler: async (ctx, { runId }) => {
		const run = await ctx.db.get("runs", runId);
		if (!run) throw appError(ERROR_CODE.RUN_NOT_FOUND, "Run not found.");
		const c = await loadCaseForAccess(ctx, run.caseId, ctx.admin);
		return {
			caseName: c.name,
			startedAt: run._creationTime,
			personas: await loadTranscript(ctx, run),
		};
	},
});

// Like list, but with each session's chat history, for downloading every session in batches.
export const exportPage = adminQuery({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, { paginationOpts }) => {
		const result = await paginateEditableRuns(ctx, ctx.admin, paginationOpts);
		return {
			...result,
			page: await Promise.all(
				result.page.map(async ({ run, runId, caseName, startedAt }) => ({
					runId,
					caseName,
					startedAt,
					personas: await loadTranscript(ctx, run),
				})),
			),
		};
	},
});
