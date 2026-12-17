import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { Id } from "#convex/dataModel.js";
import { MAX_MESSAGE_WORDS } from "#shared/rules.js";
import { session } from "../../src/lib/session.svelte.js";
import type { RunStore } from "../../src/lib/student/run.svelte.js";
import type { ChatMessage } from "../../src/lib/types.js";
import StudentPage from "../../src/routes/(app)/student/+page.svelte";
import { makeContact, makeSharedFile } from "../support/factories.js";

// The run-store members the student page uses; the fake below must keep providing them.
type PageRunStore = Pick<
	RunStore,
	| "loadError"
	| "timeExpired"
	| "isSending"
	| "activeContactId"
	| "notes"
	| "caseData"
	| "totalDurationSeconds"
	| "activeMessages"
	| "contacts"
	| "sharedFiles"
	| "activePersonaAvailable"
	| "failedMessage"
	| "activeContact"
	| "init"
	| "selectContact"
	| "sendMessage"
	| "setNotes"
	| "endSimulation"
	| "isExporting"
	| "canExportPdf"
	| "exportPdf"
	| "preloadPdf"
>;

// A stand-in for the run store whose fields the page reads reactively.
class FakeRun implements PageRunStore {
	loadError = $state("");
	timeExpired = $state(false);
	isSending = $state(false);
	activeContactId = $state<string | null>("mary");
	notes = $state("");
	caseData = $state<RunStore["caseData"]>({
		id: "case-1" as Id<"cases">,
		name: "Sterling Industries",
		brief: "Reduce costs.",
		duration: null,
		about: "By Olive Owner.\n\nContact: olive@example.com",
	});
	totalDurationSeconds = $state<number | null>(null);
	activeMessages = $state<ChatMessage[]>([]);
	contacts = $state<RunStore["contacts"]>([]);
	sharedFiles = $state<RunStore["sharedFiles"]>([]);
	activePersonaAvailable = $state(true);
	failedMessage = $state<string | null>(null);

	get activeContact() {
		return this.contacts.find((c) => c.id === this.activeContactId) ?? null;
	}

	init = vi.fn();
	selectContact = vi.fn((id: string) => {
		this.activeContactId = id;
	});
	sendMessage = vi.fn(async (_message: string) => true);
	setNotes = vi.fn((value: string) => {
		this.notes = value;
	});
	endSimulation = vi.fn();
	isExporting = $state(false);
	exportPdf = vi.fn();
	preloadPdf = vi.fn();

	get canExportPdf() {
		return Boolean(session.runId) && !this.isExporting;
	}
}

let run: FakeRun;

// Builds a contact as the page receives it, with availability already worked out.
function makeDisplayContact(
	overrides: Partial<ReturnType<typeof makeContact>> & {
		available?: boolean;
		expiresIn?: number | null;
	} = {},
) {
	return {
		...makeContact(),
		available: true,
		expiresIn: null,
		...overrides,
	};
}

vi.mock("../../src/lib/student/run.svelte.js", () => ({
	createRunStore: () => run,
}));

const messageBox = () => page.getByPlaceholder("Type your message...");
const sendButton = () => page.getByRole("button", { name: "Send" });
const exportButton = () => page.getByRole("button", { name: "Export PDF" });

// The page's own scroll calls, watched but left to run.
let scrollTo: ReturnType<typeof vi.spyOn>;
let scrollIntoView: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	run = new FakeRun();
	run.contacts = [
		makeDisplayContact({ id: "mary", name: "Mary Chen", role: "CFO" }),
	];
	session.startRun({ runId: "run-1", startTime: Date.now() });
	scrollTo = vi.spyOn(Element.prototype, "scrollTo");
	scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("student page lifecycle", () => {
	// Tests that the run store is initialised on mount.
	it("initialises the run on mount", async () => {
		await render(StudentPage);
		expect(run.init).toHaveBeenCalledOnce();
	});

	// Tests that the case name and brief show once loaded, with placeholders before.
	it("shows the case name and brief, or placeholders while loading", async () => {
		const loaded = await render(StudentPage);
		await expect.element(page.getByText("Sterling Industries")).toBeVisible();
		await expect.element(page.getByText("Reduce costs.")).toBeVisible();
		loaded.unmount();

		run = new FakeRun();
		run.caseData = null;
		await render(StudentPage);
		await expect.element(page.getByText("Loading case…")).toBeVisible();
		await expect.element(page.getByText("Loading brief...")).toBeVisible();
	});

	// Tests that a load failure is announced.
	it("shows a load error as an alert", async () => {
		run.loadError = "Failed to load the simulation.";
		await render(StudentPage);
		await expect
			.element(page.getByRole("alert"))
			.toHaveTextContent("Failed to load the simulation.");
	});
});

describe("contacts and files", () => {
	// Tests that clicking an available contact selects them.
	it("selects a contact when clicked", async () => {
		run.contacts.push(makeDisplayContact({ id: "zed", name: "Zed Ito" }));
		await render(StudentPage);
		await page.getByRole("button", { name: /Zed Ito/ }).click();
		expect(run.selectContact).toHaveBeenCalledWith("zed");
	});

	// Tests that a contact whose window has closed can still be opened to review the chat.
	it("lets the student open an expired contact and says it is unavailable", async () => {
		run.contacts = [
			makeDisplayContact({
				id: "mary",
				name: "Mary Chen",
				available: false,
				expiresIn: 0,
			}),
		];
		run.activePersonaAvailable = false;
		await render(StudentPage);

		await page.getByRole("button", { name: /Mary Chen/ }).click();

		expect(run.selectContact).toHaveBeenCalledWith("mary");
		await expect
			.element(page.getByText("Available", { exact: true }))
			.not.toBeInTheDocument();
		await expect
			.element(page.getByPlaceholder("This contact is no longer available."))
			.toBeDisabled();
	});

	// Tests that the contact card badges reflect availability windows and referral state.
	it("shows expiry, ended and referred badges", async () => {
		run.contacts = [
			makeDisplayContact({
				id: "mary",
				availabilityDuration: 20,
				expiresIn: 4,
				chatEnded: true,
				isReferred: true,
			}),
		];
		await render(StudentPage);
		const card = page.getByRole("button", { name: /Mary|Persona/ });
		await expect.element(card.getByText("Available for 20 min")).toBeVisible();
		await expect.element(card.getByText("Expires in 4 min")).toBeVisible();
		await expect.element(card.getByText("Conversation ended")).toBeVisible();
		await expect.element(card.getByText("Referred contact")).toBeVisible();
	});

	// Tests that shared files are linked, or a placeholder is shown when there are none.
	it("lists shared files as links, with a placeholder when there are none", async () => {
		const empty = await render(StudentPage);
		await expect.element(page.getByText("No shared files yet.")).toBeVisible();
		empty.unmount();

		run = new FakeRun();
		run.contacts = [makeDisplayContact({ id: "mary" })];
		run.sharedFiles = [
			makeSharedFile({
				fileId: "f1",
				fileName: "budget.pdf",
				url: "https://x.test/budget.pdf",
			}),
		];
		await render(StudentPage);
		await expect
			.element(page.getByRole("link", { name: "budget.pdf" }))
			.toHaveAttribute("href", "https://x.test/budget.pdf");
	});
});

describe("chat pane", () => {
	// Tests that an empty history shows the empty placeholder.
	it("shows an empty-history message", async () => {
		await render(StudentPage);
		await expect
			.element(page.getByText("Chat history is empty."))
			.toBeVisible();
	});

	// Tests that messages are rendered in order.
	it("renders the history in order", async () => {
		run.activeMessages = [
			{ role: "user", content: "Hi Mary", sentAt: 0 },
			{ role: "assistant", content: "Hello.", sentAt: 0 },
		];
		await render(StudentPage);
		await expect.element(page.getByText("Hi Mary")).toBeVisible();
		await expect.element(page.getByText("Hello.")).toBeVisible();
		const [first, second] = [
			page.getByText("Hi Mary").element(),
			page.getByText("Hello.").element(),
		];
		expect(
			first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	// Tests that a new message scrolls only the chat box, never the page, which jumps on narrow screens.
	it("scrolls the chat box to the newest message without scrolling the page", async () => {
		run.activeMessages = [{ role: "user", content: "Hi Mary", sentAt: 0 }];
		await render(StudentPage);

		await vi.waitFor(() => expect(scrollTo).toHaveBeenCalled());
		// The element scrolled is the chat box, which holds the conversation log.
		const [scrolled] = scrollTo.mock.contexts as Element[];
		expect(scrolled?.contains(page.getByRole("log").element())).toBe(true);
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	// Tests that the student's message shows in an otherwise empty chat while its reply is pending.
	it("shows the student's message while its reply is pending", async () => {
		run.activeMessages = [
			{ role: "user", content: "What vendor do we use?", sentAt: 0 },
		];
		run.isSending = true;
		await render(StudentPage);
		await expect
			.element(page.getByText("What vendor do we use?"))
			.toBeVisible();
		await expect
			.element(page.getByText("Chat history is empty."))
			.not.toBeInTheDocument();
	});

	// Tests that an ended conversation is explained and the composer is locked.
	it("explains an ended conversation and disables the composer", async () => {
		run.contacts = [makeDisplayContact({ id: "mary", chatEnded: true })];
		run.activePersonaAvailable = false;
		await render(StudentPage);
		await expect
			.element(
				page.getByText(
					"This persona has ended the conversation for this chat.",
				),
			)
			.toBeVisible();
		await expect
			.element(page.getByPlaceholder("This conversation has ended."))
			.toBeDisabled();
	});

	// Tests that once time is up the banner shows and messaging is disabled.
	it("shows the time's-up banner and disables messaging", async () => {
		run.timeExpired = true;
		run.activePersonaAvailable = false;
		await render(StudentPage);
		await expect.element(page.getByText(/Your time is up/)).toBeVisible();
		await expect
			.element(page.getByPlaceholder("Time's up — messaging is disabled."))
			.toBeDisabled();
	});
});

describe("composer", () => {
	// Tests that the send button stays off until there is something to send.
	it("disables Send for an empty message", async () => {
		await render(StudentPage);
		await expect.element(sendButton()).toBeDisabled();
	});

	// Tests that the button sends the message and clears the box when accepted.
	it("sends the typed message and clears the box", async () => {
		await render(StudentPage);
		await messageBox().fill("What is the budget?");
		await sendButton().click();
		expect(run.sendMessage).toHaveBeenCalledWith("What is the budget?");
		await expect.element(messageBox()).toHaveValue("");
	});

	// Tests that Enter sends but Shift+Enter adds a line.
	it("sends on Enter and keeps the text on Shift+Enter", async () => {
		await render(StudentPage);
		await messageBox().fill("line one");
		await userEvent.keyboard("{Shift>}{Enter}{/Shift}line two");
		expect(run.sendMessage).not.toHaveBeenCalled();
		await expect.element(messageBox()).toHaveValue("line one\nline two");
		await userEvent.keyboard("{Enter}");
		expect(run.sendMessage).toHaveBeenCalledWith("line one\nline two");
	});

	// Tests that Enter pressed while an IME composition is active does not send the message.
	it("does not send on Enter during IME composition", async () => {
		await render(StudentPage);
		await page.getByLabelText("Message").fill("ni");
		page
			.getByLabelText("Message")
			.element()
			.dispatchEvent(
				new KeyboardEvent("keydown", {
					key: "Enter",
					isComposing: true,
					bubbles: true,
				}),
			);
		expect(run.sendMessage).not.toHaveBeenCalled();
	});

	// Tests that a rejected send keeps what the student typed.
	it("keeps the text when the store declines the message", async () => {
		run.sendMessage.mockResolvedValue(false);
		await render(StudentPage);
		await messageBox().fill("hello");
		await userEvent.keyboard("{Enter}");
		await vi.waitFor(() => expect(run.sendMessage).toHaveBeenCalled());
		await expect.element(messageBox()).toHaveValue("hello");
	});

	// Tests that a failed reply shows a banner that puts the message back in the box, ahead of anything typed since.
	it("offers to put a failed message back in the box", async () => {
		run.failedMessage = "What is the budget?";
		await render(StudentPage);
		await expect
			.element(page.getByRole("alert").getByText(/What is the budget\?/))
			.toBeVisible();

		await messageBox().fill("Also the timeline.");
		const restore = page.getByRole("button", {
			name: "Put it back in the box",
		});
		await restore.click();
		await expect
			.element(messageBox())
			.toHaveValue("What is the budget?\nAlso the timeline.");

		await restore.click();
		await expect
			.element(messageBox())
			.toHaveValue("What is the budget?\nAlso the timeline.");
	});

	// Tests that there is no banner while nothing has failed.
	it("shows no failure banner when nothing failed", async () => {
		await render(StudentPage);
		await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
	});

	// Tests that over-long messages are blocked and the counter warns.
	it("blocks a message over the word limit", async () => {
		await render(StudentPage);
		await messageBox().fill(
			Array(MAX_MESSAGE_WORDS + 1)
				.fill("w")
				.join(" "),
		);
		await expect
			.element(
				page.getByText(`${MAX_MESSAGE_WORDS + 1}/${MAX_MESSAGE_WORDS} words`),
			)
			.toHaveClass("text-brand");
		await expect.element(sendButton()).toBeDisabled();
		await userEvent.keyboard("{Enter}");
		expect(run.sendMessage).not.toHaveBeenCalled();
	});

	// Tests that the composer is locked while a reply is being generated.
	it("disables the box and shows the sending ring while sending", async () => {
		run.isSending = true;
		await render(StudentPage);
		await expect.element(messageBox()).toBeDisabled();
		await expect.element(page.getByLabelText("Sending")).toBeVisible();
	});
});

describe("notes and ending", () => {
	// Tests that typing notes goes to the store.
	it("passes notes to the store", async () => {
		run.activePersonaAvailable = false;
		await render(StudentPage);
		await page.getByPlaceholder("Write your notes here...").fill("key fact");
		expect(run.setNotes).toHaveBeenLastCalledWith("key fact");
	});

	// Tests that the end button ends the simulation.
	it("ends the simulation from the button", async () => {
		await render(StudentPage);
		await page.getByRole("button", { name: "End simulation" }).click();
		expect(run.endSimulation).toHaveBeenCalledOnce();
	});
});

describe("about this case", () => {
	const link = () => page.getByRole("button", { name: "About this case" });
	const popover = () => page.getByRole("dialog", { name: "About this case" });

	// Tests that no name or email shows until the student asks for the About text.
	it("shows only the link beside the case name", async () => {
		await render(StudentPage);
		await expect.element(link()).toBeVisible();
		await expect.element(page.getByText(/Olive Owner/)).not.toBeInTheDocument();
	});

	// Tests that hovering opens the text, with its line breaks kept.
	it("opens on hover, keeping line breaks", async () => {
		await render(StudentPage);
		await link().hover();
		await expect.element(popover()).toBeVisible();
		const text = page.getByText(/Olive Owner/).element() as HTMLElement;
		// biome-ignore lint/performance/useDomNodeTextContent: only innerText shows whether CSS kept the line breaks.
		expect(text.innerText).toBe(
			"By Olive Owner.\n\nContact: olive@example.com",
		);
	});

	// Tests that a click opens the text, which phones and tablets rely on, and that Escape closes it.
	it("opens on click and closes on Escape", async () => {
		await render(StudentPage);
		await link().click();
		await expect.element(popover()).toBeVisible();
		await userEvent.keyboard("{Escape}");
		await expect.element(popover()).not.toBeInTheDocument();
	});

	// Tests that a case with no About text shows just its name.
	it("shows no link when the case has no About text", async () => {
		run.caseData = { ...run.caseData!, about: null };
		await render(StudentPage);
		await expect.element(page.getByText("Sterling Industries")).toBeVisible();
		await expect.element(link()).not.toBeInTheDocument();
	});

	// Tests that the old floating Authors and Contact buttons are gone.
	it("no longer shows the Authors and Contact buttons", async () => {
		await render(StudentPage);
		await expect
			.element(page.getByRole("button", { name: "Authors" }))
			.not.toBeInTheDocument();
		await expect
			.element(page.getByRole("button", { name: "Contact" }))
			.not.toBeInTheDocument();
	});
});

describe("PDF export button", () => {
	// Tests that the button asks the run to export, and that the run does the work.
	it("asks the run store to export the transcript", async () => {
		await render(StudentPage);
		await exportButton().click();

		expect(run.exportPdf).toHaveBeenCalledOnce();
	});

	// Tests that the button shows an export in progress and cannot be pressed again.
	it("shows an export in progress and disables the button", async () => {
		run.isExporting = true;
		await render(StudentPage);

		await expect
			.element(page.getByRole("button", { name: "Exporting…" }))
			.toBeDisabled();
	});

	// Tests that export is unavailable without a run.
	it("disables export when there is no run", async () => {
		session.clearRun();
		await render(StudentPage);
		await expect.element(exportButton()).toBeDisabled();
	});

	// Tests that hovering the button loads the PDF code ahead of time.
	it("preloads the PDF code when the button is hovered", async () => {
		await render(StudentPage);
		await exportButton().hover();

		expect(run.preloadPdf).toHaveBeenCalled();
	});
});
