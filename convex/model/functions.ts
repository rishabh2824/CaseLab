import {
	customCtx,
	customMutation,
	customQuery,
} from "convex-helpers/server/customFunctions";
import type { Doc } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { authComponent } from "../auth";
import { appError, ERROR_CODE } from "../shared/errors";
import { getAdminByEmail } from "./adminLookup";

// Looks up who is calling: whether they are signed in, and the admin they are on the roster, if any.
export async function lookupAdmin(ctx: QueryCtx | MutationCtx) {
	const user = await authComponent.safeGetAuthUser(ctx);
	const admin = user?.email ? await getAdminByEmail(ctx, user.email) : null;
	return { signedIn: Boolean(user?.email), admin };
}

// Returns the signed-in admin, throwing if the caller is anonymous or not on the roster.
async function requireCurrentAdmin(
	ctx: QueryCtx | MutationCtx,
): Promise<Doc<"admins">> {
	const { signedIn, admin } = await lookupAdmin(ctx);
	if (!signedIn) throw appError(ERROR_CODE.NOT_SIGNED_IN, "Not signed in.");
	if (!admin)
		throw appError(
			ERROR_CODE.NOT_AUTHORIZED,
			"Your account is not authorized.",
		);
	return admin;
}

// Returns the signed-in admin, throwing unless they are a super admin.
async function requireSuperAdmin(
	ctx: QueryCtx | MutationCtx,
): Promise<Doc<"admins">> {
	const admin = await requireCurrentAdmin(ctx);
	if (admin.role !== "super")
		throw appError(
			ERROR_CODE.SUPER_ADMIN_ONLY,
			"Only a super admin can do this.",
		);
	return admin;
}

// Defines a query that requires a signed-in admin, who is passed on the context.
export const adminQuery = customQuery(
	query,
	customCtx(async (ctx) => ({ admin: await requireCurrentAdmin(ctx) })),
);

// Defines a mutation that requires a signed-in admin, who is passed on the context.
export const adminMutation = customMutation(
	mutation,
	customCtx(async (ctx) => ({ admin: await requireCurrentAdmin(ctx) })),
);

// Defines a mutation that requires a super admin, who is passed on the context.
export const superAdminMutation = customMutation(
	mutation,
	customCtx(async (ctx) => ({ admin: await requireSuperAdmin(ctx) })),
);
