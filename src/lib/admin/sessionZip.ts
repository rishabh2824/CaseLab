import type { FunctionReturnType } from "convex/server";
import { getConvexClient } from "convex-svelte";
import { strToU8, type Zippable, zipSync } from "fflate";
import { api } from "#convex/api.js";
import { downloadBlob } from "../download.js";
import { formatClock, formatDate } from "../format.js";
import { buildChatPdfBlob } from "../student/pdf.js";

type SessionLog = FunctionReturnType<
	typeof api.sessions.exportPage
>["page"][number];

// How many sessions, with their messages, each request fetches.
const BATCH_SIZE = 20;

// Formats a timestamp as local "YYYY-MM-DD HH:mm:ss", which sorts as text and spreadsheets read as a date.
function stamp(ms: number): string {
	const d = new Date(ms);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// Quotes a CSV field, doubling any quotes inside it.
const csvField = (value: string) => `"${value.replaceAll('"', '""')}"`;

// Fetches every session the admin can see, in batches, reporting how many have been fetched so far.
async function fetchAllSessions(
	onProgress: (count: number) => void,
): Promise<SessionLog[]> {
	const sessions: SessionLog[] = [];
	let cursor: string | null = null;
	for (;;) {
		const result: FunctionReturnType<typeof api.sessions.exportPage> =
			await getConvexClient().query(api.sessions.exportPage, {
				paginationOpts: { numItems: BATCH_SIZE, cursor },
			});
		sessions.push(...result.page);
		onProgress(sessions.length);
		if (result.isDone) return sessions;
		cursor = result.continueCursor;
	}
}

// Downloads a zip of every session the admin can see: one PDF per session in a folder per case, plus messages.csv with every message on its own row.
export async function downloadSessionsZip(
	onProgress: (count: number) => void,
): Promise<void> {
	const sessions = await fetchAllSessions(onProgress);
	const files: Zippable = {};
	const rows = [
		[
			"session_start",
			"case",
			"persona",
			"persona_role",
			"sender",
			"message",
			"sent_at",
		],
	];

	for (const session of sessions) {
		const pdf = buildChatPdfBlob(
			session.personas,
			{
				title: session.caseName,
				lines: [
					`Session started ${formatDate(session.startedAt)} at ${formatClock(session.startedAt)}`,
				],
			},
			"Student",
		);
		const folder = session.caseName.replace(/[\\/:*?"<>|]/g, "-");
		const name = `${stamp(session.startedAt).slice(0, 16).replace(" ", "_").replace(":", "")}_${session.runId.slice(-6)}.pdf`;
		files[`${folder}/${name}`] = new Uint8Array(await pdf.arrayBuffer());

		for (const persona of session.personas) {
			for (const message of persona.messages) {
				rows.push([
					stamp(session.startedAt),
					session.caseName,
					persona.name,
					persona.role,
					message.role === "user" ? "Student" : persona.name,
					message.content,
					stamp(message.sentAt),
				]);
			}
		}
	}

	// The byte-order mark makes Excel read the file as UTF-8.
	const csv = `﻿${rows.map((row) => row.map(csvField).join(",")).join("\r\n")}`;
	files["messages.csv"] = strToU8(csv);
	downloadBlob(
		new Blob([zipSync(files)], { type: "application/zip" }),
		`session-logs-${stamp(Date.now()).slice(0, 10)}.zip`,
	);
}
