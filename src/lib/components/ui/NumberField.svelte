<script lang="ts">
import { numberInputValue } from "#lib/case/draft.js";
import FormField, { INPUT_CLASS } from "./FormField.svelte";

type Props = {
	label: string;
	help: string;
	id: string;
	// Null while the box is blank. A value that is not a number is kept as NaN, so validation sees what was typed.
	value: number | null;
	min?: number;
	max?: number;
	error?: string;
	placeholder?: string;
	// Called on every keystroke, before the value is updated.
	oninput?: () => void;
};

let {
	label,
	help,
	id,
	value = $bindable(),
	min,
	max,
	error,
	placeholder,
	oninput,
}: Props = $props();
</script>

<FormField {label} {help} {id} {error}>
	{#snippet children(field)}
		<input
			{...field}
			{id}
			type="number"
			{min}
			{max}
			step="1"
			{placeholder}
			value={value ?? ''}
			oninput={(event) => {
				oninput?.();
				value = numberInputValue(event.currentTarget);
			}}
			class={INPUT_CLASS}
		/>
	{/snippet}
</FormField>
