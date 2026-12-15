# Devpost submission text

Copy each section into the matching Devpost field.

> **Before submitting (for the developer, not part of the submission)**
>
> 1. Put the install link in the "Try it out" field. It is already in `docs/JUDGES.md`.
> 2. Put the video link in the video field.
> 3. The paragraph marked **[REVIEW BOARD STATUS]** below is written for the state on 14 Dec 2026: the review board has been built and unit-tested but has not been run against the live models, because that costs money. If you run it before submitting, replace that paragraph with the measured cost per brief from `docs/VERIFIED.md`.
> 4. Take the screenshots listed at the end.
> 5. The last line under "Accomplishments" (clean-site install) is true only once the clean-site test in `docs/VERIFIED.md` ("Phase 7 exit test") has been run and passed. If it has not, delete that line.

## Name

Clearance

## Tagline

Change control for AI agents in Jira: every agent write is checked by rules, held for a person when it should be, logged in a tamper-evident ledger, and revertible.

## Tracks

Apps for Software Teams. Bonus: Best app with Atlassian MCP.

## Inspiration

Agents don't push to main. Why do they push to Jira?

Software teams settled long ago how a change reaches something that matters: it is proposed, checked by rules, reviewed, merged, logged, and can be reverted. Then AI agents arrived, and in Jira we gave them a person's full write access with none of that. An admin can allow or block an AI connector's write tools for a whole product, such as Jira. Nothing there looks at what a change says, or asks a second person. Rovo's own assistant asks the person in the chat to accept a change, and that is the only check I saw it get.

Jira content is also an attack surface. Text hidden in an issue can steer an agent that reads it, and an agent can write hidden text that steers the next one. I saw the first gap on my own test site: the default assistant added a comment to a service desk issue once I accepted its suggestion. The comment was visible to the customer, and no rule had looked at it.

## What it does

Clearance gives agents a set of Jira write tools and puts every call through change control.

- **Five governed tools**: add a comment, add a label, update a field, move an issue, create an issue. They work from Rovo agents and from outside AI clients.
- **Inspects both directions.** Deterministic detectors read the issue the agent is acting on (hidden text, instructions addressed to an AI, encoded blobs) and the content it wants to write (secrets, hidden text, planted instructions, links that carry data).
- **Rules decide**: cleared, refused or held. Rules are ordered, editable, testable before saving, and can carry rate caps. A tainted payload is refused. A tainted target is held, because the change itself may be fine.
- **Approval executes.** A person approves in Jira and the change is written at once, as the person who asked for it, even if the agent stopped running hours ago. The approval is bound to the exact payload and to the state of the issue the approver saw; if the issue changed, they review again.
- **A quarantined review board** can prepare a brief for the approver: three AI examiners with no tools that can only fill in a fixed form, and an Arbiter that never sees untrusted text. Code checks every quote and can lower a recommendation. It is advice; no model output grants or executes anything.
- **A hash-chained, append-only ledger** records every decision, approval, execution, revert, rule change and settings change. It never stores issue content. The app verifies the chain, and gives out checkpoints to keep elsewhere.
- **One-click revert** for comments, labels and field updates, refused if someone has changed the value since.
- **A read-only Auditor agent** answers questions such as "what did agents change in this project this week?" from ledger entries.
- **A test bench** sends real calls through the same pipeline from inside Jira, so a policy can be checked, and the app judged, without any AI client.

The principle, kept visible in the code and the UI: agents advise; rules and people decide.

## How I built it

Entirely on Forge, with no server of my own and no external network permission. The app is eligible for Runs on Atlassian.

- **`rovo:mcp`** exposes nine actions as tools: the five write tools, two that report on held requests, and two that read the ledger.
- **`rovo:agent`** twice: Clearance Operator, which makes changes only through the tools, and Clearance Auditor, which is read-only.
- **`jira:adminPage`** and **`jira:globalPage`** share one Custom UI bundle (React, TypeScript): Home, Approvals, Policies, Test bench, Ledger, Settings. **`jira:issuePanel`** adds "Agent activity" to every issue.
- **Forge SQL** holds the ledger, rules, held requests, briefs, snapshots and chain checks. Forge SQL has no transactions, so the ledger appends with a unique sequence number and retries, and a hold is claimed with one conditional update so two approvers cannot both win.
- **Forge LLMs** and an async **consumer** run the review board off the request path.
- **Offline impersonation** (`allowImpersonation`) is what lets an approved change run as its requester after their session has ended. Every Jira call runs as a user; none runs as the app.
- A lifecycle **trigger** and two **scheduled triggers** set up the database, expire undecided holds, purge old snapshots, and check the chain daily.

The business logic is pure functions with 693 unit tests: detectors, policy evaluation, the hold lifecycle, the hash chain, the revert plan, the board's forms and clamp. The design system is my own: one variable typeface bundled with the app, a "customs desk" look with stamps for verdicts and a rail for the ledger, light and dark themes, WCAG AA contrast.

I checked every platform fact against the live documentation before relying on it, and kept a record: `docs/VERIFIED.md` lists each fact with its source, each correction to my own plan, and each live test with its result, including what I could not verify.

## Challenges

- **Holds that outlive the agent.** The usual pattern is to hand the agent a token to redeem after approval. That fails as soon as the agent's session ends. Making approval itself execute meant binding the approval to a payload hash and to the issue's state, and running the write as the requester through impersonation.
- **No transactions in Forge SQL.** The ledger and the hold lifecycle had to be correct with single statements only.
- **Keeping the review board from being steered.** The examiners read attacker-controlled text. So they have no tools, their output is parsed against closed forms, every quote must be an exact substring of its source, and the Arbiter receives verdicts and counts but no text at all. A unit test plants a marker in every piece of untrusted text and checks that the Arbiter's prompt never contains it.
- **Honest claims.** A hash chain does not stop someone rewriting the whole chain; a checkpoint kept elsewhere does. And I had written that an admin could make Clearance the only way for AI to write to Jira. When I tested it, that was true for Atlassian's MCP server setting and false for the assistant in Rovo chat, so I corrected the claim in the app and here.
- **Action descriptions are capped at 255 characters**, too short to tell an agent what to do when a change is held. Every tool result carries a `next` field with the instruction instead.

**[REVIEW BOARD STATUS]** Forge bills model tokens to the app's developer with no free allowance. The review board is therefore off by default, with a token budget per review. It is built and unit-tested with the model call injected (bad output, invented quotes, timeouts, budget, the clamp). I have not yet run it against the live models, so I do not quote a cost per brief.

## Accomplishments

- A hold created by an agent in Rovo is approved in Jira and executes with no further action by the agent.
- Editing the issue between the hold and the approval is caught: nothing is written and the approver reviews again.
- The ledger verifies on the live site, and a tampered row is named by the verifier.
- A separate security review of every resolver and tool before release found no critical hole. What it did find (ledger entries filed under the wrong project in two cases, a label an agent could fake, three small leaks of metadata) is fixed, with tests, and listed in `docs/VERIFIED.md`.
- Installs on a clean site to a non-empty first screen: default rules are in place and a sample scenario makes one cleared, one refused and one held call through the real pipeline.

## What I learned

- Rovo shows its own confirmation card before a write action runs. Clearance's policy runs after it, so the two stack.
- The same Forge function is reached by Rovo and by an outside MCP client with a usable user identity in both cases, but nothing identifies the client. An agent's name can only ever be self-reported, and the app treats it that way.
- Writing down what was not verified, next to what was, made the product better: several features changed shape because a claim could not honestly be made.

## What's next

- Covering what goes around Clearance. The assistant built into Rovo chat can still write to Jira on its own, and no admin setting I found stops it. If Atlassian adds one, or lets an app see which writes an agent made, the ledger could record those too.
- Linking issues and bulk changes as governed tools.
- Splitting the chain walk across invocations for very large ledgers.
- Live updates for the approvals queue.
- Policy match on issue security level and on custom fields.

## How the Forge requirement is met

Clearance is a Forge app for Jira. It uses these modules: `rovo:mcp`, `rovo:agent` (2), `action` (9), `jira:adminPage`, `jira:globalPage`, `jira:issuePanel`, `sql`, `llm`, `consumer`, `trigger`, `scheduledTrigger` (2). Storage is Forge SQL and the Forge key-value store. It declares four scopes and no external egress, and `forge eligibility` reports it eligible for Runs on Atlassian.

## Bonus: Best app with Atlassian MCP

Clearance is built around Forge's `rovo:mcp` module. Its nine tools are served at the app's own MCP endpoint, so any MCP-compatible AI client can use them after an admin opens them in Atlassian Administration. Each call arrives with the signed-in person's identity and runs with their Jira permissions, through the same pipeline as a call from a Rovo agent.

This turns MCP access to Jira from all-or-nothing into something a team can govern: per tool, per project, per issue type, with a human in the loop where the rules ask for one, and a ledger an auditor can query through the same protocol (`query-ledger`, `verify-chain`). Clearance is the governed write path for every agent and MCP client you connect to it, plus the audit trail. An organisation admin can block the write tools of Atlassian's own MCP server, and Clearance's tools keep working when they do: I tested that live. What that setting does not cover is the assistant built into Rovo chat, and the app says so.

Verified live: an outside MCP client connected to the endpoint, signed in through Atlassian, and made governed writes; a write it made was held and later rejected in Jira; and it read the ledger and verified the chain through the two audit tools.

## Screenshots to take

1. Home overview after the sample scenario: counts, chart, chain of recent entries.
2. A held request: the comparison and the Signals section quoting the hidden instruction.
3. The same request stamped Executed after approval.
4. Ledger: the rail with a revert arc, and the drawer open on an entry with its hashes.
5. Chain integrity: "Intact" with the checkpoint, and the paragraph on what it proves.
6. Policies: the rule editor with "Test this rule" showing a match.
7. Test bench: a dry run with the rule-by-rule trace.
8. The Agent activity panel on an issue.
9. Rovo chat: Clearance Operator reporting a change on hold with its request id.
10. Rovo chat: Clearance Auditor answering "what did agents change this week".
11. Settings, Connect section: the MCP endpoint and "What can go around Clearance".
