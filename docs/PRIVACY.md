# Clearance privacy policy

Last updated: 14 December 2026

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
| Review board briefs | Only if a Jira admin switches the review board on: the examiners' findings (which can include short quotes from the issue) and the recommendation for a held change. | As long as the app is installed |
| Rules and settings | The site's policies and configuration. | As long as the app is installed |

Clearance does not store names, email addresses or avatars. Where a page shows a person's name, it is read from Jira at that moment and not kept.

## AI models

The review board is off unless a Jira admin switches it on. When it is on, the text of an issue that a held change concerns, and the change itself, are sent to AI models hosted by Atlassian on the Forge platform (Forge LLMs) to prepare a brief for the approver. They are not sent to any service outside Atlassian. The models have no tools and cannot change anything.

## Logs

The app's logs hold outcomes only: tool names, statuses, counts and timings. They never hold issue content, the content of a change, issue keys or account ids.

## Who can see what

Access follows Jira. Jira admins see everything in the app. Members of the approvers group see held changes and the whole ledger. Everyone else sees their own held requests and the ledger entries of projects they can browse. The content of a held change is shown only to approvers and to the person who asked for it.

## Deleting data

Uninstalling Clearance from a site removes its data from that site. Atlassian keeps a soft-deleted copy of Forge-hosted storage for 28 days after an uninstall, for recovery, and then destroys it. See Atlassian's page on the data lifecycle for Forge-hosted storage: https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/

The ledger is append-only by design: single entries cannot be edited or removed while the app is installed.

## Contact

Questions about this policy: use the support contact shown on the app's installation page.
