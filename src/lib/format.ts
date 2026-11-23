// Returns up to two upper-case initials from a persona's name, or 'NA' when there is none.
export const getPersonaInitials = (name: string | undefined | null) =>
	name
		? name
				.split(" ")
				.filter(Boolean)
				.slice(0, 2)
				// Empty parts were filtered out, so each has a first character.
				.map((part) => Array.from(part)[0]!.toUpperCase())
				.join("")
		: "NA";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const clockFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

// Formats a timestamp in milliseconds as a date in the viewer's locale and time zone, e.g. "Nov 14, 2026".
export const formatDate = (ms: number) => dateFormat.format(ms);

// Formats a timestamp in milliseconds as a time of day in the viewer's locale and time zone, e.g. "3:05 PM".
export const formatClock = (ms: number) => clockFormat.format(ms);

// Formats a number of seconds as MM:SS.
export function formatTime(totalSeconds: number): string {
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
