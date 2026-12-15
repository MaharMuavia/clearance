# Clearance

**Change control for AI agents in Jira.** Agents don't push to main. Why do they push to Jira?

Clearance is a Forge app for Jira Cloud. AI agents make their Jira changes through its tools, and every call is checked by rules, held for a person when the rules say so, executed on approval, and written to a tamper-evident ledger. Comments, labels and field changes can be reverted.

Built for Atlassian Codegeist 2026 (Apps for Software Teams; bonus prizes: Best app with Atlassian MCP, Best Agents).

- **Install:** [Install Clearance on your Jira site](https://developer.atlassian.com/console/install/f67ba2d4-411d-492e-9b89-c84f2c4f155d?signature=AYABeKb21%2FdbKMU7hDXCSKSwaN4AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBNZWQteRbHDAJZGHQjgbdbAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDK19D%2Bkbauf7dpkFbQIBEIA7A3oZkgtVnYlrZ8nGmwUyy2hF8mRFijcnyYus5loTgvPlMGjGY%2Bda2Zbr%2Fd%2BpDfW27w6GKkYW%2BraeIB8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGQsmNXKgL41%2Fr2KxTZlXpzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMlfiQLVa2SovAX3W8AgEQgDtuk30oMdYSj9jqF3KX2ghSXIY0IazjUmQga%2BwaVtj78vqTC2UE5iUfZ8bVT%2BDjgn3ps2dH7UJAkP8AjwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAU5sRzNOYZ8PAhMcyaTqSuUAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy8B1hb%2By0f313kZoACARCAO4DMKLCteSRMcU5K7FEOdALXHVzaO1ZwulSnGWJVvS%2BpM5BsHWS%2FJsFM2pHgIXrhGyEhCr5pg2hAxTCBAgAAAAAMAAAQAAAAAAAAAAAAAAAAAC5q9XxVFcNeSPSjClmmh4%2F%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLbeXMcPLlKd3oz64CXTtiUshyKsqw%2BOxkl1ByGG%2FTYvgKr%2Br8IQVj0y%2FTs6181Y40LxD7k2olhTtFhDC5CHNYUDYo%3D&product=jira), then follow the [five-minute test path](docs/JUDGES.md).
- **Video:** the YouTube link goes here once the demo is recorded.
- **Screenshots:** to come.
- **Docs:** [listed below](#documents).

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
