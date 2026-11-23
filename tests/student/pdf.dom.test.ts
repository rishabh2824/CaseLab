import { describe, expect, it } from "vitest";
import { buildChatPdfBlob, notesCover } from "../../src/lib/student/pdf.js";
import type { ExportPersonaOut } from "../../src/lib/types.js";

type PrintablePersona = Pick<ExportPersonaOut, "name" | "role" | "messages">;

// Builds a printable persona with defaults and optional overrides.
const persona = (
	overrides: Partial<PrintablePersona> = {},
): PrintablePersona => ({
	name: "Mary",
	role: "CFO",
	messages: [],
	...overrides,
});

// Reads a blob as one character per byte, so binary PDF streams survive being searched as text. (TextDecoder's "latin1" is really windows-1252 and would change some bytes.)
async function byteString(blob: Blob): Promise<string> {
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let text = "";
	for (let i = 0; i < bytes.length; i += 0x8000) {
		text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return text;
}

// Inflates a zlib-compressed PDF stream given as one character per byte, or returns null if it is not compressed that way.
async function inflate(stream: string): Promise<string | null> {
	const bytes = Uint8Array.from(stream, (char) => char.charCodeAt(0));
	try {
		const inflated = new Blob([bytes])
			.stream()
			.pipeThrough(new DecompressionStream("deflate"));
		return await new Response(inflated).text();
	} catch {
		return null;
	}
}

// Counts the pages in a PDF blob.
async function pageCountOf(blob: Blob): Promise<number> {
	const raw = await byteString(blob);
	return (raw.match(/\/Type\s*\/Page\b/g) ?? []).length;
}

// Returns whether any of the PDF's compressed streams contains the given text.
async function pdfContainsText(blob: Blob, needle: string): Promise<boolean> {
	const raw = await byteString(blob);
	for (const [, stream] of raw.matchAll(
		/stream\r?\n([\s\S]*?)\r?\nendstream/g,
	)) {
		const inflated = stream === undefined ? null : await inflate(stream);
		if (inflated?.includes(`(${needle})`)) return true;
	}
	return false;
}

// Builds a PDF the way the student export does, with the given notes.
const studentPdf = (personas: PrintablePersona[], notes = "notes") =>
	buildChatPdfBlob(personas, notesCover(notes), "You");

describe("buildChatPdfBlob", () => {
	// Tests that buildChatPdfBlob returns a non-empty application/pdf blob.
	it("returns a non-empty application/pdf blob", () => {
		const blob = studentPdf([persona()], "Some notes");

		expect(blob.type).toBe("application/pdf");
		expect(blob.size).toBeGreaterThan(0);
	});

	// Tests that the PDF has one page per persona plus the leading cover page.
	it("produces one page per persona plus the leading cover page", async () => {
		const personas = [persona({ name: "Mary" }), persona({ name: "Tom" })];

		const blob = studentPdf(personas);

		expect(await pageCountOf(blob)).toBe(personas.length + 1);
	});

	// Tests that an empty persona list produces a 'No messages' page without throwing.
	it("falls back to a 'No messages' page for an empty array, without throwing", async () => {
		expect(() => studentPdf([])).not.toThrow();

		const blob = studentPdf([]);

		expect(await pageCountOf(blob)).toBe(2);
		expect(await pdfContainsText(blob, "No messages")).toBe(true);
	});

	// Tests that a persona with no messages renders 'No chat history.'.
	it("renders 'No chat history.' for a persona with no messages", async () => {
		const blob = studentPdf([persona({ messages: [] })]);

		expect(await pdfContainsText(blob, "No chat history.")).toBe(true);
	});

	// Tests that blank notes render 'No notes.'.
	it("renders 'No notes.' for blank notes", async () => {
		const blob = studentPdf([persona()], "   ");

		expect(await pdfContainsText(blob, "No notes.")).toBe(true);
	});

	// Tests that the cover section and the student label are the ones given, as the admin session export uses them.
	it("writes the given cover and labels the student's messages with the given label", async () => {
		const blob = buildChatPdfBlob(
			[persona({ messages: [{ role: "user", content: "hi", sentAt: 0 }] })],
			{ title: "Sterling Industries", lines: ["Session started today"] },
			"Student",
		);

		expect(await pdfContainsText(blob, "Sterling Industries")).toBe(true);
		expect(await pdfContainsText(blob, "Session started today")).toBe(true);
		expect(await pdfContainsText(blob, "Student: hi")).toBe(true);
	});

	// Tests that persona replies are labelled with the persona's name, and a nameless persona with "Persona" and no role.
	it("labels replies with the persona's name, falling back to 'Persona'", async () => {
		const reply = { role: "assistant" as const, content: "hello", sentAt: 0 };
		const named = studentPdf([persona({ messages: [reply] })]);
		const nameless = studentPdf([
			persona({ name: "", role: "", messages: [reply] }),
		]);

		expect(await pdfContainsText(named, "Mary - CFO")).toBe(true);
		expect(await pdfContainsText(named, "Mary: hello")).toBe(true);
		expect(await pdfContainsText(nameless, "Persona: hello")).toBe(true);
	});

	// Tests that a very long single message adds at least one extra page.
	it("forces at least one extra page for a very long single message", async () => {
		const shortBlob = studentPdf([
			persona({ messages: [{ role: "user", content: "hi", sentAt: 0 }] }),
		]);
		const longMessage = "This is a very long message. ".repeat(400);
		const longBlob = studentPdf([
			persona({
				messages: [{ role: "user", content: longMessage, sentAt: 0 }],
			}),
		]);

		const [shortPages, longPages] = await Promise.all([
			pageCountOf(shortBlob),
			pageCountOf(longBlob),
		]);
		expect(shortPages).toBe(2);
		expect(longPages).toBeGreaterThan(shortPages);
	});
});
