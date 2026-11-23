import { describe, expect, it } from "vitest";
import {
	formatClock,
	formatDate,
	formatTime,
	getPersonaInitials,
} from "../src/lib/format.js";

describe("getPersonaInitials", () => {
	// Tests that a single-word name yields one initial.
	it("takes the first letter of a single word", () => {
		expect(getPersonaInitials("Mary")).toBe("M");
	});

	// Tests that a two-word name yields two initials.
	it("takes the first letter of each of two words", () => {
		expect(getPersonaInitials("Mary Smith")).toBe("MS");
	});

	// Tests that only the first two words contribute initials.
	it("takes only the first two words when there are three or more", () => {
		expect(getPersonaInitials("Mary Jane Smith")).toBe("MJ");
	});

	// Tests that missing or empty names yield the 'NA' placeholder.
	it.each([undefined, null, ""])("returns 'NA' for %j", (value) => {
		expect(getPersonaInitials(value)).toBe("NA");
	});

	// Tests that leading and repeated spaces do not produce blank initials.
	it("collapses leading and repeated spaces instead of producing a blank initial", () => {
		expect(getPersonaInitials("  Mary   Smith")).toBe("MS");
	});

	// Tests that a single-character name yields that character.
	it("handles a single-character name", () => {
		expect(getPersonaInitials("X")).toBe("X");
	});

	// Tests that an emoji initial is the whole code point, not half of a surrogate pair.
	it("keeps an emoji initial whole instead of splitting its surrogate pair", () => {
		expect(getPersonaInitials("👩‍⚕️ Doctor")).toBe("👩D");
		expect(getPersonaInitials("🙂")).toBe("🙂");
	});
});

describe("formatDate and formatClock", () => {
	// A local 3:05 pm on 14 November 2026.
	const moment = new Date(2026, 10, 14, 15, 5).getTime();

	// Tests that the date shows the day and year of the local date, without the time.
	it("formats the local date without the time", () => {
		expect(formatDate(moment)).toMatch(/14/);
		expect(formatDate(moment)).toMatch(/2026/);
		expect(formatDate(moment)).not.toMatch(/05/);
	});

	// Tests that the clock shows the local time of day, without the date.
	it("formats the local time of day without the date", () => {
		expect(formatClock(moment)).toMatch(/05/);
		expect(formatClock(moment)).not.toMatch(/2026/);
	});
});

describe("formatTime", () => {
	// Tests that seconds become minutes and seconds, each padded to two digits.
	it("pads minutes and seconds to two digits", () => {
		expect(formatTime(0)).toBe("00:00");
		expect(formatTime(65)).toBe("01:05");
		expect(formatTime(79)).toBe("01:19");
	});

	// Tests that minutes carry on past an hour rather than wrapping.
	it("keeps counting minutes past an hour", () => {
		expect(formatTime(3_725)).toBe("62:05");
	});
});
