import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import Composer from "../../../src/lib/components/student/Composer.svelte";
import type { RunStore } from "../../../src/lib/student/run.svelte.js";

const NOW = 1_000_000;

// The run-store members the composer reads.
type ComposerRun = Pick<
	RunStore,
	| "isSending"
	| "activePersonaAvailable"
	| "timeExpired"
	| "activeContact"
	| "failedMessage"
	| "replySentAt"
	| "replyDeliverAt"
	| "sendMessage"
>;

// Renders the composer with a reply in flight that was sent and is due at the given times.
async function renderSending(
	replySentAt: number | null,
	replyDeliverAt: number | null,
) {
	const run: ComposerRun = $state({
		isSending: true,
		activePersonaAvailable: true,
		timeExpired: false,
		activeContact: null,
		failedMessage: null,
		replySentAt,
		replyDeliverAt,
		sendMessage: vi.fn(async () => true),
	});
	const screen = await render(Composer, { run: run as RunStore });
	return { run, screen };
}

// The circle that fills as the reply comes in (the first circle is the faint track behind it).
const ring = () =>
	document.querySelectorAll<SVGCircleElement>(
		'svg[aria-label="Sending"] circle',
	)[1]!;

// The animation drawing the ring: how far along the circle it is at each keyframe, how long it takes, and how each stretch is eased.
function motion() {
	const animations = ring().getAnimations();
	expect(animations).toHaveLength(1);
	const effect = animations[0]!.effect as KeyframeEffect;
	const frames = effect.getKeyframes();
	const timing = effect.getTiming();
	return {
		offsets: frames.map((frame) => Number(frame.computedOffset)),
		dashOffsets: frames.map((frame) =>
			Number.parseFloat(String(frame.strokeDashoffset)),
		),
		easings: frames.map((frame) => frame.easing),
		duration: Number(timing.duration),
		easing: timing.easing,
	};
}

beforeEach(() => {
	// Only the clock the component reads is faked. The browser runs the animation on its own clock, so it stays real.
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
});

describe("sending ring without a response delay", () => {
	// Tests that the ring fills quickly to 90%, then crawls slowly towards 97% so it never looks finished early, all in one animation.
	it("fills to 90% over four seconds, then crawls to 97% over thirty more", async () => {
		await renderSending(NOW, null);

		const { offsets, dashOffsets, easings, duration } = motion();
		expect(dashOffsets).toEqual([100, 10, 3]);
		expect(offsets[1]).toBeCloseTo(4_000 / 34_000);
		expect(easings.slice(0, 2)).toEqual(["ease-out", "linear"]);
		expect(duration).toBe(34_000);
	});

	// Tests that a delay no longer than the quick fill uses the ordinary ring.
	it("treats a short delay like no delay", async () => {
		await renderSending(NOW, NOW + 4_000);

		expect(motion()).toMatchObject({
			dashOffsets: [100, 10, 3],
			duration: 34_000,
		});
	});

	// Tests that the animation is cancelled when the reply lands first.
	it("stops the animation when the reply arrives", async () => {
		const { run } = await renderSending(NOW, null);
		const firstRing = ring();
		expect(firstRing.getAnimations()).toHaveLength(1);

		run.isSending = false;
		await expect
			.element(page.getByLabelText("Sending"))
			.not.toBeInTheDocument();

		expect(firstRing.getAnimations()).toHaveLength(0);
	});
});

describe("sending ring for a delayed reply", () => {
	// Tests that a fresh delayed reply starts empty and fills evenly to 97% exactly when it is due.
	it("fills evenly over the whole delay", async () => {
		await renderSending(NOW, NOW + 30_000);

		expect(motion()).toMatchObject({
			dashOffsets: [100, 3],
			duration: 30_000,
			easing: "linear",
		});
	});

	// Tests that after a reload part-way through the delay the ring resumes from where it would have been.
	it("resumes part-way after a reload", async () => {
		await renderSending(NOW - 10_000, NOW + 10_000);

		expect(motion()).toMatchObject({
			dashOffsets: [51.5, 3],
			duration: 10_000,
			easing: "linear",
		});
	});

	// Tests that a reply already past its due time shows a nearly full ring at once.
	it("shows a nearly full ring once the reply is overdue", async () => {
		await renderSending(NOW - 30_000, NOW - 5_000);

		expect(motion()).toMatchObject({ dashOffsets: [3, 3], duration: 0 });
		expect(getComputedStyle(ring()).strokeDashoffset).toBe("3px");
	});
});
