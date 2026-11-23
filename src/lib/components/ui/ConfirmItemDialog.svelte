<script lang="ts" generics="T">
import { toast } from "svelte-sonner";
import { getErrorMessage } from "#lib/errors.js";
import ConfirmDialog from "./ConfirmDialog.svelte";

type Props = {
	// What is waiting on the answer. The dialog is open while this is set, and clears it when it closes.
	item: T | null;
	title: (item: T) => string;
	description: string | ((item: T) => string);
	// The button that goes ahead, and what it says while onConfirm runs. They default to a deletion.
	confirmLabel?: string;
	pendingLabel?: string;
	// Toasted when onConfirm throws and the error carries no message of its own.
	failureMessage?: string;
	onConfirm: (item: T) => unknown;
};

let {
	item = $bindable(),
	title,
	description,
	confirmLabel = "Delete",
	pendingLabel = "Deleting…",
	failureMessage = "Something went wrong. Please try again.",
	onConfirm,
}: Props = $props();

let isConfirming = $state(false);

// The description, worked out for the pending item when it depends on one.
const descriptionText = $derived(
	typeof description === "function"
		? item === null
			? undefined
			: description(item)
		: description,
);

// Goes ahead with the pending item and closes the dialog, showing a toast if that fails.
async function confirm(): Promise<void> {
	if (item === null) return;
	isConfirming = true;
	try {
		await onConfirm(item);
		item = null;
	} catch (err) {
		toast(getErrorMessage(err, failureMessage));
	} finally {
		isConfirming = false;
	}
}
</script>

<ConfirmDialog
	open={item !== null}
	onClose={() => (item = null)}
	title={item === null ? "" : title(item)}
	description={descriptionText}
	{confirmLabel}
	{pendingLabel}
	confirming={isConfirming}
	onConfirm={confirm}
/>
