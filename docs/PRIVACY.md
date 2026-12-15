# Clearance privacy policy

Last updated: 15 December 2026

Clearance is a Forge app for Jira Cloud. It runs entirely on Atlassian's Forge platform. This page says what the app stores, where, and what happens to it.

## Where data is kept

Everything Clearance stores is kept in Forge-hosted storage (Forge SQL and the Forge key-value store), inside Atlassian's cloud, in the same location as your Jira site. The developer of Clearance has no server of their own and receives none of your data.

Clearance sends nothing outside Atlassian. Its manifest declares no external network access: no outside API, no analytics, no tracking, no fonts or scripts loaded from elsewhere.

## What is stored

| What | Contents | Kept for |
|---|---|---|
| Ledger entries | For each decision, approval, execution, revert, rule change and settings change: the time, the tool, the issue key and project key, the verdict, the rule, the Atlassian account id of the person the agent was acting for and of the approver, an optional self-reported agent name, and hashes. **No issue content and no content of a change.** | As long as the app is installed |
| Held requests | A change that is waiting for approval, or was: the inputs of the change (which can include text an agent asked to write), the values of the fields it would change as they were, short excerpts of text that a detector matched, the requester's account id, and the approver's note. | As long as the app is installed |
| Snapshots | The value of a changed field before and after an agent's change, so it can be reverted. | 30 days by default; a Jira admin sets the period in Settings |
| Rules and settings | The site's policies and configuration. | As long as the app is installed |

Clearance does not store names, email addresses or avatars. Where a page shows a person's name, it is read from Jira at that moment and not kept.

## AI models

Clearance's own code calls no AI model: no issue content and no change is sent to one by the app. Its verdicts come from fixed checks and the site's rules. When someone uses one of Clearance's agents in Rovo, or their own AI client, that conversation is handled by Rovo or by that client, under their own terms.

## Logs

The app's logs hold outcomes only: tool names, statuses, counts and timings. They never hold issue content, the content of a change, issue keys or account ids.

## Who can see what

Access follows Jira. Jira admins see everything in the app. Members of the approvers group see held changes and the whole ledger. Everyone else sees their own held requests and the ledger entries of projects they can browse. The content of a held change is shown only to approvers and to the person who asked for it.

## Deleting data

Uninstalling Clearance from a site removes its data from that site. Atlassian keeps a soft-deleted copy of Forge-hosted storage for 28 days after an uninstall, for recovery, and then destroys it. See Atlassian's page on the data lifecycle for Forge-hosted storage: https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/

The ledger is append-only by design: single entries cannot be edited or removed while the app is installed.

## Account ids and personal data

Clearance stores Atlassian account ids: the person an agent acted for, and the approver. An account id identifies a person, so Clearance treats it as personal data. Names, email addresses and avatars are never stored.

**Not yet implemented:** erasing the account ids of closed Atlassian accounts. Atlassian asks apps that store personal data to report the account ids they hold through its personal data reporting API, and to erase the data of accounts that are closed. Clearance does not do this yet.

It conflicts with the ledger's design. Today each entry's hash covers the account ids themselves, so removing an id from an entry would break the chain that proves nothing was changed. The intended approach, described here and not built:

- **Keep the id out of the hash.** The hashed record would hold a pseudonym of each id: a hash of the id with a random salt kept for that account in a separate table. The plain id would sit in a column outside the hashed record, used only for display and access checks.
- **Report.** A scheduled job sends the stored account ids to the reporting API on the cycle it sets.
- **Erase.** When Atlassian says an account is closed, the job clears the plain id wherever it appears, deletes that account's salt, and appends a ledger entry recording that an erasure happened and when, without the id. With the salt gone, the pseudonym can no longer be linked to the person, and the chain still verifies.
- **Older entries** were sealed with the plain ids inside the hash. For those, erasure means re-sealing the chain from that point and recording that it was done. That shows a change happened, which is exactly what the chain is for.

Uninstalling the app removes all of its data, account ids included (see "Deleting data" above).

## Contact

Questions about this policy: use the support contact shown on the app's installation page.
