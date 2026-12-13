# VERIFIED

Answers to every VERIFY item in `Clearance build prompt.md`, plus every place where the live docs
or the installed SDK corrected the prompt. Status is one of:

- **Confirmed (docs)**: read on the live documentation page on the date shown.
- **Confirmed (SDK)**: read in the installed package's type definitions.
- **Confirmed (live)**: observed on the demo site.
- **Pending (live)**: needs the deployed app; not yet run.
- **Not documented**: the docs are silent; the design does not rely on it.

Last updated: 13 Dec 2026. Toolchain: `@forge/cli` 16.1.0, `@forge/api` 8.6.0, `@forge/sql` 4.0.12, Node 22.24.0 locally, runtime `nodejs24.x`.

## Go/no-go items (section 3 of the build prompt)

| # | Item | Status | Answer |
|---|---|---|---|
| 1 | `rovo:mcp` deploys and a tool performs a real Jira write from Rovo | **Confirmed (live): GO** | On 13 Dec 2026 the bundled Clearance Operator agent, in Rovo Chat on `one-atlas-kqqs.atlassian.net`, called `add-comment` for CLSD-6. Forge log: `status: executed`, read 200, write 201. The comment (id 84901, "Hello from Clearance") was read back from the Jira REST API, authored by the calling user. The bundled `rovo:agent` appears in Rovo's agent picker with no Studio setup. |
| 2 | An external MCP client connects after the admin toggle | **Confirmed (live)** | The setting is at Atlassian Administration > Apps > Sites > one-atlas-kqqs > Connected apps > clearance > Details > **Tools: Expose tools to MCP-compatible apps**. Disabled by default; enabled on 13 Dec 2026. It is one switch for the whole app ("Enable tools"), not one per tool as the docs describe. Without a token, `POST https://mcp.atlassian.com/forge/<appId>` returns 401 with `WWW-Authenticate: Bearer resource_metadata=...`; the metadata names an `auth.atlassian.com` authorization server. Claude Code was connected with `claude mcp add --transport http clearance <endpoint>` and signed in through `/mcp`. It then called `add-comment` for CLSD-6. Forge log at 03:44:49Z: `status: executed`, read 200, write 201 as `user-session`. Comment 84902 ("Hello from an outside MCP client") was read back from the Jira REST API, authored by the signed-in user. |
| 3 | Where `accountId` lives; is the MCP client identifiable | Confirmed (live) for Rovo Chat; client identity from an external client still open | The handler's second argument has `principal.accountId`, `installContext`, `installation` and `workspaceId`. That is the only place identity is read. The payload carries the inputs plus a platform-added `context` with `jira` (`url`, `resourceType`, `issueKey`, `issueId`, `issueType`, `issueTypeId`, `projectName`, `projectKey`, `projectId`), `agentId`, `accountId`, `cloudId`, `moduleKey`, `userAccess`, and a top-level `orgId`. `payload.context.agentId` identifies the calling Rovo agent; it is recorded as caller metadata only, never used for authorisation. An external MCP client reaches the same handler with a usable `principal.accountId` (item 2). Whether its payload carries any client identifier is not yet known: only `add-comment` was called from outside, and it logs no shapes. Run `phase0-probe` from the outside client at the start of Phase 2 to settle it; until then assume the client is not identifiable. |
| 4 | Which identity can execute a write | Confirmed (live) | Inside an action called from Rovo Chat all three can read an issue: `api.asUser()` 200, `api.asUser(accountId)` 200, `api.asApp()` 200. The write ran as `api.asUser()` (201) and Jira attributes the comment to the user. **Decision:** actions use `api.asUser()`; execution at approval time uses `api.asUser(requesterAccountId)`. The `asApp()` fallback is dropped (see item 9). The same `api.asUser()` path worked when the action was called by an external MCP client. Impersonation from a resolver for an absent user is confirmed in Phase 3. |
| 5 | Do write actions trigger a confirmation in Rovo Chat | Confirmed (live): **yes** | For the `CREATE` action Rovo showed a "Please review" card listing the action name and each input (Issue key, Comment text) with "Confirm selected" and "Cancel". The `GET` diagnostic ran with no card. Consequence: in Rovo Chat every governed write is confirmed by the user before Clearance even sees it; Clearance's policy runs after that confirmation. |
| 6 | Does `@forge/sql` support transactions | Confirmed (SDK): **no** | `SqlClient` in 4.0.12 exposes only `prepare`, `executeRaw` and `executeDDL`. The design uses a conditional `UPDATE` for single-use and a UNIQUE `seq` with retry for the ledger, so no transaction is needed. |
| 7 | Exact scopes | Partly confirmed | Phase 0 uses `read:jira-work` and `write:jira-work`, both with `allowImpersonation: true`. `storage:app` is the documented scope for app storage. No scope is documented for the `sql` or `llm` modules; confirm when those modules are added (Phases 1 and 4). |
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

## Findings from the live test

1. **The bypass is real and easy to show.** Before the agent was selected, the same request typed to the default Rovo assistant wrote a comment to CLSD-6 directly (comment 84900), with no Clearance log entry. Two identical comments exist on the issue: one ungoverned, one through Clearance. This is the problem statement, reproducible on a clean site, and it belongs in the video.
2. **The demo site's first project is Jira Service Management.** A comment created through the REST API there is public to the customer by default. Phase 2 must decide comment visibility for service projects (default to internal, or make it a policy match field). Later phases also need a Jira Software project for sprint, epic and release context.
3. **Other Rovo guardrail apps are preinstalled on the demo site.** Connected apps lists `forge-rovo-guardrail-change` and `forge-rovo-guardrail-queues` (installed by Admin) alongside `clearance`. They look like Atlassian sample apps in a neighbouring problem space. Look at what they do before writing the Devpost story, so the pitch says how Clearance differs.
4. **The site URL and expiry.** `one-atlas-kqqs.atlassian.net`, provisioned with `forge site provision`, active until 13 Mar 2027, Rovo included.

## Not documented

- Whether the calling MCP client is identifiable. Assume not; `agentLabel` stays self-reported.
- Whether impersonation needs any admin consent beyond installing the app.

## Phase 0 scaffolding that will be removed

- The `phase0-probe` action, its function and its entry in the Operator agent. Items 3, 4 and 9 are answered. It stays for two more runs at the start of Phase 2: once from the outside MCP client (what does that payload carry) and once with `sendTestEmail` (live half of item 8). Then it is removed.
- The identity fallback chain in `src/actions/add-comment.ts`. Item 4 is answered: Phase 2 replaces it with `asUser()` only when the shared pipeline is written.
