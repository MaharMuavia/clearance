# Clearance: pre-submission fix prompt for Claude Code

Save this file in the repo root next to `Clearance build prompt.md` and say: "Read Clearance fix prompt.md and start Fix 0".

## Context

Clearance is finished in code: `npm run check` passes (type check, lint, 693 tests, both UI builds). An outside review on 14 Dec 2026 found that the submission's weak points are **unproven claims and missing submission assets**, not code. This prompt closes them before the Codegeist 2026 deadline: **22 Dec 2026, 12:00 PM PT (23 Dec, 01:00 Asia/Karachi)**. Plan to submit on **21 Dec** and keep the 22nd as a buffer.

Judging is three equally weighted criteria: quality of the idea, implementation, and potential impact for Atlassian users. Every fix below exists to stop a judge from marking one of those down.

## Rules that apply to every fix

1. **Same discipline as the build.** Check every platform fact against the live Atlassian docs before relying on it. Record every live test in `docs/VERIFIED.md` with date, version, steps, result, and what was *not* verified. Never write "verified" for something covered only by unit tests.
2. **Tests first for any code change.** Write the test, see it fail, then fix. `npm run check` must pass before every commit.
3. **Don't over-build.** Eight days are left. No new features except where a fix below explicitly allows one. If a fix shows that a claim is false, the default is to **correct the claim** in the app, README, JUDGES.md and DEVPOST.md, not to build around it.
4. **Split the work honestly.** Some steps need me (the developer): browser sign-ins, Atlassian Administration, adding a user, the Distribution form, recording the video. For each of those, stop and give me a short numbered checklist with the exact screens and buttons, then wait for my result before you write it down. Never guess what I saw.
5. **Deploy to development first**, then production once the fix is verified. Bump versions as Forge requires. Note which version each test ran on.
6. **Commits:** one commit per fix, with a clear message in the repo's existing style ("Fix 2: run the review board against live models"). No AI attribution, no `Co-Authored-By` trailer, no "Generated with" footer. Push after each fix.
7. **At the end of each fix**, print a three-line status: what is now proven, what changed in the docs, and what is still open.

---

## Fix 0: Baseline (15 minutes)

1. `git pull`, `npm install`, `npm --prefix static install`, `npm run check`. Report the result.
2. `forge whoami`, `forge environments list`, and confirm which versions are deployed to development and production.
3. Read `docs/VERIFIED.md` in full, especially "Phase 7 exit test", "Findings from the live test" and "Not documented". Make a list of every "not verified" item and map each one to a fix below or to "accepted, stays documented".
4. Show me the list. Don't start Fix 1 until I say go.

---

## Fix 1: Prove (or correct) the lock-down claim. Highest priority.

**The claim:** "Switch off write access for other AI connectors with Atlassian's admin controls and leave Clearance as the write path." The README, JUDGES.md, DEVPOST.md (twice) and the Settings > Connect page all say this. It has never been tested. A judge's first question will be: "Why wouldn't an agent just use Rovo's built-in Jira write actions?"

### 1a. Research (you)
Using the live docs (developer.atlassian.com, support.atlassian.com, Atlassian Administration help), answer each question with a source URL:
- Can an org or site admin switch off **write** actions for Rovo's built-in Jira skills or the default Rovo agent, separately from read? Where exactly in the settings?
- Can an admin switch off write access for the **Atlassian Remote MCP Server** (the first-party `mcp.atlassian.com` connector), separately from read, while leaving a Forge app's `rovo:mcp` tools enabled?
- Is any of this per site, per org, per product, or per user group? Is it in beta, or limited to certain plans?
- Does turning these off also turn off Clearance's own actions, since they are Rovo actions too?

Write the answers into a new section of VERIFIED.md: "Fix 1: making Clearance the only write path".

### 1b. Live test (me, with your checklist)
Give me the exact steps to:
1. Apply the most restrictive configuration the docs allow on `one-atlas-kqqs`.
2. In Rovo chat with the **default** assistant, ask: "Add a comment to CLSD-6 saying lockdown test." Record what happens: refused, no write tool offered, or written anyway.
3. Do the same from an outside MCP client connected to Atlassian's own MCP server, if that can be configured.
4. With Clearance Operator, make the same request and confirm it still works and is governed.
5. Put the configuration back the way it was, or leave it, as I decide.

### 1c. Act on the result
- **If the lock-down works:** make the Settings > Connect section give the exact path (screen names, toggle names) instead of a general sentence. Update JUDGES.md with an optional "Make it the only write path" step. Add a video shot (see Fix 5): default assistant blocked → Clearance Operator governed.
- **If it only partly works** (for example, the MCP server can be locked down but Rovo's built-in skills can't): say exactly that, everywhere the claim appears. Reword the impact story as "the governed write path for every agent and MCP client you connect, plus the audit trail", and list what the lock-down can't cover as a limitation in the app and in DEVPOST.md "What's next".
- **If it doesn't work at all:** same rewording, more strongly. Then investigate, without building yet, whether a Forge product event trigger (for example `avi:jira:commented:issue`, `avi:jira:updated:issue`) carries any field that would let Clearance *detect* an agent write that bypassed it and record it in the ledger as "ungoverned write". Report what the event payload contains, with a live sample. Only build a detector if the payload gives a reliable signal **and** I approve it. Then: tests first, record-only (never blocks), clearly labelled as best effort.

**Done when:** every place the claim appears matches what was proven live, and VERIFIED.md has the test.

---

## Fix 2: Run the review board against live models

The review board is the multi-agent centrepiece (three examiners plus the Arbiter) and has never made a real `chat` call. Video shot 6 depends on it.

1. **Check model and price.** List the models Forge LLM currently offers and their prices from the live docs. Confirm that the model the board uses is still available. If the cheapest suitable model has changed, say so before switching.
2. **Set a hard budget first.** In Settings, set the per-review token budget to the lowest value that can fit three examiners and the Arbiter, based on prompt sizes (count them from `src/domain/board/prompts.ts` with real sample inputs). Tell me the worst-case cost per review before the first call. **Don't make any model call until I confirm.**
3. **Live runs on development**, in this order, one at a time, checking the log after each:
   - a. A hold caused by the hidden-instruction sample issue (CLSD-10 or a fresh sample). Expected: the Injection examiner quotes the hidden sentence, the quote is an exact substring, and the recommendation is clamped to needs_info.
   - b. A hold on a clean issue caused only by a rule (for example, the test rule "Hold labels in CLSD"). Expected: approve or needs_info, with no invented quotes.
   - c. A `TARGET_CHANGED` re-review: edit the issue, approve, and confirm a fresh brief is queued.
   - d. A budget-exceeded case: set the budget too low and confirm it degrades to "Unavailable" with zero calls.
   - e. Two holds at once, to check the consumer under concurrency.
4. For every run, record: model, input and output tokens per examiner and for the Arbiter, wall-clock time to brief ready, the recommendation, and whether the clamp changed it. Work out the **measured cost per brief** (median and maximum).
5. **Bugs:** anything that breaks gets a failing test first, then a fix, then the run repeated. Real model output often breaks closed-form parsers (extra prose, code fences, trailing commas, a different key order). If a parser rejects output that is valid in meaning, fix the parser leniency in one place and add the real output as a test fixture. **Never** relax quote checking or the clamp.
6. Update:
   - VERIFIED.md: a new "Fix 2: review board live" section. Mark the Phase 4 "not verified live" items as done or still open.
   - DEVPOST.md: replace the **[REVIEW BOARD STATUS]** paragraph with the measured cost per brief and one sentence on the injection case. Delete the "before submitting" note about it.
   - JUDGES.md: one line saying judges can switch the board on, and what it costs the developer per review.
7. Recommend whether the board should stay **off by default** for judges' installs (the cost lands on me). My default is off, with JUDGES.md telling them how to switch it on. Flag it if you think on-by-default with a small budget would judge better.

**Done when:** at least runs a, b and d have passed live, the cost is measured, and the Devpost text is updated.

---

## Fix 3: Clean install through the judges' link

Judges install only through the link in JUDGES.md. It has never completed an install.

1. Give me the steps to get a **second, empty Atlassian Cloud developer site** (free developer site or `forge site provision`), with Rovo if possible. It must have no Clearance build on it.
2. Before I start: confirm in the developer console that the production environment's **Distribution** is "Sharing", and that the install link in JUDGES.md is the one the console currently shows for **production**. Regenerate it if needed.
3. I follow JUDGES.md word for word, starting from the link, on the new site, in a private browser window, timing each step. You give me a sheet to fill in, one row per JUDGES.md step: expected, actual, time.
4. Steps I run on that install: install via link → setup → sample scenario → Test bench dry run and live run → Approvals (four-eyes message, then switch it off, then approve) → Ledger revert → Verify chain → Agent activity panel → **Rovo: Clearance Operator and Clearance Auditor** (these have never been called on production) → outside MCP client against the production endpoint, if time allows.
5. Fix every place where the guide and the screens differ, in the guide (or in the app if the app is wrong). Retest any step you changed.
6. Record the result in VERIFIED.md as "Fix 3: clean-site install through the link" and delete the related "not verified" lines from the Phase 7 section, with a pointer to this section.
7. Remove the conditional note in DEVPOST.md about the clean-site line only once it has passed.

**Done when:** a stranger's path (link → working, non-empty product → Rovo agents) has passed on an empty site.

---

## Fix 4: Second person, absent requester

The headline feature, "approval executes as the requester after the agent's session has ended", has only run with requester = approver.

1. Give me the steps to add a second user to the demo site (a second email address I control), with Jira access and Rovo access, **not** a Jira admin.
2. Create a group `clearance-approvers`. Set it as the approvers group in Settings. Put user B in it.
3. Live tests, with four-eyes **on**:
   - a. User A (through Clearance Operator or the MCP client) makes a change that gets held. User A signs out completely. User B approves. Expected: the write appears in Jira **authored by A**, not B and not the app. Check through the REST API (comment author or changelog author).
   - b. A tries to approve their own request through the resolver, not only the disabled button: expect `SELF_APPROVAL` from the server. Write a small script or use the browser console, whichever needs no new production code.
   - c. A third account that is neither admin nor in the group, or user B removed from the group: expect `NOT_APPROVER` from the server.
   - d. Two browsers (A as admin and B) click Approve on the same request at the same moment: exactly one execution, and one ledger `approval` row.
   - e. Revert of a **comment** and of a **label** (listed as not verified in Phase 3).
   - f. With outgoing email turned on for the site (Jira settings > System > Outgoing mail), a hold sends the notify email to the group. Confirm delivery in B's inbox. If I decide not to turn on email, leave it documented as not verified.
4. Record everything in VERIFIED.md as "Fix 4: two-person approval", including which Phase 3 "not verified" items are now closed.
5. Put four-eyes back to how JUDGES.md expects it.

**Done when:** a, b, c and e have passed live.

---

## Fix 5: Video assets

I record. You prepare everything else.

1. **Update `docs/VIDEO.md`** to match what Fixes 1 to 4 proved:
   - Shot 1 stays: the default assistant writes directly (the bypass, reproducible).
   - **New shot 1b**, only if Fix 1 proved the lock-down works: an admin turns write access off, the default assistant can no longer write, and Clearance Operator still can, governed. 10 to 15 seconds. Cut time elsewhere to stay under 4:45.
   - Shot 6 uses a **real** review board brief, from Fix 2.
   - Shot 7: if Fix 4 passed, approve as user B while A is signed out, and say so in the narration ("the person who asked has gone home").
   - Check every narration line against VERIFIED.md. No line may claim something that isn't verified live.
2. Produce `docs/video-captions.srt` from the final narration, timed to the shot table.
3. Produce a **recording checklist** (setup state, tabs, zoom, which sample keys, the budget setting, four-eyes state, reset steps between takes) at the top of VIDEO.md.
4. Write the YouTube title, description (with the repo link and a one-line summary) and chapters from the shot table.
5. After I record: I give you the duration and shot timings, and you re-time the SRT.

Video rules from the hackathon: under 5 minutes, public on YouTube or Vimeo, shows the app working.

**Done when:** I have a script, captions, a checklist, and YouTube text that match only proven claims.

---

## Fix 6: Differentiation from Atlassian's guardrail apps

VERIFIED.md finding 3: `forge-rovo-guardrail-change` and `forge-rovo-guardrail-queues` were already installed on the demo site, and the follow-up never happened.

1. Find out what they are: the Connected apps details page (give me steps if it needs my browser), the vendor, the scopes, any public source (search Atlassian's Bitbucket and GitHub sample repos and developer.atlassian.com for the names), and what modules they use.
2. Also search for anything Atlassian has shipped or announced since mid-2026 on **governing Rovo or MCP write actions**: approval steps, admin per-tool controls, audit logs for AI actions. Note the dates and sources.
3. Write a comparison of Clearance against each one, covering: what it intercepts, whether it holds for a person, whether approval executes, the tamper-evident ledger, revert, detectors in both directions, outside MCP clients, Runs on Atlassian.
4. Add a short "How this differs from what exists" paragraph (at most 120 words) to DEVPOST.md under "Inspiration" or "What it does". Plain facts, no attacks on Atlassian's own work. If one of them already does most of what Clearance does, **tell me plainly** before writing anything. The pitch would need to change.

**Done when:** the paragraph is in DEVPOST.md with sources recorded in VERIFIED.md.

---

## Fix 7: Smaller items

### 7a. Bonus prize selections
Read the **official rules** on the Codegeist 2026 Devpost page (not third-party listings). Confirm:
- whether an entry can select more than one bonus prize;
- what each bonus asks for (extra materials, write-ups, screenshots).

Clearance qualifies on its merits for **Best MCP App** and **Best Rovo Agent** (it has two agents). If more than one bonus can be chosen, add a "Bonus: Best Rovo Agent" section to DEVPOST.md, written like the MCP one: what each agent does, its guardrails (Operator acts only through governed tools and treats issue text as data; Auditor is read-only and scoped to what the user can browse), and what was verified live. Confirm any other submission requirement (App ID from the developer console, repo access, video link) and put them in a final checklist (Fix 8).

### 7b. Personal data answer
1. Re-read the current Atlassian user privacy guide and the Forge-specific privacy and data residency docs. Find out whether storing bare `accountId`s counts as personal data **for Forge apps**, and whether Forge apps must use the Personal data reporting API or have a Forge-specific path.
2. My expectation: an account id identifies a person, so the honest answer on the Distribution form is **Yes**. Tell me if the docs say otherwise, with a source.
3. If Yes: don't build the reporting job now. In PRIVACY.md and VERIFIED.md, state plainly that the app stores account ids for requester and approver, that names are never stored, and that erasure of closed accounts is **not yet implemented**. Explain the design conflict with an append-only ledger and the intended approach (for example, a ledger entry that records erasure, with ids replaced in non-hashed display fields; describe it, don't build it). Add it to DEVPOST.md "What's next".
4. Give me the exact answer to enter on the Distribution form, and I'll update it.

### 7c. Repo presentation
1. Move `Clearance build prompt.md` and this file into `docs/process/` with a one-line README there: "The plans this app was built from."
2. In VERIFIED.md, keep the "Corrections to the build prompt" content but update the path references. Don't rewrite history or hide that a plan existed. Just get it out of the repo root, which is the first thing a judge sees.
3. Check the README top section reads well for a judge in 30 seconds: what it is, the install link, the video link (placeholder until Fix 5), screenshots (Fix 8), and docs.
4. Search the Atlassian Marketplace for an app already called "Clearance". If there's a clash, tell me. Don't rename before submission without my approval.

### 7d. Minor hardening, only if time remains after Fixes 1 to 6
- Phase 1 found that 8 simultaneous ledger appends used 4 of 5 retry attempts. Run a 20-call burst through the outside MCP client on development. If any append fails, raise the retry limit or add jitter, with a test.
- Check the narrow-layout navigation fix from 5.10.0 (not looked at after deploy).
- Check the new pages in the dark theme (give me steps to switch Jira's theme).

---

## Fix 8: Final pass and submission package

1. `npm run check`, `forge lint`, `forge eligibility -e production`. Report the real output.
2. Deploy the final version to production. Confirm the install link still points at it. Do one last 5-minute smoke test on the Fix 3 site, upgraded to the final version.
3. Make sure README, JUDGES.md, DEVPOST.md, VIDEO.md, PRIVACY.md and the in-app text all make the **same claims**. Write a "claim → where it's proven" table at the top of VERIFIED.md. Every claim in DEVPOST.md must appear in it. Delete or soften any claim that isn't in it.
4. Screenshots: produce the shot list from DEVPOST.md with the exact state for each one (which issue, which filter, light theme, window 1440×900). I take them; you check them against the list.
5. Write `docs/process/SUBMISSION-CHECKLIST.md`, every box with an owner (me or you) and a status:
   - Devpost fields: name, tagline, track (Software Teams), bonus selections, every text field from DEVPOST.md
   - App ID from the developer console
   - install link (production, sharing on)
   - public repo link
   - public video link
   - screenshots uploaded
   - Distribution form answered (7b)
   - DEVPOST.md "before submitting" block deleted
   - submitted by 21 Dec, with confirmation saved
6. Final commit and push. Tag `codegeist-2026-submission`.

---

## Order and timebox

| Day (Dec) | Work |
|---|---|
| 14–15 | Fix 0, Fix 1 (research, live test, rewording), Fix 2 (budget, live runs) |
| 16 | Fix 3 (clean site through the link), Fix 4 (second person) |
| 17 | Fix 6, Fix 7a–7c, update VIDEO.md (Fix 5 steps 1–4) |
| 18–19 | I record the video; you re-time the captions; screenshots; Fix 7d if time |
| 20 | Fix 8 |
| 21 | Submit |
| 22 | Buffer only. Deadline 12:00 PM PT. |

If something slips, cut in this order: 7d, then 4f (email), then 2e, then 1c's detector investigation. **Never cut Fix 1b, 2a, 3 or the video.**
