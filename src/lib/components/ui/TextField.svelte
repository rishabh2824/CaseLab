<script lang="ts">
import FormField, { INPUT_CLASS } from "./FormField.svelte";

type Props = {
	label: string;
	help: string;
	id: string;
	value: string;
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
	required = false,
	error,
	placeholder,
	oninput,
}: Props = $props();
</script>

<FormField {label} {help} {id} {required} {error}>
	{#snippet children(field)}
		<input
			{...field}
			{id}
			type="text"
			{required}
			{placeholder}
			bind:value
			{oninput}
			class={INPUT_CLASS}
		/>
	{/snippet}
</FormField>
