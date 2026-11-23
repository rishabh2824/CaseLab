<script lang="ts">
import ChoiceCard from "#lib/components/ui/ChoiceCard.svelte";
import PageHeader from "#lib/components/ui/PageHeader.svelte";
</script>

<div class="px-6 py-10">
	<img
		src="/Chevron.webp"
		alt=""
		aria-hidden="true"
		class="pointer-events-none absolute -bottom-32 -right-32 z-0 w-[34rem] max-w-none select-none opacity-[0.14]"
	/>
	<div class="relative z-10 mx-auto flex min-h-[80vh] max-w-5xl flex-col justify-center">
		<PageHeader
			eyebrow="Create Case"
			title="How do you want to begin?"
			description="Start with a blank case builder or reuse an existing case as the base for a new one."
		/>

		<div class="mt-12 grid gap-6 md:grid-cols-2">
			<ChoiceCard
				href="/admin/cases/new/blank"
				option="Option 1"
				title="Start From Scratch"
				description="Open the empty case form and build everything from the ground up."
				cta="Open blank form"
			/>
			<ChoiceCard
				href="/admin/cases/new/template"
				tone="cream"
				option="Option 2"
				title="Use Existing Case As Template"
				description="Choose an existing case and preload its details into a new-case form."
				cta="Choose a case"
			/>
		</div>
	</div>
</div>
