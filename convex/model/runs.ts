import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { appError, ERROR_CODE } from "../shared/errors";

// Loads a run and its case, throwing an app error if the run is missing. Deleting a case schedules the deletion of its runs, so a run outlives its case only briefly. Reads no clock, so it is safe in queries; a run past its expiry stays readable.
export async function loadRun(
	ctx: QueryCtx,
	runId: Id<"runs">,
): Promise<{ run: Doc<"runs">; c: Doc<"cases"> }> {
	const run = await ctx.db.get("runs", runId);
	if (!run) throw appError(ERROR_CODE.RUN_NOT_FOUND, "Run not found.");
	return { run, c: (await ctx.db.get("cases", run.caseId))! };
}

// Like loadRun, but also rejects a run past its expiry, which stops it accepting messages. Mutations only.
export async function loadLiveRun(
	ctx: MutationCtx,
	runId: Id<"runs">,
): Promise<{ run: Doc<"runs">; c: Doc<"cases"> }> {
	const loaded = await loadRun(ctx, runId);
	if (Date.now() > loaded.run.expiresAt)
		throw appError(ERROR_CODE.RUN_EXPIRED, "Run expired.");
	return loaded;
}
