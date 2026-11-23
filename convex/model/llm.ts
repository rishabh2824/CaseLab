import { z } from "zod";
import { env } from "../_generated/server";

const DEFAULT_LLM_BASE_URL = "https://openrouter.ai/api/v1";
const LLM_MODEL = "anthropic/claude-sonnet-5.5";

export const LLM_ATTEMPT_TIMEOUT_MS = 10_000;
export const PERSONA_REPLY_RETRIES = 2;

export type ChatMessage = {
	role: "system" | "user" | "assistant";
	content: string;
};

// POSTs a non-streaming chat-completions request to the LLM provider and returns the first choice's text. Throws on a transport error, timeout, non-2xx status or empty body.
async function chatCompletion(
	body: Record<string, unknown>,
	timeoutMs: number,
) {
	const baseUrl = env.LLM_BASE_URL || DEFAULT_LLM_BASE_URL;
	const response = await fetch(`${baseUrl}/chat/completions`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${env.LLM_KEY}`,
		},
		body: JSON.stringify({
			...body,
			provider: { order: ["anthropic"], allow_fallbacks: false },
		}),
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (!response.ok)
		throw new Error(`LLM request failed (HTTP ${response.status}).`);
	const data = (await response.json()) as {
		choices?: { message?: { content?: string }; finish_reason?: string }[];
	};
	const content = data.choices?.[0]?.message?.content;
	if (!content)
		throw new Error(
			`LLM returned no content (finish_reason: ${data.choices?.[0]?.finish_reason}).`,
		);
	return content;
}

type Handles = [string, ...string[]];

// What the model answers. A list is missing when the turn had no handles to offer for it.
export type PersonaReply = {
	reply: string;
	introduce?: string[];
	sendFiles?: string[];
	flag: "none" | "abuse" | "gibberish";
};
export type PersonaReplySchema = z.ZodType<PersonaReply>;

// A list of handles the model may name, which it can only fill from the ones given.
function handleList(handles: string[], description: string) {
	return z.array(z.enum(handles as Handles)).describe(description);
}

// Builds the schema of what the model may answer this turn, used both to instruct the provider and to check its answer. The handles it can name are fixed, so the provider holds it to them. A list with no handles is left out, because an empty list of choices is not valid.
export function personaReplySchema(
	referralHandles: string[],
	fileHandles: string[],
): PersonaReplySchema {
	return z.object({
		reply: z.string().describe("In-character reply text."),
		...(referralHandles.length > 0 && {
			introduce: handleList(
				referralHandles,
				"Contact handles introduced in this reply.",
			),
		}),
		...(fileHandles.length > 0 && {
			sendFiles: handleList(fileHandles, "File handles sent with this reply."),
		}),
		flag: z
			.enum(["none", "abuse", "gibberish"])
			.describe("Whether the student's latest message is abuse or gibberish."),
	}) as unknown as PersonaReplySchema;
}

// Generates a persona's reply as strict JSON checked against the schema, retrying a failed, truncated or invalid attempt.
export async function generatePersonaReply(
	systemPrompt: { cacheable: string; dynamic: string },
	history: ChatMessage[],
	schema: PersonaReplySchema,
): Promise<PersonaReply> {
	const { $schema: _draft, ...jsonSchema } = z.toJSONSchema(schema);
	const body = {
		model: LLM_MODEL,
		messages: [
			{
				role: "system",
				content: [
					{
						type: "text",
						text: systemPrompt.cacheable,
						cache_control: { type: "ephemeral" },
					},
					{ type: "text", text: systemPrompt.dynamic },
				],
			},
			...history,
		],
		max_tokens: 1000,
		response_format: {
			type: "json_schema",
			json_schema: { name: "persona_reply", strict: true, schema: jsonSchema },
		},
		reasoning: { effort: "low" },
	};

	for (let attempt = 1; ; attempt++) {
		try {
			return schema.parse(
				JSON.parse(await chatCompletion(body, LLM_ATTEMPT_TIMEOUT_MS)),
			);
		} catch (err) {
			if (attempt >= PERSONA_REPLY_RETRIES) throw err;
		}
	}
}

// How many recent turns (a student message and its reply) reach the model.
export const RECENT_HISTORY_LIMIT = 10;
