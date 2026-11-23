export type Availability = {
	available: boolean;
	// Whole minutes left, rounded up so a persona that is still available never shows "0 min"; null when it never expires.
	expiresIn: number | null;
};

// Computes whether a persona is still available, and how long until it expires. Personas only exist once unlocked, so the only way to become unavailable is to expire. Times are in milliseconds on one shared timeline: the server passes epoch timestamps, the browser passes time since the run started.
export function personaAvailability(
	availabilityMinutes: number | null,
	availableAt: number,
	now: number,
): Availability {
	if (availabilityMinutes === null) return { available: true, expiresIn: null };
	const remainingMs = availableAt + availabilityMinutes * 60_000 - now;
	if (remainingMs <= 0) return { available: false, expiresIn: 0 };
	return { available: true, expiresIn: Math.ceil(remainingMs / 60_000) };
}
