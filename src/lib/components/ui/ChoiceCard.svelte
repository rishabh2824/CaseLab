<script lang="ts">
type Props = {
	href: string;
	// The small label above the title, such as "Option 1".
	option: string;
	title: string;
	description: string;
	// The call to action at the bottom, which gets an arrow.
	cta: string;
	// A white card is the main choice, a cream one the alternative.
	tone?: "white" | "cream";
};

let { href, option, title, description, cta, tone = "white" }: Props = $props();
</script>

<a
	{href}
	class="group rounded-3xl border border-line p-8 text-left shadow-soft transition hover:-translate-y-1 hover:border-brand hover:shadow-premium {tone === 'white' ? 'bg-white' : 'bg-cream'}"
>
	<p class="font-mono text-[11px] font-medium uppercase tracking-[0.18em] {tone === 'white' ? 'text-brand' : 'text-stone-soft'}">
		{option}
	</p>
	<h2 class="mt-4 font-display text-2xl font-semibold text-ink">{title}</h2>
	<p class="mt-3 text-sm leading-6 text-stone">{description}</p>
	<div
		class="mt-8 inline-flex items-center gap-1.5 text-sm font-semibold text-stone transition group-hover:gap-2.5 group-hover:text-brand"
	>
		{cta}
		<span aria-hidden="true">&rarr;</span>
	</div>
</a>
