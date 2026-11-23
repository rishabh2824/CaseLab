import { strFromU8, unzipSync } from "fflate";
import { toast } from "svelte-sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { api } from "#convex/api.js";
import type { Id } from "#convex/dataModel.js";
import { downloadBlob } from "../../src/lib/download.js";
import { formatClock, formatDate } from "../../src/lib/format.js";
import SessionsPage from "../../src/routes/(app)/admin/sessions/+page.svelte";
import { convexFake } from "../support/convexFake.svelte.js";

vi.mock("../../src/lib/download.js", () => ({ downloadBlob: vi.fn() }));

const runId = (i: number) => `run-${String(i).padStart(6, "0")}` as Id<"runs">;
const startedAt = (i: number) => new Date(2026, 10, 14, 9, i).getTime();

// Builds n session rows, newest first, as the list query returns them.
const rows = (n: number) =>
	Array.from({ length: n }, (_, i) => ({
		runId: runId(i),
		caseName: i === 0 ? "Sterling Industries" : `Case ${i}`,
		startedAt: startedAt(i),
	}));

const button = (name: string) => page.getByRole("button", { name });

beforeEach(() => {
	vi.mocked(downloadBlob).mockReset();
});

describe("past sessions table", () => {
	// Tests that each row shows the session's date, start time and case.
	it("shows the date, start time and case of each session", async () => {
		convexFake.setPaginatedQuery(api.sessions.list, rows(1));
		await render(SessionsPage);

		const row = page.getByRole("row", { name: /Sterling Industries/ });
		await expect.element(row).toBeVisible();
		// Raw text: Intl puts a narrow no-break space before AM/PM, which the text matchers would normalise away.
		expect(row.element().textContent).toContain(formatDate(startedAt(0)));
		expect(row.element().textContent).toContain(formatClock(startedAt(0)));
	});

	// Tests that sessions come ten to a page, with Previous and Next moving between pages.
	it("pages through sessions ten at a time", async () => {
		convexFake.setPaginatedQuery(api.sessions.list, rows(12));
		await render(SessionsPage);

		await expect.element(page.getByText("Page 1")).toBeVisible();
		expect(page.getByRole("button", { name: "View" }).elements()).toHaveLength(
			10,
		);
		await expect.element(button("Previous")).toBeDisabled();

		await button("Next").click();
		await expect.element(page.getByText("Page 2")).toBeVisible();
		await expect.element(page.getByText("Case 11")).toBeVisible();
		await expect.element(page.getByText("Case 9")).not.toBeInTheDocument();
		await expect.element(button("Next")).toBeDisabled();

		await button("Previous").click();
		await expect.element(page.getByText("Case 9")).toBeVisible();
	});

	// Tests that going back and forward again reuses pages already loaded instead of loading more.
	it("moves forward through pages it already loaded", async () => {
		convexFake.setPaginatedQuery(api.sessions.list, rows(25));
		await render(SessionsPage);

		await button("Next").click();
		await button("Next").click();
		await expect.element(page.getByText("Case 24")).toBeVisible();
		await button("Previous").click();
		await button("Previous").click();
		await button("Next").click();

		await expect.element(page.getByText("Page 2")).toBeVisible();
		await expect.element(page.getByText("Case 10")).toBeVisible();
		await expect.element(page.getByText("Case 24")).not.toBeInTheDocument();
	});

	// Tests that pressing Escape closes the log dialog.
	it("closes the log dialog with Escape", async () => {
		convexFake.setPaginatedQuery(api.sessions.list, rows(1));
		await render(SessionsPage);

		await button("View").click();
		await expect.element(page.getByRole("dialog")).toBeVisible();
		await userEvent.keyboard("{Escape}");

		await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
	});

	// Tests that when the last page was exactly full, Next lands on an empty page and steps back to the last real one.
	it("steps back from an empty page after an exactly full last page", async () => {
		convexFake.setPaginatedQuery(api.sessions.list, rows(10));
		await render(SessionsPage);

		await button("Next").click();

		await expect.element(page.getByText("Page 1")).toBeVisible();
		await expect.element(page.getByText("Case 9")).toBeVisible();
		await expect.element(button("Next")).toBeDisabled();
	});

	// Tests that a list that fails to load shows an error instead of an empty table.
	it("shows an error when the sessions fail to load", async () => {
		convexFake.setPaginatedQuery(api.sessions.list, [], new Error("offline"));
		await render(SessionsPage);

		await expect
			.element(page.getByText("Failed to load sessions."))
			.toBeVisible();
		await expect
			.element(page.getByText("No sessions yet."))
			.not.toBeInTheDocument();
	});

	// Tests that an admin with no sessions sees an empty state and cannot download.
	it("shows an empty state and disables the download without sessions", async () => {
		convexFake.setPaginatedQuery(api.sessions.list, []);
		await render(SessionsPage);

		await expect.element(page.getByText("No sessions yet.")).toBeVisible();
		await expect.element(button("Download all (zip)")).toBeDisabled();
	});
});

describe("session log dialog", () => {
	// Tests that View opens the session's chat history in a dialog over the table.
	it("opens the chat history of the chosen session", async () => {
		convexFake.setPaginatedQuery(api.sessions.list, rows(1));
		convexFake.setQuery(
			api.sessions.get,
			{ runId: runId(0) },
			{
				data: {
					caseName: "Sterling Industries",
					startedAt: startedAt(0),
					personas: [
						{
							id: "A",
							name: "Mary Chen",
							role: "CFO",
							messages: [
								{ role: "user", content: "What's the budget?", sentAt: 0 },
								{ role: "assistant", content: "About $2M.", sentAt: 0 },
							],
						},
					],
				},
			},
		);
		await render(SessionsPage);
		await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();

		await button("View").click();

		const dialog = page.getByRole("dialog");
		await expect
			.element(dialog.getByRole("heading", { name: /Mary Chen/ }))
			.toBeVisible();
		await expect.element(dialog.getByText("What's the budget?")).toBeVisible();
		await expect.element(dialog.getByText("About $2M.")).toBeVisible();
		await dialog.getByRole("button", { name: "Close" }).click();
		await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
	});

	// Tests what the dialog shows while the history loads, when it fails, and when the student sent nothing.
	it.each([
		[{ isLoading: true }, "Loading session…"],
		[{ error: new Error("offline") }, "Failed to load this session."],
		[
			{
				data: {
					caseName: "Sterling Industries",
					startedAt: startedAt(0),
					personas: [],
				},
			},
			"The student sent no messages in this session.",
		],
	])("shows the right message for %o", async (state, text) => {
		convexFake.setPaginatedQuery(api.sessions.list, rows(1));
		convexFake.setQuery(api.sessions.get, { runId: runId(0) }, state);
		await render(SessionsPage);

		await button("View").click();

		await expect
			.element(page.getByRole("dialog").getByText(text))
			.toBeVisible();
	});
});

describe("download all", () => {
	// Tests that every session is fetched in batches and zipped as one PDF per session plus a CSV of all messages.
	it("downloads a zip with a PDF per session and a CSV of every message", async () => {
		convexFake.setPaginatedQuery(api.sessions.list, rows(1));
		const exportPage = convexFake.clientQuery(api.sessions.exportPage);
		const session = (i: number) => ({
			...rows(2)[i]!,
			personas: [
				{
					id: "A",
					name: "Mary Chen",
					role: "CFO",
					messages: [
						{
							role: "user" as const,
							content: `Question ${i}, "quoted"`,
							sentAt: 0,
						},
						{ role: "assistant" as const, content: `Answer ${i}`, sentAt: 0 },
					],
				},
			],
		});
		exportPage
			.mockResolvedValueOnce({
				page: [session(0)],
				isDone: false,
				continueCursor: "c1",
			})
			.mockResolvedValueOnce({
				page: [session(1)],
				isDone: true,
				continueCursor: "c2",
			});
		await render(SessionsPage);

		await button("Download all (zip)").click();

		await vi.waitFor(() => expect(downloadBlob).toHaveBeenCalledOnce());
		expect(
			exportPage.mock.calls.map(([args]) => args.paginationOpts.cursor),
		).toEqual([null, "c1"]);
		const [blob, filename] = vi.mocked(downloadBlob).mock.calls[0]!;
		expect(filename).toMatch(/^session-logs-\d{4}-\d{2}-\d{2}\.zip$/);
		const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
		expect(Object.keys(files).sort()).toEqual([
			"Case 1/2026-11-14_0901_000001.pdf",
			"Sterling Industries/2026-11-14_0900_000000.pdf",
			"messages.csv",
		]);
		const csv = strFromU8(files["messages.csv"]!);
		expect(csv).toContain('"Question 1, ""quoted"""');
		expect(csv).toContain('"Student","Question 0');
		expect(csv).toContain('"Mary Chen","Answer 0"');
		expect(csv.trim().split("\r\n")).toHaveLength(5);
		await expect.element(button("Download all (zip)")).toBeEnabled();
	});

	// Tests that a failed download says so and lets the admin try again.
	it("toasts and re-enables the button when the download fails", async () => {
		convexFake.setPaginatedQuery(api.sessions.list, rows(1));
		convexFake
			.clientQuery(api.sessions.exportPage)
			.mockRejectedValue(new Error("offline"));
		await render(SessionsPage);

		await button("Download all (zip)").click();

		await vi.waitFor(() =>
			expect(toast).toHaveBeenCalledWith(
				"Failed to download the session logs.",
			),
		);
		expect(downloadBlob).not.toHaveBeenCalled();
		await expect.element(button("Download all (zip)")).toBeEnabled();
	});
});
