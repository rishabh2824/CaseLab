<script lang="ts">
import { fieldDomId } from "#lib/case/fieldPath.js";
import type { Persona } from "#lib/types.js";
import { type FieldPath, personaPath } from "#shared/rules.js";
import FileField from "../ui/FileField.svelte";
import NumberField from "../ui/NumberField.svelte";
import TextAreaField from "../ui/TextAreaField.svelte";
import TextField from "../ui/TextField.svelte";
import PersonaFileList from "./PersonaFileList.svelte";

type Props = {
	persona: Persona;
	errorFor: (path: FieldPath) => string | undefined;
};

let { persona = $bindable(), errorFor }: Props = $props();

type Field = Parameters<typeof personaPath>[1];

// The path of one of this persona's fields, and the id of its form control.
const pathTo = (field: Field): FieldPath => personaPath(persona.id, field);
const idOf = (field: Field): string => fieldDomId(pathTo(field));
</script>
<div class="flex flex-col gap-4">
	<div class="grid gap-4 sm:grid-cols-2">
		<TextField
			label="Persona name"
			help="Students see this in their contact list."
			id={idOf("name")}
			required
			error={errorFor(pathTo("name"))}
			placeholder="e.g. Mary Chen"
			bind:value={persona.name}
		/>

		<TextField
			label="Title/Role"
			help="Students see this under the name, and the persona speaks from this role."
			id={idOf("role")}
			required
			error={errorFor(pathTo("role"))}
			placeholder="e.g. CFO"
			bind:value={persona.role}
		/>
	</div>

	<div class="grid gap-4 sm:grid-cols-2">
		<FileField
			label="Profile photo"
			help="Shown to students in their contact list."
			id={idOf("profilePhoto")}
			accept="image/*"
			value={persona.profilePhoto}
			onChange={(file) => (persona.profilePhoto = file)}
			existingLabel="Existing photo"
		/>

		<div class="grid gap-4">
			<NumberField
				label="Available for (minutes)"
				help="How long students can message this persona. Starting personas count from the start of the simulation, referred ones from when they unlock. Blank means no limit."
				id={idOf("availabilityMinutes")}
				error={errorFor(pathTo("availabilityMinutes"))}
				min={1}
				placeholder="No limit"
				bind:value={persona.availabilityMinutes}
			/>

			<NumberField
				label="Response delay (seconds)"
				help="The least time this persona takes to reply. Use it to make students think before they ask, like a busy executive who isn't instantly available. Blank means no delay."
				id={idOf("responseDelaySeconds")}
				error={errorFor(pathTo("responseDelaySeconds"))}
				min={1}
				placeholder="No delay"
				bind:value={persona.responseDelaySeconds}
			/>
		</div>
	</div>

	<TextAreaField
		label="Persona instructions"
		help="Private to this persona. Write who they are, what they know, what they reveal and when, and how they respond. They can only answer from this and the case brief and background; for anything else they say they don't know."
		id={idOf("knownFacts")}
		required
		error={errorFor(pathTo("knownFacts"))}
		placeholder="e.g. You are Mary Chen, the CFO. You approved the Q3 budget and think the vendor contract is overpriced. Mention the contract only if asked about vendors."
		bind:value={persona.knownFacts}
	/>

	<TextAreaField
		label="Personality traits"
		help="How this persona talks and behaves. Other personas don't see this."
		id={idOf("personalityTraits")}
		placeholder="e.g. Direct, a little guarded"
		bind:value={persona.personalityTraits}
	/>

	<PersonaFileList personaId={persona.id} bind:files={persona.files} {errorFor} />
</div>
