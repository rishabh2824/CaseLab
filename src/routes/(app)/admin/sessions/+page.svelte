<script lang="ts">
import { usePaginatedQuery } from "convex-svelte";
import { toast } from "svelte-sonner";
import { api } from "#convex/api.js";
import type { Id } from "#convex/dataModel.js";
import SessionLogDialog from "#lib/components/admin/SessionLogDialog.svelte";
import Button from "#lib/components/ui/Button.svelte";
import PageHeader from "#lib/components/ui/PageHeader.svelte";
import { getErrorMessage } from "#lib/errors.js";
import { formatClock, formatDate } from "#lib/format.js";

const PAGE_SIZE = 10;

const sessions = usePaginatedQuery(
	api.sessions.list,
	{},
	{ initialNumItems: PAGE_SIZE },
);
let pageIndex = $state(0);
const rows = $derived(
	sessions.results.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE),
);
const hasNext = $derived(
	sessions.results.length > (pageIndex + 1) * PAGE_SIZE ||
		sessions.status === "CanLoadMore",
);
// The session open in the log dialog, if any.
let openRunId = $state<Id<"runs"> | null>(null);
// How many sessions have been fetched for the zip, or null when no download is running.
let downloaded = $state<number | null>(null);

// A next page that turned out empty (the last page was exactly full) steps back to the last real page.
$effect(() => {
	if (pageIndex > 0 && rows.length === 0 && sessions.status === "Exhausted")
		pageIndex -= 1;
});

// Moves to the next page, loading it first if it hasn't been fetched yet.
function nextPage(): void {
	if (
		sessions.results.length < (pageIndex + 2) * PAGE_SIZE &&
		sessions.status === "CanLoadMore"
	)
		sessions.loadMore(PAGE_SIZE);
	pageIndex += 1;
}

// Downloads every session as a zip, loading the zip code only when needed.
async function downloadAll(): Promise<void> {
	downloaded = 0;
	try {
		const { downloadSessionsZip } = await import("#lib/admin/sessionZip.js");
		await downloadSessionsZip((count) => (downloaded = count));
	} catch (err) {
		toast(getErrorMessage(err, "Failed to download the session logs."));
	} finally {
		downloaded = null;
	}
}
</script>

<div class="px-6 py-10">
	<div class="relative z-10 mx-auto max-w-4xl">
		<div class="flex flex-wrap items-end justify-between gap-6">
			<PageHeader
				eyebrow="Admin Panel"
				title="Past sessions"
				description="Student sessions from the cases you can edit, newest first. Sessions are kept for 90 days."
			/>
			<Button
				variant="primary"
				onclick={downloadAll}
				disabled={downloaded !== null || sessions.results.length === 0}
			>
				{downloaded === null ? "Download all (zip)" : `Preparing ${downloaded}…`}
			</Button>
		</div>

		<div class="mt-10 overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
			{#if sessions.isLoading && rows.length === 0}
				<p class="p-5 text-sm text-stone">Loading sessions…</p>
			{:else if sessions.error}
				<p class="p-5 text-sm text-brand">
					{getErrorMessage(sessions.error, "Failed to load sessions.")}
				</p>
			{:else if rows.length === 0}
				<p class="p-5 text-sm text-stone">No sessions yet.</p>
			{:else}
				<table class="w-full text-left text-sm">
					<thead
						class="border-b border-line bg-cream font-mono text-[11px] uppercase tracking-[0.14em] text-stone-soft"
					>
						<tr>
							<th class="px-5 py-3 font-medium">Date</th>
							<th class="px-5 py-3 font-medium">Start time</th>
							<th class="px-5 py-3 font-medium">Case</th>
							<th class="px-5 py-3 font-medium"></th>
						</tr>
					</thead>
					<tbody class="divide-y divide-line-soft">
						{#each rows as session (session.runId)}
							<tr class="transition hover:bg-cream/60">
								<td class="px-5 py-3 font-medium text-ink">{formatDate(session.startedAt)}</td>
								<td class="px-5 py-3 text-stone">{formatClock(session.startedAt)}</td>
								<td class="px-5 py-3 text-stone">{session.caseName}</td>
								<td class="px-5 py-3 text-right">
									<button
										type="button"
										onclick={() => (openRunId = session.runId)}
										class="text-sm font-semibold text-brand transition hover:text-brand-dark"
									>
										View
									</button>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</div>

		<div class="mt-4 flex items-center justify-end gap-3">
			<Button size="sm" onclick={() => (pageIndex -= 1)} disabled={pageIndex === 0}>
				Previous
			</Button>
			<span class="text-sm text-stone">Page {pageIndex + 1}</span>
			<Button
				size="sm"
				onclick={nextPage}
				disabled={!hasNext || sessions.status === "LoadingMore"}
			>
				Next
			</Button>
		</div>
	</div>
</div>

<SessionLogDialog runId={openRunId} onClose={() => (openRunId = null)} />
