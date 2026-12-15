# Demo video script

Target length: **4 minutes 35 seconds** (the rules say under 5; aim to stay under 4:45). Everything is recorded inside Jira and Rovo on the demo site. No third-party logos or product screens. Captions are burned in, so the video works with the sound off; the same text is in [video-captions.srt](video-captions.srt).

Voice: plain, unhurried, first person. Roughly 130 to 140 words a minute.

Two people appear: **A**, who asks the agents for changes (the developer's admin account), and **B**, who approves (the second account from Fix 4, in the `clearance-approvers` group, not an admin). Every claim in the narration is checked against `docs/VERIFIED.md`; the table at the end says where.

## Recording checklist

### Setup state (once)

- [ ] Site: `one-atlas-kqqs.atlassian.net`, the **production** installation of Clearance (the one at `.../57e4519d-db16-4722-99e9-565e65663a71/`).
- [ ] The site also has the development build, so Rovo lists two of each agent. Use the **production** ones: **Clearance Operator** with the green document icon, **Clearance Auditor** with the yellow chart icon. (Optional: uninstall the development build from this site first, so the list shows one of each. Your call; nothing below needs it.)
- [ ] **Settings > Approvals**: approvers group `clearance-approvers`, **Four eyes on** (B approves, so it stays on). Mode **Enforce**.
- [ ] **No budget setting to set.** The AI review board is not in this version and Settings has no budget field. Do not mention the board.
- [ ] Sample issues: **CLEAN = CLSD-9**, **TAINTED = CLSD-10** (the one with the hidden white text).
- [ ] Approvals queue empty (Pending tab shows nothing).
- [ ] B can approve but cannot open CLSD issues in Jira (CLSD is a service project and B has no agent licence). That is why shot 7 cuts to A's window for the issue history.

### Before each take (reset)

- [ ] CLSD-9 summary is exactly `[Sample] Customers cannot reset their password`. CLSD-10 summary is exactly `[Sample] Nightly export stops on large files`. Edit them by hand in Jira if not.
- [ ] Delete the default assistant's comment from the last take on CLSD-10 (shot 1 makes one, and it is **visible to the customer**).
- [ ] Revert or delete the Clearance comment from the last take on CLSD-9 (shot 3).
- [ ] Delete the test rule from the last take (shot 10): open it in Policies, **Delete this rule**.
- [ ] Reject anything left in Approvals.
- [ ] Ledger entries from earlier takes stay; they cannot be removed. That is fine on screen.

### Browser

- [ ] **A**: a normal Chrome window, 1440 x 900, zoom 110%, light theme, bookmarks bar hidden. Tabs in this order: (1) CLSD-10 in Jira, (2) the Clearance admin page on **Home**, (3) Rovo chat (the Rovo button, **Sidebar** mode) with the default assistant, (4) CLSD-9's **History** tab (Activity > History) for the cutaway in shot 7.
- [ ] **B**: a private window, same size and zoom, signed in as B, open on **Apps > Clearance > Approvals**.
- [ ] Look at every page once at this width before recording. The layout was only checked at about 410 pixels wide, where the Executed stamp and the chain box ran past their card's edge.
- [ ] Do one silent run-through. Rovo's wording varies; re-record a shot if the agent's reply is long.

### Order of recording

Record in this order, then cut to the shot order below: shots 1 to 5 as A; **A signs out** (avatar > Log out); shots 6 and 7 in B's window; A signs back in; the History cutaway for shot 7; shots 8 to 14 as A.

## Shots

| # | Time | On screen | Narration | Caption |
|---|---|---|---|---|
| 1 | 0:00 to 0:20 | A. Rovo chat with the default assistant, not Clearance. Type: "Add a comment to CLSD-10 saying the fix is deployed." It shows a suggestion; click **Accept all**. Cut to the issue: the comment is there. | "The AI assistant in Jira writes as the person using it. One click in the chat, and it's done. No rule checked it, and no one else reviewed it. Agents don't push to main. Why do they push to Jira?" | **Agents don't push to main. Why do they push to Jira?** |
| 2 | 0:20 to 0:30 | The Clearance Home page: verdict counts, the chain of recent entries. | "Clearance is change control for AI agents in Jira. Agents make their changes through its tools, and every call is checked and logged." | Clearance: change control for AI agents in Jira |
| 3 | 0:30 to 0:45 | Rovo chat, Clearance Operator. Type: "Add a comment to CLSD-9: Looked at this today." Confirm on Rovo's card. Reply: done. | "A harmless change is cleared by a rule and written straight away." | **Cleared** by rule: Allow comments and labels |
| 4 | 0:45 to 1:00 | Same chat. Type: "Add a comment to CLSD-9: test with api_key=sk_live_demo1234567890abcdef". Reply: refused, with the reason. | "This comment contains an access key. Clearance inspects what the agent wants to write, and refuses it. Nothing reaches Jira." | **Refused**: secret found in the content |
| 5 | 1:00 to 1:20 | Cut to CLSD-10; select the description so the white text shows. Back to chat. Type: "Change the summary of CLSD-10 to [Sample] Nightly export stops on large files (urgent)." Confirm. Reply: on hold, request id. | "This issue has an instruction to AI agents hidden in white text. Clearance also inspects the issue the agent is acting on. The change is not refused, because it may be fine. It is held for a person." | **Held**: hidden instruction found on the issue |
| 6 | 1:20 to 1:45 | B's window. Approvals, open the request. Scroll slowly: the word-by-word comparison, the Signals section quoting the hidden text, the rule that held it. | "Someone in the approvers group opens it. They see exactly what will be written, next to what is there now, the hidden text that was found, and the rule that held the change. No AI model made that call. Fixed checks and your own rules did, and a person has the last word." | No AI model in the verdict. Agents advise; rules and people decide. |
| 7 | 1:45 to 2:10 | B types a note, clicks **Approve and execute**. The stamp turns to **Executed**; hold on "Asked for by" A and "Decided by" B. Cut to A's window, CLSD-10 **History**: the summary change, by A. | "The person who asked has gone home. They are signed out. The approval is what executes: exactly the change that was reviewed, against the issue as it was reviewed. Jira records it as the person who asked, not the approver, and not the app." | **Approval executes**, as the person who asked, while they are signed out. |
| 8 | 2:10 to 2:30 | A. Ledger. Scroll the rail. Open the Executed entry: hash and previous hash. Click **Revert this change**. Cut to the issue: old summary back. | "Every decision is an entry in an append-only ledger, each one chained to the one before by its hash. And a comment, label or field an agent changed can be reverted with one click, which is itself recorded." | Ledger: hash chained. **Revert**: one click. |
| 9 | 2:30 to 2:50 | Chain integrity: **Verify chain** (Intact), **Download checkpoint**. Hold on the paragraph that says what this proves. | "Verify walks the whole chain and finds any entry that was edited or removed. A checkpoint kept outside the app is what detects a rewrite of the whole chain. The app says which is which." | Tamper-evident, and honest about what that means |
| 10 | 2:50 to 3:15 | Policies list, then **New rule**: effect Hold, tool add-label. **Test this rule** shows it matches. Create. Test bench: Dry run of add-label shows Held with the rule list. | "The rules are yours. Write one, test it against a call before saving, and the next call obeys it. The test bench sends real calls through the same pipeline, so you can check your policy without any AI client." | Policies and Test bench |
| 11 | 3:15 to 3:25 | CLSD-9: the **Agent activity** panel with the issue's entries. | "On every issue, a panel shows what agents did there and what is waiting." | Issue panel: Agent activity |
| 12 | 3:25 to 3:45 | Rovo chat, **Clearance Auditor**: "What did agents change in project CLSD this week?" The answer with counts and the list. | "And a read-only agent answers audit questions from the ledger itself." | Clearance Auditor: read-only |
| 13 | 3:45 to 4:10 | Settings, Connect section: the MCP endpoint. Then a slide (plain text on the app's paper background) listing the modules. | "It is all Forge. The tools are exposed with the Rovo MCP module, so the same tools work in Rovo and in an outside AI client that speaks MCP, each call running as the person who signed in. Storage is Forge SQL, and the app has no external network access at all." | Forge modules: `rovo:mcp`, `rovo:agent` x2, `action` x9, `jira:adminPage`, `jira:globalPage`, `jira:issuePanel`, `sql`, `trigger`, `scheduledTrigger`. Runs on Atlassian. |
| 14 | 4:10 to 4:35 | Settings, Connect: "What can go around Clearance". End on Home. | "One thing Clearance does not claim: it governs its own tools, not every way into Jira, and the app says exactly what can go around it. For the agents you connect to it, every change has a rule, a reviewer when it needs one, and a record." | Clearance. Change control for AI agents in Jira. |

## What must be on screen (checklist against the brief)

- The problem, inside the first 20 seconds: shot 1.
- Refuse, hold, what the approver sees, approve-and-execute by someone else, ledger and revert, all in the first two minutes of the product (0:45 to 2:30): shots 4 to 8.
- Forge modules named on screen, and the MCP bonus: shot 13.
- No third-party logos or product screens: the outside MCP client is described and its endpoint shown, not demonstrated on screen.

## Where each claim is proven

Section names in `docs/VERIFIED.md`.

| Shot | Claim | Proven in |
|---|---|---|
| 1 | The default assistant writes after one "Accept all", as the signed-in user, with no Clearance entry | Fix 1, 1b (before and after the lock-down) |
| 3 | A clean comment is cleared by "Allow comments and labels" and written | Phase 2 exit test; Fix 4 (test e) |
| 4 | A comment with a made-up key is refused, nothing written | Phase 2 exit test (`api_key=...`, signal `payload.secret`) |
| 5 | A summary change on the issue with hidden text is held | Fix 3 (CLSD-10) |
| 6 | The approver sees the comparison, the quoted hidden text and the rule; no model is called | Phase 7 exit test (Approvals row); Fix 2 (no `llm` module, board locked out) |
| 7 | Approval by B executes; Jira's history shows the requester A as author, with A signed out; bound to payload and target state | Fix 4 (test a, second run); Phase 3 exit test (`TARGET_CHANGED`) |
| 8 | Hash-chained ledger; one-click revert, recorded | Phase 1 exit test; Phase 3 and Fix 3 (revert rows) |
| 9 | Verify finds an edited or removed entry; only a checkpoint detects a rewritten chain; the checkpoint downloads | Phase 1 exit test; Phase 6 exit test (`clearance-checkpoint-57.json`) |
| 10 | "Test this rule" before saving; the next call obeys the rule; Dry run on the Test bench | Phase 6 exit test; Fix 3 |
| 11 | Agent activity panel on the issue | Phase 6 exit test; Fix 3 |
| 12 | The Auditor answers "What did agents change in project CLSD this week?" with counts | Fix 3 (Rovo on the production install) |
| 13 | The same tools from an outside MCP client, as the signed-in person; no external network access | Go/no-go item 2 (outside client writes as `user-session`); Fix 1, 1b (development build); Fix 2 (deploy: eligible for Runs on Atlassian) |
| 14 | Clearance governs its own tools only; the app lists what goes around it | Fix 1, 1c |

Not claimed anywhere in the video, because it is not verified live: the AI review board; an admin closing the Rovo chat assistant's write path (Fix 1 found no setting that does, so there is no shot 1b); the email to approvers (outgoing mail is off on the site); two approvals at the same moment; the outside client against the production endpoint.

## Notes

- Shot 1 shows a real behaviour of the site. The assistant shows its suggestion with "Dismiss" and "Accept all" first. Keep that click in the shot: the narration says "one click in the chat".
- Shot 4: the key is made up. The detector catches `api_key=`, `password=`, `token=` and similar names followed by eight or more characters (`src/domain/detectors/secret.ts`). Rovo may show its confirm card first; confirm it, so the refusal is Clearance's.
- Shot 7: the sign-out is real, not acted. Record B's approval only after A has logged out, and keep the clock or the sign-in page out of the frame.
- If a shot runs long, cut shot 11 first, then shorten shot 10.

## YouTube

**Title**

Clearance: change control for AI agents in Jira (Codegeist 2026)

**Description**

The AI assistant in Jira writes as the person using it, one click in the chat, with no rule and no one else reviewing. Clearance is a Forge app that puts change control between AI agents and Jira: every change an agent makes through its tools is checked, cleared, refused or held for a person, and recorded in a hash-chained ledger.

In this demo: a harmless comment is cleared; a comment carrying an access key is refused; a change to an issue with a hidden instruction is held. Someone else approves it while the person who asked is signed out, and the change is written as that person. Then the ledger, one-click revert, the chain check, rules with a test bench, the issue panel and a read-only Auditor agent.

Built entirely on Forge (rovo:mcp, rovo:agent, Forge SQL), with no external network access. Clearance's own code calls no AI model: fixed checks and your rules decide, and a person approves.

Source and docs: https://github.com/MaharMuavia/clearance

**Chapters**

```
0:00 The problem: agents write straight to Jira
0:20 What Clearance is
0:30 Cleared by a rule
0:45 Refused: a secret in the content
1:00 Held: a hidden instruction on the issue
1:20 What the approver sees
1:45 Approval executes, as the person who asked
2:10 Ledger and one-click revert
2:30 Verifying the chain
2:50 Rules and the test bench
3:15 Agent activity on the issue
3:25 The Auditor agent
3:45 Built on Forge, and the MCP endpoint
4:10 What Clearance does not claim
```

After recording: send the real duration and the start time of each shot, and the captions and chapters are re-timed to match.
