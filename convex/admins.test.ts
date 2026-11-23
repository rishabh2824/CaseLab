import { describe, expect, it } from "vitest";
import {
	makeAdmin,
	newTestConvex,
	withAdmin,
	withStranger,
} from "../tests/support/convexHelpers";
import { api, components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

describe("requireCurrentAdmin / requireSuperAdmin (via api/admins.ts)", () => {
	// Tests that an unauthenticated caller is rejected.
	it("rejects an unauthenticated caller", async () => {
		const t = newTestConvex();
		await expect(t.query(api.admins.listAll, {})).rejects.toThrow(
			"Not signed in.",
		);
	});

	// Tests that a signed-in Google user with no matching admins row is rejected.
	it("rejects a signed-in Google user with no matching admins row", async () => {
		const t = newTestConvex();
		const asStranger = await withStranger(t, "stranger@test.caselab.invalid");
		await expect(asStranger.query(api.admins.listAll, {})).rejects.toThrow(
			"Your account is not authorized.",
		);
	});

	// Tests that any signed-in admin can list the roster.
	it("allows any signed-in admin to list the roster", async () => {
		const t = newTestConvex();
		const { asUser } = await withAdmin(t, { role: "admin" });
		await withAdmin(t, { email: "b@test.caselab.invalid", role: "admin" });
		const admins = await asUser.query(api.admins.listAll, {});
		expect(admins).toHaveLength(2);
	});

	// Tests that a super admin can create another admin.
	it("allows a super admin to create another admin", async () => {
		const t = newTestConvex();
		const { asUser } = await withAdmin(t, { role: "super" });
		const created = await asUser.mutation(api.admins.create, {
			name: "Test Admin",
			email: "new@test.caselab.invalid",
			role: "admin",
		});
		expect(created.email).toBe("new@test.caselab.invalid");
	});

	// Tests that creating an admin without a name is rejected.
	it("rejects creating an admin with a blank name", async () => {
		const t = newTestConvex();
		const { asUser } = await withAdmin(t, { role: "super" });
		await expect(
			asUser.mutation(api.admins.create, {
				name: "   ",
				email: "blank@test.caselab.invalid",
				role: "admin",
			}),
		).rejects.toThrow("An admin name is required.");
	});

	// Tests that creating an admin with a duplicate email is rejected.
	it("rejects creating a duplicate email", async () => {
		const t = newTestConvex();
		const { asUser } = await withAdmin(t, { role: "super" });
		await withAdmin(t, { email: "dup@test.caselab.invalid" });
		await expect(
			asUser.mutation(api.admins.create, {
				name: "Test Admin",
				email: "dup@test.caselab.invalid",
				role: "admin",
			}),
		).rejects.toThrow("An admin with this email already exists.");
	});
});

describe("deleteAdminWithCascade (via api/admins.ts:deleteWithCascade)", () => {
	async function seedCase(
		t: ReturnType<typeof newTestConvex>,
		ownerAdminId: string,
	) {
		return await t.run((ctx) =>
			ctx.db.insert("cases", {
				commonInformation: "",
				isTemplate: false,
				name: "Case",
				brief: "Brief",
				accessCode: "seedcode",
				ownerAdminId: ownerAdminId as Id<"admins">,
				structure: { personas: [], referrals: [] },
			}),
		);
	}

	// Tests that deleting an admin removes their owned cases that have no collaborators.
	it("deletes an owned case with no collaborators", async () => {
		const t = newTestConvex();
		const { asUser } = await withAdmin(t, { role: "super" });
		const { adminId: ownerId } = await withAdmin(t, {
			email: "owner@test.caselab.invalid",
		});
		const caseId = await seedCase(t, ownerId);

		const result = await asUser.mutation(api.admins.deleteWithCascade, {
			adminId: ownerId,
		});
		expect(result).toEqual({ casesDeleted: 1 });
		expect(await t.run((ctx) => ctx.db.get("cases", caseId))).toBeNull();
	});

	// Tests that deleting an admin deletes their shared cases too, and removes the collaborator rows.
	it("deletes an owned case even when it has collaborators", async () => {
		const t = newTestConvex();
		const { asUser } = await withAdmin(t, { role: "super" });
		const { adminId: ownerId } = await withAdmin(t, {
			email: "owner@test.caselab.invalid",
		});
		const { adminId: collabId } = await withAdmin(t, {
			email: "collab@test.caselab.invalid",
		});
		const caseId = await seedCase(t, ownerId);
		await t.run((ctx) =>
			ctx.db.insert("collaborators", {
				caseId,
				adminId: collabId,
				access: "edit",
			}),
		);

		const result = await asUser.mutation(api.admins.deleteWithCascade, {
			adminId: ownerId,
		});
		expect(result).toEqual({ casesDeleted: 1 });

		expect(await t.run((ctx) => ctx.db.get("cases", caseId))).toBeNull();
		const remainingCollaborators = await t.run((ctx) =>
			ctx.db
				.query("collaborators")
				.withIndex("by_case_and_admin", (q) => q.eq("caseId", caseId))
				.collect(),
		);
		expect(remainingCollaborators).toHaveLength(0);
	});

	// Tests that deleting an admin cascades through a case with a live run instead of refusing.
	it("cascades through a case with a live run instead of refusing the whole operation", async () => {
		const t = newTestConvex();
		const { asUser } = await withAdmin(t, { role: "super" });
		const { adminId: ownerId } = await withAdmin(t, {
			email: "owner@test.caselab.invalid",
		});
		const liveCaseId = await seedCase(t, ownerId);
		await t.run((ctx) =>
			ctx.db.insert("runs", {
				caseId: liveCaseId,
				expiresAt: Date.now() + 1_000_000,
				unlockedAt: {},
				sharedFiles: [],
				personas: {},
			}),
		);

		const result = await asUser.mutation(api.admins.deleteWithCascade, {
			adminId: ownerId,
		});
		expect(result).toEqual({ casesDeleted: 1 });
		expect(await t.run((ctx) => ctx.db.get("cases", liveCaseId))).toBeNull();
	});

	// Tests that deleting an admin removes their Better Auth user, sessions and accounts.
	it("removes the deleted admin's Better Auth user, sessions and accounts", async () => {
		const t = newTestConvex();
		const { asUser } = await withAdmin(t, { role: "super" });
		const { adminId: ownerId, email } = await withAdmin(t, {
			email: "owner@test.caselab.invalid",
		});
		const findUser = () =>
			t.run((ctx) =>
				ctx.runQuery(components.betterAuth.adapter.findMany, {
					model: "user",
					where: [{ field: "email", value: email }],
					paginationOpts: { numItems: 1, cursor: null },
				}),
			);
		const user = (await findUser()).page[0];
		expect(user).toBeTruthy();

		await asUser.mutation(api.admins.deleteWithCascade, {
			adminId: ownerId,
		});

		expect((await findUser()).page).toHaveLength(0);
		for (const model of ["session", "account"] as const) {
			const rows = await t.run((ctx) =>
				ctx.runQuery(components.betterAuth.adapter.findMany, {
					model,
					where: [{ field: "userId", value: user._id }],
					paginationOpts: { numItems: 10, cursor: null },
				}),
			);
			expect(rows.page).toHaveLength(0);
		}
	});

	// Tests that an admin who was added to the roster but never signed in can still be deleted.
	it("deletes an admin who never signed in", async () => {
		const t = newTestConvex();
		const { asUser } = await withAdmin(t, { role: "super" });
		const neverSignedIn = await makeAdmin(t);

		await expect(
			asUser.mutation(api.admins.deleteWithCascade, {
				adminId: neverSignedIn._id,
			}),
		).resolves.toEqual({ casesDeleted: 0 });
		expect(
			await t.run((ctx) => ctx.db.get("admins", neverSignedIn._id)),
		).toBeNull();
	});

	// Tests that deleting an admin who is already gone fails clearly.
	it("fails for an admin that no longer exists", async () => {
		const t = newTestConvex();
		const { asUser } = await withAdmin(t, { role: "super" });
		const gone = await makeAdmin(t);
		await t.run((ctx) => ctx.db.delete("admins", gone._id));

		await expect(
			asUser.mutation(api.admins.deleteWithCascade, { adminId: gone._id }),
		).rejects.toThrow("Admin not found.");
	});
});
