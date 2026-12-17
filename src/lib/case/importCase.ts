import { getGraphIssues } from "#shared/rules.js";
import type { CaseInfo, GraphData, Persona, ReferralEdge } from "../types.js";

export class CaseImportError extends Error {}

type FormFieldElement =
	| HTMLInputElement
	| HTMLTextAreaElement
	| HTMLSelectElement;

// Reads the value of the field with the given data-field name, or an empty string if absent.
function fieldValue(root: ParentNode, field: string): string {
	const el = root.querySelector(
		`[data-field="${field}"]`,
	) as FormFieldElement | null;
	return el ? el.value : "";
}

// Parses a numeric field to a rounded number, or null if blank; throws if it isn't a number.
function parseNumberField(text: string, label: string): number | null {
	const trimmed = text.trim();
	if (!trimmed) return null;
	const parsed = Number(trimmed);
	if (!Number.isFinite(parsed)) {
		throw new CaseImportError(
			`Couldn't read "${label}" as a number (was "${trimmed}").`,
		);
	}
	return Math.round(parsed);
}

// Reads personas and referral edges from the form DOM, in document order.
function readCaseGraphFromDom(doc: Document): GraphData {
	const personas: Persona[] = [];

	for (const card of doc.querySelectorAll(".persona-card[data-persona-id]")) {
		const id = card.getAttribute("data-persona-id");
		if (!id) continue;
		const files = Array.from(
			card.querySelectorAll(".files-block .file-row"),
		).map((row) => ({
			file: null,
			shareConditions: fieldValue(row, "share_conditions").trim(),
			perceivedContents: fieldValue(row, "perceived_contents").trim(),
		}));
		personas.push({
			id,
			name: fieldValue(card, "name").trim(),
			role: fieldValue(card, "role").trim(),
			knownFacts: fieldValue(card, "known_facts").trim(),
			personalityTraits: fieldValue(card, "personality_traits").trim(),
			availabilityMinutes: parseNumberField(
				fieldValue(card, "availability_minutes"),
				`${id} availability`,
			),
			responseDelaySeconds: parseNumberField(
				fieldValue(card, "response_delay_seconds"),
				`${id} response delay`,
			),
			profilePhoto: null,
			files,
		});
	}

	const referrals: ReferralEdge[] = [];
	for (const row of doc.querySelectorAll(
		'.referral-row[data-referral="true"]',
	)) {
		const fromId = (
			row.querySelector('select[data-role="from"]') as HTMLSelectElement | null
		)?.value;
		const toId = (
			row.querySelector('select[data-role="to"]') as HTMLSelectElement | null
		)?.value;
		if (!fromId || !toId) continue;
		referrals.push({
			fromId,
			toId,
			conditions: fieldValue(row, "conditions").trim(),
		});
	}

	return { personas, referrals };
}

// Gives every persona a new UUID and rewrites referrals to match.
function mintFreshPersonaIds(graph: GraphData): GraphData {
	const idMap = new Map(
		graph.personas.map((persona) => [persona.id, crypto.randomUUID()]),
	);
	return {
		personas: graph.personas.map((persona) => ({
			...persona,
			id: idMap.get(persona.id) as string,
		})),
		referrals: graph.referrals.map((referral) => ({
			...referral,
			fromId: idMap.get(referral.fromId) as string,
			toId: idMap.get(referral.toId) as string,
		})),
	};
}

export type ImportedCaseData = CaseInfo & GraphData;

// Parses an exported case form into case data, throwing CaseImportError for anything that isn't a clean export.
export function parseHTMLForm(htmlText: string): ImportedCaseData {
	const doc = new DOMParser().parseFromString(htmlText, "text/html");
	if (
		!doc.getElementById("personas-list") ||
		!doc.getElementById("referrals-list")
	) {
		throw new CaseImportError("This doesn't look like a Case Lab import file.");
	}

	const graph = readCaseGraphFromDom(doc);
	if (graph.personas.length === 0)
		throw new CaseImportError("A case needs at least one persona.");
	// Checked before the ids are replaced, so every referral still joins two personas of the file.
	const [problem] = getGraphIssues(graph.personas, graph.referrals);
	if (problem) throw new CaseImportError(problem.message);
	const { personas, referrals } = mintFreshPersonaIds(graph);

	return {
		name: fieldValue(doc, "case_name").trim(),
		accessCode: fieldValue(doc, "access_code").trim(),
		duration: parseNumberField(
			fieldValue(doc, "simulation_duration_minutes"),
			"Time limit",
		),
		brief: fieldValue(doc, "initial_brief").trim(),
		commonInformation: fieldValue(doc, "common_information").trim(),
		about: fieldValue(doc, "about").trim(),
		personas,
		referrals,
	};
}
