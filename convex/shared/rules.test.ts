import { describe, expect, it } from "vitest";
import {
	casePath,
	countWords,
	filePath,
	getCaseIssues,
	getGraphIssues,
	MAX_DURATION_MINUTES,
	PERSONAS_PATH,
	personaPath,
	referralPath,
} from "./rules";

const persona = (id: string, name: string) => ({
	id,
	name,
	role: "CFO",
	knownFacts: "Approved the budget.",
	availabilityMinutes: null as number | null,
	responseDelaySeconds: null as number | null,
	files: [] as { file: unknown; shareConditions: string }[],
});

const valid = {
	name: "Sterling",
	brief: "Cut costs.",
	accessCode: "sterling",
	duration: 30 as number | null,
	collaborators: [] as { adminId: string }[],
	ownerAdminId: null as string | null,
	personas: [persona("a", "Mary Chen"), persona("b", "Priya Nair")],
	referrals: [{ fromId: "a", toId: "b", conditions: "asks about the tender" }],
};

// Returns only the messages for a variation on the valid case.
const messages = (overrides: Partial<typeof valid>): string[] =>
	getCaseIssues({ ...valid, ...overrides }).map((issue) => issue.message);

describe("getCaseIssues", () => {
	// Tests that a complete case has nothing to fix, with or without a time limit.
	it("accepts a complete case, with or without a time limit", () => {
		expect(getCaseIssues(valid)).toEqual([]);
		expect(messages({ duration: null })).toEqual([]);
	});

	// Tests that blank required case fields are reported with their field paths, in field order.
	it("reports blank required case fields in field order", () => {
		expect(
			getCaseIssues({
				...valid,
				name: "  ",
				brief: "",
				accessCode: " ",
			}),
		).toEqual([
			{ path: casePath("name"), message: "Case name is required." },
			{ path: casePath("brief"), message: "Student brief is required." },
			{ path: casePath("accessCode"), message: "Access code is required." },
		]);
	});

	// Tests that an access code may only use letters, numbers and dashes.
	it.each(["two words", "case_one", "café-123", "🙂🙂🙂🙂🙂🙂🙂"])(
		"rejects the access code %s",
		(accessCode) => {
			expect(messages({ accessCode })).toEqual([
				"Access code can only contain letters, numbers and dashes, with no spaces.",
			]);
		},
	);

	// Tests that an access code needs at least 7 characters once trimmed.
	it.each(["abc", "ab-12", "  abcdef  "])(
		"rejects the too-short access code %s",
		(accessCode) => {
			expect(messages({ accessCode })).toEqual([
				"Access code must be at least 7 characters.",
			]);
		},
	);

	// Tests that numbers and dashes are allowed, and the minimum length is inclusive.
	it.each(["abcdefg", "case-101", "1234567", "-------"])(
		"accepts the access code %s",
		(accessCode) => {
			expect(messages({ accessCode })).toEqual([]);
		},
	);

	// Tests that letter case and padding in an access code are ignored, since it is stored lower-cased and trimmed.
	it("accepts an access code in any letter case", () => {
		expect(messages({ accessCode: "  Sterling-42 " })).toEqual([]);
	});

	// Tests that the time limit must be a whole number within the run lifetime.
	it.each([0, -5, 2.5, MAX_DURATION_MINUTES + 1])(
		"rejects a time limit of %s minutes",
		(duration) => {
			expect(messages({ duration })[0]).toContain(
				"whole number of minutes between 1 and 120",
			);
		},
	);

	// Tests that the boundary time limits are accepted.
	it.each([1, MAX_DURATION_MINUTES])(
		"accepts a time limit of %s minutes",
		(duration) => {
			expect(messages({ duration })).toEqual([]);
		},
	);

	// Tests that a case needs a persona, pointing at the button that adds one.
	it("requires at least one persona", () => {
		expect(getCaseIssues({ ...valid, personas: [], referrals: [] })).toEqual([
			{ path: PERSONAS_PATH, message: "Add at least one persona." },
		]);
	});

	// Tests that a blank name and role name the persona by position, and say which persona to open.
	it("names an unnamed persona by its position", () => {
		expect(
			getCaseIssues({
				...valid,
				personas: [
					persona("a", "Mary Chen"),
					{ ...persona("b", " "), role: "" },
				],
			}),
		).toEqual([
			{
				path: personaPath("b", "name"),
				message: "Persona 2: add a name.",
			},
			{
				path: personaPath("b", "role"),
				message: "Persona 2: add a title or role.",
			},
		]);
	});

	// Tests that a persona with no facts is refused, since it can only answer from them.
	it("requires what a persona knows", () => {
		expect(
			getCaseIssues({
				...valid,
				personas: [{ ...persona("a", "Mary Chen"), knownFacts: "  " }],
				referrals: [],
			}),
		).toEqual([
			{
				path: personaPath("a", "knownFacts"),
				message:
					"Add instructions for Mary Chen. Personas can only answer from these, the brief and the background.",
			},
		]);
	});

	// Tests that the availability must be a whole number of at least one minute.
	it.each([0, -1, 1.5, Number.NaN])(
		"rejects an availability of %s minutes",
		(availabilityMinutes) => {
			expect(
				messages({
					personas: [{ ...persona("a", "Mary Chen"), availabilityMinutes }],
					referrals: [],
				}),
			).toEqual([
				"Mary Chen: availability must be a whole number of minutes, at least 1.",
			]);
		},
	);

	// Tests that the response delay must be a whole number of at least one second.
	it.each([0, -1, 1.5, Number.NaN])(
		"rejects a response delay of %s seconds",
		(responseDelaySeconds) => {
			expect(
				messages({
					personas: [{ ...persona("a", "Mary Chen"), responseDelaySeconds }],
					referrals: [],
				}),
			).toEqual([
				"Mary Chen: response delay must be a whole number of seconds, at least 1.",
			]);
		},
	);

	// Tests that a referral with no condition is refused and counts against the persona it leads to, because a blank condition is never offered to the model.
	it("requires a condition on every referral", () => {
		expect(
			getCaseIssues({
				...valid,
				referrals: [{ fromId: "a", toId: "b", conditions: " " }],
			}),
		).toEqual([
			{
				path: referralPath("a", "b"),
				message:
					"Add when Mary Chen should refer the student to Priya Nair. Until then, students can't reach Priya Nair.",
			},
		]);
	});

	// Tests that a dead referral is refused even when the persona can be reached another way.
	it("requires a condition even when another referral reaches the persona", () => {
		expect(
			messages({
				personas: [...valid.personas, persona("c", "Dana Ruiz")],
				referrals: [
					...valid.referrals,
					{ fromId: "a", toId: "c", conditions: "asks about the contract" },
					{ fromId: "b", toId: "c", conditions: "" },
				],
			}),
		).toEqual([
			"Add when Priya Nair should refer the student to Dana Ruiz. Until then, students can't reach Dana Ruiz.",
		]);
	});

	// Tests that a file row needs an upload, since a row without one was silently dropped on save.
	it("requires an upload on every file row", () => {
		expect(
			getCaseIssues({
				...valid,
				personas: [
					{
						...persona("a", "Mary Chen"),
						files: [{ file: null, shareConditions: "asks for it" }],
					},
				],
				referrals: [],
			}),
		).toEqual([
			{
				path: filePath("a", 0, "file"),
				message: "Mary Chen, File 1: upload the file or remove this row.",
			},
		]);
	});

	// Tests that a file needs a share condition, because a blank one is never offered to the model.
	it("requires a share condition on every file", () => {
		expect(
			getCaseIssues({
				...valid,
				personas: [
					{
						...persona("a", "Mary Chen"),
						files: [{ file: { fileName: "a.pdf" }, shareConditions: "" }],
					},
				],
				referrals: [],
			}),
		).toEqual([
			{
				path: filePath("a", 0, "shareConditions"),
				message:
					"Mary Chen, File 1: add when Mary Chen should share this file.",
			},
		]);
	});
});

describe("getCaseIssues, graph shape", () => {
	// Tests that a referral to a persona that does not exist is reported at that referral.
	it("reports a referral whose persona is missing", () => {
		expect(
			getCaseIssues({
				...valid,
				referrals: [{ fromId: "a", toId: "ghost", conditions: "when asked" }],
			}),
		).toEqual([
			{
				path: referralPath("a", "ghost"),
				message: "A referral points to a persona that doesn't exist.",
			},
		]);
		expect(
			messages({
				referrals: [{ fromId: "ghost", toId: "b", conditions: "when asked" }],
			}),
		).toContain("A referral points to a persona that doesn't exist.");
	});

	// Tests that two personas with one id are reported.
	it("reports duplicate persona ids", () => {
		expect(
			getCaseIssues({
				...valid,
				personas: [persona("a", "Mary Chen"), persona("a", "Priya Nair")],
				referrals: [],
			}),
		).toEqual([
			{ path: PERSONAS_PATH, message: "Two personas share the same id." },
		]);
	});

	// Tests that the same referral listed twice is reported.
	it("reports a repeated referral", () => {
		const referral = { fromId: "a", toId: "b", conditions: "when asked" };
		expect(messages({ referrals: [referral, referral] })).toEqual([
			"Two referrals join the same pair of personas.",
		]);
	});

	// Tests that a loop is reported, and that it is only checked once the rest of the graph is sound.
	it("reports a loop only when nothing else is wrong with the graph", () => {
		const loop = [
			{ fromId: "a", toId: "b", conditions: "when asked" },
			{ fromId: "b", toId: "a", conditions: "when asked" },
		];
		expect(messages({ referrals: loop })).toEqual([
			"Referrals can't form a cycle.",
		]);
		expect(
			messages({
				referrals: [
					...loop,
					{ fromId: "a", toId: "ghost", conditions: "when asked" },
				],
			}),
		).toEqual(["A referral points to a persona that doesn't exist."]);
	});
});

describe("getGraphIssues", () => {
	// Tests that a sound graph, including a persona referred by two parents, has no issues.
	it("accepts a graph where one persona has two parents", () => {
		expect(
			getGraphIssues(
				[{ id: "a" }, { id: "b" }, { id: "c" }],
				[
					{ fromId: "a", toId: "c" },
					{ fromId: "b", toId: "c" },
				],
			),
		).toEqual([]);
	});

	// Tests that a self-referral counts as a loop.
	it("reports a self-referral as a loop", () => {
		expect(
			getGraphIssues([{ id: "a" }], [{ fromId: "a", toId: "a" }]).map(
				(issue) => issue.message,
			),
		).toEqual(["Referrals can't form a cycle."]);
	});
});

describe("getCaseIssues, collaborators", () => {
	// Tests that the owner cannot also be a collaborator, wherever the case is being edited.
	it("reports the owner listed as a collaborator", () => {
		expect(
			getCaseIssues({
				...valid,
				ownerAdminId: "owner",
				collaborators: [{ adminId: "owner" }],
			}),
		).toEqual([
			{
				path: casePath("collaborators"),
				message:
					"The owner already has full access. Remove them from the collaborators.",
			},
		]);
	});

	// Tests that other admins are fine, and that nothing is reported while the owner is not yet known.
	it("accepts other collaborators, and any list while the owner is unknown", () => {
		expect(
			getCaseIssues({
				...valid,
				ownerAdminId: "owner",
				collaborators: [{ adminId: "someone-else" }],
			}),
		).toEqual([]);
		expect(
			getCaseIssues({
				...valid,
				ownerAdminId: null,
				collaborators: [{ adminId: "owner" }],
			}),
		).toEqual([]);
	});
});

describe("countWords", () => {
	// Tests that words are split on tabs, newlines and runs of spaces.
	it("counts words separated by tabs, newlines, and multiple spaces", () => {
		expect(countWords("hello\tworld\n\nfoo   bar")).toBe(4);
	});

	// Tests that blank input has no words.
	it.each(["", "   \n\t  "])("returns 0 for %j", (value) => {
		expect(countWords(value)).toBe(0);
	});

	// Tests that hyphenated words and emoji each count as one word.
	it("counts a hyphenated word as one and an emoji as a word", () => {
		expect(countWords("hyphen-joined stays one")).toBe(3);
		expect(countWords("emoji 🙂 counts")).toBe(3);
	});
});
