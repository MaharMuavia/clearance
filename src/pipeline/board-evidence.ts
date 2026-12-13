import type { EvidencePack } from '../domain/board/evidence';
import { extractAdfText } from '../domain/detectors/adf-text';
import type { Json } from '../domain/ledger/canonical';
import type { HoldRequest } from '../domain/requests/model';
import { REVERSIBLE, payloadText, policyField } from '../domain/tools/catalog';
import type { ToolCall } from '../domain/tools/catalog';
import type { Actor, JiraGateway } from '../jira/gateway';

/**
 * Step 1 of the review board: the evidence pack. Code only, read-only Jira calls only, all
 * made as the requester, whose view of Jira is the one the write would run with.
 */

const COMMENT_LIMIT = 20;
const VALUE_LIMIT = 60;
/** Changelog fields whose old and new values are whole texts. Their values are left out. */
const TEXT_FIELDS = new Set(['description', 'summary', 'comment', 'environment']);

export type Evidence = { ok: true; pack: EvidencePack } | { ok: false; error: string };

const short = (value: string | null): string | null =>
  value === null ? null : value.length <= VALUE_LIMIT ? value : `${value.slice(0, VALUE_LIMIT)}\u{2026}`;

/** The length of a stored field value as a reader would see it. */
function textLength(value: Json | undefined): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'string') return value.length;
  if (Array.isArray(value)) return value.map(String).join(', ').length;
  if (typeof value === 'object') return extractAdfText(value).text.length;
  return String(value).length;
}

function diffOf(request: HoldRequest, call: ToolCall): EvidencePack['diff'] {
  switch (call.tool) {
    case 'add-comment':
      return [{ field: 'comment', beforeLength: 0, afterLength: call.inputs.body.length }];
    case 'add-label': {
      const before = textLength(request.before.labels);
      return [{ field: 'labels', beforeLength: before, afterLength: before + call.inputs.label.length + (before === 0 ? 0 : 2) }];
    }
    case 'update-field':
      return [{ field: call.inputs.field, beforeLength: textLength(request.before[call.inputs.field]), afterLength: call.inputs.value.length }];
    case 'transition-issue':
      return [{ field: 'status', beforeLength: textLength(request.before.status), afterLength: call.inputs.targetStatus.length }];
    case 'create-issue':
      return [
        { field: 'summary', beforeLength: 0, afterLength: call.inputs.summary.length },
        { field: 'description', beforeLength: 0, afterLength: call.inputs.description.length },
      ];
  }
}

export async function gatherEvidence(
  jira: JiraGateway,
  request: HoldRequest,
  call: ToolCall,
  rule: EvidencePack['rule'],
): Promise<Evidence> {
  const actor: Actor = { kind: 'impersonated', accountId: request.requester };
  const base = {
    tool: call.tool,
    projectKey: request.projectKey,
    field: policyField(call),
    reversible: REVERSIBLE[call.tool],
    rule,
    hits: request.hits.map((hit) => ({ signal: hit.signal, technique: hit.technique, source: hit.source ?? null, excerpt: hit.excerpt })),
    diff: diffOf(request, call),
  };
  const payload = payloadText(call).text;

  // A new issue has nothing around it yet: the payload is all there is to read.
  if (request.issueKey === null) {
    return {
      ok: true,
      pack: { ...base, issueKey: null, issue: null, texts: { target: [], payload }, links: [], parent: null, sprint: null, changelog: [], watcherCount: 0 },
    };
  }

  const [issue, comments, context] = await Promise.all([
    jira.getIssue(actor, request.issueKey),
    jira.recentComments(actor, request.issueKey, COMMENT_LIMIT),
    jira.issueContext(actor, request.issueKey),
  ]);
  if (!issue.ok) return { ok: false, error: `issue:${issue.error}` };
  if (!comments.ok) return { ok: false, error: `comments:${comments.error}` };
  if (!context.ok) return { ok: false, error: `context:${context.error}` };

  const target = [{ source: 'summary', text: issue.data.summary }];
  if (issue.data.description !== null && issue.data.description !== undefined) {
    target.push({ source: 'description', text: extractAdfText(issue.data.description).text });
  }
  for (const comment of comments.data) target.push({ source: `comment ${comment.id}`, text: extractAdfText(comment.body).text });

  return {
    ok: true,
    pack: {
      ...base,
      issueKey: issue.data.key,
      issue: {
        type: issue.data.issueType,
        status: issue.data.status.name,
        statusCategory: issue.data.status.category,
        priority: issue.data.priority,
        hasAssignee: issue.data.assignee !== null,
        labels: [...issue.data.labels],
        dueDate: issue.data.dueDate,
      },
      texts: { target, payload },
      links: context.data.links,
      parent: context.data.parent,
      sprint: context.data.sprint,
      changelog: context.data.changes.map((change) => ({
        at: change.at,
        items: change.items.map((item) =>
          TEXT_FIELDS.has(item.field.toLowerCase())
            ? { field: item.field, from: null, to: null }
            : { field: item.field, from: short(item.from), to: short(item.to) },
        ),
      })),
      watcherCount: context.data.watcherCount,
    },
  };
}
