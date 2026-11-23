import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { ActionCtx, QueryCtx } from "../_generated/server";
import type { PersonaIndex } from "../shared/caseGraph";
import type { PersonaPayload } from "../shared/validators";
import {
	generatePersonaReply,
	personaReplySchema,
	RECENT_HISTORY_LIMIT,
} from "./llm";
import {
	type CandidateFile,
	type CandidateReferral,
	systemPrompt,
} from "./prompt";

type PendingReferral = {
	referredPersonaId: string;
	conditionTrigger: string;
	referredName: string;
	referredRole: string;
};
type PendingFile = {
	storageId: Id<"_storage">;
	fileName: string;
	shareConditions: string;
	perceivedContents: string;
};
type DecisionMessage = { role: "user" | "assistant"; content: string };

export type TurnContext = {
	caseBrief: string;
	commonInformation: string;
	persona: PersonaPayload;
	pendingReferrals: PendingReferral[];
	pendingFiles: PendingFile[];
	decisionHistory: DecisionMessage[];
};

export type ReplyJob = {
	turnId: Id<"turns">;
	message: string;
	// When the reply may appear, or null to show it as soon as it is ready.
	deliverAt: number | null;
	context: TurnContext;
};

// Gathers the pending referrals and files and the history before the student message needed to generate a reply.
export async function buildTurnContext(
	ctx: QueryCtx,
	run: Doc<"runs">,
	c: Doc<"cases">,
	graph: PersonaIndex,
	persona: PersonaPayload,
	beforeCreationTime: number,
): Promise<TurnContext> {
	const pendingReferrals: PendingReferral[] = graph.referrals
		.filter(
			(referral) =>
				referral.fromId === persona.id &&
				run.unlockedAt[referral.toId] === undefined,
		)
		.map((referral) => {
			const referred = graph.byId.get(referral.toId)!;
			return {
				referredPersonaId: referral.toId,
				conditionTrigger: referral.conditions,
				referredName: referred.name,
				referredRole: referred.role,
			};
		});

	const pendingFiles: PendingFile[] = persona.files
		.filter((entry) => !run.sharedFiles.includes(entry.file.storageId))
		.map((entry) => ({
			storageId: entry.file.storageId,
			fileName: entry.file.fileName,
			shareConditions: entry.shareConditions,
			perceivedContents: entry.perceivedContents,
		}));

	const turns = await ctx.db
		.query("turns")
		.withIndex("by_run_persona", (q) =>
			q
				.eq("runId", run._id)
				.eq("personaId", persona.id)
				.lt("_creationTime", beforeCreationTime),
		)
		.filter((q) => q.eq(q.field("status"), "done"))
		.order("desc")
		.take(RECENT_HISTORY_LIMIT);
	turns.reverse();

	return {
		caseBrief: c.brief,
		commonInformation: c.commonInformation,
		persona,
		pendingReferrals,
		pendingFiles,
		decisionHistory: turns.flatMap((turn): DecisionMessage[] =>
			turn.status === "done"
				? [
						{ role: "user", content: turn.studentMessage },
						{ role: "assistant", content: turn.reply },
					]
				: [],
		),
	};
}

// Generates the persona reply for a job and saves it once its delivery time has passed, or flags the turn if the model flagged the message.
export async function generateReply(
	ctx: ActionCtx,
	{ turnId, message, deliverAt, context }: ReplyJob,
): Promise<void> {
	const referralByHandle = new Map<string, PendingReferral>();
	const candidateReferrals: CandidateReferral[] = context.pendingReferrals.map(
		(referral, i) => {
			const handle = `R${i + 1}`;
			referralByHandle.set(handle, referral);
			return {
				handle,
				name: referral.referredName,
				role: referral.referredRole,
				conditionTrigger: referral.conditionTrigger,
			};
		},
	);

	const fileByHandle = new Map<string, PendingFile>();
	const candidateFiles: CandidateFile[] = context.pendingFiles.map(
		(file, i) => {
			const handle = `F${i + 1}`;
			fileByHandle.set(handle, file);
			return {
				handle,
				name: file.fileName,
				perceivedContents: file.perceivedContents,
				shareConditions: file.shareConditions,
			};
		},
	);

	const { stable, dynamic } = systemPrompt(
		context.caseBrief,
		context.commonInformation,
		context.persona,
		candidateReferrals,
		candidateFiles,
	);
	const generated = await generatePersonaReply(
		{ cacheable: stable, dynamic },
		[...context.decisionHistory, { role: "user", content: message }],
		personaReplySchema([...referralByHandle.keys()], [...fileByHandle.keys()]),
	);

	if (generated.flag !== "none") {
		await ctx.runMutation(internal.turns.applyFlag, {
			turnId,
			personaName: context.persona.name,
			reason: generated.flag,
		});
		return;
	}

	const reply = generated.reply.trim();
	if (!reply) throw new Error("The reply came back empty.");

	// The schema only lets the model name handles it was offered, so each one is in these maps. A handle named twice does no harm: unlocking and sharing are idempotent.
	const unlockedReferrals = (generated.introduce ?? []).map((handle) => ({
		referredPersonaId: referralByHandle.get(handle)!.referredPersonaId,
	}));
	const sharedFiles = (generated.sendFiles ?? []).map((handle) => ({
		storageId: fileByHandle.get(handle)!.storageId,
	}));

	const decisions = { turnId, reply, unlockedReferrals, sharedFiles };
	const wait = deliverAt === null ? 0 : deliverAt - Date.now();
	if (wait > 0) {
		await ctx.scheduler.runAfter(
			wait,
			internal.turns.applyDecisions,
			decisions,
		);
	} else {
		await ctx.runMutation(internal.turns.applyDecisions, decisions);
	}
}
