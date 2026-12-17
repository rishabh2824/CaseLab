import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
	adminRole,
	caseStructureValidator,
	collaboratorAccessValidator,
	fileRefValidator,
	flagReasonValidator,
} from "./shared/validators";

// What every turn has, whatever state it is in.
const turnFields = {
	runId: v.id("runs"),
	personaId: v.string(),
	studentMessage: v.string(),
};

export default defineSchema({
	admins: defineTable({
		email: v.string(),
		name: v.string(),
		role: adminRole,
	}).index("by_email", ["email"]),

	cases: defineTable({
		name: v.string(),
		brief: v.string(),
		commonInformation: v.string(),
		duration: v.optional(v.number()),
		accessCode: v.string(),
		ownerAdminId: v.id("admins"),
		isTemplate: v.boolean(),
		// What students see under "About this case": authors, sources and the like.
		about: v.optional(v.string()),
		teachingNotes: v.optional(fileRefValidator),
		structure: caseStructureValidator,
	})
		.index("by_owner", ["ownerAdminId"])
		.index("by_access_code", ["accessCode"])
		.index("by_is_template", ["isTemplate"]),

	collaborators: defineTable({
		caseId: v.id("cases"),
		adminId: v.id("admins"),
		access: collaboratorAccessValidator,
	})
		.index("by_admin", ["adminId"])
		.index("by_case_and_admin", ["caseId", "adminId"]),

	// One row per case that references an uploaded file; the rows count references so shared files are only deleted when none is left.
	caseFiles: defineTable({
		caseId: v.id("cases"),
		storageId: v.id("_storage"),
	})
		.index("by_case", ["caseId"])
		.index("by_storage_id", ["storageId"]),

	runs: defineTable({
		caseId: v.id("cases"),
		expiresAt: v.number(),
		// When each referred persona was unlocked, as a timestamp in milliseconds, keyed by persona id.
		unlockedAt: v.record(v.string(), v.number()),
		sharedFiles: v.array(v.id("_storage")),
		// Each persona's name and role when the run started, keyed by persona id, so later case edits leave the session's log as it was.
		personas: v.record(
			v.string(),
			v.object({ name: v.string(), role: v.string() }),
		),
	}).index("by_case", ["caseId"]),

	// One row per student message, in one of four states. A turn starts pending and is replaced by its outcome, so a state only has the fields that make sense for it.
	turns: defineTable(
		v.union(
			// Waiting for the reply. deliverAt is when it may appear, set only for a persona with a response delay.
			v.object({
				...turnFields,
				status: v.literal("pending"),
				deliverAt: v.optional(v.number()),
			}),
			// Answered.
			v.object({
				...turnFields,
				status: v.literal("done"),
				reply: v.string(),
			}),
			// Refused: the reply is the warning, or the chat-ending message, shown in place of an answer. Only abuse counts toward ending the chat.
			v.object({
				...turnFields,
				status: v.literal("flagged"),
				reply: v.string(),
				flagReason: flagReasonValidator,
			}),
			// The reply never came. The message is kept but hidden from the chat.
			v.object({ ...turnFields, status: v.literal("failed") }),
		),
	)
		.index("by_run_persona", ["runId", "personaId"])
		.index("by_run_status", ["runId", "status"]),
});
