import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	generatePersonaReply,
	PERSONA_REPLY_RETRIES,
	personaReplySchema,
} from "./llm";

// Builds a non-streaming chat-completions Response carrying the given content.
function jsonResponse(content: string, status = 200): Response {
	return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
		status,
	});
}

const REPLY = {
	reply: "Hi",
	introduce: ["R1"],
	sendFiles: [] as string[],
	flag: "none",
};
const REPLY_JSON = JSON.stringify(REPLY);
const SCHEMA = personaReplySchema(["R1"], ["F1"]);
const SYSTEM_PROMPT = { cacheable: "cacheable part", dynamic: "dynamic part" };

beforeEach(() => {
	vi.stubEnv("LLM_KEY", "test-key");
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("generatePersonaReply", () => {
	// Tests that a valid response is parsed into the reply and its handle lists.
	it("returns the parsed reply and handle lists", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(REPLY_JSON)));
		expect(await generatePersonaReply(SYSTEM_PROMPT, [], SCHEMA)).toEqual(
			REPLY,
		);
	});

	// Tests that the request is a plain call with a strict schema, a cacheable system block and the pinned provider.
	it("makes a non-streaming call with a strict schema and a pinned provider", async () => {
		const fetchMock = vi.fn().mockResolvedValue(jsonResponse(REPLY_JSON));
		vi.stubGlobal("fetch", fetchMock);
		await generatePersonaReply(
			SYSTEM_PROMPT,
			[{ role: "user", content: "hello" }],
			SCHEMA,
		);

		const [url, init] = fetchMock.mock.calls[0]!;
		expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
		expect(init.headers.Authorization).toBe("Bearer test-key");
		const body = JSON.parse(init.body as string);
		expect(body.stream).toBeUndefined();
		expect(body.response_format.json_schema).toMatchObject({
			name: "persona_reply",
			strict: true,
		});
		expect(body.provider).toEqual({
			order: ["anthropic"],
			allow_fallbacks: false,
		});
		expect(body.messages[0].content).toEqual([
			{
				type: "text",
				text: "cacheable part",
				cache_control: { type: "ephemeral" },
			},
			{ type: "text", text: "dynamic part" },
		]);
		expect(body.messages[1]).toEqual({ role: "user", content: "hello" });
	});

	// Tests that the provider is given a schema whose handle lists only allow this turn's handles.
	it("limits each handle list to the handles offered this turn", async () => {
		const fetchMock = vi.fn().mockResolvedValue(jsonResponse(REPLY_JSON));
		vi.stubGlobal("fetch", fetchMock);
		await generatePersonaReply(SYSTEM_PROMPT, [], SCHEMA);

		const body = JSON.parse(fetchMock.mock.calls[0]![1].body as string);
		const schema = body.response_format.json_schema.schema;
		expect(schema.properties.introduce.items.enum).toEqual(["R1"]);
		expect(schema.properties.sendFiles.items.enum).toEqual(["F1"]);
		expect(schema.required).toEqual(
			expect.arrayContaining(["reply", "introduce", "sendFiles", "flag"]),
		);
		expect(schema.additionalProperties).toBe(false);
		expect(schema.$schema).toBeUndefined();
	});

	// Tests that a list with no handles to offer is left out of the schema, and a reply without it is accepted.
	it("leaves out a handle list when there is nothing to offer", async () => {
		const noHandles = personaReplySchema([], []);
		const fetchMock = vi
			.fn()
			.mockResolvedValue(
				jsonResponse(JSON.stringify({ reply: "Hi", flag: "none" })),
			);
		vi.stubGlobal("fetch", fetchMock);
		expect(await generatePersonaReply(SYSTEM_PROMPT, [], noHandles)).toEqual({
			reply: "Hi",
			flag: "none",
		});

		const body = JSON.parse(fetchMock.mock.calls[0]![1].body as string);
		const schema = body.response_format.json_schema.schema;
		expect(Object.keys(schema.properties).sort()).toEqual(["flag", "reply"]);
		expect(schema.required.sort()).toEqual(["flag", "reply"]);
	});

	// Tests that a handle the model was not offered is an invalid attempt, retried and then surfaced, never passed on.
	it("treats a handle that was not offered as an invalid attempt", async () => {
		const invented = JSON.stringify({ ...REPLY, introduce: ["R9"] });
		const fetchMock = vi.fn().mockResolvedValue(jsonResponse(invented));
		vi.stubGlobal("fetch", fetchMock);
		await expect(
			generatePersonaReply(SYSTEM_PROMPT, [], SCHEMA),
		).rejects.toThrow();
		expect(fetchMock).toHaveBeenCalledTimes(PERSONA_REPLY_RETRIES);
	});

	// Tests that a later valid attempt is used after an invalid one.
	it("retries an invalid attempt", async () => {
		const invented = JSON.stringify({ ...REPLY, flag: "rude" });
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(jsonResponse(invented))
			.mockResolvedValueOnce(jsonResponse(REPLY_JSON));
		vi.stubGlobal("fetch", fetchMock);
		expect(await generatePersonaReply(SYSTEM_PROMPT, [], SCHEMA)).toEqual(
			REPLY,
		);
	});

	// Tests that a failed attempt is retried and the later attempt's reply is returned.
	it("retries a failed attempt", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(jsonResponse("", 503))
			.mockResolvedValueOnce(jsonResponse(REPLY_JSON));
		vi.stubGlobal("fetch", fetchMock);
		expect(await generatePersonaReply(SYSTEM_PROMPT, [], SCHEMA)).toEqual(
			REPLY,
		);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	// Tests that a truncated generation is retried like any other failed attempt.
	it("retries a truncated generation", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(jsonResponse(REPLY_JSON.slice(0, 12)))
			.mockResolvedValueOnce(jsonResponse(REPLY_JSON));
		vi.stubGlobal("fetch", fetchMock);
		expect(await generatePersonaReply(SYSTEM_PROMPT, [], SCHEMA)).toEqual(
			REPLY,
		);
	});

	// Tests that a response with no content is a failed attempt.
	it("treats a response with no content as a failure", async () => {
		const fetchMock = vi
			.fn()
			.mockImplementation(
				async () => new Response(JSON.stringify({ choices: [] })),
			);
		vi.stubGlobal("fetch", fetchMock);
		await expect(
			generatePersonaReply(SYSTEM_PROMPT, [], SCHEMA),
		).rejects.toThrow(/no content/);
		expect(fetchMock).toHaveBeenCalledTimes(PERSONA_REPLY_RETRIES);
	});

	// Tests that the last attempt's error is thrown once the retries are used up.
	it("throws after the retries are used up", async () => {
		const fetchMock = vi.fn().mockResolvedValue(jsonResponse("", 502));
		vi.stubGlobal("fetch", fetchMock);
		await expect(
			generatePersonaReply(SYSTEM_PROMPT, [], SCHEMA),
		).rejects.toThrow(/HTTP 502/);
		expect(fetchMock).toHaveBeenCalledTimes(PERSONA_REPLY_RETRIES);
	});

	// Tests that a network failure is retried and then surfaced.
	it("retries a network failure and then surfaces it", async () => {
		const fetchMock = vi.fn().mockRejectedValue(new Error("ECONNRESET"));
		vi.stubGlobal("fetch", fetchMock);
		await expect(
			generatePersonaReply(SYSTEM_PROMPT, [], SCHEMA),
		).rejects.toThrow("ECONNRESET");
		expect(fetchMock).toHaveBeenCalledTimes(PERSONA_REPLY_RETRIES);
	});

	// Tests that the provider URL defaults to OpenRouter and can be overridden by LLM_BASE_URL.
	it("posts to OpenRouter by default and to LLM_BASE_URL when it is set", async () => {
		const fetchMock = vi.fn(async (_url: string) => jsonResponse(REPLY_JSON));
		vi.stubGlobal("fetch", fetchMock);

		await generatePersonaReply(SYSTEM_PROMPT, [], SCHEMA);
		expect(fetchMock.mock.calls[0]![0]).toBe(
			"https://openrouter.ai/api/v1/chat/completions",
		);

		vi.stubEnv("LLM_BASE_URL", "http://127.0.0.1:4010/v1");
		await generatePersonaReply(SYSTEM_PROMPT, [], SCHEMA);
		expect(fetchMock.mock.calls[1]![0]).toBe(
			"http://127.0.0.1:4010/v1/chat/completions",
		);
	});
});
