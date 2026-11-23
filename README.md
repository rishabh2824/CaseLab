# Wisconsin Case Lab

A simulation platform for business-school case studies. Students enter an
access code and chat with LLM-driven personas in a timed simulation; admins
author the cases (personas, who refers to whom, files the personas can share)
in a Google-authenticated dashboard.

## How it works

**Students** need no account. The landing page takes an access code and starts
a run. In the simulation they message the personas that are available to
them, keep private notes, watch a clock, and can export their conversations as
a PDF. A persona can introduce another persona or hand over a file when the
student meets the conditions the admin wrote for it, and a persona can only be
available for a limited window. A run accepts messages for the case's duration
plus a 15-minute grace period (a case can set a limit of up to 2 hours; a case
with no limit lasts 4 hours) and is read-only after that. Runs are kept for 90
days so admins can review them, then deleted with all of their messages.

**Admins** sign in with Google, and only emails on the admin roster can get in.
They create cases from scratch, from an existing case as a template, or by
importing an exported case form. They edit cases and add collaborators. On the
past sessions page they read the chats students had in the cases they can edit,
or download all of them as a zip (one PDF per session plus a CSV of every
message).
**Super admins** also manage the roster (adding admins, and deleting them along with
their cases) and choose which cases are offered as
templates to every admin. A template is copied without its access code.

## Tech stack

- **Backend:** [Convex](https://convex.dev) for functions, the reactive
  database and file storage. Auth is [Better Auth](https://better-auth.com)
  with Google sign-in (`@convex-dev/better-auth`). Persona replies come from
  Claude Sonnet (`anthropic/claude-sonnet-5.5`) through
  [OpenRouter](https://openrouter.ai) with plain `fetch`. The reply format is
  defined once with [zod](https://zod.dev), which also checks what comes back.
- **Frontend:** SvelteKit (Svelte 5 runes) as a client-rendered SPA, Tailwind 4,
  Bits UI and svelte-sonner, built with `adapter-static`.
- **Hosting:** everything runs on Convex. The built frontend is served from
  Convex too, through `@convex-dev/static-hosting`, so there is no separate
  host.

## Repository layout

| Path | What lives there |
|---|---|
| `convex/*.ts` | The public Convex functions and their handlers, one file per area: `admins`, `cases`, `runs` (including the weekly cleanup of old runs), `turns`, `sessions` (the admins' session logs), `files` (the weekly upload cleanup) and `uploads`. Also `schema.ts`, `auth.ts`, `http.ts` and `crons.ts`. |
| `convex/model/` | Server-only code used by more than one of those files, as plain functions that take a `ctx` or call the LLM and never register a Convex function: access rules (`caseAccess`, `functions`, `adminLookup`), listing, file, run-loading and transcript helpers (`caseLists`, `files`, `runs`, `transcript`), and the chat pipeline (`reply`, `llm`, `prompt`, `flags`). |
| `convex/shared/` | Pure code the browser imports too, with no `ctx` and no schema: `rules` (limits and every check a case must pass), `caseGraph`, `availability`, `errors` and `validators`. The browser reaches it as `#shared/*`, and the generated API as `#convex/*`. A test keeps server code out of it. |
| `src/routes/` | SvelteKit routes: the landing page, `/student`, and `/admin/...`. |
| `src/lib/` | Components, the student run store, and the case form code (`case/`). Imported as `#lib/*`, because SvelteKit 3 no longer provides `$lib`. |
| `tests/`, `e2e-live/` | Frontend unit tests, and Playwright tests against a real local Convex backend. Backend tests sit next to the code in `convex/`. |

## Setup

Requires Node 26, the pnpm version pinned by `packageManager` in
`package.json` (Corepack installs it), and a Convex account.

```bash
pnpm install
npx convex dev      # first run: log in and create or link a dev deployment
```

`npx convex dev` writes `.env.local` (`CONVEX_DEPLOYMENT` and
`PUBLIC_CONVEX_URL`; the frontend works out the `.convex.site` URL from the
latter). Do not edit it by hand.

The backend reads its secrets from **Convex environment variables**, not from a
local file. Set them on each deployment:

```bash
npx convex env set BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
npx convex env set GOOGLE_CLIENT_ID "<google oauth client id>"
npx convex env set GOOGLE_CLIENT_SECRET "<google oauth client secret>"
npx convex env set LLM_KEY "<openrouter api key>"
npx convex env set SITE_URL "http://localhost:5173"   # the frontend's origin
```

In Google Cloud, add `<your .convex.site URL>/api/auth/callback/google` as an
authorized redirect URI for the OAuth client.

**First admin.** Only emails on the roster can sign in, so add the first one
yourself: in the Convex dashboard open the `admins` table and insert a row
with your `email` and `role: "super"`. After that, super admins add everyone
else from `/admin/admins`.

## Running locally

```bash
npx convex dev      # backend: pushes convex/ on every save
pnpm run dev:web    # frontend: http://localhost:5173
```

## Testing

```bash
pnpm run lint          # biome
pnpm run typecheck     # tsc over convex/
pnpm run check         # svelte-check over src/
pnpm test              # vitest: backend (convex-test), frontend logic (node) and components (real Chromium)
pnpm run test:e2e      # Playwright, against a real local Convex backend (see below)
pnpm run test:all      # check, typecheck, test and test:e2e in one go
```

### End-to-end tests

`pnpm run test:e2e` starts a local Convex backend (`npx convex dev` against a local deployment), seeds it, builds the frontend against it and drives it in a real browser. Only the LLM provider is replaced: the backend is pointed at a small local server through `LLM_BASE_URL`. Admins sign in without Google by putting a seeded Better Auth session into the browser's storage.

The Convex CLI rewrites `.env.local` when it selects the local deployment, so the suite backs the file up to `e2e-live/.env.local.bak` and restores it afterwards (and on the next run if it was killed). Nothing here touches your dev or production deployments. The first run downloads the Convex local backend binary.

## Deploying

```bash
pnpm run deploy
```

This one command builds the frontend, deploys the Convex backend, and uploads
the static files, so the two stay in step. Run it against the deployment you
mean to ship to; production asks for confirmation in an interactive terminal.

A few cautions:

- Deploy when no student is in the middle of a run. A reply that is being
  generated is dropped, and scheduled cleanup jobs refer to function names.
- Schema changes that rewrite existing data are done in three steps: widen the
  schema (and pass `{ schemaValidation: false }` to `defineSchema`), run a
  temporary migration in `convex/migrations.ts` on every deployment, then delete
  it, remove the flag and tighten the schema again.

## Design notes

**Chat turns are database rows.** Sending a message calls the `turns.sendMessage`
mutation. It checks the message (50 words at most), saves it as a pending
turn, and schedules the reply. A turn is in one of four states (pending, done,
flagged or failed), and the schema only lets each state hold the fields that
belong to it. The student's screen is subscribed to that persona's history, so
the reply appears when it is saved, and the send box is locked exactly while
the reply is pending. If a reply fails, or is still pending after 30 seconds,
the turn is failed: the message goes back into the send box and the student is
asked to send it again.

**Reply generation.** Each message triggers one OpenRouter call to Sonnet. It
writes the reply, decides which referrals and files to unlock, and flags
nonsense or abusive messages, all in one strict JSON answer. The schema is built
for each turn so the model can only name the contacts and files offered in that
turn, and an answer that breaks it is retried, not trusted. A flagged message
gets a boundary reply instead; abusive ones count as a warning, and three
warnings end that conversation. Only the last 10 turns are sent to the model.

**Access control.** Every admin function goes through `adminQuery`,
`adminMutation` or `superAdminMutation`, built with `convex-helpers`. The
student-facing functions are public by design and are identified by the run id.
A test scans all of `convex/` and fails if any other function is callable
without being an admin, or if a function is registered outside the top-level
modules.

**Files.** Admins upload files straight to Convex storage with short-lived
upload URLs, and only the resulting storage ids are submitted with the case. A
`caseFiles` row per case and file counts the references, so a file is deleted
from storage only when no case uses it any more. A weekly job (Sundays, 07:30 UTC,
see `convex/crons.ts`) also deletes stored files that no case references, such
as uploads from a save that never finished.

**Session logs.** Every run is kept for 90 days from its start, with the name
and role of each persona as they were when it started, so later case edits do
not change old logs. A weekly job (Sundays, 08:00 UTC) deletes older runs and
their messages in batches, and deleting a case deletes its runs too. Admins see
the runs of every case they can edit (owners, edit collaborators and super
admins); the list reads only the runs, and a session's messages are read only
when it is opened or downloaded.

**Shared code.** The case rules and messages (required fields, and that
referrals join real personas without repeating or looping) and the availability
logic each live once in `convex/shared/` and are used by both the backend and
the browser, so the form and the server cannot disagree about what a valid case
is.

## Working on the Convex code

Public functions live in `convex/*.ts` with their handlers inline. Code that
more than one of them needs goes in `convex/model/`, and code the browser also
needs goes in `convex/shared/`. Convex's own coding guidelines for AI
assistants can be installed locally with `npx convex ai-files install`; they
are not committed.
