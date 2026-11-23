import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Sundays at 07:30 UTC: 2:30 am in Madison during daylight saving time, 1:30 am otherwise. Nobody is saving a case then.
crons.cron(
	"delete abandoned uploads",
	"30 7 * * 0",
	internal.files.sweepAbandonedUploads,
	{},
);

// Sundays at 08:00 UTC, after the upload sweep: deletes sessions older than the retention period.
crons.cron(
	"delete sessions past retention",
	"0 8 * * 0",
	internal.runs.deleteRuns,
	{},
);

export default crons;
