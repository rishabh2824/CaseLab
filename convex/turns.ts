import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
} from "./_generated/server";
import { flaggedCounts, flagReply, isChatEnded } from "./model/flags";
import { LLM_ATTEMPT_TIMEOUT_MS, PERSONA_REPLY_RETRIES } from "./model/llm";
import { buildTurnContext, generateReply, type ReplyJob } from "./model/reply";
import { loadLiveRun, loadRun } from "./model/runs";
import { personaAvailability } from "./shared/availability";
import { indexPersonas } from "./shared/caseGraph";
import { appError, ERROR_CODE } from "./shared/errors";
import { countWords, MAX_MESSAGE_WORDS } from "./shared/rules";
import { flagReasonValidator } from "./shared/validators";

// How long a reply may stay pending before it is failed. Covers the slowest LLM attempts plus a margin.
export const TURN_EXPIRY_MS =
	LLM_ATTEMPT_TIMEOUT_MS * PERSONA_REPLY_RETRIES + 10_000;

// Builds the student error for a persona that isn't available yet.
const personaUnavailable = () =>
	appError(ERROR_CODE.PERSONA_UNAVAILABLE, "Persona is not available yet.");

// Returns the newest turn for a persona in a run.
async function lastTurn(
	ctx: QueryCtx,
	runId: Id<"runs">,
	personaId: string,
): Promise<Doc<"turns"> | null> {
	return await ctx.db
		.query("turns")
		.withIndex("by_run_persona", (q) =>
			q.eq("runId", runId).eq("personaId", personaId),
		)
		.order("desc")
		.first();
}

type PendingTurn = Extract<Doc<"turns">, { status: "pending" }>;

// Returns the turn if it is still pending, otherwise null so late callers do nothing.
async function pendingTurn(
	ctx: MutationCtx,
	turnId: Id<"turns">,
): Promise<PendingTurn | null> {
	const turn = await ctx.db.get("turns", turnId);
	return turn?.status === "pending" ? turn : null;
}

// The fields a pending turn keeps when it is replaced by its outcome.
const keepFields = ({ runId, personaId, studentMessage }: PendingTurn) => ({
	runId,
	personaId,
	studentMessage,
});

// Saves a student message as a pending turn and starts generating the reply.
export const sendMessage = mutation({
	args: { runId: v.id("runs"), personaId: v.string(), message: v.string() },
	handler: async (ctx, { runId, personaId, message: rawMessage }) => {
		const message = rawMessage.trim();
		if (!message)
			throw appError(ERROR_CODE.MESSAGE_REQUIRED, "Message is required.");
		if (countWords(message) > MAX_MESSAGE_WORDS) {
			throw appError(
				ERROR_CODE.MESSAGE_TOO_LONG,
				`Message is too long (${MAX_MESSAGE_WORDS} words max). Please shorten it and try again.`,
			);
		}

		const { run, c } = await loadLiveRun(ctx, runId);
		const flagCount = (await flaggedCounts(ctx, runId)).get(personaId) ?? 0;
		if (isChatEnded(flagCount))
			throw appError(
				ERROR_CODE.CONVERSATION_ENDED,
				"This conversation has ended.",
			);

		const now = Date.now();
		if (c.duration && now - run._creationTime >= c.duration * 60_000)
			throw appError(ERROR_CODE.SIMULATION_ENDED, "This simulation has ended.");

		const graph = indexPersonas(c.structure);
		const persona = graph.byId.get(personaId);
		if (!persona)
			throw appError(ERROR_CODE.PERSONA_NOT_FOUND, "Persona not found.");
		// A starting persona is available from the moment the run began.
		const availableAt = graph.roots.includes(personaId)
			? run._creationTime
			: run.unlockedAt[personaId];
		if (availableAt === undefined) throw personaUnavailable();
		if (
			!personaAvailability(
				persona.availabilityMinutes ?? null,
				availableAt,
				now,
			).available
		) {
			throw personaUnavailable();
		}

		const previous = await lastTurn(ctx, runId, personaId);
		if (previous?.status === "pending") {
			throw appError(
				ERROR_CODE.REPLY_IN_PROGRESS,
				"A reply is already being generated for this contact. Please wait.",
			);
		}

		// The reply is generated at once but held back until the persona's response delay has passed.
		const delayMs = (persona.responseDelaySeconds ?? 0) * 1000;
		const turnId = await ctx.db.insert("turns", {
			runId,
			personaId,
			studentMessage: message,
			...(delayMs > 0 ? { deliverAt: now + delayMs } : {}),
			status: "pending",
		});
		await ctx.scheduler.runAfter(0, internal.turns.reply, { turnId });
		await ctx.scheduler.runAfter(
			TURN_EXPIRY_MS + delayMs,
			internal.turns.failTurn,
			{ turnId },
		);
		return { turnId };
	},
});

// Loads what the reply action needs for a pending turn, or null if it already finished or was failed.
export const turnContext = internalQuery({
	args: { turnId: v.id("turns") },
	handler: async (ctx, { turnId }): Promise<ReplyJob | null> => {
		const turn = await ctx.db.get("turns", turnId);
		if (turn?.status !== "pending") return null;

		const { run, c } = await loadRun(ctx, turn.runId);
		const graph = indexPersonas(c.structure);
		const context = await buildTurnContext(
			ctx,
			run,
			c,
			graph,
			graph.byId.get(turn.personaId)!,
			turn._creationTime,
		);
		return {
			turnId,
			message: turn.studentMessage,
			deliverAt: turn.deliverAt ?? null,
			context,
		};
	},
});

// Runs a pending turn: classifies the message, generates the reply and applies its outcome, failing the turn on any error.
export const reply = internalAction({
	args: { turnId: v.id("turns") },
	handler: async (ctx, { turnId }): Promise<void> => {
		try {
			const job: ReplyJob | null = await ctx.runQuery(
				internal.turns.turnContext,
				{ turnId },
			);
			if (job) await generateReply(ctx, job);
		} catch (err) {
			console.error("Reply failed", err);
			await ctx.runMutation(internal.turns.failTurn, { turnId });
		}
	},
});

// Fails a pending turn. It keeps the student's message but is hidden from the chat.
export const failTurn = internalMutation({
	args: { turnId: v.id("turns") },
	handler: async (ctx, { turnId }): Promise<void> => {
		const turn = await pendingTurn(ctx, turnId);
		if (!turn) return;
		await ctx.db.replace("turns", turnId, {
			...keepFields(turn),
			status: "failed",
		});
	},
});

// Flags a pending turn and answers it with a warning, or a chat-ending reply once the persona has flagged enough abusive messages.
export const applyFlag = internalMutation({
	args: {
		turnId: v.id("turns"),
		personaName: v.string(),
		reason: flagReasonValidator,
	},
	handler: async (ctx, { turnId, personaName, reason }): Promise<void> => {
		const turn = await pendingTurn(ctx, turnId);
		if (!turn) return;

		const previous =
			(await flaggedCounts(ctx, turn.runId)).get(turn.personaId) ?? 0;
		const ends = reason === "abuse" && isChatEnded(previous + 1);
		await ctx.db.replace("turns", turnId, {
			...keepFields(turn),
			status: "flagged",
			reply: flagReply(personaName, ends),
			flagReason: reason,
		});
	},
});

// Saves the finished reply, unlocks the introduced personas and records shared files.
export const applyDecisions = internalMutation({
	args: {
		turnId: v.id("turns"),
		reply: v.string(),
		unlockedReferrals: v.array(v.object({ referredPersonaId: v.string() })),
		sharedFiles: v.array(v.object({ storageId: v.id("_storage") })),
	},
	handler: async (
		ctx,
		{ turnId, reply: replyText, unlockedReferrals, sharedFiles },
	): Promise<void> => {
		const turn = await pendingTurn(ctx, turnId);
		if (!turn) return;
		// Turns are deleted together with their run (by retention or case deletion), so a pending turn always has one.
		const run = (await ctx.db.get("runs", turn.runId))!;

		// Writing the run re-runs every subscribed run-state query, so only do it when something changed.
		const now = Date.now();
		const unlockedAt = { ...run.unlockedAt };
		let unlockedAny = false;
		for (const { referredPersonaId } of unlockedReferrals) {
			if (unlockedAt[referredPersonaId] !== undefined) continue;
			unlockedAt[referredPersonaId] = now;
			unlockedAny = true;
		}

		const sharedFileIds = new Set(run.sharedFiles);
		for (const file of sharedFiles) sharedFileIds.add(file.storageId);
		const sharedAny = sharedFileIds.size > run.sharedFiles.length;

		if (unlockedAny || sharedAny) {
			await ctx.db.patch("runs", run._id, {
				unlockedAt,
				sharedFiles: [...sharedFileIds],
			});
		}
		await ctx.db.replace("turns", turnId, {
			...keepFields(turn),
			status: "done",
			reply: replyText,
		});
	},
});
