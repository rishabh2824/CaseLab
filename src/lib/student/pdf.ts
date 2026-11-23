import jsPDF from "jspdf";
import type { ExportPersonaOut } from "../types.js";

const PAGE_MARGIN = 54;
const BODY_FONT_SIZE = 10;
const TITLE_FONT_SIZE = 14;
const LINE_HEIGHT = 15;
const TITLE_GAP = LINE_HEIGHT * 1.5;

// Writes a titled section of wrapped text to the PDF, starting a new page when it runs out of room.
const writeSection = (doc: jsPDF, title: string, bodyLines: string[]): void => {
	const pageWidth = doc.internal.pageSize.getWidth();
	const pageHeight = doc.internal.pageSize.getHeight();
	const maxWidth = pageWidth - PAGE_MARGIN * 2;
	let y = PAGE_MARGIN;

	doc.setFont("helvetica", "bold");
	doc.setFontSize(TITLE_FONT_SIZE);
	doc.text(title, PAGE_MARGIN, y);
	y += TITLE_GAP;

	doc.setFont("helvetica", "normal");
	doc.setFontSize(BODY_FONT_SIZE);

	for (const rawLine of bodyLines) {
		const wrapped: string[] = rawLine
			? doc.splitTextToSize(rawLine, maxWidth)
			: [""];
		for (const line of wrapped) {
			if (y > pageHeight - PAGE_MARGIN) {
				doc.addPage();
				y = PAGE_MARGIN;
			}
			doc.text(line, PAGE_MARGIN, y);
			y += LINE_HEIGHT;
		}
	}
};

type PrintablePersona = Pick<ExportPersonaOut, "name" | "role" | "messages">;

// The cover section of a student's PDF: their notes, or "No notes." when blank.
export const notesCover = (notes: string) => {
	const trimmed = notes.trim();
	return {
		title: "My Notes",
		lines: trimmed ? trimmed.split(/\r?\n/) : ["No notes."],
	};
};

// Builds a PDF with a cover section (the student's notes, or a session's details for admins) followed by one section per persona's chat, labelling the student's messages with studentLabel.
export const buildChatPdfBlob = (
	personas: PrintablePersona[],
	cover: { title: string; lines: string[] },
	studentLabel: string,
): Blob => {
	const printablePersonas: PrintablePersona[] =
		personas.length > 0
			? personas
			: [{ name: "No messages", role: "", messages: [] }];
	const doc = new jsPDF({ unit: "pt", format: "letter", compress: true });

	writeSection(doc, cover.title, cover.lines);

	printablePersonas.forEach((persona) => {
		doc.addPage();
		const speakerName = persona.name || "Persona";
		const title = persona.role
			? `${speakerName} - ${persona.role}`
			: speakerName;
		const messages = persona.messages;
		const lines =
			messages.length === 0
				? ["No chat history."]
				: messages.flatMap((message) => {
						const label = message.role === "user" ? studentLabel : speakerName;
						const messageLines = `${label}: ${message.content}`.split(/\r?\n/);
						return [...messageLines, ""];
					});
		writeSection(doc, title, lines);
	});

	return doc.output("blob");
};
