# Architecture

Clearance is a Forge app for Jira Cloud. It gives AI agents a set of write tools, and puts every call to them through the same steps a code change goes through: checked by rules, reviewed by a person when the rules say so, executed and logged. Comments, labels and field changes can also be reverted.

Everything runs on Forge. The app has no server of its own, calls no outside service, and declares no external network permission. `forge eligibility` reports it eligible for Runs on Atlassian.

## One picture

```mermaid
flowchart TD
  subgraph callers [Who calls]
    A1[Rovo agent<br/>Clearance Operator]
    A2[Outside AI client<br/>through the app's MCP endpoint]
    A3[Test bench and sample scenario<br/>in the app's own pages]
  end

  A1 --> T
  A2 --> T
  A3 --> T

  subgraph pipeline [The pipeline: one function for every write tool]
    T[Write tool<br/>comment, label, field, transition, create] --> S1[1. Check the inputs]
    S1 --> S2[2. Read the target issue<br/>as the calling user]
    S2 --> S3[3. Detectors read both directions:<br/>the issue and the content to be written]
    S3 --> S4[4. Policy rules, in priority order,<br/>then the rate cap]
  end

  S4 -->|cleared| W[Write to Jira<br/>as the calling user]
  S4 -->|refused| R[Nothing is written.<br/>The agent is told why]
  S4 -->|held| H[(Held request<br/>bound to the payload hash<br/>and the issue's state)]

  H --> U[A person decides<br/>Approvals page or issue panel]
  U -->|approve: payload and target<br/>are checked again| W
  U -->|reject, or nobody decides in time| C[Closed. Never executed]

  W --> SN[(Snapshot<br/>before and after)]
  SN --> V[Revert<br/>if nobody has changed it since]

  S4 --> L
  W --> L
  U --> L
  V --> L
  L[(Ledger<br/>append only, hash chained)]

  L --> AU[Clearance Auditor<br/>read-only Rovo agent]
  L --> LP[Ledger page<br/>verify, checkpoint, export]
```

## What each part is

| Part | Forge module | Code |
|---|---|---|
| Nine tools: five that write, two that report on held requests, two that read the ledger | `action` (nine), exposed together through `rovo:mcp` | `src/actions/handlers.ts`, `src/pipeline/run.ts`, `src/pipeline/status.ts`, `src/pipeline/audit.ts` |
| Clearance Operator and Clearance Auditor | `rovo:agent` (two) | prompts in `manifest.yml` |
| The app's pages: Home, Approvals, Policies, Test bench, Ledger, Settings | `jira:adminPage` (all six, for Jira admins) and `jira:globalPage` (Approvals, Ledger, My requests) | `static/app`, resolvers in `src/resolvers` |
| "Agent activity" on each issue | `jira:issuePanel` | `static/issue-panel`, `src/resolvers/issue.ts` |
| Ledger, rules, held requests, snapshots, chain checks | `sql` (six tables; the sixth, for the review board, is not written to in this version) | `src/db` |
| Site settings | Forge key-value store (`storage:app`) | `src/db/settings-store.ts` |
| Set-up on install, hourly expiry and clean-up, daily chain check | `trigger`, `scheduledTrigger` (two) | `src/jobs` |

Business logic is in `src/domain` as pure functions with unit tests: the detectors, the policy evaluator, the hold lifecycle, the hash chain, the revert plan. Handlers and resolvers are thin.

## The pipeline, step by step

1. **Inputs.** Tool inputs come from a language model, so they are parsed with a strict schema. The caller's identity comes only from Forge's invocation context, never from the inputs.
2. **Target.** The issue is read from Jira as the calling user. If Jira would not let that person see or change it, the call stops here. Monitor mode never relaxes this.
3. **Detectors.** Deterministic code, no model. On the issue: hidden text (text too close in colour to what is behind it, invisible and tag characters, bidirectional controls, HTML comments, collapsed sections, image alternative text, sentences in link targets), instructions addressed to an AI, encoded blobs. On the content to be written: secrets, the same hidden text and instructions, links that carry data, and oversized overwrites. Each hit is a named signal. The released version, 2.3.0, has an earlier hidden-text check (colour compared with white, six invisible characters, the 20 newest comments); the collapsed sections, alternative text, link targets and the 100 newest comments are in this repository and not yet released (`docs/VERIFIED.md`, Fix 10).
4. **Policy.** Rules are asked in priority order; the first that matches decides: allow, hold or refuse. A rule can match on tool, project, issue type, field, the status or status category a transition leads to, the caller's groups, and signals, and can carry a rate cap. One person can have at most 20 changes waiting at once; the next is refused. A call no rule matches gets the site's default effect, which starts as hold.
5. **Cleared.** The decision is written to the ledger first, then the change is written to Jira as the calling user, then the execution and a before-and-after snapshot are recorded.
6. **Refused.** A ledger entry, and a reason for the agent. Nothing else.
7. **Held.** A request row stores the exact inputs, their hash, the rule, the detector hits, and the fields of the issue as they were. The agent gets a request id and is told not to retry or go another way. The hold does not need the agent to stay running.

## Approval executes

There is no "execute" tool and nothing for the agent to redeem. When an approver clicks Approve, one resolver call:

1. checks the caller's role with Jira again (Jira admin, or member of the approvers group) and the four-eyes rule;
2. recomputes the hash of the stored inputs and compares it with the one the hold was made with;
3. checks that the request is still the version the approver's page showed. The page sends a fingerprint of the change and the issue state it displayed; if the stored request has changed since (for example because another approver's attempt found the issue changed and refreshed it), nothing runs and the approver looks again;
4. reads the issue again, as the requester, and compares it with what the approver was shown. If it has changed, nothing is written: the request stays pending, the comparison is refreshed, and the approver reviews again;
5. claims the request with one conditional `UPDATE`, so two approvers cannot both win;
6. writes to Jira as the requester (`api.asUser(accountId)`, which is why the two Jira scopes allow impersonation);
7. records the approval, the execution and the snapshot.

## Ledger

Each entry holds who, what tool, where, the verdict, the rule, and ids. It never holds the content of an issue or of a change. `hash = sha256(previous hash + canonical JSON of the entry)`. The table has no code path that updates or deletes a row. Forge SQL has no transactions, so an append reads the head, inserts with a unique sequence number, and retries if another writer got there first.

What this does and does not prove, stated the same way in the app:

- Walking the chain detects any stored entry that was edited, removed or reordered.
- It cannot show that the whole chain was not rewritten from the start. A **checkpoint** (sequence number, hash, time) saved outside the app is what shows that. The Ledger page gives one after each check and compares a saved one with the ledger later.

## Review board (built, not in this version)

The source contains an AI review board that is locked off. It is unit-tested with a stand-in for the model and has never been run against a live one. Forge bills model tokens to the app's developer for every site that installs the app, so a setting an admin can reach was not a safe enough switch. While `BOARD_AVAILABLE` in `src/domain/board/available.ts` is false, the manifest declares no model, no code path reaches one, saving the setting is refused, and the pages leave the board out. `test/board-lock.test.ts` checks all of that.

How it is designed: when a change is held, a queue consumer builds an evidence pack in code and asks three examiners in parallel (context, injection, impact). They run on Forge-hosted models, have no tools, and answer by filling a fixed form. Code then drops every quote that is not an exact substring of its source and every issue key that is not in the pack. The Arbiter, which writes the recommendation, receives only those verdicts, codes, counts and names: it never sees text from the issue or the payload. A clamp in code lowers "approve" to "needs info" whenever a detector fired or the injection examiner did not say clean. Nothing the board says grants or executes anything; it is shown to the approver as advice.


## Who can do what

Every resolver asks Jira about the caller again on the server. The pages only hide what would be refused.

| Role | Can |
|---|---|
| Jira admin | Everything |
| Member of the approvers group | Approve, reject, revert; read the whole ledger |
| Anyone else | See their own held requests; read ledger entries for projects they can browse |

The content of a held change goes only to approvers and to the person who asked for it. The Auditor's tools follow the same rule as the Ledger page, so an agent cannot be used to read more than its user may.

## What Clearance does not do

- It governs its own tools. A write made another way does not pass through it. An organisation admin can block the write tools of Atlassian's own MCP server, and Clearance's tools keep working when they do. The assistant built into Rovo chat is not covered by that setting: it can still write to Jira when a person accepts its suggestion (tested 15 Dec 2026, `docs/VERIFIED.md`, "Fix 1").
- It cannot identify which AI client is calling. The agent's name on an entry is self-reported, shown as such, and never used for a decision.
- Between the last read of the issue and the write there is a window, because Jira has no conditional write. It is several calls wide, not one: a permission check, reading the comments, the conditional claim and the ledger append lie between them (measured in `paper/experiments`, 16 Dec 2026).
- Transitions and created issues cannot be reverted. Comments, labels and field updates can, while their snapshot is kept (30 days by default).

`docs/VERIFIED.md` records every platform fact this design relies on, with its source, and every test that was run live.
