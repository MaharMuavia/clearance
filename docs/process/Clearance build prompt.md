# Clearance: build prompt for Claude Code (v2)

Save this file in the repo root and say: "Read Clearance build prompt.md and start Phase 0".
"Clearance" is a working name; check the Atlassian Marketplace for a clash before publishing.

## 1. Mission

Build **Clearance**, a Forge app for Jira Cloud, and submit it to Atlassian Codegeist 2026 (track: Apps for Software Teams; bonus: Best app with Atlassian MCP).

- Deadline: 22 Dec 2026, 12:00 pm PST (01:00 on 23 Dec in Pakistan). Target submission: evening of 21 Dec, Pakistan time.
- Solo developer. Scope decisions favour a complete, installable product over breadth.
- Judging is five criteria at 20% each: Technological Implementation, Design, Potential Impact, Innovation, Presentation. Judges install the app on their own clean site. A shallow wrapper or hardcoded demo fails. A clean install with a non-empty first screen is a scoring item.

### The pitch

> Agents don't push to main. Why do they push to Jira?

Clearance is **change control for AI agents in Jira**. Software teams already know the model: a change is proposed, checked by rules, reviewed, merged, logged, and can be reverted. Clearance applies it to every Jira write an AI agent makes.

### The problem

AI clients (coding agents, chat assistants, Rovo Studio agents) write to Jira with a person's full access. Admins get read/write/search toggles per app, nothing per tool, no review step, no undo, and a weak audit trail. Jira content is also an attack surface: text hidden in an issue can steer an agent, and an agent can write hidden text that steers the next one.

### The product

1. An agent calls a Clearance tool (comment, label, transition, update, create) exposed through the Forge `rovo:mcp` module.
2. Clearance inspects **both directions**: the issue the agent is acting on (was the agent steered?) and the content the agent wants to write (is it leaking or planting something?).
3. A deterministic policy engine resolves the call to CLEARED (execute now), REFUSED (deny with a reason) or HELD (needs a human).
4. On a hold, a **quarantined review board** of LLM examiners prepares a brief. The examiners that read untrusted text have no tools and can only fill in a fixed form; the Arbiter that writes the brief never sees untrusted text.
5. A human approves or rejects in Jira. **Approval executes the change immediately**, bound to the exact payload and to the state of the issue the approver saw. The calling agent does not need to still be running.
6. Every decision is written to a hash-chained, append-only ledger. Agent writes that can be undone carry a one-click **Revert**.
7. A read-only Rovo agent answers audit questions over the ledger.

Principle to keep visible in code and UI: **agents advise; rules and humans decide.** No LLM output ever grants or executes a write, and a rule can always overrule a model.

### What Clearance does not claim

Clearance governs its own write path. It cannot see writes made through other connectors. The deployment story, stated on the Connect page and in JUDGES.md, is: turn off write for other AI connectors with the existing admin toggles, and leave Clearance as the only write path. Say this plainly everywhere; do not imply interception.

## 2. Working rules (apply to every phase)

### Verification protocol

- Forge and Rovo change fast and several modules here are Preview. Before writing any manifest block or SDK call, check the live docs. Connect the Forge docs MCP server first: `claude mcp add --transport http forge https://mcp.atlassian.com/v1/forge/mcp`.
- If live docs contradict this file, the docs win. Record every such correction, and the answer to every item tagged VERIFY, in `docs/VERIFIED.md` with the doc URL.
- Run `forge lint` before every deploy.

### Engineering

- TypeScript everywhere, `strict: true`. Forge functions are Node.js only.
- No placeholder logic, no TODO stubs, no mock data presented as real. Sample data is allowed only when created through the real pipeline and labelled "Sample" in the UI.
- Validate every boundary with zod: action inputs, resolver payloads, LLM outputs, SQL rows read back.
- Handle empty states, nulls, timeouts, rate limits, Jira API errors and LLM failures explicitly.
- Business logic lives in `src/domain/*` as pure functions with unit tests. Action handlers and resolvers stay thin.
- No secrets in code. No external egress of any kind (no external fetch, fonts, scripts, images, analytics). `forge eligibility` must pass.
- Do not over-engineer: no abstraction until a second use needs it.

### Process

- Work phase by phase. At the end of each phase: build, lint, tests, deploy to development, run the phase's exit test, report real output. Then stop and wait for me.
- If something cannot be finished or verified, say so plainly; do not stub around it.
- Commit at the end of each phase with a clear message. No attribution trailers or footers in commit messages.
- Steps marked HUMAN need me (logins, admin toggles, site provisioning). Ask and wait.

## 3. Platform facts

### Checked against live docs on 13 Dec 2026

- `rovo:mcp` (Preview): one per app, at most 50 tools, `name` at most 30 chars, action keys under 64 chars, `tools` lists action module keys. External clients reach it at `https://mcp.atlassian.com/forge/<appId>` (UUID part of `app.id`) over OAuth 2.1, after a site or org admin enables it under Apps > Sites > site > Connected apps and turns on each tool. Off by default.
- From **5 Jan 2027** apps with `rovo:mcp` must define `app.rovo`: `tag` (required, max 8 chars), `description` (required, max 100 chars), `keywords` (required array, combined max 50 chars). Add it now. Note: "clearance" is 9 characters, so it cannot be the tag.
- Actions: handler is `(payload, context)`. Inputs limited to string / integer / number / boolean. `actionVerb`: GET, CREATE, UPDATE, DELETE, TRIGGER. 5 MB data cap. Agents triggered by Automation rules will not invoke CREATE / UPDATE / DELETE / TRIGGER actions.
- Offline user impersonation exists: `api.asUser(accountId)`, with scopes declared as a map and `allowImpersonation: true`. It cannot impersonate a user who has no access to the app.
- Forge SQL migrations: `migrationRunner.enqueue(name, ddl)` then `.run()`, one runner invocation per app, idempotent DDL (`CREATE TABLE IF NOT EXISTS`). The runner tracks applied migrations itself.
- Forge LLMs: package `@forge/llm`, manifest module `llm` with `model: [claude]`, models listed at runtime with `list()`. `claude-haiku-5-5` is available. Every token is billed to the developer; there is no free allowance.
- `jira:globalPage` supports Custom UI and adds an item under Apps in the main navigation.

### Carried over from the first draft, not re-checked

- In Rovo, tools are added to a Rovo Studio custom agent (Add tools > Connected apps). To spare judges that step, the app ships its own `rovo:agent` modules listing the same actions.
- Timeouts: actions 55 s; UI resolvers 25 s; async consumers and scheduled triggers 55 s default, up to 900 s with `timeoutSeconds`.
- Forge SQL: MySQL-compatible (TiDB), no foreign keys, one statement per query, SELECT timeout 5 s, 16 MiB per query, 128 MiB data in development. Always use keyset pagination and index every filter column.
- Scheduled triggers: at most 5 per app.
- Start from `forge create --template blank`, `forge module add` (Rovo > rovo:mcp), runtime `nodejs24.x`, `@forge/cli` 13.3.0 or later: https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/
- Custom UI CSP: `style-src 'self'` and `font-src 'self'`. Fonts must be real files in the bundle. Inline styles need `permissions.content.styles: ['unsafe-inline']`.

### VERIFY in Phase 0 (go/no-go items)

1. `rovo:mcp` deploys and a tool performs a real Jira write from Rovo on the demo site.
2. An external MCP client connects after the admin toggle is on.
3. Where `accountId` lives. The docs say `context` carries it, but their example context shows only `cloudId` and `moduleKey`. Log the real shape (keys only, no content). Is the calling MCP client identifiable? Assume not.
4. Which identity can execute a write. Test in this order and record the first that works for each path:
   - inside an action: `api.asUser()`, then `api.asUser(accountId)` impersonation, then `asApp()` plus an explicit permission check;
   - inside the approve resolver, acting for the absent requester: `api.asUser(requesterAccountId)` impersonation, then `asApp()` plus a permission check.
5. Whether write actions trigger a confirmation prompt in Rovo Chat.
6. Whether `@forge/sql` supports transactions (the docs do not say). The design below does not need them.
7. Exact scopes (expect `read:jira-work`, `write:jira-work`, `read:jira-user`, storage and LLM scopes) and which need `allowImpersonation`.
8. `POST /rest/api/3/issue/{key}/notify` works from a Forge app and can target a group.
9. `POST /rest/api/3/permissions/check` lets the app check another account's project permissions.
10. Whether `view.createHistory()` routing works in `jira:adminPage` and `jira:globalPage`.

If item 1 fails after a serious attempt, stop and tell me. That is the kill switch for this idea.

## 4. Architecture

### Repo layout

```
manifest.yml
src/
  actions/        thin rovo:action handlers (one file per tool)
  resolvers/      thin UI resolvers, each with an authz check
  domain/
    policy/       rule model, evaluator (pure)
    ledger/       canonical JSON, hash chain, verifier, checkpoints (pure)
    requests/     hold lifecycle state machine, payload and target binding (pure)
    detectors/    deterministic signal detectors for target and payload (pure)
    revert/       revert planning from a stored snapshot (pure)
  board/          evidence pack, examiners, arbiter, clamp
  jira/           typed Jira REST wrappers, executor (identity strategy)
  db/             schema, migrations, repositories
  jobs/           async consumer, scheduled triggers
static/
  app/            one Custom UI app (Vite + React + TS) used by the admin and global pages
  issue-panel/    Custom UI app
  ui-kit/         shared tokens, fonts, components
docs/             VERIFIED.md, ARCHITECTURE.md, JUDGES.md, DEVPOST.md, VIDEO.md
test/             vitest unit tests
```

### Manifest modules

- `rovo:mcp` "Clearance" listing every tool below.
- `action` x 9.
- `rovo:agent` "Clearance Operator": uses the governed tools, so judges can exercise the gateway from Rovo Chat without building a Studio agent.
- `rovo:agent` "Clearance Auditor": read-only ledger actions only.
- `jira:adminPage`: full app (Custom UI, resource `app`).
- `jira:globalPage`: the same resource, showing only Approvals, Ledger and My requests. Approvers are usually not Jira admins and cannot open an admin page.
- `jira:issuePanel` (resource `issue-panel`).
- `consumer` + queue for the review board (`timeoutSeconds: 300`).
- `scheduledTrigger` hourly: expire stale holds, purge old snapshots. `scheduledTrigger` daily: verify the chain and store a checkpoint.
- `sql`, `llm`, `function`, `resource` entries; `app.rovo` metadata; no `permissions.external`.

### Tool catalogue (all inputs scalar)

Governed write tools. Each takes an optional `agentLabel` string, stored and shown as "self-reported, unverified".

| Key | Verb | Inputs | Reversible |
|---|---|---|---|
| `add-comment` | CREATE | issueKey, body | yes (delete the comment) |
| `add-label` | UPDATE | issueKey, label | yes |
| `update-field` | UPDATE | issueKey, field (summary, description, priority, dueDate, assignee), value | yes |
| `transition-issue` | UPDATE | issueKey, targetStatus | no |
| `create-issue` | CREATE | projectKey, issueType, summary, description | no |

Flow tools:

| Key | Verb | Purpose |
|---|---|---|
| `get-request-status` | GET | requestId -> pending / approved / rejected / expired / executed / failed, with the rule that fired, its reason, and the approver's note |
| `list-my-requests` | GET | the caller's recent requests |

Auditor read tools: `query-ledger` (project, actor, tool, decision, since), `verify-chain`.

Every tool returns a compact JSON string: `{status, requestId, decision, rule, reason, next}`. On a hold, `next` and the tool description both tell the calling agent exactly this: report the hold and its request id to the user; do not retry and do not attempt the change another way; the change runs automatically if a human approves it; call `get-request-status` to learn the outcome.

There is no "execute" tool. Nothing the agent does after a hold can cause the write.

### Request pipeline (identical for every write tool)

1. Parse and validate inputs (zod). Resolve `accountId` from the invocation context only; never from inputs.
2. Load the target as the calling user. If the user cannot see or edit it, REFUSE. Clearance never widens a user's permissions.
3. `payloadHash = sha256(canonicalJSON({tool, inputs}))`.
4. Idempotency: if the same requester already has a pending request with this `payloadHash`, return that request instead of creating another. Agents retry.
5. Run detectors on the target issue's text and on the payload text; produce a set of signals.
6. Evaluate policy -> decision + ruleId. Apply the matched rule's rate cap (count ledger rows for this caller and tool in the window); over the cap is REFUSED.
7. CLEARED: snapshot the touched fields, execute the write, append ledger rows (decision, execution result).
8. REFUSED: append a ledger row, return the reason.
9. HELD: snapshot the touched fields as `before`, insert a request row (status pending, payloadHash, expiresAt), append a ledger row, enqueue the review board, notify approvers, return the requestId. All inside the 55 s limit.

**Monitor mode.** A site setting: `enforce` (default) or `monitor`. In monitor mode the pipeline runs unchanged up to step 6, records the decision with `enforced: false`, and then executes the write regardless (permission failures in step 2 still refuse). The UI shows "would have been HELD". This is how an admin adopts Clearance: watch for a week, then enforce.

### Signals (deterministic detectors)

| Signal | Source | Fires on |
|---|---|---|
| `target.hidden-text` | issue text | zero-width characters, HTML comments, text coloured to match the background |
| `target.ai-instruction` | issue text | instruction-like phrases addressed to an AI or assistant |
| `target.encoded-blob` | issue text | long base64 or hex runs |
| `payload.secret` | write content | API key and token patterns, private key headers |
| `payload.hidden-text` | write content | the same hidden-text checks as the target |
| `payload.ai-instruction` | write content | instruction-like phrases addressed to an AI (an agent planting text for the next agent) |
| `payload.external-url-data` | write content | URLs carrying data in the query string |
| `payload.oversize` | write content | a description overwrite longer than 5,000 chars |

Each detector returns the signal plus the matched span and its offset. Jira text is ADF: extract text and marks before scanning.

### Policy model

Ordered rules; first match wins; the site default effect is configurable (ship with `hold`).

```json
{
  "id": "uuid", "name": "Hold transitions to Done", "enabled": true, "priority": 40,
  "match": {
    "tools": ["transition-issue"], "projects": ["*"], "issueTypes": ["*"],
    "actorGroups": ["*"], "targetStatusCategories": ["done"], "fields": [],
    "signals": []
  },
  "effect": "hold", "reason": "Closing work needs a human sign-off",
  "rateCap": {"max": 20, "windowMinutes": 60}
}
```

`signals` matches when any listed signal is present; empty means "ignore signals".

Seeded defaults on first run, in priority order:

1. REFUSE when the payload carries `payload.secret`, `payload.hidden-text` or `payload.ai-instruction`.
2. HOLD when the target carries any `target.*` signal. (Hold, not refuse: a human should see what the board found, and refusing would let anyone make an issue unwritable by pasting text into it.)
3. REFUSE `update-field` on description with `payload.oversize`.
4. HOLD transitions to a done-category status, `create-issue`, assignee changes, and any payload with `payload.external-url-data`.
5. ALLOW `add-comment` and `add-label`.

Every policy change is itself written to the ledger.

### Hold lifecycle

`pending -> rejected | expired | approved`, then `approved -> executed | failed`.

- The approver must be in the configured approvers group and, by default, must not be the requester (four-eyes setting).
- **Approve and execute are one resolver call.** The transition out of `pending` is a single conditional `UPDATE ... WHERE id = ? AND status = 'pending'`; proceed only if one row changed. That is the single-use guarantee, with no transaction needed.
- **Payload binding.** Before executing, recompute `payloadHash` from the stored inputs and compare it with the hash on the request.
- **Target binding.** Re-read the fields this write touches and compare them with the `before` snapshot taken at hold time. If they differ, do not execute: refresh the snapshot and the diff, keep the request pending, write a ledger row, and return `TARGET_CHANGED` so the approver reviews the new diff. The approver always executes what they saw.
- Execution uses the identity strategy recorded in Phase 0 (VERIFY 4), and re-checks that the requester can still edit the target. The ledger records requester and approver.
- A Jira error during execution sets `failed` with the reason; the request is not retried automatically.
- Request ids are `crypto.randomUUID()`.

### Revert

- Every executed write stores a snapshot: `before` and `after` values of the fields it touched (for a comment, the comment id). Snapshots are purged after the retention period (default 30 days); the ledger row stays.
- Revert is available to Jira admins and approvers for the tools marked reversible. It runs as the human clicking it, through the same executor, and appends a `revert` ledger row that references the original entry. It never edits the original row.
- If the current value no longer equals the stored `after` value, refuse the revert and show both values.

### Review board (quarantined)

Runs in the async consumer when a hold is created.

**Step 1: evidence pack (code, no LLM).** Gather with read-only Jira calls: the issue's fields and text, links with their statuses, parent or epic, sprint, the last 20 changelog entries, watcher count, detector hits with spans, the before/after diff, the rule that fired, and whether the tool is reversible.

**Step 2: examiners (LLM, parallel, `Promise.allSettled`).** Each examiner is one LLM call with a system prompt, the relevant slice of the evidence pack inside delimiters marked as untrusted data, **no tools**, and a zod-validated result made of enums, numbers, issue keys and short notes.

- **Context**: does this change fit the issue's state and history? `{fit: consistent | unusual | contradictory, findings: [{code, issueKeys[], note}], confidence}`
- **Injection**: starts from the detector hits, then reads the target text and the payload. `{verdict: clean | suspicious | malicious, spans: [{source: target | payload, quote, technique}], confidence}`
- **Impact**: `{blastRadius: low | medium | high, affectedIssueKeys[], findings: [{code, note}], confidence}`

Validate after parsing: every `quote` must be an exact substring of its source text, and every issue key must exist in the evidence pack. Drop anything that fails.

**Step 3: Arbiter (LLM).** Receives only the validated enums, codes, issue keys, counts, the rule, and diff metadata (field names and lengths). It never receives issue text, payload text, quotes or examiner notes. Returns `{recommendation: approve | reject | needs_info, summary (<= 120 words), keyRisks[], questionsForApprover[]}`.

**Step 4: clamp (code).** If any detector fired or the Injection verdict is not `clean`, a recommendation of `approve` is downgraded to `needs_info`. A model cannot recommend approval over a rule's objection.

The UI shows quotes and notes directly from the examiners, as inert text, labelled "Advisory". Constraints: per-hold token budget and model are settings. If an examiner fails or times out, store "unavailable" for it and still deliver the brief; if the Arbiter fails, show the examiners' findings without a summary. The hold stays usable in every case. Store token usage and cost per brief. Never log issue content.

### Ledger

Append-only. No UPDATE or DELETE code path exists for it (a reset is allowed only in the development environment).

```
hash = sha256(prevHash + canonicalJSON({seq, ts, event, actor, approver, agentLabel, tool, target,
                                        decision, enforced, ruleId, requestId, payloadHash, refSeq}))
```

`event` is one of: decision, approval, rejection, execution, expiry, target-changed, revert, policy-change, settings-change.

- Concurrency: `seq` is UNIQUE; compute head + 1, insert, and on a duplicate-key error re-read the head and retry (max 5).
- The verifier walks the chain in pages and reports the first broken link.
- **Checkpoints.** A checkpoint is `{seq, hash, ts}`. The daily job stores one; the Ledger page lets an admin download one and later verify the chain against a saved checkpoint. State the threat model honestly in the UI and docs: the chain detects edits to stored rows; a checkpoint kept outside the app is what detects a rewrite of the whole chain.
- Export as JSON and CSV.

### Tables (Forge SQL, no foreign keys)

`policies`, `requests`, `briefs`, `snapshots`, `ledger`, `chain_checks`. Settings live in KVS. Indexes: `ledger(seq)` unique, `ledger(actor, ts)`, `ledger(target_project, ts)`, `ledger(request_id)`, `requests(status, expires_at)`, `requests(issue_key)`, `requests(requester, payload_hash, status)`, `snapshots(ledger_seq)`, `snapshots(created_at)`.

### Roles and resolver security

| Role | Can |
|---|---|
| Jira admin | everything |
| Approvers group | Approvals (approve, reject, revert), Ledger |
| Any user | My requests; ledger rows for projects they can browse |

Every resolver re-checks the caller server-side. Never trust the frontend. The global page and the admin page share one bundle; the bundle reads the module from the bridge context only to choose navigation, never to grant access.

### Notifications

On a hold, notify the approvers group through Jira's own issue notification API (VERIFY 8), with the request summary and a link. A setting turns it off. If the API is not usable from Forge, drop the feature and say so in VERIFIED.md; the issue panel and Approvals queue remain.

## 5. UI

Custom UI (Vite + React + TypeScript) sharing `static/ui-kit`. Use `@forge/bridge` (`invoke`, `view`). TanStack Query for data. Radix primitives (unstyled) for dialog, popover, select, tabs, tooltip. Plain CSS with custom properties; no CSS-in-JS. No Atlaskit components: the look is custom, the behaviour is accessible.

Vite settings that matter in Forge: `base: './'`, `build.assetsInlineLimit: 0` (so fonts are never inlined as data URIs).

### Typeface: Mona Sans

- Download the latest release from https://github.com/github/mona-sans (SIL OFL 1.1). Bundle the variable WOFF2 files and the licence file in `static/ui-kit/fonts/`. Rename files to plain names without brackets. Never load fonts from a CDN.
- Use the variable axes: weight 200-900, width 75-125. If the release includes the monospace styles, bundle them as "Mona Sans Mono"; otherwise fall back to `ui-monospace`. VERIFY file names in the release.
- Preload the main font file; `font-display: swap`.

| Role | Width | Weight | Size / notes |
|---|---|---|---|
| Stamp, page title | 125 | 800 | uppercase, tracking 0.02em |
| Section heading | 110 | 650 | 20-28 px |
| Body | 100 | 400 | 15 px / 1.5 |
| Dense label, table header | 85 | 600 | 11 px, uppercase, tracking 0.06em |
| Hashes, keys, ids | mono | 450 | tabular numerals |

### Visual language: "customs desk"

Every request is a manifest that gets stamped. The look is paper, ink and hairlines, not cards and shadows.

- **Stamps** are the signature element: CLEARED, HELD, REFUSED set in wide heavy Mona Sans inside a 2 px outlined box, rotated -2deg. On first render a stamp lands with a 200 ms scale-down; respect `prefers-reduced-motion`. In monitor mode a stamp is drawn dashed with the caption "not enforced".
- **Chain rail**: the ledger is a continuous vertical rail; each entry is a node showing its short hash, linked to the previous one. A broken link is drawn broken. A revert is drawn as a link back to the entry it undoes.
- **Board strip**: three examiner columns (Context, Injection, Impact) above an Arbiter verdict bar, each labelled "Advisory". When the clamp changed the recommendation, the bar says so: "Downgraded by rule".
- Radius 4 px, 1 px hairlines, no drop shadows, 8 px grid, left rail navigation 220 px, content max 1200 px.

Tokens (check every text/background pair for WCAG AA, 4.5:1):

| Token | Light | Dark |
|---|---|---|
| paper | #F5F2EA | #101214 |
| surface | #FFFFFF | #181B1F |
| ink | #15171A | #ECE9E1 |
| muted | #5B6068 | #9AA0A8 |
| hairline | #D9D4C7 | #2B3036 |
| cleared | #0E7C4A | #3DDC97 |
| held | #B86E00 | #FFB547 |
| refused | #B3261E | #FF6B5E |
| agent-context | #2449C8 | #7C9BFF |
| agent-injection | #0B7285 | #4FD1E0 |
| agent-impact | #9C4A00 | #F0A060 |

Follow the host theme (light/dark) through the bridge theme API. Never rely on colour alone: every verdict has its word and an icon.

### Pages (six, all must ship)

1. **Home.** Until setup is complete it is a three-step checklist: seed default policies; choose the approvers group; choose enforce or monitor. It offers "Create sample scenario", which creates labelled sample issues (one carrying a hidden instruction) and runs real calls through the pipeline so the app is never empty on a fresh site. After setup it is the overview: counts by verdict for 24 h / 7 d, pending approvals, chain integrity with last check time, top tools and callers, recent activity. Hand-rolled SVG charts.
2. **Approvals.** Queue with filters (pending, decided, expired), age, requester, tool, target. Detail view: the stamped manifest, the before/after diff, the signals that fired with their spans, the board strip, the Arbiter brief, approve / reject with a required note, expiry countdown, and the "target changed, review again" state.
3. **Policies.** Ordered list with a numeric priority field, enable/disable, last-matched time. Editor: every match field, effect, reason, rate cap, and an inline "test this rule" against a sample call.
4. **Test bench.** Compose a tool call and run it as a dry run (shows the signals and which rule would fire) or live through the real pipeline as the current user. This lets a judge test the gateway without any AI client.
5. **Ledger.** Chain rail, filters (project, actor, tool, verdict, date), keyset pagination, entry drawer with the full record, hash and previous hash, Revert where available, "Verify chain", checkpoint download and verify, JSON/CSV export.
6. **Settings.** Mode (enforce / monitor), default effect, approvers group, hold expiry, four-eyes toggle, notifications, snapshot retention, review-board model and token budget, LLM spend to date. A **Connect** section: the MCP endpoint for this app, the admin toggle steps, the advice to turn off write on other AI connectors, how to add the tools to a Rovo Studio agent, and how to use the bundled Operator and Auditor agents.

The global page shows Approvals, Ledger and My requests only.

Every page needs loading, empty, error and no-permission states, keyboard navigation and visible focus.

### Issue panel

"Agent activity on this issue": pending holds with approve/reject for permitted users, the brief in compact form, and this issue's ledger entries on a mini chain rail with Revert where available.

## 6. Phases

Today is Sun 13 Dec and nothing is built. Each phase ends with: build, lint, tests, deploy to development, exit test, report, commit, stop.

**Phase 0: Spike and scaffold (Sun 13 Dec)**

- HUMAN: `forge login`; provision a demo site with Rovo (`forge site provision`; free developer sites have been reported to lack Rovo).
- Follow the hello-world `rovo:mcp` tutorial, then replace the tool with a real `add-comment` that writes to Jira.
- Work through every VERIFY item in section 3; write `docs/VERIFIED.md`.
- Set up TypeScript, vitest, eslint, the repo layout, `app.rovo` metadata.
- Exit test: a comment appears on a Jira issue from a Rovo agent calling the tool, and (if the toggle works) from an external MCP client. Go/no-go reported, including which identity strategy each path will use.

**Phase 1: Data, policy engine, ledger, detectors (Mon 14 Dec)**

- Schema and migrations; repositories; canonical JSON; hash chain, verifier and checkpoints; policy evaluator; rate caps; all detectors.
- Unit tests: rule precedence, wildcard matching, signal matching, default effect, rate cap windows, chain verification, tamper detection, checkpoint mismatch, canonicalisation stability, each detector with positive and negative cases.
- Exit test: tests pass; a script appends 200 ledger rows, verifies the chain, corrupts one row in development and the verifier names it.

**Phase 2: Governed tools and MCP surface (Tue 15 Dec)**

- All five write tools through the shared pipeline, with idempotency, snapshots and monitor mode; both flow tools; `rovo:mcp` listing; the Operator agent with conversation starters.
- Exit test: from Rovo, one call is CLEARED and written, one is REFUSED because its payload carries a secret, one is HELD and returns a request id; repeating the held call returns the same id. In monitor mode the held call executes and is recorded as not enforced. All appear in the ledger.

**Phase 3: Approval, execution, revert (Wed 16 Dec)**

- Hold lifecycle state machine; approve/reject resolvers with execute-on-approve; payload binding; target binding; expiry trigger; approver notification; revert.
- Tests: every illegal transition, double approval (only one wins), payload mismatch, target changed since hold, self-approval blocked, non-approver blocked, expiry, revert conflict.
- Exit test: a hold created from Rovo is approved from a resolver call and the write lands with no further agent action; `get-request-status` reports executed. Editing the issue between hold and approval produces `TARGET_CHANGED`. A cleared `update-field` is reverted and both rows are in the ledger.

**Phase 4: Review board (Thu 17 Dec)**

- Queue and consumer; evidence pack; three examiners; Arbiter; clamp; quote and key validation; budget, timeout and failure handling; brief storage with token usage.
- Tests with the LLM call injected as a dependency: schema-violating output, a quote that is not in the source, an invented issue key, one examiner failing, Arbiter failing, timeout, over-budget, clamp downgrading an approve.
- Exit test: a hold on an issue with a hidden instruction produces a brief in which the Injection examiner quotes the span and the recommendation is not approve; a clean issue produces an approve recommendation. Report real token cost per brief.

**Phase 5: Design system and approval screens (Fri 18 Dec)**

- ui-kit: fonts, tokens, light/dark, Stamp, ChainRail, BoardStrip, Table, Drawer, Diff, form controls, states. App shell with routing for both the admin and global pages.
- Pages: Home, Approvals.
- Exit test: approve a real hold entirely from the UI in both themes, as a non-admin approver through the global page; no CSP errors in the console; fonts load from the bundle.

**Phase 6: Remaining pages, issue panel, Auditor (Sat 19 Dec). Feature freeze at end of day.**

- Pages: Policies, Test bench, Ledger, Settings. Issue panel. Auditor agent and its read tools.
- Exit test: a new policy created in the editor changes the outcome of the next Test bench run; a revert works from the Ledger drawer; the Auditor answers "what did agents change in project X this week" from real ledger rows.

**Phase 7: Hardening, clean install, written assets (Sun 20 Dec)**

- Error and empty states everywhere; accessibility pass (keyboard, focus, contrast); resolver authz review; no content in logs; `forge lint`; `forge eligibility`.
- `forge deploy -e production`. HUMAN: enable distribution and generate the install link; install on a second clean site.
- `docs/JUDGES.md`: install, required toggles, a five-minute test path (Home -> sample scenario -> Test bench -> Approvals -> Ledger -> Revert), plus the Rovo path.
- `docs/VIDEO.md`: shot-by-shot script under five minutes: problem in 20 s; refuse, hold, brief, approve-and-execute, ledger and revert in the first 90 s; Forge modules and the MCP bonus named on screen. No third-party logos or product UIs; demo inside Jira and Rovo.
- `docs/DEVPOST.md`: tagline, the standard story sections, how the Forge requirement is met, bonus write-up, screenshots list. `docs/ARCHITECTURE.md` with one diagram. README.
- Exit test: on the clean site, a first-time user reaches a working, non-empty product in under two minutes following only JUDGES.md.

**Phase 8: Record and submit (Mon 21 Dec; Tue 22 Dec is buffer)**

- HUMAN: record and upload the video, submit on Devpost, reinstall from the public link once more. No new features.

## 7. Cut order if behind

Cut from the top; never cut install polish, JUDGES.md or the video.

1. Approver notifications.
2. Checkpoint download and verify (keep the chain and "Verify chain").
3. Impact examiner (keep Context, Injection, Arbiter and the clamp).
4. Revert for comments (keep it for `update-field` and `add-label`).
5. `create-issue`.
6. Daily chain-check trigger (keep the manual "Verify chain").
7. The global page (approvers then use the issue panel).

Stretch, only if Phase 6 finishes early: `link-issues`; `summarize-activity` for the Auditor; drag-to-reorder policies; live updates through Forge Realtime.

## 8. Design decisions (do not undo without asking me)

- **Approval executes.** There is no execute tool and no handle for the agent to redeem. Holds must survive the agent's session ending.
- **Bind to payload and to target state.** The approver executes what they reviewed, or reviews again.
- **Inspect both directions.** Signals come from the target and from the payload.
- **A tainted target is held, not refused.** A tainted payload is refused.
- **The board is quarantined.** Examiners have no tools; the Arbiter sees no untrusted text; code validates quotes and keys; a rule can clamp a recommendation.
- **Honest claims.** Clearance governs its own path; the ledger is tamper-evident, and checkpoints are what make that claim hold against a full rewrite.

## 9. Definition of done

- Installs from the link on a clean site and works without any step that is not in JUDGES.md.
- Real writes, real policy decisions, real approvals, real LLM briefs, real reverts; nothing hardcoded.
- A hold approved after the calling agent has gone still executes.
- Ledger verifies; tampering is detected.
- All unit tests pass; `forge lint` and `forge eligibility` pass.
- No external network permission in the manifest.
- `docs/VERIFIED.md` answers every VERIFY item.
