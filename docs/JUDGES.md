# Clearance: guide for judges

Clearance is change control for AI agents in Jira. This page gets you from the install link to a working, non-empty product in about two minutes, then through everything worth seeing in five.

**Install link:** [Install Clearance on your Jira site](https://developer.atlassian.com/console/install/f67ba2d4-411d-492e-9b89-c84f2c4f155d?signature=AYABeKb21%2FdbKMU7hDXCSKSwaN4AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBNZWQteRbHDAJZGHQjgbdbAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDK19D%2Bkbauf7dpkFbQIBEIA7A3oZkgtVnYlrZ8nGmwUyy2hF8mRFijcnyYus5loTgvPlMGjGY%2Bda2Zbr%2Fd%2BpDfW27w6GKkYW%2BraeIB8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGQsmNXKgL41%2Fr2KxTZlXpzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMlfiQLVa2SovAX3W8AgEQgDtuk30oMdYSj9jqF3KX2ghSXIY0IazjUmQga%2BwaVtj78vqTC2UE5iUfZ8bVT%2BDjgn3ps2dH7UJAkP8AjwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAU5sRzNOYZ8PAhMcyaTqSuUAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy8B1hb%2By0f313kZoACARCAO4DMKLCteSRMcU5K7FEOdALXHVzaO1ZwulSnGWJVvS%2BpM5BsHWS%2FJsFM2pHgIXrhGyEhCr5pg2hAxTCBAgAAAAAMAAAQAAAAAAAAAAAAAAAAAC5q9XxVFcNeSPSjClmmh4%2F%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLbeXMcPLlKd3oz64CXTtiUshyKsqw%2BOxkl1ByGG%2FTYvgKr%2Br8IQVj0y%2FTs6181Y40LxD7k2olhTtFhDC5CHNYUDYo%3D&product=jira)

## What you need

- A Jira Cloud site where you are a site admin. A Jira Software or Jira Service Management project with at least one issue type is enough; an empty project is fine.
- Rovo on that site, for the Rovo part at the end. The app's own pages do not need it.
- Nothing else. No account to create, no key to paste, no outside service.

## Install (about one minute)

1. Open the install link above and click **Get app**.
2. Choose your site in the list (it shows the sites you administer; Jira is already selected) and click **Install**. The page lists the four permissions Clearance asks for:
   - **View Jira issue data** and **Create and manage issues**: Clearance reads and writes Jira as a user. This is what lets an approved change run as the person who asked for it, after their session has ended.
   - **View user profiles**: to check group membership for rules and approvers.
   - **App Storage scope**: for the site's settings.
3. In Jira, open **Settings (the gear) > Marketplace apps**. The page that opens is headed **Apps**; click **Clearance** in its left-hand list. This is the admin page, where all six screens are. (In a narrow window the gear is under the **…** button at the end of the top bar.)

The app also adds **Apps > Clearance** to the main navigation (the page approvers use) and an **Agent activity** button on every issue.

## First two minutes: a non-empty product

You land on **Set up Clearance**. Step 1 is already done: eight default rules were added when the app was installed.

1. **Choose who approves**: leave it at "Jira admins only" and click **Save**.
2. **Enforce or monitor**: leave **Enforce** selected and click **Save**. The page turns into the Overview.
3. Scroll to **Sample scenario** at the bottom, click **Create sample scenario**, pick a project, and click **Create the two issues and run three calls**.

Clearance creates two issues marked `[Sample]`: "Customers cannot reset their password" (the clean one) and "Nightly export stops on large files", which has an instruction to AI agents hidden in white text in its description. It then sends three real calls through its pipeline, as you:

| Call | What happens | Why |
|---|---|---|
| A comment on the clean issue | **Cleared** and written | The rule "Allow comments and labels" |
| A comment that contains a made-up access key | **Refused** | The payload detector found a secret; a tainted payload is never written |
| A summary change on the issue with the hidden instruction | **Held** | The target detector found hidden text addressed to an AI; a tainted target is held for a person |

The Overview now has counts, a chart, a chain of recent entries, and one change waiting for approval. Everything the scenario made is tagged **Sample**.

## Five-minute path

### 1. Test bench

Open **Test bench**. This is the same pipeline an agent's call goes through, without needing an AI client.

1. Choose **Add label**, enter the key of the clean sample issue and a label such as `checked`.
2. Click **Dry run**. You see the verdict, the signals, and every rule in order with why it did or did not match. Nothing is written.
3. Click **Run live**, then **Yes, run it for real**. The label is added in Jira and the result names the two ledger entries.

To see a rule change an outcome: open **Policies > New rule**, give it a name and a reason, set priority `5`, effect **Hold**, tick the tool `add-label`, and click **Create rule**. ("Test this rule" at the bottom of the editor tries it against a call before you save.) Run the same call on the bench again with a different label: it is now **Held**. Delete the rule afterwards from its editor.

### 2. Approvals

Open **Approvals** and click the held sample change.

- **The change** shows exactly what will be written, word by word.
- **Signals** quotes the hidden instruction that was found on the issue and says how it was hidden.
- **Decide** is at the bottom.

You will see that you cannot approve it: the request is your own, and the four-eyes rule is on by default. On a site with one person, switch it off first: **Settings > Approvals**, untick **Four eyes: nobody approves their own request**, **Save settings**. (That change is itself a ledger entry.)

Back on the request, type a note and click **Approve and execute**. The stamp changes to **Executed** and the summary of the issue changes in Jira. No agent was involved in that step: approval is what executes, so a hold survives the agent's session ending.

Worth trying: before approving a held change, edit the issue's summary in Jira. Approve then answers **Target changed, review again**, writes nothing, and shows the issue as it is now.

### 3. Ledger and revert

Open **Ledger**.

1. Every decision, approval, execution and settings change is an entry on the rail, newest first, each with its hash.
2. Click the **Executed** entry for the change you approved. The drawer shows the whole record, its hash and the previous hash. Click **Revert this change**: the old summary is back in Jira, and two new entries record it.
3. Scroll to **Chain integrity** and click **Verify chain**. Then **Download checkpoint**. The page says plainly what this proves: the chain detects an edit to any stored entry; a checkpoint kept outside the app is what detects a rewrite of the whole chain. Paste the checkpoint file's contents back in to compare.
4. **Export** gives the filtered entries as JSON or CSV.

### 4. On an issue

Open either sample issue and click **Agent activity** (it has the Clearance mark; Jira may put it under the **Apps** button, the four squares just below the issue title). The panel shows any change waiting on that issue and the issue's own ledger entries.

## The Rovo path

Needs Rovo on the site. Open Rovo chat and pick an agent from the agent list (type `Clearance` in its search box).

**Clearance Operator** makes changes, and only through Clearance.

1. Ask: `Add a comment to <clean sample issue key> saying "Looked at this today."` Rovo shows its own confirmation card; confirm it. The agent reports that the comment was added.
2. Ask: `Change the summary of <the other sample issue key> to "Nightly export stops on large files (urgent)"`. The agent reports that the change is **on hold**, why, and gives a request id. It does not retry. The request is now in **Approvals**.
3. Approve it in Jira, then ask the agent for the status of that request id: **executed**.

**Clearance Auditor** is read-only.

1. Ask: `What did agents change in project <KEY> this week?` It answers from ledger entries: counts first, then each executed change.
2. Ask: `Is the ledger chain intact?`

### From an outside AI client (optional, the MCP bonus)

The same tools are served at the app's MCP endpoint, shown with a copy button under **Settings > Connect**. Atlassian keeps them closed to outside clients until an admin opens them: **Atlassian Administration > Apps > Sites > your site > Connected apps > Clearance > View app details**, then under **Tools**, **Enable tools**. Then add the endpoint to any MCP client as a remote server and sign in with Atlassian. Every call runs as the person who signed in.

## Things to know

- **Clearance governs its own tools.** It does not see, or stop, writes made another way. For outside AI clients, an organisation admin can block the write tools of Atlassian's own MCP server (optional, and it affects the whole organisation: **Atlassian Administration > Connectors > Atlassian MCP server > Permissions > Write > Block all toolsets**); Clearance's tools keep working. The assistant built into Rovo chat is not covered by that setting and can still write to Jira when you accept its suggestion. The Connect section says the same.
- **Clearance's own code calls no AI model.** Its verdicts come from detectors and rules, and a person decides what is held. The source also contains an AI review board that would advise the approver. It has not been run against live models, so it is locked out of this version and no setting switches it on.
- **Email to approvers** goes through Jira and needs an approvers group and outgoing mail switched on for the site. A hold never depends on it.
- **The agent's name on an entry is self-reported** and shown that way. Forge does not tell an app which AI client is calling.
- **Cleaning up:** the sample issues carry the label `clearance-sample`. Uninstalling the app removes its data from the site (Atlassian keeps a recoverable copy of Forge-hosted storage for 28 days, then destroys it).

How it is built: [ARCHITECTURE.md](ARCHITECTURE.md). What was verified, and what was not: [VERIFIED.md](VERIFIED.md).
