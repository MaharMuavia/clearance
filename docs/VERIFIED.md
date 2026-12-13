# VERIFIED

Answers to every VERIFY item in `Clearance build prompt.md`, plus every place where the live docs
or the installed SDK corrected the prompt. Status is one of:

- **Confirmed (docs)**: read on the live documentation page on the date shown.
- **Confirmed (SDK)**: read in the installed package's type definitions.
- **Confirmed (live)**: observed on the demo site.
- **Pending (live)**: needs the deployed app; not yet run.
- **Not documented**: the docs are silent; the design does not rely on it.

Last updated: 13 Dec 2026 (Phase 1). Toolchain: `@forge/cli` 16.1.0, `@forge/api` 8.6.0, `@forge/sql` 4.0.12, Node 22.24.0 locally, runtime `nodejs24.x`.

## Go/no-go items (section 3 of the build prompt)

| # | Item | Status | Answer |
|---|---|---|---|
| 1 | `rovo:mcp` deploys and a tool performs a real Jira write from Rovo | **Confirmed (live): GO** | On 13 Dec 2026 the bundled Clearance Operator agent, in Rovo Chat on `one-atlas-kqqs.atlassian.net`, called `add-comment` for CLSD-6. Forge log: `status: executed`, read 200, write 201. The comment (id 84901, "Hello from Clearance") was read back from the Jira REST API, authored by the calling user. The bundled `rovo:agent` appears in Rovo's agent picker with no Studio setup. |
| 2 | An external MCP client connects after the admin toggle | **Confirmed (live)** | The setting is at Atlassian Administration > Apps > Sites > one-atlas-kqqs > Connected apps > clearance > Details > **Tools: Expose tools to MCP-compatible apps**. Disabled by default; enabled on 13 Dec 2026. It is one switch for the whole app ("Enable tools"), not one per tool as the docs describe. Without a token, `POST https://mcp.atlassian.com/forge/<appId>` returns 401 with `WWW-Authenticate: Bearer resource_metadata=...`; the metadata names an `auth.atlassian.com` authorization server. Claude Code was connected with `claude mcp add --transport http clearance <endpoint>` and signed in through `/mcp`. It then called `add-comment` for CLSD-6. Forge log at 03:44:49Z: `status: executed`, read 200, write 201 as `user-session`. Comment 84902 ("Hello from an outside MCP client") was read back from the Jira REST API, authored by the signed-in user. |
| 3 | Where `accountId` lives; is the MCP client identifiable | Confirmed (live) for Rovo Chat; client identity from an external client still open | The handler's second argument has `principal.accountId`, `installContext`, `installation` and `workspaceId`. That is the only place identity is read. The payload carries the inputs plus a platform-added `context` with `jira` (`url`, `resourceType`, `issueKey`, `issueId`, `issueType`, `issueTypeId`, `projectName`, `projectKey`, `projectId`), `agentId`, `accountId`, `cloudId`, `moduleKey`, `userAccess`, and a top-level `orgId`. `payload.context.agentId` identifies the calling Rovo agent; it is recorded as caller metadata only, never used for authorisation. An external MCP client reaches the same handler with a usable `principal.accountId` (item 2). Whether its payload carries any client identifier is not yet known: only `add-comment` was called from outside, and it logs no shapes. Run `phase0-probe` from the outside client at the start of Phase 2 to settle it; until then assume the client is not identifiable. |
| 4 | Which identity can execute a write | Confirmed (live) | Inside an action called from Rovo Chat all three can read an issue: `api.asUser()` 200, `api.asUser(accountId)` 200, `api.asApp()` 200. The write ran as `api.asUser()` (201) and Jira attributes the comment to the user. **Decision:** actions use `api.asUser()`; execution at approval time uses `api.asUser(requesterAccountId)`. The `asApp()` fallback is dropped (see item 9). The same `api.asUser()` path worked when the action was called by an external MCP client. Impersonation from a resolver for an absent user is confirmed in Phase 3. |
| 5 | Do write actions trigger a confirmation in Rovo Chat | Confirmed (live): **yes** | For the `CREATE` action Rovo showed a "Please review" card listing the action name and each input (Issue key, Comment text) with "Confirm selected" and "Cancel". The `GET` diagnostic ran with no card. Consequence: in Rovo Chat every governed write is confirmed by the user before Clearance even sees it; Clearance's policy runs after that confirmation. |
| 6 | Does `@forge/sql` support transactions | Confirmed (SDK): **no**; the replacement is Confirmed (live) | `SqlClient` in 4.0.12 exposes only `prepare`, `executeRaw` and `executeDDL`. The design uses a conditional `UPDATE` for single-use and a UNIQUE `seq` with retry for the ledger, so no transaction is needed. Both were exercised on the real database on 13 Dec 2026 (see "Phase 1 exit test"). |
| 7 | Exact scopes | Partly confirmed | Phase 0 uses `read:jira-work` and `write:jira-work`, both with `allowImpersonation: true`. `storage:app` is the documented scope for app storage. The `sql` module needs no scope: `forge lint` accepted a manifest with `sql`, `trigger`, `scheduledTrigger` and `webtrigger` and no new scope (13 Dec 2026). Confirmed (live): version 3.0.0 deployed and upgraded with no scope prompt, and every query ran. The `llm` module is checked in Phase 4. |
| 8 | `POST /rest/api/3/issue/{key}/notify` from Forge, targeting a group | Confirmed (docs); live Pending | Exists. Recipients accept `users`, `groups` and `groupIds`. Scope `write:jira-work`. Needs Browse Projects on the issue's project. Live check is opt-in through `phase0-probe` with `sendTestEmail`. |
| 9 | `POST /rest/api/3/permissions/check` for another account | Confirmed (live): **not usable as the app** | Called with `asApp()` and the caller's `accountId` it returned 403. The app user cannot check another account's permissions. Permission checks therefore run as the user: `asUser()` or `asUser(accountId)` against `GET /rest/api/3/mypermissions`, and Jira itself enforces the write. |
| 10 | `view.createHistory()` in `jira:adminPage` and `jira:globalPage` | Confirmed (docs) | Both "Jira admin page" and "Jira global page" are in the supported-modules list. Live check moves to Phase 5 when the first Custom UI ships. |

## Confirmed platform facts

| Fact | Status | Source |
|---|---|---|
| `rovo:mcp` is Preview; one per app; at most 50 tools; `name` at most 30 chars; action keys under 64 chars; `tools` lists action keys | Confirmed (docs) | https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/ |
| External endpoint `https://mcp.atlassian.com/forge/<appId>` (UUID part of `app.id`), OAuth 2.1, off by default; a site or org admin enables it under Apps > Sites > site > Connected apps and turns on each tool | Confirmed (docs) | same page |
| "To expose tools to Rovo, you must have Rovo activated" | Confirmed (docs) | https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/ |
| `app.rovo` is required from 5 Jan 2027: `tag` (max 8 chars), `description` (max 100 chars), `keywords` (array, combined max 50 chars) | Confirmed (docs) | https://developer.atlassian.com/platform/forge/manifest-reference/ |
| Action inputs: `string`, `integer`, `number`, `boolean`. `actionVerb`: GET, CREATE, UPDATE, DELETE, TRIGGER. 5 MB data cap. Automation-triggered agents do not invoke CREATE / UPDATE / DELETE / TRIGGER actions | Confirmed (docs) | https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/ |
| `rovo:agent`: `name` max 30 chars; `prompt` required; `conversationStarters` and `actions` are string arrays | Confirmed (docs) | https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/ |
| Action runtime limit 55 s. Async consumers and scheduled triggers default 55 s, `timeoutSeconds` 1 to 900 | Confirmed (docs) | https://developer.atlassian.com/platform/forge/limits-invocation/ |
| At most 5 scheduled triggers per app; only one may use a five-minute interval | Confirmed (docs) | https://developer.atlassian.com/platform/forge/limits-scheduled-trigger/ |
| Offline impersonation: scopes declared as a map with `allowImpersonation: true`; cannot impersonate a user without access to the app; 1,000 impersonation requests per minute per app | Confirmed (docs) | https://developer.atlassian.com/platform/forge/manifest-reference/permissions/ , https://developer.atlassian.com/platform/forge/security/ , https://developer.atlassian.com/platform/forge/limits-invocation/ |
| Function `handler` format is `file.function`, file in `src`; Forge compiles TypeScript and bundles by default | Confirmed (docs) | https://developer.atlassian.com/platform/forge/manifest-reference/modules/function/ , https://developer.atlassian.com/platform/forge/manifest-reference/packaging/ |
| SQL migrations: `migrationRunner.enqueue(name, ddl)` then `.run()`; one runner invocation per app; idempotent DDL | Confirmed (docs and SDK) | https://developer.atlassian.com/platform/forge/storage-reference/sql-api-schema/ |
| Forge LLMs: `@forge/llm`, manifest module `llm` with `model: [claude]`, `list()` returns models and pricing, `claude-haiku-5-5` available, all usage billed | Confirmed (docs) | https://developer.atlassian.com/platform/forge/manifest-reference/modules/llm/ |
| `jira:globalPage` supports Custom UI and appears under Apps in the main navigation | Confirmed (docs) | https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-global-page/ |

## Forge SQL and triggers (Phase 1)

| Fact | Status | Source |
|---|---|---|
| `sql` module: `key` and `engine: mysql`, once per app. Adding it to an existing app is a major version upgrade | Confirmed (docs) | https://developer.atlassian.com/platform/forge/manifest-reference/modules/sql/ |
| Queries: `sql.prepare(q).bindParams(...).execute()` returns `{ rows }`; for INSERT / UPDATE / DELETE `rows` is one object with `affectedRows` | Confirmed (live) | https://developer.atlassian.com/platform/forge/storage-reference/sql-api/ |
| Column types on read: `BIGINT` and `JSON` come back as strings; `BOOLEAN` is `TINYINT(1)` and comes back as 0 or 1 | Confirmed (docs) | https://developer.atlassian.com/platform/forge/storage-reference/sql-data-types/ |
| Limits per installation: 150 DML requests a second, **25 DDL statements a minute**, 200 tables, 128 MiB in development and 1 GiB in production. Per query: 1 MiB request, 4 MiB response. Timeouts: SELECT 5 s, INSERT / UPDATE / DELETE 10 s, DDL 20 s. No foreign keys. One statement per query. `AUTO_INCREMENT` is discouraged | Confirmed (docs) | https://developer.atlassian.com/platform/forge/storage-reference/sql/ |
| Error codes: `QUERY_TIMED_OUT`, `SQL_EXECUTION_ERROR`, `INVALID_SQL_QUERY`, `SQL_POLICY_VIOLATION`. No code for a duplicate key; the error carries the database wording ("Duplicate entry"), which is what `isDuplicateKey` matches | Confirmed (docs); detection Confirmed (live) | https://developer.atlassian.com/platform/forge/storage-reference/sql-handling-errors/ |
| `avi:forge:upgraded:app` fires for major versions only. The docs say to use a scheduled trigger so migrations added in a minor release still run | Confirmed (docs) | https://developer.atlassian.com/platform/forge/storage-reference/sql-api-schema/ , https://developer.atlassian.com/platform/forge/events-reference/life-cycle/ |
| A major version reaches an existing installation only through `forge install --upgrade` (or the admin's Manage apps screen) | Confirmed (docs) | https://developer.atlassian.com/platform/forge/versions/ |
| Web triggers: URLs are public and unauthenticated; no user is attached, so `asUser()` does not work. **Dynamic web triggers are not eligible for Runs on Atlassian; static ones are.** Adding a dynamic one is a major version upgrade | Confirmed (docs and lint): with a dynamic trigger `forge lint` reported "Change due to RoA trust signal loss"; with the static one, version 3.0.0 deployed as "eligible for the Runs on Atlassian program" | https://developer.atlassian.com/platform/forge/manifest-reference/modules/web-trigger/ |
| Runs on Atlassian: Atlassian-hosted compute and storage only, data residency, no data egress other than analytics | Confirmed (docs) | https://developer.atlassian.com/platform/forge/runs-on-atlassian/ |
| `getAppContext().environmentType` is `DEVELOPMENT`, `STAGING` or `PRODUCTION` | Confirmed (docs) | https://developer.atlassian.com/platform/forge/runtime-reference/app-context-api/ |

Design consequences:

1. **Migrations run from three places that call one function**: the install event, the major-upgrade event, and an hourly scheduled trigger. All statements are idempotent and recorded by name.
2. **Indexes are declared inside `CREATE TABLE`.** Six DDL statements for a first run instead of fifteen, which keeps two overlapping first runs under 25 a minute.
3. **Ledger rows store `detail` as canonical JSON text**, not as a `JSON` column, so it reads back byte for byte and the hash can be recomputed.
4. **The hash covers `detail` as well** as the fields listed in the build prompt. Without it, the reasons and signal names on an entry could be edited without breaking the chain.
5. **Rate caps count cleared and held decisions** for the caller and tool inside the window. Refused calls are not counted, so an agent that keeps retrying after hitting a cap does not extend its own lockout.
6. **The development self-test uses a static web trigger** and a scratch table with the ledger's exact definition. The caller learns only passed or failed; the report goes to the app log. The real ledger has no update or delete path in any environment, which is stricter than the build prompt (it allowed a reset in development).
7. **`briefs` has a table but no repository yet.** Its content is defined by the review board in Phase 4; the repository is written with it.

## Phase 1 exit test (live, 13 Dec 2026)

Run on `one-atlas-kqqs.atlassian.net`, development environment, app version 3.0.0, by calling the `dev-selftest` web trigger. The report below is from the Forge log at 04:23:12Z. Unit tests: 241 of 241 pass.

| Step | Result |
|---|---|
| Migrations | Six tables created on the first run; none to apply on the second |
| Default rules | Eight rules stored. The install event and the self-test seeded at the same moment (2 and 6 rules); fixed ids kept it to eight, with no duplicates |
| Duplicate seq | A second insert of seq 1 was rejected and reported as a duplicate |
| Append 200 entries, 8 at once | Head at seq 200. In the burst of 8, 5 writers had to retry; the slowest needed 4 of the 5 allowed attempts. 200 appends took 8.0 s (about 40 ms each) |
| Verify the clean chain | 200 entries checked in 91 ms |
| Rate-cap count | 50 counted, 50 expected |
| Edit entry 137 | Verifier: 136 good, break at **seq 137**, `hash-mismatch` |
| Restore entry 137 | Chain verifies again, 200 entries |
| Rewrite the last entry with a recomputed hash | Chain still verifies (as designed, it cannot tell); the checkpoint comparison reports `mismatch` |
| Delete entry 50 | Verifier: 49 good, break at **seq 51**, `seq-gap` |
| Four approvals of one held request at once | Exactly one won; a later rejection was refused; final status `executed` |
| Stored rules decide sample calls | Clean comment cleared; secret in comment refused; tainted issue held; create-issue held |

Findings:

1. **A web trigger URL is not live the instant it is created.** The first call, one second after `forge webtrigger create`, returned 404 with an empty body and the function did not run. A call a few seconds later worked.
2. **Eight simultaneous appends come close to the retry limit** (4 of 5 attempts). The build prompt fixes the limit at 5. If Phase 2 shows agents firing many tool calls at once, raise the limit or widen the pause between retries; a failed append surfaces as an error, never as a silent gap.
3. **A static web trigger runs for GET as well as POST**, and the handler does not check the method.

## Corrections to the build prompt

1. **Resolver timeout.** The prompt says UI resolvers have 25 s. The limits page gives 25 s only for "UI modules invoked by Forge Remote" and does not state a figure for ordinary Custom UI resolvers. Treat 25 s as the working budget for approve-and-execute and measure it in Phase 3.
2. **Subdirectory handlers.** The docs do not say whether `handler` may point into a subdirectory of `src`. All handlers are therefore re-exported from `src/index.ts` and the manifest uses `index.<name>`. Handler logic still lives in `src/actions/*`.
3. **`forge create` versus hand-written scaffold.** The tutorial uses `forge create --template blank` then `forge module add`. This repo was scaffolded by hand to the same manifest shape (the tutorial's manifest was read from the live page) and is registered with `forge register`, so the app lives in the repo root instead of a generated subfolder.
4. **`forge lint` needs a registered app.** It fails with "Invalid app details" until `forge register` has written `app.id`. It cannot run before login.
5. **`app.rovo.tag`.** "clearance" is 9 characters and the limit is 8. The tag is `govern`.
6. **Forge CLI version.** The prompt asks for 13.3.0 or later; 16.1.0 is installed.
7. **Action descriptions are capped at 255 characters.** Not stated on the rovo-action page; `forge lint` rejects longer ones ("must NOT have more than 255 characters"). The prompt wants tool descriptions to carry the full on-hold instructions. They cannot. The description carries the short rule ("do not retry or try another way") and the full instructions go in the `next` field of every tool result.
8. **`noEmit` breaks the Forge bundler.** Forge's ts-loader reads the repo `tsconfig.json`; with `"noEmit": true` the deploy fails with "TypeScript emitted no output". `noEmit` is passed on the command line by the `typecheck` script instead.
9. **A Developer Space is required.** `forge register` assigns the app to a Developer Space and asks for acceptance of the Atlassian Developer Terms and usage billing. The app is in the space named `muavia`. A second, empty space named `clearance` was created by `forge developer-spaces create` and is unused.
10. **`forge register` rewrites `manifest.yml`.** It re-wraps long strings, which mangled a bulleted list inside the agent prompt. Agent prompts in the manifest are written as plain paragraphs.
11. **A dynamic web trigger costs the Runs on Atlassian badge.** Not in the build prompt, which asks for eligibility to pass. `forge lint` reports it as "Change due to RoA trust signal loss". Clearance uses no dynamic web trigger.
12. **Run the Forge CLI from PowerShell only, never from a sandboxed shell.** The CLI keeps the login in a file and, when it cannot restrict that file's permissions, deletes it. One `forge lint` run through a sandboxed Git Bash on 13 Dec 2026 did exactly that and logged the developer out; `forge login` was needed again.
13. **The file-writing tool decodes `\uXXXX` escapes.** Invisible characters in test fixtures are written as `\u{XXXX}`, which survives, so no source file contains an invisible character.

## Findings from the live test

1. **The bypass is real and easy to show.** Before the agent was selected, the same request typed to the default Rovo assistant wrote a comment to CLSD-6 directly (comment 84900), with no Clearance log entry. Two identical comments exist on the issue: one ungoverned, one through Clearance. This is the problem statement, reproducible on a clean site, and it belongs in the video.
2. **The demo site's first project is Jira Service Management.** A comment created through the REST API there is public to the customer by default. Phase 2 must decide comment visibility for service projects (default to internal, or make it a policy match field). Later phases also need a Jira Software project for sprint, epic and release context.
3. **Other Rovo guardrail apps are preinstalled on the demo site.** Connected apps lists `forge-rovo-guardrail-change` and `forge-rovo-guardrail-queues` (installed by Admin) alongside `clearance`. They look like Atlassian sample apps in a neighbouring problem space. Look at what they do before writing the Devpost story, so the pitch says how Clearance differs.
4. **The site URL and expiry.** `one-atlas-kqqs.atlassian.net`, provisioned with `forge site provision`, active until 13 Mar 2027, Rovo included.

## Not documented

- Whether the calling MCP client is identifiable. Assume not; `agentLabel` stays self-reported.
- Whether impersonation needs any admin consent beyond installing the app.

## Scaffolding that will be removed

- The `dev-selftest` web trigger, its function and `src/jobs/selftest.ts`. Removed in Phase 7 before the production deploy.

- The `phase0-probe` action, its function and its entry in the Operator agent. Items 3, 4 and 9 are answered. It stays for two more runs at the start of Phase 2: once from the outside MCP client (what does that payload carry) and once with `sendTestEmail` (live half of item 8). Then it is removed.
- The identity fallback chain in `src/actions/add-comment.ts`. Item 4 is answered: Phase 2 replaces it with `asUser()` only when the shared pipeline is written.
