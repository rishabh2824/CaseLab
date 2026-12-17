<script lang="ts">
import { Popover } from "bits-ui";
import { onMount } from "svelte";
import ChatPanel from "#lib/components/student/ChatPanel.svelte";
import ContactList from "#lib/components/student/ContactList.svelte";
import SidePanel from "#lib/components/student/SidePanel.svelte";
import { HINT_CLASS } from "#lib/components/ui/Hint.svelte";
import { createRunStore } from "#lib/student/run.svelte.js";

const run = createRunStore();

onMount(() => {
	run.init();
});
</script>

<div class="min-h-dvh bg-parchment">
	<header class="relative border-b border-line bg-white">
		<div class="absolute inset-x-0 top-0 h-1 bg-brand" aria-hidden="true"></div>
		<div class="mx-auto flex max-w-7xl items-center justify-between gap-4 px-2 py-3.5">
			<div class="flex items-center gap-4">
				<img src="/ModifiedWSB.webp" alt="Wisconsin School of Business" class="h-10 w-auto" />
				<span class="hidden h-9 w-px bg-line sm:block" aria-hidden="true"></span>
				<div>
					<h1 class="font-display text-base font-semibold tracking-tight text-ink">Wisconsin Case Lab</h1>
					<p class="flex flex-wrap items-center gap-x-2.5 text-xs text-stone-soft">
						<span>{run.caseData?.name ?? 'Loading case…'}</span>
						{#if run.caseData?.about}
							<span class="h-3 w-px bg-line" aria-hidden="true"></span>
							<!-- A popover rather than a tooltip, so that a tap opens it on phones and tablets. -->
							<Popover.Root>
								<Popover.Trigger openOnHover openDelay={150} class={HINT_CLASS}>About this case</Popover.Trigger>
								<Popover.Portal>
									<Popover.Content
										aria-label="About this case"
										align="start"
										sideOffset={6}
										collisionPadding={8}
										class="z-50 max-h-(--bits-popover-content-available-height) max-w-xs overflow-y-auto rounded-lg bg-ink px-3 py-2 text-xs leading-relaxed text-white shadow-soft"
									>
										<p class="whitespace-pre-wrap wrap-break-word">{run.caseData.about}</p>
									</Popover.Content>
								</Popover.Portal>
							</Popover.Root>
						{/if}
					</p>
				</div>
			</div>
			<button
				type="button"
				disabled={!run.canExportPdf}
				onclick={() => run.exportPdf()}
				onpointerenter={() => run.preloadPdf()}
				onfocus={() => run.preloadPdf()}
				class="inline-flex items-center rounded-full border border-line bg-white px-4 py-2 font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-stone transition hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-50"
			>
				{run.isExporting ? 'Exporting…' : 'Export PDF'}
			</button>
		</div>
	</header>

	{#if run.loadError}
		<div class="mx-auto max-w-7xl px-6 pt-4">
			<p role="alert" class="rounded-2xl border border-brand/20 bg-brand-tint px-4 py-3 text-sm text-brand">
				{run.loadError}
			</p>
		</div>
	{/if}

	{#if run.timeExpired}
		<div class="mx-auto max-w-7xl px-6 pt-4">
			<p class="rounded-2xl border border-brand/20 bg-brand-tint px-4 py-3 text-sm text-brand">
				Your time is up. You can no longer send messages, but you can still review your conversations and export your transcript.
			</p>
		</div>
	{/if}

	<div class="mx-auto grid max-w-7xl gap-6 px-6 py-6 lg:grid-cols-[240px_minmax(0,1fr)_340px]">
		<aside class="space-y-6">
			<ContactList
				contacts={run.contacts}
				activeContactId={run.activeContactId}
				onSelect={(contactId) => run.selectContact(contactId)}
			/>

			<div>
				<h2 class="font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-stone-soft">Shared files</h2>
				<div class="mt-3 space-y-2 rounded-xl border border-line bg-white p-3 shadow-soft">
					{#if run.sharedFiles.length === 0}
						<p class="text-xs text-stone-soft">No shared files yet.</p>
					{:else}
						{#each run.sharedFiles as file (file.fileId)}
							<div>
								<a
									class="text-sm font-semibold text-ink underline decoration-ink/30 underline-offset-2 transition hover:decoration-ink"
									href={file.url}
									target="_blank"
									rel="noreferrer"
								>
									{file.fileName}
								</a>
							</div>
						{/each}
					{/if}
				</div>
			</div>
		</aside>

		<ChatPanel {run} />

		<SidePanel {run} />
	</div>

	<button
		type="button"
		onclick={() => run.endSimulation()}
		class="fixed bottom-6 left-6 rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white shadow-lg transition hover:bg-ink-soft"
	>
		End simulation
	</button>
</div>
