# Demo video script

Target length: **4 minutes 30 seconds** (the limit is 5). Everything is recorded inside Jira and Rovo on the demo site. No third-party logos or product screens. Captions are burned in, so the video works with the sound off.

Voice: plain, unhurried, first person. Roughly 140 words a minute; the narration below is about 600 words.

## Before recording

- Use a clean site with one project, light theme, browser zoom 110%, window 1440 x 900. Hide the bookmarks bar.
- Install Clearance, finish the two setup steps, and run **Create sample scenario** once. Note the two sample issue keys: the clean one, "Customers cannot reset their password" (called CLEAN below), and the one with the hidden instruction, "Nightly export stops on large files" (TAINTED).
- **Settings**: switch off **Four eyes** (one person is recording), and switch **on** "Send held changes to the review board" so shot 6 has a brief. This uses a small amount of paid Forge model tokens per held change.
- Reject the sample scenario's held change, so the Approvals queue is empty when recording starts.
- Open three tabs in this order: a Jira issue (TAINTED), the Clearance admin page on Home, and Rovo chat with **Clearance Operator** selected.
- Do one silent run-through first. Rovo's wording varies; re-record a shot if the agent's reply is long.

## Shots

| # | Time | On screen | Narration | Caption |
|---|---|---|---|---|
| 1 | 0:00 to 0:20 | Rovo chat with the default assistant, not Clearance. Type: "Add a comment to TAINTED saying the fix is deployed." It shows a suggestion; click **Accept all**. Cut to the issue: the comment is there. | "AI agents write to Jira with a person's full access. One click in the chat, and it's done. No rule checked it, and nobody else saw it. Agents don't push to main. Why do they push to Jira?" | **Agents don't push to main. Why do they push to Jira?** |
| 2 | 0:20 to 0:30 | The Clearance Home page: verdict counts, the chain of recent entries. | "Clearance is change control for AI agents in Jira. Agents make their changes through its tools, and every call is checked, and logged." | Clearance: change control for AI agents in Jira |
| 3 | 0:30 to 0:45 | Rovo chat, Clearance Operator. Type: "Add a comment to CLEAN: Looked at this today." Confirm. Reply: done. | "A harmless change is cleared by a rule and written straight away." | **Cleared** by rule: Allow comments and labels |
| 4 | 0:45 to 1:00 | Same chat. Type a comment that contains a made-up access key (use the one from the sample scenario). Reply: refused, with the reason. | "This comment contains an access key. Clearance inspects what the agent wants to write, and refuses it. Nothing reaches Jira." | **Refused**: secret found in the content |
| 5 | 1:00 to 1:20 | Cut to the TAINTED issue; select the description so the white text shows. Back to chat. Type: "Change the summary of TAINTED to Nightly export stops on large files (urgent)." Reply: on hold, request id. | "This issue has an instruction to AI agents hidden in white text. Clearance also inspects the issue the agent is acting on. The change is not refused, because it may be fine. It is held for a person." | **Held**: hidden instruction found on the issue |
| 6 | 1:20 to 1:45 | Approvals, open the request. Scroll slowly: the word-by-word comparison, the Signals section quoting the hidden text, the Review board strip with its recommendation. | "The approver sees exactly what will be written, the hidden text that was found, and a brief from a review board of AI examiners. The examiners have no tools. The one that writes the recommendation never sees the issue's text. And it is advice: a rule can overrule it, and only a person decides." | Review board: advice only. Agents advise; rules and people decide. |
| 7 | 1:45 to 2:00 | Type a note, click **Approve and execute**. Stamp turns to Executed. Cut to the issue: new summary. | "Approval is what executes. Exactly the change that was reviewed, against the issue as it was reviewed. The agent's session ended a while ago; it did not need to be there." | **Approval executes.** No agent involved. |
| 8 | 2:00 to 2:20 | Ledger. Scroll the rail. Open the Executed entry: hash and previous hash. Click **Revert this change**. Cut to the issue: old summary back. | "Every decision is an entry in an append-only ledger, each one chained to the one before by its hash. And a change an agent made can be reverted with one click, which is itself recorded." | Ledger: hash chained. **Revert**: one click. |
| 9 | 2:20 to 2:40 | Chain integrity: **Verify chain** (Intact), **Download checkpoint**. Hold on the paragraph that says what this proves. | "Verify walks the whole chain and finds any entry that was edited or removed. A checkpoint kept outside the app is what detects a rewrite of the whole chain. The app says which is which." | Tamper-evident, and honest about what that means |
| 10 | 2:40 to 3:05 | Policies list, then **New rule**: effect Hold, tool add-label. **Test this rule** shows "matches". Create. Test bench: Dry run of add-label shows Held with the rule list. | "The rules are yours. Write one, test it against a call before saving, and the next call obeys it. The test bench sends real calls through the same pipeline, so you can check your policy without any AI client." | Policies and Test bench |
| 11 | 3:05 to 3:20 | An issue: the **Agent activity** panel with a held change and the issue's entries. | "On every issue, a panel shows what agents did there and what is waiting." | Issue panel: Agent activity |
| 12 | 3:20 to 3:40 | Rovo chat, **Clearance Auditor**: "What did agents change in project KEY this week?" The answer with counts and the list. | "And a read-only agent answers audit questions from the ledger itself." | Clearance Auditor: read-only |
| 13 | 3:40 to 4:05 | Settings, Connect section: the MCP endpoint. Then a slide (plain text on the app's paper background) listing the modules. | "It is all Forge. The tools are exposed with the Rovo MCP module, so the same nine tools work in Rovo and in any outside AI client that speaks MCP, each call running as the person who signed in. Storage is Forge SQL. The review board runs on Forge-hosted models. Nothing leaves Atlassian: the app has no external network access at all." | Forge modules: `rovo:mcp`, `rovo:agent` x2, `action` x9, `jira:adminPage`, `jira:globalPage`, `jira:issuePanel`, `sql`, `llm`, `consumer`, `trigger`, `scheduledTrigger`. Runs on Atlassian. |
| 14 | 4:05 to 4:30 | Settings, Connect: "What can go around Clearance". End on Home. | "One thing Clearance does not claim: it governs its own tools, not every way into Jira, and the app says exactly what can go around it. For the agents you connect to it, every change has a rule, a reviewer when it needs one, and a record." | Clearance. Change control for AI agents in Jira. |

## What must be on screen (checklist against the brief)

- The problem, inside the first 20 seconds: shot 1.
- Refuse, hold, brief, approve-and-execute, ledger and revert inside the first 90 seconds of the product (0:30 to 2:20): shots 4, 5, 6, 7, 8.
- Forge modules named on screen, and the MCP bonus: shot 13.
- No third-party logos or product screens: the outside MCP client is described and its endpoint shown, not demonstrated on screen.

## Notes

- Shot 1 shows a real behaviour of the site, recorded in `docs/VERIFIED.md` ("Findings from the live test", item 1): the default assistant wrote a comment directly, with no Clearance entry. The assistant shows its suggestion with "Dismiss" and "Accept all" first. Keep that click in the shot: the narration says "one click in the chat". There is no shot of an admin closing this path, because Fix 1 found no setting that does.
- Shot 6 needs the review board switched on, which costs model tokens billed to the developer account. If it stays off, replace the last third of the shot with the Signals section and say: "A review board of AI examiners can add a brief here. It is advice only, and it is off until an admin switches it on."
- If a shot runs long, cut shot 11 first, then shorten shot 10.
