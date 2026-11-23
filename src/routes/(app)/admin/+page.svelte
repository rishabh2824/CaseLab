<script lang="ts">
import { getViewerContext } from "#lib/adminViewer.js";
import ChoiceCard from "#lib/components/ui/ChoiceCard.svelte";
import PageHeader from "#lib/components/ui/PageHeader.svelte";

const viewer = getViewerContext();
</script>

<div class="px-6 py-10">
	<img
		src="/Chevron.webp"
		alt=""
		aria-hidden="true"
		class="pointer-events-none absolute -bottom-32 -right-32 z-0 w-[34rem] max-w-none select-none opacity-[0.14]"
	/>

	{#if viewer.isSuper}
		<a
			href="/admin/admins"
			class="fixed bottom-6 right-6 z-20 rounded-full border border-line bg-white px-6 py-3 text-sm font-semibold text-brand shadow-soft transition hover:border-brand hover:bg-brand-tint sm:bottom-auto sm:right-20 sm:top-12"
		>
			Manage admins
		</a>
	{/if}

	<div class="relative z-10 mx-auto flex min-h-[80vh] max-w-5xl flex-col justify-center">
		<PageHeader
			eyebrow="Admin Panel"
			title="Choose what you want to work on"
			description="Create a new simulation case from scratch, open an existing case for editing, or review past student sessions."
		/>

		<div class="mt-12 grid gap-6 md:grid-cols-2">
			<ChoiceCard
				href="/admin/cases/new"
				option="Option 1"
				title="Create New Case"
				description="Start a fresh case setup, define personas, referral logic, and upload files."
				cta="Open case builder"
			/>
			<ChoiceCard
				href="/admin/cases"
				tone="cream"
				option="Option 2"
				title="Edit Existing Case"
				description="Load an existing case and update its setup, personas, or supporting materials."
				cta="Open case list"
			/>
			<ChoiceCard
				href="/admin/sessions"
				option="Option 3"
				title="View Past Sessions"
				description="Read the chats students had in your cases over the last 90 days, or download them all."
				cta="Open session logs"
			/>
		</div>
	</div>
</div>
