# Submission checklist

Codegeist 2026 closes **Tuesday 22 December 2026, 12:00 pm Pacific Time**, which is **Wednesday 23 December, 1:00 am in Pakistan**. The plan is to submit on **21 December**. After the deadline nothing in the submission can be changed.

**Owner**: **You** is the developer. **Claude** is the coding assistant. **Status** was last updated 19 Dec 2026 (the Devpost fields and the video rows were not rechecked that day).

## Devpost fields

The text for every field is in [../DEVPOST.md](../DEVPOST.md). Copy it section by section.

| Field | Value or source | Owner | Status |
|---|---|---|---|
| Name | Clearance | You | Text ready |
| Tagline | DEVPOST.md, Tagline | You | Text ready |
| Category | Apps for Software Teams | You | To do |
| Bonus prizes | Best app with Atlassian MCP, and Best Agents (Rovo/Assignable agents). The rules allow more than one to be selected, and only one can be won. | You | To do |
| Bonus write-ups | DEVPOST.md, "Bonus: Best app with Atlassian MCP" and "Bonus: Best Agents (Rovo)" | You | Text ready |
| Inspiration, What it does, How I built it, Challenges, Accomplishments, What I learned, What's next | DEVPOST.md, sections of the same names | You | Text ready |
| How the project meets the main technology requirement | DEVPOST.md, "How the Forge requirement is met" | You | Text ready |
| "Built with" tags, if the form asks | forge, jira, rovo, mcp, typescript, react, forge-sql | You | To do |
| App ID, if the form asks | `f67ba2d4-411d-492e-9b89-c84f2c4f155d` (developer console, 15 Dec 2026) | Claude | Done |
| Category explanation, project start date, AI tools question, Forge feedback | The organisers' checklist of 15 Dec 2026 names these as required. Drafts are in DEVPOST.md, "Other fields the form asks for". Check each one before pasting. | You | Drafts ready |
| Survey questions and eligibility checkboxes | On the form | You | To do |
| Installation link ("Try it out") | The production link in [../JUDGES.md](../JUDGES.md). It was replaced on 15 Dec 2026 after the personal-data save, and checked to open "Get app". Distribution: "Sharing with anyone". | Claude | Done |
| Testing instructions | Link to `docs/JUDGES.md` in the repo | You | To do |
| Public repo link | https://github.com/MaharMuavia/clearance (public, checked 15 Dec 2026) | Claude | Done |
| Video link | Public on YouTube, under 5 minutes | You | To do |
| Screenshots uploaded | The 11 shots below. The files are in `docs/assets/screenshots/` (taken 19 Dec 2026). Uploading them to Devpost is still to do. | You | To do |

## Before submitting

| Item | Owner | Status |
|---|---|---|
| Record the video ([../VIDEO.md](../VIDEO.md): checklist, script, YouTube title, description and chapters) | You | To do |
| Upload it to YouTube as **Public**, add the captions file `docs/video-captions.srt` | You | To do |
| Send the real length and each shot's start time | You | To do |
| Re-time the captions and chapters to the recording | Claude | After the timings |
| Put the video link in the README and DEVPOST.md | Claude | After the upload |
| Take the 11 screenshots below | Claude | Done 19 Dec 2026, see "How they were taken" under Screenshots |
| GitHub > the repo > **Settings** > General > **Social preview** > Edit > Upload an image: `docs/assets/social-preview.png`. It's the picture shown when the repo link is shared. GitHub has no API for this. | You | To do |
| Add the best 2–3 screenshots to the README, under the banner | Claude | Done 19 Dec 2026 (four: held request, Operator on hold, ledger, overview) |
| Check each screenshot against the list | Claude | After they're taken |
| Developer console > Distribution > Edit: set **Stores personal data?** to **Yes** (Fix 7b) | Claude, with your OK | Done 15 Dec 2026. Saving replaced the install link; the docs carry the new one. |
| **Don't save the distribution controls again** before judging ends. Every save makes a new install link and the old one stops working. If you do save, send the new link so the docs and Devpost can be updated. | You | Standing rule |
| Optional: check the app's pages in Jira's dark theme | Claude | Done 15 Dec 2026: all pages readable; the theme is back on Light |
| Decide about the name: "Clearance for Jira (Permission Audit & Access Review)" is already on the Marketplace | You | To decide |
| Delete the "Before submitting" block at the top of DEVPOST.md | Claude | After the video and screenshots |
| Final commit and push, then tag `codegeist-2026-submission` | Claude | After the block is deleted |
| Submit on Devpost **by 21 December**, and save the confirmation (email or screenshot) | You | To do |

## Final pass (Fix 8, 15 Dec 2026)

| Check | Result | Owner | Status |
|---|---|---|---|
| `npm run check` | 28 test files, 699 tests passed. On 19 Dec 2026, after Fix 10: 769 tests passed | Claude | Done |
| `forge lint` | "No issues found." | Claude | Done |
| `forge eligibility -e production` | "The version of your app [2.2.0] that's deployed to [production] is eligible for the Runs on Atlassian program." | Claude | Done |
| Deploy to production | Not needed: no app code has changed since 2.2.0 was deployed at 04:33:47 UTC on 15 Dec 2026. Fix 9 changed the code; 2.3.0 deployed on 17 Dec 2026 and reported eligible for Runs on Atlassian (`docs/VERIFIED.md`, Fix 9). | Claude | Done |
| Fix 10 (stricter hidden-text detector) | In the repository, **not deployed**. Production stays 2.3.0, the version the video is recorded on, unless the developer decides otherwise. Deploying it would need a live test first, and it raises new false alarms (`docs/VERIFIED.md`, Fix 10). | You decide | Open |
| Smoke test on the Fix 3 site (`clearance-judge-test`) | The production build opened on Home with its data (2 cleared, 3 held, 1 refused, nothing waiting). Ledger > Verify chain: "Intact. 22 entries checked". | Claude | Done |
| Claims table at the top of VERIFIED.md | Every DEVPOST.md claim, with how and where it is proven | Claude | Done |

## Screenshots

For every shot:
- **Light theme.**
- Browser window **1440×900**, zoom 100%.
- The demo site `one-atlas-kqqs`, the **production** build, open from **Settings > Marketplace apps > Clearance**.
- Before you start: Enforce mode, approvers group `clearance-approvers`, four-eyes on.
- Take them after recording the video, so the data from the takes is there.

| # | Screen | Exact state |
|---|---|---|
| 1 | Home | **Last 7 days** selected. The counts, the chart and the chain of recent entries all visible: scroll so the chart sits just below the counts. |
| 2 | A held request | Approvals > the **pending** CLSD-10 summary change, made by asking the green Operator to change CLSD-10's summary. Scroll so **The change** and **Signals**, with the hidden sentence quoted, are both on screen. |
| 3 | The same request, executed | The same request after B has approved it: the **Executed** stamp and "decided by" in view. |
| 4 | Ledger | The rail with a **revert arc** (after a revert, as in video shot 8). Drawer open on the **Executed** entry of that change, showing Hash and Previous hash. |
| 5 | Chain integrity | Ledger, scrolled to **Chain integrity**, just after **Verify chain**: "Intact" and the checkpoint. |
| 6 | Policies | **New rule**: name "Hold labels", priority 5, effect Hold, tool `add-label`. **Test this rule** run with `add-label` on CLSD-9, label `reviewed`, showing that it matches. Take the shot before clicking Create. |
| 7 | Test bench | Add label, CLSD-9, label `checked`, **Dry run**: the verdict and the rule-by-rule list. |
| 8 | Agent activity | CLSD-10, the **Agent activity** panel open (under the Apps button below the title). |
| 9 | Rovo chat, Operator | The **green** Clearance Operator reporting the CLSD-10 summary change **on hold**, with its request id. |
| 10 | Rovo chat, Auditor | The **yellow-chart** Clearance Auditor answering "What did agents change in project CLSD this week?" |
| 11 | Settings, Connect | Settings scrolled to **Connect**: the MCP endpoint and "What can go around Clearance". |

After the shots: reset CLSD-9 and CLSD-10 as in the VIDEO.md checklist, delete the "Hold labels" rule if it was saved, and reject anything left pending.

### How they were taken (19 Dec 2026)

Taken by Claude on the demo site's **production** build, before the video, in a browser that saves captures to files. Each file is 1800×1125 pixels: a 1440×900 window at the screen's 1.25 scale, light theme, opened from Settings > Marketplace apps > Clearance. Mode Enforce, approvers group `clearance-approvers`, four-eyes on.

| File | Shot | What differs from the list above |
|---|---|---|
| `01-home-overview.png` | 1 | Counts, waiting, chain and the top of the chart. `01a-home-chart-and-activity.png` is an extra with the whole chart. |
| `02-held-request.png` | 2 | As listed: the CLSD-10 summary change the production Operator was asked for that day, request `a9031500`. |
| `03-request-executed.png` | 3 | As listed: the same request as shot 2, after the developer approved it as the second account at 11:26. Asked for by the admin account, decided by the second account, stamped Executed. |
| `04-ledger-revert-drawer.png` | 4 | As listed, on the same change: the rail shows it held (#38), approved (#39), executed (#40) and reverted (#41, #42) with the arc, and the drawer is open on entry #40 with Hash and Previous hash. This one file is 1800×1200 (the window was made 60 pixels taller so that both hashes fit). |
| `05-chain-integrity.png` | 5 | As listed: "Intact. 38 entries checked" and the checkpoint. The checkpoint file was not downloaded. |
| `06-policy-rule-test.png` | 6 | The test result ("This rule matches the call"). `06a-policy-new-rule.png` is an extra with the name, priority and effect. **Create rule was not clicked**; the Policies list was checked afterwards and has no such rule. |
| `07-test-bench-dry-run.png` | 7 | As listed. Only **Dry run** was clicked. |
| `08-issue-agent-activity.png` | 8 | As listed, with the change waiting. |
| `09-rovo-operator-on-hold.png` | 9 | As listed. The issue's Agent activity panel is also in view. |
| `10-rovo-auditor-answer.png` | 10 | As listed. The answer is the agent's own wording. |
| `11-settings-connect.png` | 11 | As listed. |

What was changed on the site to take them: CLSD-10's summary was set back to `[Sample] Nightly export stops on large files` by hand (it had been left as "Nightly export stops on large files (urgent)"); the Operator was asked for the summary change, which Clearance held (ledger entry #38); **Verify chain** was run once (38 entries, which is what shots 1 and 5 show); the developer approved the request as the second account (#39, #40); Claude then reverted it from the Ledger (#41, #42), which put CLSD-10's summary back. No rule was saved.

**The site afterwards (checked 19 Dec 2026):** CLSD-9 is `[Sample] Customers cannot reset their password` (set by hand; it had ended in "(two-person test)") and CLSD-10 is `[Sample] Nightly export stops on large files`, as the VIDEO.md checklist asks. Approvals shows "Nothing is waiting". There is no "Hold labels" rule. CLSD-9 still has two comments from the tests of 15 Dec; they were not deleted.
