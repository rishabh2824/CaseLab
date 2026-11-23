import { v } from "convex/values";
import { query } from "./_generated/server";
import { deleteAuthUser } from "./auth";
import { deleteCaseUnchecked } from "./cases";
import { getAdminByEmail, normalizeEmail } from "./model/adminLookup";
import { adminQuery, lookupAdmin, superAdminMutation } from "./model/functions";
import { appError, ERROR_CODE } from "./shared/errors";
import { adminRole } from "./shared/validators";

// Returns the signed-in admin's basic profile, or null for anonymous and non-admin callers.
export const viewer = query({
	args: {},
	handler: async (ctx) => {
		const { admin } = await lookupAdmin(ctx);
		if (!admin) return null;

		return {
			_id: admin._id,
			email: admin.email,
			name: admin.name,
			role: admin.role,
		};
	},
});

// Lists every admin on the roster, sorted by email.
export const listAll = adminQuery({
	args: {},
	handler: async (ctx) => {
		const admins = await ctx.db.query("admins").collect();
		return admins.sort((a, b) => a.email.localeCompare(b.email));
	},
});

// Creates a new admin from a normalized email, rejecting blank names and blank or duplicate emails (super admins only).
export const create = superAdminMutation({
	args: { email: v.string(), name: v.string(), role: adminRole },
	handler: async (ctx, args) => {
		const email = normalizeEmail(args.email);
		if (!email)
			throw appError(ERROR_CODE.INVALID_ADMIN, "An admin email is required.");
		const name = args.name.trim();
		if (!name)
			throw appError(ERROR_CODE.INVALID_ADMIN, "An admin name is required.");
		if (await getAdminByEmail(ctx, email)) {
			throw appError(
				ERROR_CODE.INVALID_ADMIN,
				"An admin with this email already exists.",
			);
		}
		const _id = await ctx.db.insert("admins", { email, name, role: args.role });
		return { _id, email, name, role: args.role };
	},
});

// Deletes an admin along with the cases they own and their sign-in (sessions, accounts and user); super admins only.
export const deleteWithCascade = superAdminMutation({
	args: { adminId: v.id("admins") },
	handler: async (ctx, { adminId }) => {
		const admin = await ctx.db.get("admins", adminId);
		if (!admin) throw appError(ERROR_CODE.ADMIN_NOT_FOUND, "Admin not found.");
		if (admin.role === "super")
			throw appError(
				ERROR_CODE.INVALID_ADMIN,
				"Super admins cannot be deleted.",
			);

		const ownedCases = await ctx.db
			.query("cases")
			.withIndex("by_owner", (q) => q.eq("ownerAdminId", adminId))
			.collect();
		for (const c of ownedCases) await deleteCaseUnchecked(ctx, c._id);

		const collaboratingElsewhere = await ctx.db
			.query("collaborators")
			.withIndex("by_admin", (q) => q.eq("adminId", adminId))
			.collect();
		for (const row of collaboratingElsewhere)
			await ctx.db.delete("collaborators", row._id);

		await ctx.db.delete("admins", adminId);
		await deleteAuthUser(ctx, admin.email);

		return { casesDeleted: ownedCases.length };
	},
});
