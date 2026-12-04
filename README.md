# PromptLens — Fastify + Vercel

PromptLens compares prompting habits across ChatGPT, Claude.ai, Claude Code, and Gemini. It includes consent, multiple-file import, sample data, aggregate charts, prompting styles, export previews, JSON/HTML downloads, and deletion.

## Run locally

Install Node.js 22, then open a terminal in this folder:

    npm ci
    npm start

Open http://localhost:3000. Run `npm test` for the server checks. `npm run dev` restarts the server when its files change.

## Deploy from GitHub to Vercel

1. Extract the ZIP on your computer. Open the `promptlens-fastify` folder.
2. Create an empty GitHub repository. Upload the CONTENTS of this folder, including the `api`, `web`, and `test` folders. Commit the files. `package.json` and `vercel.json` must be at the repository root. Do not upload just the ZIP: GitHub does not extract it.
3. On Vercel, select Add New → Project, connect GitHub, and import that repository.
4. Select Framework Preset **Other**. Leave Root Directory at the repository root. Use Node.js **22.x**. Leave Build Command disabled/empty and Output Directory unset; the included configuration handles routing. The default npm install command is sufficient.
5. Click Deploy. Open the deployment URL, check the consent box, load sample data, and click Analyze.

No environment variables, API keys, database, or paid AI account are required. Later GitHub commits trigger deployments automatically. The package has been tested locally; it has not been deployed to your Vercel account.

If you put the entire `promptlens-fastify` folder inside your repository instead, set Vercel's Root Directory to that folder.

## What to import into the app

Unzip exports first. Use ChatGPT's or Claude.ai's `conversations.json`, Claude Code session `.jsonl` files, or Gemini Google Takeout `MyActivity.json`. You can select multiple files or a folder where supported. Never commit personal exports to GitHub.

## Structure

- `web/index.html`: complete app, with inline CSS and JavaScript.
- `app.js`: Fastify app factory, serving the HTML.
- `server.js`: local server entry point.
- `api/index.js`: Vercel serverless handler; it does not open a listening port.
- `vercel.json`: routes requests to Fastify and includes the HTML in the function bundle.
- `test/server.test.js`: server and handler checks.

## Privacy

Fastify delivers the page only. Selected files, raw prompts, and analysis are never sent to Fastify or an AI provider. There are no upload endpoints. Analysis remains entirely in browser memory with no cookies or localStorage; CSP blocks browser connections from the app. Vercel receives ordinary page requests and may keep hosting access logs, but no selected file contents. Do not enable Vercel Analytics or inject external scripts if you want to preserve this design.

Reports contain aggregates only, not filenames, prompts, or conversation IDs. Downloads show exact-content previews. Delete all data aborts reads and releases app references; browser garbage collection controls memory reclamation, and original files/downloads are unchanged.

## Adding a parser

In `web/index.html`, find the PARSERS section. Add a function returning `null` for unrecognized input or records shaped `{source, timestamp, text, conversationId}` for user prompts. Register it in `PARSERS` and its label at the matching position in `SOURCES`. Use the normalization helpers and skip malformed entries.

## Limitations

Export schemas can change. Duplicate/overlapping exports count again; ChatGPT branches are included. Gemini activities without conversation IDs count as separate proxy conversations. Invalid dates are excluded from activity; timezone is browser-local. Words use whitespace splitting, correction cues are English heuristics, and styles are illustrative. Large files may exceed browser memory. Folder support depends on the browser. The server is only a delivery layer and adds no cloud analysis.

## Fix for Vercel `unused_function`

This package uses an explicit `@vercel/node` build for `api/index.js`, instead of relying on function auto-discovery. Replace your previous `vercel.json` with this version; do not merge its `builds`/`routes` settings with old `functions`/`rewrites` settings. Explicit builds control the deployment, so Vercel may show a notice that dashboard build settings do not apply.

Before deploying, confirm this layout in the Vercel Root Directory:

    package.json
    package-lock.json
    vercel.json
    app.js
    api/
      index.js
    web/
      index.html

If your repository contains a parent `promptlens-fastify` folder, choose that folder as Vercel's Root Directory. If the files above are at the repository root, leave Root Directory at the root. GitHub web uploads must include the actual folders and files, not just the ZIP. Do not upload `.git` or `node_modules`.

Commit the replacement configuration, then redeploy the latest commit. The explicit configuration and archive contents were checked locally, but a successful hosted deployment still needs to be verified in your Vercel account.

## Command-line version (CLI)

The same analysis is available in the terminal. No install step beyond Node.js 22, and nothing is sent anywhere.

```
node cli/index.js sample                          # try it with fictional data
node cli/index.js analyze conversations.json      # one or more files
node cli/index.js analyze ./exports --json        # a folder (searched recursively), JSON output
node cli/index.js analyze ./exports --out report.txt
```

`npm run cli -- analyze <path>` works too, and `npm link` makes the `promptlens` command available globally. Supported inputs are the same as the web app: ChatGPT and Claude.ai `conversations.json`, Claude Code `.jsonl` sessions, and Gemini `MyActivity.json`. Output contains aggregates only, never prompt text. The CLI lives in `cli/` and mirrors the parsers and rules in `web/index.html`; if you change one, update the other.

### Regular profiling (opt-in, local-first, per app)

```
node cli/index.js consent grant        # tick each app, then type YES
node cli/index.js collect              # reads only the apps you ticked, plus any files you give it
node cli/index.js profile              # your stored profile
node cli/index.js history              # profile snapshot for every run
node cli/index.js schedule install --time 18:00   # run collect daily (Task Scheduler / cron)
node cli/index.js consent status       # which apps are ticked
node cli/index.js consent revoke       # stop everything and delete all local data
```

**Consent box.** `consent grant` lists each supported coding app and asks `Allow PromptLens to read Claude Code on this computer? [y/N]`, then asks for `YES`. Decline everything and nothing is enabled; `collect` refuses to run. Scripts can use `consent grant --yes --app claude-code`.

**Filtering is per app.** Only ticked coding apps are opened, and every prompt you typed in them is counted. General-purpose apps (ChatGPT, Claude.ai chat, Gemini) can never be ticked, and their exports are skipped even if you pass them by hand. The per-prompt keyword filter applies only to files you pass in manually. Tradeoff: a non-coding prompt typed inside a coding app is still counted, as numbers only. Sub-agent prompts, `[Request interrupted]` lines and slash-command wrappers are not counted as your prompts.

**What is stored** (numbers and labels only): word count, question mark, correction words, code block, date, hour, weekday, a task label, a language label, hashed conversation id. No prompt text, no AI replies, no file or project names. Files in `~/.promptlens` (override with `PROMPTLENS_HOME`) are private to your user (0700/0600).

**Supported apps:** Claude Code only (`~/.claude/projects`, or `CLAUDE_CONFIG_DIR`/`CLAUDE_PROJECTS_DIR`). Other coding apps are not guessed: add one in `cli/lib/apps.js` (registry) and `cli/lib/analyze.js` (parser) once its log format is confirmed. Claude Code deletes old session logs after a retention period (30 days by default), so keep the daily schedule on to build a long history.

**Version 3 consent.** Consent now records the apps ticked and discloses that the date is collected. Anyone who consented before must run `consent grant` again.

### Desktop app (no terminal for the user)

A small Electron app in `desktop/` wraps the same code. The user sees a window with one checkbox per supported app and an **I consent** button (disabled until something is ticked). Unticked apps are never opened. After consent it checks every 15 minutes from the system tray, keeps going for months, and the window offers **Pause**, **Check now**, **Change apps** and **Delete everything**. Closing the window keeps it running in the tray; "Start when I sign in" is an explicit, unticked-by-default choice. It shares `~/.promptlens` with the CLI, so numbers-only storage and the 0600 permissions are identical.

Run it while developing (Node 22+):

```
cd desktop
npm install
npm start
```

Build the Windows installer (run this on Windows):

```
cd desktop
npm install
npm run dist          # creates desktop/dist/PromptLens Setup 1.0.0.exe
```

The installer is unsigned, so Windows SmartScreen shows "Windows protected your PC" (More info, then Run anyway) until you add a code-signing certificate. `npm run dist:mac` builds a macOS .dmg on a Mac. The window only loads local files from a private `app://` scheme under a strict Content-Security-Policy, has no Node access, and talks to the app through eight fixed functions. Logic lives in `cli/lib/service.js` and is covered by `test/service.test.js`.

### AI analysis with Groq (optional)

```
node cli/index.js insights --dry-run   # shows exactly what would be sent (numbers only)
node cli/index.js insights             # needs GROQ_API_KEY
```

PowerShell: `$env:GROQ_API_KEY="your-key"`. Only the numeric profile is sent to Groq, never prompt text, file names or conversation IDs. Choose a model with `--model` or `GROQ_MODEL` (see console.groq.com/docs/models).

## Team collector (consented, numbers-only upload)

The public web app never receives data. The collector is a **separate** Fastify server for teams whose members opted in.

```
ADMIN_TOKEN=<long random secret> npm run collector       # starts on port 4000
```

Admin creates an invite and shares the token with the person (HTTPS only outside localhost):

```
curl -X POST http://localhost:4000/api/admin/invites -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"name":"Asha"}'
```

The person runs, on their own computer:

```
node cli/index.js consent grant
node cli/index.js connect --server https://your-server --token pl_...
node cli/index.js sync            # collect + upload new rows
node cli/index.js schedule install --time 18:00
```

Admin views results: `GET /api/admin/users` and `GET /api/admin/users/:id/profile` (Bearer ADMIN_TOKEN). People can delete their server data with `consent revoke` (calls `DELETE /api/me`).

The server rejects any row with extra fields, so prompt text cannot be uploaded even by mistake. Storage is files (`COLLECTOR_DATA`, default a temp folder): use a real database and HTTPS hosting before production, because Vercel's disk is not persistent.
