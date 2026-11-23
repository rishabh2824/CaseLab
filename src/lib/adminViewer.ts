import type { FunctionReturnType } from "convex/server";
import { createContext } from "svelte";
import type { api } from "#convex/api.js";

// The signed-in admin. Only available below the admin layout, which renders nothing until the admin is known, so it is never missing.
export type AdminViewer = {
	readonly admin: NonNullable<FunctionReturnType<typeof api.admins.viewer>>;
	readonly isSuper: boolean;
};

// Shares the signed-in admin with descendant components via Svelte context.
export const [getViewerContext, setViewerContext] =
	createContext<AdminViewer>();
