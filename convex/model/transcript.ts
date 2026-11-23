import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

type ChatMessageOut = {
	role: "user" | "assistant";
	content: string;
	// When the student sent the message the turn holds, in milliseconds.
	sentAt: number;
};

// Turns finished and flagged turns into student and persona messages. With showPending, a pending turn shows just the student's message so it appears the moment it is sent; failed turns are always hidden because the message goes back to the composer.
export function toChatMessages(
	turns: Doc<"turns">[],
	showPending: boolean,
): ChatMessageOut[] {
	return turns.flatMap((turn): ChatMessageOut[] => {
		const sentAt = turn._creationTime;
		const student: ChatMessageOut = {
			role: "user",
			content: turn.studentMessage,
			sentAt,
		};
		if (turn.status === "pending") return showPending ? [student] : [];
		if (turn.status === "failed") return [];
		return [student, { role: "assistant", content: turn.reply, sentAt }];
	});
}

// Returns a run's chat history per persona, in the order the student first wrote to each, named as the personas were when the run started. Personas without a finished message are left out.
export async function loadTranscript(ctx: QueryCtx, run: Doc<"runs">) {
	// One session's turns: bounded by how many messages a student can send in a run.
	const turns = await ctx.db
		.query("turns")
		.withIndex("by_run_persona", (q) => q.eq("runId", run._id))
		.collect();
	turns.sort((a, b) => a._creationTime - b._creationTime);

	const byPersona = new Map<string, Doc<"turns">[]>();
	for (const turn of turns) {
		byPersona.set(turn.personaId, [
			...(byPersona.get(turn.personaId) ?? []),
			turn,
		]);
	}
	return Array.from(byPersona, ([personaId, personaTurns]) => ({
		id: personaId,
		...run.personas[personaId]!,
		messages: toChatMessages(personaTurns, false),
	})).filter((persona) => persona.messages.length > 0);
}
