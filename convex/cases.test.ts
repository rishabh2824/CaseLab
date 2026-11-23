import { describe, expect, it } from "vitest";
import {
	casePayload,
	newTestConvex,
	withAdmin,
	withStranger,
} from "../tests/support/convexHelpers";
import {
	caseStructure,
	personaPayload,
	referralEdge,
	uniqueAccessCode,
} from "../tests/support/factories";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

type T = ReturnType<typeof newTestConvex>;

// Inserts a case owned by the given admin, optionally flagged as a template.
async function seedCase(
	t: T,
	ownerAdminId: Id<"admins">,
	overrides: { name?: string; isTemplate?: boolean } = {},
) {
	return await t.run((ctx) =>
		ctx.db.insert("cases", {
			name: overrides.name ?? "Template Case",
			brief: "A brief.",
			commonInformation: "",
			accessCode: uniqueAccessCode(),
			ownerAdminId,
			isTemplate: overrides.isTemplate ?? false,
			structure: caseStructure(),
		}),
	);
}

describe("cases.listTemplates", () => {
	// Tests that a regular admin sees their own cases plus every flagged template, once each, sorted, with just an id and a name.
	it("lists the caller's own cases and all templates, sorted, without access codes", async () => {
		const t = newTestConvex();
		const owner = await withAdmin(t, { email: "owner@test.caselab.invalid" });
		const other = await withAdmin(t, { email: "other@test.caselab.invalid" });
		const zed = await seedCase(t, owner.adminId, {
			name: "Zed",
			isTemplate: true,
		});
		const alpha = await seedCase(t, other.adminId, {
			name: "Alpha",
			isTemplate: true,
		});
		const mine = await seedCase(t, other.adminId, { name: "Mine" });
		await seedCase(t, owner.adminId, { name: "Private" });

		const choices = await other.asUser.query(api.cases.listTemplates, {});
		expect(choices).toEqual([
			{ _id: alpha, name: "Alpha" },
			{ _id: mine, name: "Mine" },
			{ _id: zed, name: "Zed" },
		]);
	});
});

describe("cases.getTemplate", () => {
	// Tests that any admin can load a template, and that its access code and owner are withheld.
	it("returns a template to an admin who does not own it, without its access code or owner", async () => {
		const t = newTestConvex();
		const owner = await withAdmin(t, { email: "owner@test.caselab.invalid" });
		const other = await withAdmin(t, { email: "other@test.caselab.invalid" });
		const caseId = await seedCase(t, owner.adminId, { isTemplate: true });

		const template = await other.asUser.query(api.cases.getTemplate, {
			caseId,
		});
		expect(template._id).toBe(caseId);
		expect(template.name).toBe("Template Case");
		expect(template).not.toHaveProperty("accessCode");
		expect(template).not.toHaveProperty("ownerAdminId");
	});

	// Tests that a case the caller can edit loads without being flagged.
	it("returns a case the caller owns even when it is not a template", async () => {
		const t = newTestConvex();
		const { asUser, adminId } = await withAdmin(t);
		const caseId = await seedCase(t, adminId);
		const template = await asUser.query(api.cases.getTemplate, { caseId });
		expect(template._id).toBe(caseId);
	});

	// Tests that another admin's unflagged case stays private.
	it("refuses a case that is neither a template nor the caller's", async () => {
		const t = newTestConvex();
		const owner = await withAdmin(t, { email: "owner@test.caselab.invalid" });
		const other = await withAdmin(t, { email: "other@test.caselab.invalid" });
		const caseId = await seedCase(t, owner.adminId);
		await expect(
			other.asUser.query(api.cases.getTemplate, { caseId }),
		).rejects.toThrow("You do not have access to this case.");
	});

	// Tests that a deleted case fails clearly.
	it("fails when the case was deleted", async () => {
		const t = newTestConvex();
		const { asUser, adminId } = await withAdmin(t);
		const caseId = await seedCase(t, adminId, { isTemplate: true });
		await t.run((ctx) => ctx.db.delete("cases", caseId));
		await expect(
			asUser.query(api.cases.getTemplate, { caseId }),
		).rejects.toThrow("Case not found.");
	});

	// Tests that someone who is not an admin cannot load a template.
	it("refuses a signed-in user who is not an admin", async () => {
		const t = newTestConvex();
		const owner = await withAdmin(t);
		const caseId = await seedCase(t, owner.adminId, { isTemplate: true });
		const stranger = await withStranger(t);
		await expect(
			stranger.query(api.cases.getTemplate, { caseId }),
		).rejects.toThrow("Your account is not authorized.");
	});
});

describe("cases.setTemplate", () => {
	// Tests that a super admin can switch the template flag on and off, and that listTemplates follows.
	it("lets a super admin toggle a case on and off", async () => {
		const t = newTestConvex();
		const owner = await withAdmin(t, { email: "owner@test.caselab.invalid" });
		const other = await withAdmin(t, { email: "other@test.caselab.invalid" });
		const boss = await withAdmin(t, {
			email: "boss@test.caselab.invalid",
			role: "super",
		});
		const caseId = await seedCase(t, owner.adminId);

		await boss.asUser.mutation(api.cases.setTemplate, {
			caseId,
			isTemplate: true,
		});
		expect(await other.asUser.query(api.cases.listTemplates, {})).toEqual([
			{ _id: caseId, name: "Template Case" },
		]);

		await boss.asUser.mutation(api.cases.setTemplate, {
			caseId,
			isTemplate: false,
		});
		expect(await other.asUser.query(api.cases.listTemplates, {})).toEqual([]);
	});

	// Tests that a regular admin, even the owner of the case, cannot change the flag.
	it("refuses a regular admin, even the owner of the case", async () => {
		const t = newTestConvex();
		const owner = await withAdmin(t);
		const caseId = await seedCase(t, owner.adminId);
		await expect(
			owner.asUser.mutation(api.cases.setTemplate, {
				caseId,
				isTemplate: true,
			}),
		).rejects.toThrow("Only a super admin can do this.");
		const stored = await t.run((ctx) => ctx.db.get("cases", caseId));
		expect(stored?.isTemplate).toBe(false);
	});

	// Tests that flagging a case that no longer exists fails clearly.
	it("fails for a case that does not exist", async () => {
		const t = newTestConvex();
		const boss = await withAdmin(t, { role: "super" });
		const caseId = await seedCase(t, boss.adminId);
		await t.run((ctx) => ctx.db.delete("cases", caseId));
		await expect(
			boss.asUser.mutation(api.cases.setTemplate, {
				caseId,
				isTemplate: true,
			}),
		).rejects.toThrow("Case not found.");
	});
});

describe("teaching notes access", () => {
	// Seeds a case that has a stored teaching notes file.
	async function seedWithNotes(t: T, ownerAdminId: Id<"admins">) {
		const caseId = await seedCase(t, ownerAdminId, { isTemplate: true });
		const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["n"])));
		await t.run((ctx) =>
			ctx.db.patch("cases", caseId, {
				teachingNotes: { storageId, fileName: "notes.pdf" },
			}),
		);
		return caseId;
	}

	// Tests that whoever can edit the case gets a download link, and an outsider is refused.
	it("gives the owner and a collaborator a download link, and refuses an outsider", async () => {
		const t = newTestConvex();
		const owner = await withAdmin(t, { email: "owner@test.caselab.invalid" });
		const helper = await withAdmin(t, { email: "helper@test.caselab.invalid" });
		const outsider = await withAdmin(t, {
			email: "outsider@test.caselab.invalid",
		});
		const caseId = await seedWithNotes(t, owner.adminId);
		await t.run((ctx) =>
			ctx.db.insert("collaborators", {
				caseId,
				adminId: helper.adminId,
				access: "edit",
			}),
		);

		const mine = await owner.asUser.query(api.cases.getForEdit, { caseId });
		const theirs = await helper.asUser.query(api.cases.getForEdit, { caseId });
		expect(mine.teachingNotesUrl).toEqual(expect.any(String));
		expect(theirs.teachingNotesUrl).toEqual(expect.any(String));
		await expect(
			outsider.asUser.query(api.cases.getForEdit, { caseId }),
		).rejects.toThrow("You do not have access to this case.");
	});

	// Tests that a case without notes reports no link.
	it("reports no link when the case has no notes", async () => {
		const t = newTestConvex();
		const { asUser, adminId } = await withAdmin(t);
		const caseId = await seedCase(t, adminId);
		const c = await asUser.query(api.cases.getForEdit, { caseId });
		expect(c.teachingNotesUrl).toBeNull();
	});

	// Tests that copying a template never exposes the notes, even to the owner.
	it("withholds the notes from getTemplate", async () => {
		const t = newTestConvex();
		const owner = await withAdmin(t, { email: "owner@test.caselab.invalid" });
		const other = await withAdmin(t, { email: "other@test.caselab.invalid" });
		const caseId = await seedWithNotes(t, owner.adminId);

		for (const admin of [owner, other]) {
			const template = await admin.asUser.query(api.cases.getTemplate, {
				caseId,
			});
			expect(template).not.toHaveProperty("teachingNotes");
		}
	});
});

describe("view-only collaborator through the public API", () => {
	// Tests that a viewer can open and copy the case, sees it flagged read-only, and cannot save or delete it.
	it("can read and copy the case but not update or delete it", async () => {
		const t = newTestConvex();
		const owner = await withAdmin(t, { email: "owner@test.caselab.invalid" });
		const viewer = await withAdmin(t, { email: "viewer@test.caselab.invalid" });
		const caseId = await seedCase(t, owner.adminId);
		await t.run((ctx) =>
			ctx.db.insert("collaborators", {
				caseId,
				adminId: viewer.adminId,
				access: "view",
			}),
		);

		const loaded = await viewer.asUser.query(api.cases.getForEdit, { caseId });
		expect(loaded.canEdit).toBe(false);
		expect(loaded.collaborators).toEqual([
			{ adminId: viewer.adminId, access: "view" },
		]);
		const ownerView = await owner.asUser.query(api.cases.getForEdit, {
			caseId,
		});
		expect(ownerView.canEdit).toBe(true);

		const copy = await viewer.asUser.query(api.cases.getTemplate, { caseId });
		expect(copy._id).toBe(caseId);

		await expect(
			viewer.asUser.mutation(api.cases.update, {
				caseId,
				name: "Changed",
				brief: "Brief",
				commonInformation: "",
				accessCode: uniqueAccessCode(),
				structure: {
					personas: [personaPayload("A")],
					referrals: [],
				},
				collaborators: [],
			}),
		).rejects.toThrow("You have view-only access to this case.");
		await expect(
			viewer.asUser.mutation(api.cases.deleteCase, { caseId }),
		).rejects.toThrow("You have view-only access to this case.");
	});
});

describe("cases.create", () => {
	// Tests that creating through the public API returns the new case id and makes the caller its owner.
	it("returns the new case id and records the caller as owner", async () => {
		const t = newTestConvex();
		const { asUser, adminId } = await withAdmin(t);
		const { caseId } = await asUser.mutation(api.cases.create, {
			name: "New Case",
			brief: "Brief",
			commonInformation: "",
			accessCode: uniqueAccessCode(),
			structure: {
				personas: [personaPayload("A")],
				referrals: [],
			},
			collaborators: [],
		});
		const stored = await t.run((ctx) => ctx.db.get("cases", caseId));
		expect(stored?.ownerAdminId).toBe(adminId);
		expect(stored?.isTemplate).toBe(false);
	});
});

describe("cases.update", () => {
	// Tests that editing a template keeps it a template.
	it("keeps the template flag when a case is edited", async () => {
		const t = newTestConvex();
		const { asUser, adminId } = await withAdmin(t);
		const caseId = await seedCase(t, adminId, { isTemplate: true });
		await asUser.mutation(api.cases.update, {
			caseId,
			name: "Renamed",
			brief: "Brief",
			commonInformation: "",
			accessCode: uniqueAccessCode(),
			structure: {
				personas: [personaPayload("A")],
				referrals: [],
			},
			collaborators: [],
		});
		const stored = await t.run((ctx) => ctx.db.get("cases", caseId));
		expect(stored?.name).toBe("Renamed");
		expect(stored?.isTemplate).toBe(true);
	});
});

describe("cases.listAll", () => {
	// Tests that the list used by the edit page reports the template flag of each case.
	it("reports whether each case is a template", async () => {
		const t = newTestConvex();
		const { asUser, adminId } = await withAdmin(t);
		await seedCase(t, adminId, { name: "A", isTemplate: true });
		await seedCase(t, adminId, { name: "B" });
		const list = await asUser.query(api.cases.listAll, {});
		expect(list.map((c) => [c.name, c.isTemplate])).toEqual([
			["A", true],
			["B", false],
		]);
	});
});

describe("a case that no longer exists", () => {
	// Tests that opening, saving over or deleting a deleted case each fail with a clear message instead of a crash.
	it("is refused by getForEdit, update and deleteCase with 'Case not found.'", async () => {
		const t = newTestConvex();
		const { asUser, adminId } = await withAdmin(t);
		const caseId = await seedCase(t, adminId);
		await t.run((ctx) => ctx.db.delete("cases", caseId));

		await expect(
			asUser.query(api.cases.getForEdit, { caseId }),
		).rejects.toThrow("Case not found.");
		await expect(
			asUser.mutation(api.cases.update, {
				caseId,
				name: "Renamed",
				brief: "Brief",
				commonInformation: "",
				accessCode: uniqueAccessCode(),
				structure: { personas: [personaPayload("A")], referrals: [] },
				collaborators: [],
			}),
		).rejects.toThrow("Case not found.");
		await expect(
			asUser.mutation(api.cases.deleteCase, { caseId }),
		).rejects.toThrow("Case not found.");
		expect(await t.run((ctx) => ctx.db.get("cases", caseId))).toBeNull();
	});
});

describe("saving a case with a broken graph or collaborator list", () => {
	// Tests that create refuses a payload whose structure cannot work, and nothing is stored.
	it.each([
		[
			"a referral to a persona that does not exist",
			{
				personas: [personaPayload("A")],
				referrals: [referralEdge("A", "ghost")],
			},
			/doesn't exist/,
		],
		[
			"a referral from a persona that does not exist",
			{
				personas: [personaPayload("A")],
				referrals: [referralEdge("ghost", "A")],
			},
			/doesn't exist/,
		],
		[
			"two personas with the same id",
			{ personas: [personaPayload("A"), personaPayload("A")], referrals: [] },
			/same id/,
		],
		[
			"the same referral twice",
			{
				personas: [personaPayload("A"), personaPayload("B")],
				referrals: [referralEdge("A", "B"), referralEdge("A", "B")],
			},
			/same pair/,
		],
		[
			"a loop of referrals",
			{
				personas: [personaPayload("A"), personaPayload("B")],
				referrals: [referralEdge("A", "B"), referralEdge("B", "A")],
			},
			/cycle/i,
		],
	] as const)("create refuses %s", async (_label, structure, message) => {
		const t = newTestConvex();
		const { asUser } = await withAdmin(t);
		await expect(
			asUser.mutation(
				api.cases.create,
				casePayload({
					personas: [...structure.personas],
					referrals: [...structure.referrals],
				}),
			),
		).rejects.toThrow(message);
		expect(await t.run((ctx) => ctx.db.query("cases").collect())).toEqual([]);
	});

	// Tests that update refuses the same, and leaves the stored case untouched.
	it("update refuses a dangling referral and keeps the stored structure", async () => {
		const t = newTestConvex();
		const { asUser, adminId } = await withAdmin(t);
		const caseId = await seedCase(t, adminId);
		const before = (await t.run((ctx) => ctx.db.get("cases", caseId)))!;
		await expect(
			asUser.mutation(api.cases.update, {
				caseId,
				...casePayload({
					personas: [personaPayload("A")],
					referrals: [referralEdge("A", "ghost")],
				}),
			}),
		).rejects.toThrow(/doesn't exist/);
		const after = (await t.run((ctx) => ctx.db.get("cases", caseId)))!;
		expect(after.structure).toEqual(before.structure);
	});

	// Tests that the owner cannot be added as a collaborator when creating a case.
	it("create refuses the caller as their own collaborator", async () => {
		const t = newTestConvex();
		const { asUser, adminId } = await withAdmin(t);
		await expect(
			asUser.mutation(
				api.cases.create,
				casePayload({ collaborators: [{ adminId, access: "edit" }] }),
			),
		).rejects.toThrow(/owner already has full access/);
	});

	// Tests that a super admin editing someone else's case is checked against the real owner, not themselves.
	it("update checks collaborators against the case's owner when a super admin edits it", async () => {
		const t = newTestConvex();
		const owner = await withAdmin(t, { email: "owner@test.caselab.invalid" });
		const superAdmin = await withAdmin(t, {
			email: "super@test.caselab.invalid",
			role: "super",
		});
		const caseId = await seedCase(t, owner.adminId);

		await expect(
			superAdmin.asUser.mutation(api.cases.update, {
				caseId,
				...casePayload({
					collaborators: [{ adminId: owner.adminId, access: "view" }],
				}),
			}),
		).rejects.toThrow(/owner already has full access/);

		// The super admin themselves is not the owner, so they may be listed.
		await superAdmin.asUser.mutation(api.cases.update, {
			caseId,
			...casePayload({
				collaborators: [{ adminId: superAdmin.adminId, access: "edit" }],
			}),
		});
	});
});
