import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { personaAvailability } from "./availability";

const MINUTE = 60_000;

describe("personaAvailability", () => {
	// Tests that a persona with no availability limit never expires.
	it("never expires when there is no limit", () => {
		expect(personaAvailability(null, 10 * MINUTE, 50 * MINUTE)).toEqual({
			available: true,
			expiresIn: null,
		});
	});

	// Tests that the minutes left count down from the unlock time plus the limit.
	it("counts the minutes left until the limit", () => {
		expect(personaAvailability(20, 10 * MINUTE, 15 * MINUTE)).toEqual({
			available: true,
			expiresIn: 15,
		});
	});

	// Tests that a partial minute still shows as one minute left, never zero.
	it("rounds a partial minute up so an available persona never shows zero minutes", () => {
		expect(personaAvailability(20, 10 * MINUTE, 30 * MINUTE - 1_000)).toEqual({
			available: true,
			expiresIn: 1,
		});
	});

	// Tests that the persona expires exactly when its limit is reached.
	it("expires exactly at the limit", () => {
		expect(personaAvailability(20, 10 * MINUTE, 30 * MINUTE)).toEqual({
			available: false,
			expiresIn: 0,
		});
		expect(personaAvailability(20, 10 * MINUTE, 31 * MINUTE)).toEqual({
			available: false,
			expiresIn: 0,
		});
	});

	// Tests that the result does not depend on where the timeline starts, so epoch timestamps and time since the run started agree.
	it("gives the same answer on any timeline", () => {
		const epoch = 1_700_000_000_000;
		expect(
			personaAvailability(5, epoch + 2 * MINUTE, epoch + 4 * MINUTE),
		).toEqual(personaAvailability(5, 2 * MINUTE, 4 * MINUTE));
	});

	// Tests that expiresIn is never negative and an unavailable persona has none left, for arbitrary inputs.
	it("invariants: expiresIn is never negative, and unavailable means expired", () => {
		fc.assert(
			fc.property(
				fc.nat(10_000_000),
				fc.nat(500),
				fc.nat(10_000_000),
				(availableAt, minutes, now) => {
					const result = personaAvailability(minutes, availableAt, now);
					if (result.expiresIn !== null)
						expect(result.expiresIn).toBeGreaterThanOrEqual(0);
					if (!result.available) expect(result.expiresIn).toBe(0);
					if (result.available) expect(result.expiresIn).toBeGreaterThan(0);
				},
			),
		);
	});
});
