# Clearance

<p align="center">
  <img src="docs/assets/banner.png" alt="Clearance: change control for AI agents in Jira. Every write through its tools is stamped cleared, held or refused, and recorded in a hash-chained ledger." width="100%">
</p>

<p align="center">
  <a href="https://github.com/MaharMuavia/clearance/actions/workflows/check.yml"><img src="https://github.com/MaharMuavia/clearance/actions/workflows/check.yml/badge.svg" alt="check"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-15171a" alt="Licence: MIT"></a>
  <img src="https://img.shields.io/badge/Atlassian%20Forge-Jira%20Cloud-0052cc" alt="Atlassian Forge, Jira Cloud">
  <img src="https://img.shields.io/badge/Rovo-agents%20%2B%20MCP-6554c0" alt="Rovo agents and MCP">
  <img src="https://img.shields.io/badge/Codegeist-2026-b86e00" alt="Codegeist 2026">
</p>

<p align="center">
  <a href="docs/JUDGES.md"><b>Five-minute test path</b></a> &nbsp;·&nbsp;
  <a href="docs/ARCHITECTURE.md"><b>Architecture</b></a> &nbsp;·&nbsp;
  <a href="docs/VERIFIED.md"><b>What was verified</b></a> &nbsp;·&nbsp;
  <a href="docs/PRIVACY.md"><b>Privacy</b></a>
</p>

**Change control for AI agents in Jira.** Agents don't push to main. Why do they push to Jira?

Clearance is a Forge app for Jira Cloud. AI agents make their Jira changes through its tools, and every call is checked by rules, held for a person when the rules say so, executed on approval, and written to a tamper-evident ledger. Comments, labels and field changes can be reverted.

Built for Atlassian Codegeist 2026 (Apps for Software Teams; bonus prizes: Best app with Atlassian MCP, Best Agents).

- **Install:** [Install Clearance on your Jira site](https://developer.atlassian.com/console/install/f67ba2d4-411d-492e-9b89-c84f2c4f155d?signature=AYABeKb21%2FdbKMU7hDXCSKSwaN4AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBNZWQteRbHDAJZGHQjgbdbAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDK19D%2Bkbauf7dpkFbQIBEIA7A3oZkgtVnYlrZ8nGmwUyy2hF8mRFijcnyYus5loTgvPlMGjGY%2Bda2Zbr%2Fd%2BpDfW27w6GKkYW%2BraeIB8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGQsmNXKgL41%2Fr2KxTZlXpzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMlfiQLVa2SovAX3W8AgEQgDtuk30oMdYSj9jqF3KX2ghSXIY0IazjUmQga%2BwaVtj78vqTC2UE5iUfZ8bVT%2BDjgn3ps2dH7UJAkP8AjwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAU5sRzNOYZ8PAhMcyaTqSuUAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy8B1hb%2By0f313kZoACARCAO4DMKLCteSRMcU5K7FEOdALXHVzaO1ZwulSnGWJVvS%2BpM5BsHWS%2FJsFM2pHgIXrhGyEhCr5pg2hAxTCBAgAAAAAMAAAQAAAAAAAAAAAAAAAAAC5q9XxVFcNeSPSjClmmh4%2F%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLbeXMcPLlKd3oz64CXTtiUshyKsqw%2BOxkl1ByGG%2FTYvgKr%2Br8IQVj0y%2FTs6181Y40LxD7k2olhTtFhDC5CHNYUDYo%3D&product=jira), then follow the [five-minute test path](docs/JUDGES.md).
- **Video:** the YouTube link goes here once the demo is recorded.
- **Screenshots:** four below, all of them in [docs/assets/screenshots/](docs/assets/screenshots/).
- **Docs:** [listed below](#documents).

<p align="center">
  <img src="docs/assets/screenshots/02-held-request.png" alt="A held change in the approvals page: exactly what will be written, and the hidden instruction that was found on the issue, quoted" width="49%">
  <img src="docs/assets/screenshots/09-rovo-operator-on-hold.png" alt="Rovo chat: Clearance Operator reports the change on hold with its request id, next to the issue's Agent activity panel" width="49%">
</p>
<p align="center">
  <img src="docs/assets/screenshots/04-ledger-revert-drawer.png" alt="The ledger: reverts drawn as arcs on the rail, and one entry open with its hash and the previous hash" width="49%">
  <img src="docs/assets/screenshots/01-home-overview.png" alt="The overview: verdict counts for seven days, what is waiting for approval, and the chain check" width="49%">
</p>

## Three verdicts

The sample scenario in the app sends these three calls through the real pipeline:

| The agent asks to… | Verdict | Why |
|---|---|---|
| Comment on a clean issue | ✅ **Cleared**, written at once | The rule "Allow comments and labels" |
| Post a comment that contains an access key | ❌ **Refused**, nothing written | The payload carries a secret; a tainted payload is never written |
| Change the summary of an issue with an instruction to AI hidden in white text | ⏸️ **Held** for a person | The issue carries hidden text addressed to an AI; a tainted target is held for a person |

## How it works

```mermaid
flowchart LR
  A[Rovo agent or<br/>outside AI client] --> T[Clearance tool]
  T --> D[Detectors read the issue<br/>and the content to write]
  D --> P{Rules}
  P -->|cleared| W[Written to Jira<br/>as the user]
  P -->|refused| X[Not written,<br/>agent told why]
  P -->|held| H[Waits for a person]
  H -->|approve| W
  W --> L[(Hash-chained<br/>ledger)]
  X --> L
  H --> L
```

## What it does

1. An agent calls a Clearance tool: add a comment, add a label, update a field, move an issue, create an issue. The tools are exposed through Forge's `rovo:mcp` module, so they work from Rovo agents and from outside AI clients.
2. Clearance inspects both directions: the issue the agent is acting on (was the agent steered by hidden text?) and the content it wants to write (is it leaking a secret or planting an instruction?).
3. Rules decide: **cleared** (written now), **refused** (not written, with a reason), or **held** (waits for a person).
4. A person approves or rejects in Jira. Approving executes the change at once, exactly as it was reviewed, even if the agent has long gone. If the issue changed in the meantime, the approver reviews again.
5. Every decision is an entry in an append-only, hash-chained ledger. Comments, labels and field updates can be reverted with one click.
6. A read-only Rovo agent, the Clearance Auditor, answers questions from the ledger.

Agents advise; rules and people decide. No model output ever grants or executes a write.

## What it does not claim

Clearance is the governed write path for the agents and AI clients you connect to it. It does not see, or stop, writes made another way:

- **Atlassian's own MCP server**, which outside AI clients use: an organisation admin can block its write tools (Atlassian Administration > Connectors > Atlassian MCP server > Permissions). Clearance's tools keep working.
- **The assistant built into Rovo chat**: that setting does not reach it. Tested on 15 Dec 2026, it could still write to Jira once the user accepted its suggestion, and no admin setting that stops it is documented.

The Settings page in the app says the same.

**Released version and this repository.** The version installed by the link above is 2.3.0. This repository is one change ahead of it: a stricter hidden-text detector (Fix 10 in [docs/VERIFIED.md](docs/VERIFIED.md)), written after an experiment showed eleven ways to hide text from the released one. It is not released, because the same experiments show that it raises new false alarms on ordinary issues and it has not been tested on a live site.

## Documents

| File | What it is |
|---|---|
| [docs/JUDGES.md](docs/JUDGES.md) | Install, and a five-minute test path |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it works, with one diagram |
| [docs/VERIFIED.md](docs/VERIFIED.md) | Every platform fact checked against the live docs, and every live test with its result, including what was not verified |
| [docs/DEVPOST.md](docs/DEVPOST.md) | The submission text |
| [docs/VIDEO.md](docs/VIDEO.md) | The demo video script, recording checklist and YouTube text |
| [docs/video-captions.srt](docs/video-captions.srt) | Captions for the demo video |
| [docs/PRIVACY.md](docs/PRIVACY.md) | What the app stores, where, and for how long |
| [paper/clearance.pdf](paper/clearance.pdf) | A research write-up (11 pages): nine claims fixed in advance and tested on the app's own code, including the ones that failed. Source: [clearance.tex](paper/clearance.tex) |
| [paper/experiments/](paper/experiments/) | The experiments, their protocol and raw results. They run offline with one command |
| [docs/process/](docs/process/) | The plans this app was built from |

## Repository layout

```
manifest.yml            Forge modules, scopes, the two agents' prompts
src/domain/             Pure logic with unit tests: detectors, policy, hold lifecycle,
                        hash chain, revert plan
src/pipeline/           The write pipeline, approval, revert, the audit tools
src/actions/            Rovo action handlers (thin)
src/resolvers/          The pages' backend; each one re-checks the caller's role
src/db/                 Forge SQL repositories and migrations
src/jira/               The Jira REST calls, always as a user, never as the app
src/jobs/               Install, hourly and daily jobs
static/ui-kit/          The design system
static/app/             The app's pages (admin page and global page share one bundle)
static/issue-panel/     "Agent activity" on each issue
test/                   Unit tests (vitest)
parked/                 Code that is not in the app that ships (the AI review board's adapters)
docs/assets/            The banner and its HTML source
.github/workflows/      CI: npm run check on every push
```

## Develop

Requirements: Node 22 or later, the Forge CLI (`npm install -g @forge/cli`), an Atlassian site with Rovo.

```
npm install
npm --prefix static install
npm run check
```

`npm run check` runs the type check, the linter, the tests and both UI builds.

To run your own copy: `forge register` (this gives the app a new id in `manifest.yml`), then

```
forge lint
forge deploy -e development
forge install -e development --product jira --site <your-site>.atlassian.net
```

There are no environment variables and no secrets. The app calls no outside service.

## Costs

This version calls no AI model, so installing it creates no model bill for anyone. The source contains an AI review board (`src/domain/board`, `src/pipeline/board.ts`, `parked/review-board`) that is unit-tested, has never been run against live models, and is locked off: Forge would bill its tokens to the app's developer for every site that installs the app. `src/domain/board/available.ts` says how to bring it back.

## Licence

[MIT](LICENSE). The bundled Mona Sans fonts are under the SIL Open Font License 1.1 ([static/ui-kit/fonts/OFL.txt](static/ui-kit/fonts/OFL.txt)).
