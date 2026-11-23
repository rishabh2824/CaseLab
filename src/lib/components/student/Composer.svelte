<script lang="ts">
import { tick } from "svelte";
import Button from "#lib/components/ui/Button.svelte";
import type { RunStore } from "#lib/student/run.svelte.js";
import { countWords, MAX_MESSAGE_WORDS } from "#shared/rules.js";

let { run }: { run: RunStore } = $props();

let inputValue = $state("");
let chatInputEl = $state<HTMLTextAreaElement | null>(null);

const wordCount = $derived(countWords(inputValue));
const overWordLimit = $derived(wordCount > MAX_MESSAGE_WORDS);
// Whether the box accepts typing: the contact is open and no reply is in flight.
const canType = $derived(run.activePersonaAvailable && !run.isSending);
const canSend = $derived(canType && inputValue.trim() !== "" && !overWordLimit);

// Focuses the composer whenever it becomes usable, once the DOM has enabled it.
$effect(() => {
	if (canType) tick().then(() => chatInputEl?.focus());
});

// The ring is a circle of path length 100, so a dash offset of N leaves (100 - N)% of it drawn.
const offsetAt = (percent: number): number => 100 - percent;
// An ordinary reply fills the ring to 90% in the few seconds it usually takes, then crawls on to 97% so the ring never looks finished before the reply lands.
const QUICK_PERCENT = 90;
const QUICK_MS = 4000;
const END_PERCENT = 97;
const CRAWL_MS = 30_000;

// Animates the sending ring. A reply held back by a response delay fills evenly to 97% by the time it is due, resuming part-way if the page was reloaded; any other reply fills quickly and then crawls. The animation is cancelled when the ring goes away.
function fillRing(
	sentAt: number | null,
	deliverAt: number | null,
): (ring: SVGCircleElement) => () => void {
	return (ring) => {
		const delayMs =
			sentAt !== null && deliverAt !== null ? deliverAt - sentAt : 0;
		let animation: Animation;
		if (deliverAt !== null && delayMs > QUICK_MS) {
			const remainingMs = Math.max(0, deliverAt - Date.now());
			const filled = Math.min(1, Math.max(0, 1 - remainingMs / delayMs));
			animation = ring.animate(
				[
					{ strokeDashoffset: offsetAt(END_PERCENT * filled) },
					{ strokeDashoffset: offsetAt(END_PERCENT) },
				],
				{ duration: remainingMs, easing: "linear", fill: "forwards" },
			);
		} else {
			animation = ring.animate(
				[
					{ strokeDashoffset: offsetAt(0), easing: "ease-out" },
					{
						strokeDashoffset: offsetAt(QUICK_PERCENT),
						offset: QUICK_MS / (QUICK_MS + CRAWL_MS),
						easing: "linear",
					},
					{ strokeDashoffset: offsetAt(END_PERCENT) },
				],
				{ duration: QUICK_MS + CRAWL_MS, fill: "forwards" },
			);
		}
		return () => animation.cancel();
	};
}

// Puts a message back in the box, ahead of anything typed since.
function restore(text: string): void {
	if (inputValue.includes(text)) return;
	inputValue = inputValue.trim() ? `${text}\n${inputValue}` : text;
}

// Sends the typed message unless it is over the word limit. The box clears at once and gets the message back if the server does not accept it.
async function handleSend(): Promise<void> {
	if (overWordLimit) return;
	const text = inputValue;
	inputValue = "";
	if (!(await run.sendMessage(text))) restore(text);
}
</script>

{#if run.failedMessage !== null}
	<div
		role="alert"
		class="mt-6 flex items-center justify-between gap-3 rounded-xl border border-brand/20 bg-brand-tint px-4 py-3 text-sm text-brand"
	>
		<p>Something went wrong generating a reply to “{run.failedMessage}”.</p>
		<Button size="sm" onclick={() => restore(run.failedMessage ?? "")}>
			Put it back in the box
		</Button>
	</div>
{/if}

<div class="mt-6 flex items-end gap-3 border-t border-line pt-4">
	<div class="flex-1">
		<textarea
			bind:this={chatInputEl}
			aria-label="Message"
			placeholder={run.timeExpired
				? "Time's up — messaging is disabled."
				: run.activeContact?.chatEnded
					? 'This conversation has ended.'
					: run.activePersonaAvailable
						? 'Type your message...'
						: 'This contact is no longer available.'}
			disabled={!canType}
			class="w-full resize-none rounded-xl border px-4 py-3 text-sm transition focus:outline-none focus:ring-4 {overWordLimit
				? 'border-brand focus:border-brand focus:ring-brand/12'
				: 'border-line focus:border-brand focus:ring-brand/12'} {run.activePersonaAvailable
				? 'bg-white text-ink-soft'
				: 'bg-cream text-stone-soft'}"
			rows="2"
			bind:value={inputValue}
			onkeydown={(event) => {
				if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
					event.preventDefault()
					handleSend()
				}
			}}
		></textarea>
		<p class="mt-1 text-right text-xs {overWordLimit ? 'text-brand' : 'text-stone-soft'}">
			{wordCount}/{MAX_MESSAGE_WORDS} words
		</p>
	</div>
	<button
		type="button"
		disabled={!canSend}
		onmousedown={(event) => event.preventDefault()}
		onclick={handleSend}
		class="rounded-xl px-5 py-3 text-sm font-semibold shadow-sm transition {!canSend
			? 'cursor-not-allowed bg-line-soft text-stone'
			: 'bg-brand text-white hover:brightness-95'}"
	>
		{#if run.isSending}
			<svg viewBox="0 0 24 24" class="size-5 -rotate-90" fill="none" stroke="currentColor" stroke-width="3" role="status" aria-label="Sending">
				<circle cx="12" cy="12" r="9" stroke-opacity="0.25" />
				<circle
					{@attach fillRing(run.replySentAt, run.replyDeliverAt)}
					cx="12"
					cy="12"
					r="9"
					pathLength="100"
					stroke-dasharray="100"
					stroke-dashoffset="100"
					stroke-linecap="round"
				/>
			</svg>
		{:else}
			Send
		{/if}
	</button>
</div>
