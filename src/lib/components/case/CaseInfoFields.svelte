<script lang="ts">
import type { CaseDraft } from "#lib/case/caseDraft.svelte.js";
import { fieldDomId } from "#lib/case/fieldPath.js";
import type { AdminRow } from "#lib/types.js";
import { casePath, MAX_DURATION_MINUTES } from "#shared/rules.js";
import FileField from "../ui/FileField.svelte";
import NumberField from "../ui/NumberField.svelte";
import TextAreaField from "../ui/TextAreaField.svelte";
import TextField from "../ui/TextField.svelte";
import CollaboratorPicker from "./CollaboratorPicker.svelte";

type Props = {
	draft: CaseDraft;
	allAdmins: AdminRow[];
	adminsLoading: boolean;
};

let { draft, allAdmins, adminsLoading }: Props = $props();

type Field = "name" | "brief" | "duration" | "accessCode" | "about";

// The id of a case field's form control, and the problem to show on it.
const idOf = (field: Field): string => fieldDomId(casePath(field));
const errorOf = (field: Field): string | undefined =>
	draft.errorFor(casePath(field));
</script>

<div class="flex flex-col gap-4">
	<TextField
		label="Case name"
		help="Students see this during the simulation."
		id={idOf("name")}
		required
		error={errorOf("name")}
		placeholder="e.g. Northwind supply costs"
		bind:value={draft.name}
		oninput={() => draft.touch(casePath("name"))}
	/>

	<TextAreaField
		label="Student brief"
		help="Shown to students at the start, and also given to every persona. Don't put anything here students shouldn't see."
		id={idOf("brief")}
		required
		error={errorOf("brief")}
		placeholder="e.g. Supply costs rose 18% this year. Find out why and recommend a fix."
		bind:value={draft.brief}
		oninput={() => draft.touch(casePath("brief"))}
	/>

	<TextAreaField
		label="Background for personas"
		help="Given to every persona. Students never see it. Use it for facts everyone in the case would know."
		id="common-information"
		placeholder="e.g. Northwind is a mid-sized distributor based in Madison."
		bind:value={draft.commonInformation}
	/>

	<div class="grid gap-4 sm:grid-cols-2">
		<NumberField
			label="Time limit (minutes)"
			help="Whole minutes, 1 to {MAX_DURATION_MINUTES}. Leave blank for no timer, but every run still ends after 4 hours."
			id={idOf("duration")}
			error={errorOf("duration")}
			min={1}
			max={MAX_DURATION_MINUTES}
			placeholder="No timer"
			bind:value={draft.duration}
			oninput={() => draft.touch(casePath("duration"))}
		/>

		<TextField
			label="Access code"
			help="Students type this to open the case. At least 7 letters, numbers or dashes, not case sensitive, and no other case can use it."
			id={idOf("accessCode")}
			required
			error={errorOf("accessCode")}
			placeholder="e.g. northwind"
			bind:value={draft.accessCode}
			oninput={() => draft.touch(casePath("accessCode"))}
		/>
	</div>

	<div class="grid gap-4 sm:grid-cols-2">
		<FileField
			label="Teaching notes"
			help="For admins with access to this case. Students never see this file and personas don't read it."
			id="teaching-notes"
			value={draft.teachingNotes}
			url={draft.teachingNotesUrl}
			onChange={(file) => (draft.teachingNotes = file)}
			onClear={() => (draft.teachingNotes = null)}
			existingLabel="Existing file"
		/>

		<CollaboratorPicker
			{draft}
			{allAdmins}
			{adminsLoading}
		/>
	</div>

	<TextAreaField
		label="About this case"
		help="Optional. Students see this when they roll over ‘About this case’ next to the case name. Ideas: who wrote it, the original author if adapted, sources, a contact email."
		id={idOf("about")}
		rows={4}
		error={errorOf("about")}
		bind:value={draft.about}
		oninput={() => draft.touch(casePath("about"))}
	/>
</div>
