import { type ObjectType, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { loadCaseForAccess, requireCaseAccess } from "./model/caseAccess";
import { listCases, listTemplateChoices } from "./model/caseLists";
import { requireStoredFiles, syncCaseFiles } from "./model/files";
import {
	adminMutation,
	adminQuery,
	superAdminMutation,
} from "./model/functions";
import { appError, ERROR_CODE } from "./shared/errors";
import {
	ACCESS_CODE_CONFLICT,
	getCaseIssues,
	normalizeAccessCode,
} from "./shared/rules";
import {
	type CaseStructure,
	type CollaboratorPayload,
	caseStructureValidator,
	collaboratorValidator,
	type FileRefPayload,
	fileRefValidator,
} from "./shared/validators";

export const casePayloadArgs = {
	name: v.string(),
	brief: v.string(),
	commonInformation: v.string(),
	duration: v.optional(v.number()),
	accessCode: v.string(),
	structure: caseStructureValidator,
	teachingNotes: v.optional(fileRefValidator),
	about: v.optional(v.string()),
	collaborators: v.array(collaboratorValidator),
};
export type CasePayload = ObjectType<typeof casePayloadArgs>;

// Deletes a case along with its file links and collaborators, without an access check, and schedules the deletion of its runs. Admin deletion cascades through this too.
export async function deleteCaseUnchecked(
	ctx: MutationCtx,
	caseId: Id<"cases">,
): Promise<void> {
	await syncCaseFiles(ctx, caseId, new Set());
	await replaceCollaborators(ctx, caseId, []);
	await ctx.db.delete("cases", caseId);
	await ctx.scheduler.runAfter(0, internal.runs.deleteRuns, { caseId });
}

// Trims the text a persona is shown by and each referral's condition.
function trimStructure({ personas, referrals }: CaseStructure): CaseStructure {
	return {
		personas: personas.map((persona) => ({
			...persona,
			name: persona.name.trim(),
			role: persona.role.trim(),
		})),
		referrals: referrals.map((referral) => ({
			...referral,
			conditions: referral.conditions.trim(),
		})),
	};
}

// Normalizes an access code and checks no other case uses it, allowing the case being edited to keep its own.
async function ensureAccessCodeFree(
	ctx: QueryCtx | MutationCtx,
	accessCode: string,
	excludeCaseId?: Id<"cases">,
): Promise<string> {
	const normalized = normalizeAccessCode(accessCode);
	const existing = await ctx.db
		.query("cases")
		.withIndex("by_access_code", (q) => q.eq("accessCode", normalized))
		.first();
	if (existing !== null && existing._id !== excludeCaseId) {
		throw appError(ERROR_CODE.ACCESS_CODE_TAKEN, ACCESS_CODE_CONFLICT);
	}
	return normalized;
}

// Syncs a case's collaborator rows to the given collaborators, keeping unchanged rows intact.
async function replaceCollaborators(
	ctx: MutationCtx,
	caseId: Id<"cases">,
	collaborators: CollaboratorPayload[],
): Promise<void> {
	const existing = await ctx.db
		.query("collaborators")
		.withIndex("by_case_and_admin", (q) => q.eq("caseId", caseId))
		.collect();
	const desired = new Map(collaborators.map((c) => [c.adminId, c.access]));
	const existingAdminIds = new Set(existing.map((row) => row.adminId));

	for (const row of existing) {
		const access = desired.get(row.adminId);
		if (access === undefined) await ctx.db.delete("collaborators", row._id);
		else if (row.access !== access)
			await ctx.db.patch("collaborators", row._id, { access });
	}
	for (const [adminId, access] of desired) {
		if (!existingAdminIds.has(adminId)) {
			await ctx.db.insert("collaborators", { caseId, adminId, access });
		}
	}
}

// Validates and normalizes a create/update payload into the fields and files to store. The owner is the admin the case belongs to, which for an update is not necessarily the caller.
async function resolveCasePayload(
	ctx: MutationCtx,
	payload: CasePayload,
	ownerAdminId: Id<"admins">,
	excludeCaseId?: Id<"cases">,
): Promise<{
	fields: {
		name: string;
		brief: string;
		commonInformation: string;
		accessCode: string;
		duration: number | undefined;
		structure: CaseStructure;
		teachingNotes: FileRefPayload | undefined;
		about: string | undefined;
	};
	storageIds: Set<Id<"_storage">>;
}> {
	const firstIssue = getCaseIssues({
		...payload,
		duration: payload.duration ?? null,
		ownerAdminId,
		personas: payload.structure.personas,
		referrals: payload.structure.referrals,
	})[0];
	if (firstIssue) throw appError(ERROR_CODE.INVALID_CASE, firstIssue.message);

	const accessCode = await ensureAccessCodeFree(
		ctx,
		payload.accessCode,
		excludeCaseId,
	);
	const storageIds = await requireStoredFiles(ctx, [
		payload.teachingNotes,
		...payload.structure.personas.flatMap((persona) => [
			persona.profilePhoto,
			...persona.files.map((entry) => entry.file),
		]),
	]);
	return {
		fields: {
			name: payload.name.trim(),
			brief: payload.brief.trim(),
			commonInformation: payload.commonInformation.trim(),
			accessCode,
			duration: payload.duration,
			structure: trimStructure(payload.structure),
			teachingNotes: payload.teachingNotes,
			about: payload.about?.trim() || undefined,
		},
		storageIds,
	};
}

// Lists the cases the caller can copy as a template: their own plus every case flagged as a template, by id and name only.
export const listTemplates = adminQuery({
	args: {},
	handler: async (ctx) => {
		return await listTemplateChoices(ctx, ctx.admin);
	},
});

// Loads a case to copy as a template, without its access code, owner or teaching notes. Allowed for flagged templates and for cases the caller can access.
export const getTemplate = adminQuery({
	args: { caseId: v.id("cases") },
	handler: async (ctx, { caseId }) => {
		const c = await ctx.db.get("cases", caseId);
		if (!c) throw appError(ERROR_CODE.CASE_NOT_FOUND, "Case not found.");
		if (!c.isTemplate) await requireCaseAccess(ctx, c, ctx.admin, "view");
		const {
			accessCode: _accessCode,
			ownerAdminId: _ownerAdminId,
			teachingNotes: _teachingNotes,
			...template
		} = c;
		return template;
	},
});

// Turns a case's template flag on or off; super admins only.
export const setTemplate = superAdminMutation({
	args: { caseId: v.id("cases"), isTemplate: v.boolean() },
	handler: async (ctx, { caseId, isTemplate }) => {
		if (!(await ctx.db.get("cases", caseId)))
			throw appError(ERROR_CODE.CASE_NOT_FOUND, "Case not found.");
		await ctx.db.patch("cases", caseId, { isTemplate });
	},
});

// Loads a case the caller can see, plus its collaborators and whether the caller may edit it, for the case form.
export const getForEdit = adminQuery({
	args: { caseId: v.id("cases") },
	handler: async (ctx, { caseId }) => {
		const c = await ctx.db.get("cases", caseId);
		if (!c) throw appError(ERROR_CODE.CASE_NOT_FOUND, "Case not found.");
		const access = await requireCaseAccess(ctx, c, ctx.admin, "view");
		const collaboratorRows = await ctx.db
			.query("collaborators")
			.withIndex("by_case_and_admin", (q) => q.eq("caseId", c._id))
			.collect();
		return {
			...c,
			collaborators: collaboratorRows.map(({ adminId, access }) => ({
				adminId,
				access,
			})),
			canEdit: access === "edit",
			teachingNotesUrl: c.teachingNotes
				? await ctx.storage.getUrl(c.teachingNotes.storageId)
				: null,
		};
	},
});

// Lists the cases the calling admin can see.
export const listAll = adminQuery({
	args: {},
	handler: async (ctx) => {
		return await listCases(ctx, ctx.admin);
	},
});

// Deletes a case the caller has access to.
export const deleteCase = adminMutation({
	args: { caseId: v.id("cases") },
	handler: async (ctx, { caseId }) => {
		await loadCaseForAccess(ctx, caseId, ctx.admin);
		await deleteCaseUnchecked(ctx, caseId);
	},
});

// Creates a case owned by the calling admin, with its collaborators and file links, and returns its id.
export const create = adminMutation({
	args: casePayloadArgs,
	handler: async (ctx, payload) => {
		const { fields, storageIds } = await resolveCasePayload(
			ctx,
			payload,
			ctx.admin._id,
		);
		const caseId = await ctx.db.insert("cases", {
			...fields,
			ownerAdminId: ctx.admin._id,
			isTemplate: false,
		});
		await replaceCollaborators(ctx, caseId, payload.collaborators);
		await syncCaseFiles(ctx, caseId, storageIds);
		return { caseId };
	},
});

// Updates an existing case the caller has access to, re-syncing its collaborators and file links, and returns its id.
export const update = adminMutation({
	args: { caseId: v.id("cases"), ...casePayloadArgs },
	handler: async (ctx, { caseId, ...payload }) => {
		const existing = await loadCaseForAccess(ctx, caseId, ctx.admin);
		const { fields, storageIds } = await resolveCasePayload(
			ctx,
			payload,
			existing.ownerAdminId,
			caseId,
		);
		await ctx.db.patch("cases", caseId, fields);
		await replaceCollaborators(ctx, caseId, payload.collaborators);
		await syncCaseFiles(ctx, caseId, storageIds);
		return { caseId };
	},
});
