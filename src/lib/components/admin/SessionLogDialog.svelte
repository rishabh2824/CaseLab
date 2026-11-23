<script lang="ts">
import { Dialog } from "bits-ui";
import { useQuery } from "convex-svelte";
import { api } from "#convex/api.js";
import type { Id } from "#convex/dataModel.js";
import { buttonClass } from "#lib/components/ui/Button.svelte";
import { getErrorMessage } from "#lib/errors.js";
import { formatClock, formatDate } from "#lib/format.js";

type Props = {
	// The session to show; null keeps the dialog closed and fetches nothing.
	runId: Id<"runs"> | null;
	onClose: () => void;
};

let { runId, onClose }: Props = $props();

// The chat history is only fetched while the dialog is open.
const logQuery = useQuery(api.sessions.get, () => (runId ? { runId } : "skip"));
const log = $derived(logQuery.data);
</script>

<!-- Only closing comes from inside the dialog (Close, Escape, the overlay); opening is the runId prop. -->
<Dialog.Root open={runId !== null} onOpenChange={onClose}>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-50 bg-ink/40 data-[state=closed]:hidden" />
		<Dialog.Content
			class="fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-line bg-white shadow-soft data-[state=closed]:hidden"
		>
			<div class="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
				<div>
					<Dialog.Title class="font-display text-lg font-semibold text-ink">
						{log?.caseName ?? "Session log"}
					</Dialog.Title>
					{#if log}
						<Dialog.Description class="mt-1 text-sm text-stone">
							Started {formatDate(log.startedAt)} at {formatClock(log.startedAt)}
						</Dialog.Description>
					{/if}
				</div>
				<Dialog.Close class={buttonClass("outline", "sm")}>Close</Dialog.Close>
			</div>

			<div class="overflow-y-auto px-6 py-5">
				{#if logQuery.isLoading}
					<p class="text-sm text-stone">Loading session…</p>
				{:else if logQuery.error}
					<p class="text-sm text-brand">
						{getErrorMessage(logQuery.error, "Failed to load this session.")}
					</p>
				{:else if log && log.personas.length === 0}
					<p class="text-sm text-stone">The student sent no messages in this session.</p>
				{:else if log}
					<div class="flex flex-col gap-8">
						{#each log.personas as persona (persona.id)}
							<section>
								<h3 class="font-display text-base font-semibold text-ink">
									{persona.name}
									<span class="font-body text-sm font-normal text-stone">— {persona.role}</span>
								</h3>
								<ol class="mt-3 flex flex-col gap-3">
									{#each persona.messages as message, i (i)}
										<li
											class={[
												"rounded-xl px-4 py-3 text-sm leading-6",
												message.role === "user" ? "bg-brand-tint" : "bg-cream",
											]}
										>
											<p class="font-mono text-[11px] uppercase tracking-[0.14em] text-stone-soft">
												{message.role === "user" ? "Student" : persona.name} · {formatClock(message.sentAt)}
											</p>
											<p class="mt-1 whitespace-pre-wrap text-ink-soft">{message.content}</p>
										</li>
									{/each}
								</ol>
							</section>
						{/each}
					</div>
				{/if}
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
