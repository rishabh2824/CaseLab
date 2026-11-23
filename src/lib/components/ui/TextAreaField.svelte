<script lang="ts">
import FormField, { INPUT_CLASS } from "./FormField.svelte";

type Props = {
	label: string;
	help: string;
	id: string;
	value: string;
	rows?: number;
	required?: boolean;
	error?: string;
	placeholder?: string;
	// Called on every keystroke, after the value has been updated.
	oninput?: () => void;
};

let {
	label,
	help,
	id,
	value = $bindable(),
	rows = 3,
	required = false,
	error,
	placeholder,
	oninput,
}: Props = $props();
</script>

<FormField {label} {help} {id} {required} {error}>
	{#snippet children(field)}
		<textarea
			{...field}
			{id}
			{rows}
			{required}
			{placeholder}
			bind:value
			{oninput}
			class={INPUT_CLASS}
		></textarea>
	{/snippet}
</FormField>
