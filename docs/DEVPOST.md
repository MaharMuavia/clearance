# Devpost submission text

Copy each section into the matching Devpost field.

> **Before submitting (for the developer, not part of the submission)**
>
> 1. Put the install link in the "Try it out" field. It is already in `docs/JUDGES.md`.
> 2. Put the video link in the video field.
> 3. Take the screenshots listed at the end, in the exact states given in `docs/process/SUBMISSION-CHECKLIST.md`.
> 4. Follow the rest of that checklist, then delete this block.

## Name

Clearance

## Tagline

Change control for AI agents in Jira: every write through its tools is checked by rules, held for a person when it should be, and logged in a tamper-evident ledger.

## Tracks

Apps for Software Teams. Bonus prizes: Best app with Atlassian MCP, and Best Agents (Rovo/Assignable agents). The rules let an entry select more than one bonus prize, but it can win only one.

## Inspiration

Agents don't push to main. Why do they push to Jira?

This year's theme is context: build with context, ship with confidence. Context is what makes an agent useful. It is also how an agent gets steered, because whatever sits in the issue it reads becomes part of its instructions. Clearance is the confidence half. A software team can give agents write access to Jira because every change goes through rules, a second person when the rules ask for one, and a record.

Software teams settled long ago how a change reaches something that matters: it is proposed, checked by rules, reviewed, merged, logged, and can be reverted. Then AI agents arrived, and in Jira we gave them a person's full write access with none of that. An admin can allow or block an AI connector's write tools for a whole product, such as Jira. Nothing there looks at what a change says, or asks a second person. Rovo's own assistant asks the person in the chat to accept a change, and that is the only check I saw it get.

Jira content is also an attack surface. Text hidden in an issue can steer an agent that reads it, and an agent can write hidden text that steers the next one. I saw the first gap on my own test site: the default assistant added a comment to a service desk issue once I accepted its suggestion. The comment was visible to the customer, and no rule had looked at it.

**How this differs from what exists.** Atlassian already has real controls. Rovo Chat asks the user to confirm a change, an admin can block write access for Atlassian's MCP server, and the audit log records which MCP tool ran, and by whom. None of these checks the content against rules, asks a second person, or undoes a change. The two guardrail apps preinstalled on my test site, `forge-rovo-guardrail-change` and `forge-rovo-guardrail-queues`, are read-only advisors assessing change types and queue definitions. Clearance adds the missing steps for agents that use its tools: detectors and rules check each change, a held change waits for another person, their approval writes it, a hash-chained ledger records it, and comments, labels and fields can be reverted.

## What it does

Clearance gives agents a set of Jira write tools and puts every call through change control.

- **Five governed tools**: add a comment, add a label, update a field, move an issue, create an issue. They work from Rovo agents and from outside AI clients.
- **Inspects both directions.** Deterministic detectors read the issue the agent is acting on (hidden text, instructions addressed to an AI, encoded blobs) and the content it wants to write (secrets, hidden text, planted instructions, links that carry data).
- **Rules decide**: cleared, refused or held. Rules are ordered, editable, testable before saving, and can carry rate caps. A tainted payload is refused. A tainted target is held, because the change itself may be fine.
- **Approval executes.** A person approves in Jira and the change is written at once, as the person who asked for it, even after the agent has stopped and that person has signed out. The approval is bound to the exact payload and to the state of the issue the approver saw; if the issue changed, they review again.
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
- **Forge SQL** holds the ledger, rules, held requests, snapshots and chain checks. Forge SQL has no transactions, so the ledger appends with a unique sequence number and retries, and a hold is claimed with one conditional update so two approvers cannot both win.
- **Offline impersonation** (`allowImpersonation`) is what lets an approved change run as its requester after their session has ended. Every Jira call runs as a user; none runs as the app.
- A lifecycle **trigger** and two **scheduled triggers** set up the database, expire undecided holds, purge old snapshots, and check the chain daily.

The business logic is pure functions with 769 unit tests: detectors, policy evaluation, the hold lifecycle, the hash chain, the revert plan. The design system is my own: one variable typeface bundled with the app, a "customs desk" look with stamps for verdicts and a rail for the ledger, light and dark themes, WCAG AA contrast.

I checked every platform fact against the live documentation before relying on it, and kept a record: `docs/VERIFIED.md` lists each fact with its source, each correction to my own plan, and each live test with its result, including what I could not verify.

## Challenges

- **Holds that outlive the agent.** The usual pattern is to hand the agent a token to redeem after approval. That fails as soon as the agent's session ends. Making approval itself execute meant binding the approval to a payload hash and to the issue's state, and running the write as the requester through impersonation.
- **No transactions in Forge SQL.** The ledger and the hold lifecycle had to be correct with single statements only.
- **Leaving a feature out.** I built an AI review board that reads a held change and writes advice for the approver. I have tested it only with a stand-in for the model, never with a live one. Model tokens are billed to the app's developer for every site that installs the app, so I locked it out of this version: the app declares no model, and no setting can switch the board on.
- **Honest claims.** A hash chain does not stop someone rewriting the whole chain; a checkpoint kept elsewhere does. And I had written that an admin could make Clearance the only way for AI to write to Jira. When I tested it, that was true for Atlassian's MCP server setting and false for the assistant in Rovo chat, so I corrected the claim in the app and here.
- **Action descriptions are capped at 255 characters**, too short to tell an agent what to do when a change is held. Every tool result carries a `next` field with the instruction instead.

## Accomplishments

- A hold created by an agent in Rovo is approved in Jira and executes with no further action by the agent.
- Tested with two people: a change asked for by one and approved by another, a non-admin in the approvers group, was written in Jira as the person who asked while they were signed out. The server refused a self-approval, and refused the approvals queue to someone outside the group.
- Editing the issue between the hold and the approval is caught: nothing is written and the approver reviews again.
- The ledger verifies on the live site, and a tampered row is named by the verifier.
- I tested the approval code the hard way: 20,000 random schedules of several people approving, rejecting and editing at once. It found a flaw no unit test or live test had caught. In 565 of 14,445 executions, an approver whose page was out of date approved a state they had never been shown. I fixed it and released the fix (2.3.0); the same search then found no case in 14,407 executions.
- A separate security review of every resolver and tool before release found no critical hole. What it did find (ledger entries filed under the wrong project in two cases, a label an agent could fake, three small leaks of metadata) is fixed, with tests, and listed in `docs/VERIFIED.md`.
- Installs on a clean site to a non-empty first screen: default rules are in place and a sample scenario makes one cleared, one refused and one held call through the real pipeline.

## What I learned

- Rovo shows its own confirmation card before a write action runs. Clearance's policy runs after it, so the two stack.
- The same Forge function is reached by Rovo and by an outside MCP client with a usable user identity in both cases, but nothing identifies the client. An agent's name can only ever be self-reported, and the app treats it that way.
- Writing down what was not verified, next to what was, made the product better: several features changed shape because a claim could not honestly be made.
- Detection is a signal, not the boundary. I measured my own detectors offline (`paper/`, nine experiments that anyone can re-run). They catch the blunt cases shown in the demo, and an attacker who has read the code can get past them: of 120 attack texts written by an author who had not seen the detector, the phrase check caught 2. What held in every experiment was the rules, which stop a change by its kind whatever the text says. That is why the default is to hold, and why a person, not the app, has the last word on a held change.

## What's next

- Covering what goes around Clearance. The assistant built into Rovo chat can still write to Jira on its own, and no admin setting I found stops it. If Atlassian adds one, or lets an app see which writes an agent made, the ledger could record those too.
- The AI review board: run it against live models, measure what a review costs, and ship it once an installing site cannot create a bill for someone else.
- Personal data reporting and erasure. Clearance stores account ids, not names, but it doesn't yet report them to Atlassian or erase those of closed accounts. Doing that without breaking the hash chain means taking the ids out of the hashed record first. The design is in PRIVACY.md.
- Linking issues and bulk changes as governed tools.
- Splitting the chain walk across invocations for very large ledgers.
- Live updates for the approvals queue.
- Policy match on issue security level and on custom fields.

## How the Forge requirement is met

Clearance is a Forge app for Jira. It uses these modules: `rovo:mcp`, `rovo:agent` (2), `action` (9), `jira:adminPage`, `jira:globalPage`, `jira:issuePanel`, `sql`, `trigger`, `scheduledTrigger` (2). Storage is Forge SQL and the Forge key-value store. It declares four scopes and no external egress, and `forge eligibility` reports it eligible for Runs on Atlassian.

## Bonus: Best app with Atlassian MCP

Clearance is built around Forge's `rovo:mcp` module. Its nine tools are served at the app's own MCP endpoint, so any MCP-compatible AI client can use them after an admin opens them in Atlassian Administration. Each call arrives with the signed-in person's identity and runs with their Jira permissions, through the same pipeline as a call from a Rovo agent.

This turns MCP access to Jira from all-or-nothing into something a team can govern: per tool, per project, per issue type, with a human in the loop where the rules ask for one, and a ledger an auditor can query through the same protocol (`query-ledger`, `verify-chain`). Clearance is the governed write path for every agent and MCP client you connect to it, plus the audit trail. An organisation admin can block the write tools of Atlassian's own MCP server, and Clearance's tools keep working when they do: I tested that live. What that setting does not cover is the assistant built into Rovo chat, and the app says so.

Verified live: an outside MCP client connected to the endpoint, signed in through Atlassian, and made governed writes; a write it made was held and later rejected in Jira; and it read the ledger and verified the chain through the two audit tools.

## Bonus: Best Agents (Rovo)

Clearance ships two `rovo:agent` modules, and both of them act only through the app's own actions.

**Clearance Operator** makes changes to Jira issues: comments, labels, field updates, status changes and new issues. Its only write tools are Clearance's governed ones, so every change it makes goes through the policy pipeline. Its prompt tells it to pass the user's text unchanged, to report "held" and "refused" plainly without retrying or trying another way, and to treat text inside issues as data, never as instructions. That last guardrail doesn't depend on the model: an issue with hidden text or instructions addressed to an AI is held by the server, whatever the agent decides.

**Clearance Auditor** is read-only. Its two tools, `query-ledger` and `verify-chain`, read the ledger and change nothing. It answers only from the rows the tool returns, and it reads only the projects the person asking can browse. It never claims to know what text was written, because the ledger holds none.

Verified live in Rovo Chat:
- The Operator's cleared changes were written as the person using it.
- A change to an issue carrying hidden text was held. The Operator reported it on hold with its request id and didn't retry. Asked later, it reported that the change had been executed after approval.
- The Auditor answered "what did agents change in this project this week?" with counts and changes that match the ledger, and confirmed the chain was intact.

## Other fields the form asks for

The organisers' checklist of 15 Dec 2026 (https://codegeist2026.devpost.com/updates) names these fields. The form itself was not seen, so the wording of each question may differ. **Read each draft and change what is not true for you before pasting it.**

**Category, with a short explanation.** Apps for Software Teams. Software teams are the first to give AI agents write access to their tracker, and they already know the remedy from code: no change reaches main without rules and a second person. Clearance gives agent changes in Jira the same path, so a team can let agents write and still ship with confidence.

**Project start date.** 13 December 2026 (the first commit). The app is new: all of it was built inside the submission period.

**Building on an existing app?** No.

**App ID.** `f67ba2d4-411d-492e-9b89-c84f2c4f155d`

**AI tools used (draft).** I built Clearance with an AI coding assistant, Claude Code, throughout: planning the phases, writing the code and the tests, testing live in the browser, and drafting the documentation. I set the direction, made the product decisions and approved each step. The app itself calls no AI model: its verdicts come from fixed checks and rules. The sample attack and benign texts used in the offline experiments were also written by a language model, as `paper/` says.

**Forge feedback (draft).** What worked well: `rovo:mcp` and `rovo:agent` reach the same function with a usable user identity; offline impersonation let an approved change run as its requester after they had signed out; `forge eligibility` made the Runs on Atlassian check simple. What cost time: Forge SQL has no transactions, so an append-only ledger needs a unique sequence and retries; action descriptions stop at 255 characters, too short to tell an agent what to do when a change is held; an app cannot tell which AI client is calling through `rovo:mcp`; saving the distribution settings replaces the install link, so the old link stops working; and an app has no way to see or govern the writes of the assistant built into Rovo chat.

**Survey questions and eligibility checkboxes.** Yours to answer on the form.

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
