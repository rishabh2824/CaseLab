<script lang="ts">
import type { FileRefPayload } from "#lib/types.js";
import FormField, { INPUT_CLASS } from "./FormField.svelte";

type Props = {
	label: string;
	help: string;
	id: string;
	// The chosen file, or the saved reference for one chosen earlier.
	value: File | FileRefPayload | null | undefined;
	onChange: (file: File | null) => void;
	// Names a saved file, such as "Existing photo".
	existingLabel: string;
	accept?: string;
	required?: boolean;
	error?: string;
	// The button's colour, for sitting on a cream or a white card.
	tone?: "cream" | "white";
	// Where a saved file can be opened, shown as a link in place of its plain name.
	url?: string | null;
	// Shows a Remove button next to the current file, which calls this.
	onClear?: () => void;
};

let {
	label,
	help,
	id,
	value,
	onChange,
	existingLabel,
	accept,
	required = false,
	error,
	tone = "cream",
	url,
	onClear,
}: Props = $props();

// Hands the chosen file over and resets the input, so choosing the same file again still registers.
function handleChange(
	event: Event & { currentTarget: EventTarget & HTMLInputElement },
): void {
	onChange(event.currentTarget.files?.[0] ?? null);
	event.currentTarget.value = "";
}
</script>

<FormField {label} {help} {id} {required} {error}>
	{#snippet children(field)}
		<input
			{...field}
			{id}
			type="file"
			{accept}
			onchange={handleChange}
			class="{INPUT_CLASS} file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-ink {tone === 'white' ? 'file:bg-white' : 'file:bg-cream'}"
		/>
		{#if value}
			<p class="flex items-center gap-3 text-xs text-stone-soft">
				{#if value instanceof File}
					<span>Selected: {value.name}</span>
				{:else if url}
					<a
						href={url}
						target="_blank"
						rel="noreferrer"
						class="font-semibold text-ink underline decoration-ink/30 underline-offset-2 transition hover:decoration-ink"
					>
						{value.fileName}
					</a>
				{:else}
					<span>{existingLabel}: {value.fileName}</span>
				{/if}
				{#if onClear}
					<button
						type="button"
						aria-label="Remove {label.toLowerCase()}"
						onclick={onClear}
						class="font-semibold transition hover:text-brand"
					>
						Remove
					</button>
				{/if}
			</p>
		{/if}
	{/snippet}
</FormField>
