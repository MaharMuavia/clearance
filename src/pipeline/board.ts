import { arbiterFacts } from '../domain/board/arbiter-facts';
import { briefStatus, emptyBrief } from '../domain/board/brief';
import type { ArbiterOutcome, Brief, BriefUsage, ExaminerOutcomes, Outcome, UnavailableReason } from '../domain/board/brief';
import { OUTPUT_TOKENS, estimateTokens, examinerDataChars } from '../domain/board/budget';
import { clampRecommendation } from '../domain/board/clamp';
import { evidenceCounts } from '../domain/board/evidence';
import type { EvidencePack } from '../domain/board/evidence';
import { parseArbiter, parseContext, parseImpact, parseInjection } from '../domain/board/forms';
import { costOf } from '../domain/board/pricing';
import { arbiterPrompt, examinerPrompt } from '../domain/board/prompts';
import type { ExaminerKind, Prompt } from '../domain/board/prompts';
import { checkContext, checkImpact, checkInjection } from '../domain/board/validate';
import type { Checked } from '../domain/board/validate';
import { boundCall } from '../domain/requests/binding';
import type { LlmPort, LlmPurpose } from '../llm/port';
import { gatherEvidence } from './board-evidence';
import type { PipelineDeps } from './deps';

/**
 * The review board for one held request. Agents advise; rules and humans decide.
 *
 * Nothing here can approve, reject or execute. The board reads Jira, asks models that have
 * no tools, checks what they say against the evidence, and stores a brief for the approver.
 * It never touches the request or the ledger, and it never throws: an event that failed
 * would be delivered again, and a second delivery would be billed a second time.
 */

export interface BoardDeps extends PipelineDeps {
  llm: LlmPort;
  /** How long one model call may take before its seat is marked unavailable. */
  callTimeoutMs: number;
}

/** What the consumer logs. No issue content: statuses, reasons and numbers only. */
export interface BoardOutcome {
  status: Brief['status'] | 'skipped';
  /** Why nothing was reviewed, when nothing was. */
  note?: string;
  examiners?: Record<ExaminerKind, 'ok' | UnavailableReason>;
  arbiter?: 'ok' | UnavailableReason;
  dropped?: number;
  inputTokens?: number;
  outputTokens?: number;
  calls?: number;
  usd?: number | null;
  ms?: number;
}

interface Asked {
  /** The reply text, or why there is none. */
  reply: { ok: true; text: string } | { ok: false; reason: 'timeout' | 'error' };
  usage: BriefUsage;
}

const NO_USAGE: BriefUsage = { inputTokens: 0, outputTokens: 0, calls: 0, estimated: false };
const sum = (a: BriefUsage, b: BriefUsage): BriefUsage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  calls: a.calls + b.calls,
  estimated: a.estimated || b.estimated,
});

const TIMED_OUT = Symbol('timed out');

/** One model call with a deadline. Resolves in every case. */
async function ask(deps: BoardDeps, purpose: LlmPurpose, model: string, prompt: Prompt, maxOutputTokens: number): Promise<Asked> {
  const promptTokens = estimateTokens(prompt.system + prompt.user);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), deps.callTimeoutMs);
    });
    const reply = await Promise.race([deps.llm.chat({ purpose, model, system: prompt.system, user: prompt.user, maxOutputTokens }), deadline]);
    if (reply === TIMED_OUT) {
      // The call may still have been billed. Its input is counted from the prompt's length.
      return { reply: { ok: false, reason: 'timeout' }, usage: { inputTokens: promptTokens, outputTokens: 0, calls: 1, estimated: true } };
    }
    const reported = reply.inputTokens !== null && reply.outputTokens !== null;
    return {
      reply: { ok: true, text: reply.text },
      usage: {
        inputTokens: reply.inputTokens ?? promptTokens,
        outputTokens: reply.outputTokens ?? estimateTokens(reply.text),
        calls: 1,
        estimated: !reported,
      },
    };
  } catch {
    return { reply: { ok: false, reason: 'error' }, usage: { ...NO_USAGE, calls: 1 } };
  } finally {
    clearTimeout(timer);
  }
}

async function examine<T>(
  deps: BoardDeps,
  kind: ExaminerKind,
  model: string,
  pack: EvidencePack,
  dataChars: number | null,
  parse: (reply: string) => T | null,
  check: (form: T, pack: EvidencePack) => Checked<T>,
): Promise<{ outcome: Outcome<T>; usage: BriefUsage }> {
  if (dataChars === null) return { outcome: { ok: false, reason: 'over-budget' }, usage: NO_USAGE };
  const asked = await ask(deps, kind, model, examinerPrompt(kind, pack, deps.newId(), dataChars), OUTPUT_TOKENS.examiner);
  if (!asked.reply.ok) return { outcome: { ok: false, reason: asked.reply.reason }, usage: asked.usage };
  const form = parse(asked.reply.text);
  if (form === null) return { outcome: { ok: false, reason: 'schema' }, usage: asked.usage };
  const checked = check(form, pack);
  return { outcome: { ok: true, result: checked.result, dropped: checked.dropped }, usage: asked.usage };
}

const seat = (outcome: { ok: true } | { ok: false; reason: UnavailableReason }): 'ok' | UnavailableReason => (outcome.ok ? 'ok' : outcome.reason);

async function review(deps: BoardDeps, requestId: string, started: number): Promise<{ brief: Brief; outcome: BoardOutcome }> {
  const settings = await deps.settings.load();
  const model = settings.boardModel;
  const nothing = (reason: UnavailableReason, note: string) => ({
    brief: emptyBrief(model, reason, deps.now() - started),
    outcome: { status: 'unavailable' as const, note },
  });

  if (!settings.reviewBoard) return nothing('no-input', 'board-off');
  const request = await deps.requests.get(requestId);
  if (request === null || request.status !== 'pending') return nothing('no-input', 'not-pending');
  const bound = boundCall(request);
  if (!bound.ok) return nothing('error', 'payload-mismatch');

  // Step 1: the evidence pack. Code, no model.
  const stored = request.ruleId === null ? undefined : (await deps.policies.list()).find((item) => item.rule.id === request.ruleId);
  const rule = stored === undefined ? null : { id: stored.rule.id, name: stored.rule.name, effect: stored.rule.effect };
  const evidence = await gatherEvidence(deps.jira, request, bound.call, rule);
  if (!evidence.ok) return nothing('error', `evidence:${evidence.error}`);
  const pack = evidence.pack;

  // Step 2: three examiners, in parallel. One failing does not stop the others.
  const dataChars = examinerDataChars(settings.boardTokenBudget);
  const failed = { outcome: { ok: false as const, reason: 'error' as const }, usage: NO_USAGE };
  const [context, injection, impact] = await Promise.allSettled([
    examine(deps, 'context', model, pack, dataChars, parseContext, checkContext),
    examine(deps, 'injection', model, pack, dataChars, parseInjection, checkInjection),
    examine(deps, 'impact', model, pack, dataChars, parseImpact, checkImpact),
  ]);
  const seats = {
    context: context.status === 'fulfilled' ? context.value : failed,
    injection: injection.status === 'fulfilled' ? injection.value : failed,
    impact: impact.status === 'fulfilled' ? impact.value : failed,
  };
  const examiners: ExaminerOutcomes = { context: seats.context.outcome, injection: seats.injection.outcome, impact: seats.impact.outcome };
  let usage = [seats.context.usage, seats.injection.usage, seats.impact.usage].reduce(sum, NO_USAGE);

  // Step 3: the Arbiter, from the quarantined facts only.
  let arbiter: ArbiterOutcome;
  const answered = [examiners.context, examiners.injection, examiners.impact].filter((outcome) => outcome.ok).length;
  const prompt = arbiterPrompt(arbiterFacts(pack, examiners));
  const needed = estimateTokens(prompt.system + prompt.user) + OUTPUT_TOKENS.arbiter;
  if (dataChars === null) arbiter = { ok: false, reason: 'over-budget' };
  else if (answered === 0) arbiter = { ok: false, reason: 'no-input' };
  else if (usage.inputTokens + usage.outputTokens + needed > settings.boardTokenBudget) arbiter = { ok: false, reason: 'over-budget' };
  else {
    const asked = await ask(deps, 'arbiter', model, prompt, OUTPUT_TOKENS.arbiter);
    usage = sum(usage, asked.usage);
    const form = asked.reply.ok ? parseArbiter(asked.reply.text) : null;
    if (!asked.reply.ok) arbiter = { ok: false, reason: asked.reply.reason };
    else if (form === null) arbiter = { ok: false, reason: 'schema' };
    else {
      // Step 4: the clamp. Code has the last word on the recommendation, and only downwards.
      const clamped = clampRecommendation(form.recommendation, {
        detectorFired: pack.hits.length > 0,
        injectionVerdict: examiners.injection.ok ? examiners.injection.result.verdict : null,
      });
      arbiter = {
        ok: true,
        recommendation: clamped.recommendation,
        modelRecommendation: form.recommendation,
        clamped: clamped.clamped,
        summary: form.summary,
        keyRisks: form.keyRisks,
        questionsForApprover: form.questionsForApprover,
      };
    }
  }

  // The price is read only when something was spent.
  const price = usage.calls === 0 ? null : await deps.llm.pricing(model).catch(() => null);
  const brief: Brief = {
    version: 1,
    status: briefStatus(examiners, arbiter),
    model,
    examiners,
    arbiter,
    usage,
    cost: price === null ? null : costOf(usage, price),
    evidence: evidenceCounts(pack),
    ms: deps.now() - started,
  };
  const dropped = [examiners.context, examiners.injection, examiners.impact].reduce((total, outcome) => total + (outcome.ok ? outcome.dropped : 0), 0);
  return {
    brief,
    outcome: {
      status: brief.status,
      examiners: { context: seat(examiners.context), injection: seat(examiners.injection), impact: seat(examiners.impact) },
      arbiter: seat(arbiter),
      dropped,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      calls: usage.calls,
      usd: brief.cost?.usd ?? null,
      ms: brief.ms,
    },
  };
}

export async function runBoard(deps: BoardDeps, requestId: string): Promise<BoardOutcome> {
  if (!deps.boardAvailable) return { status: 'skipped', note: 'locked' };
  const started = deps.now();
  // Only one delivery of an event gets past this line, so a review is paid for once.
  const claimed = await deps.briefs.claim(requestId, started).catch(() => false);
  if (!claimed) return { status: 'skipped', note: 'not-queued' };

  let result: { brief: Brief; outcome: BoardOutcome };
  try {
    result = await review(deps, requestId, started);
  } catch {
    const model = await deps.settings.load().then((settings) => settings.boardModel, () => 'unknown');
    result = { brief: emptyBrief(model, 'error', deps.now() - started), outcome: { status: 'unavailable', note: 'threw' } };
  }

  const save = (): Promise<void> => deps.briefs.save(requestId, result.brief, deps.now());
  try {
    await save().catch(save);
  } catch {
    return { ...result.outcome, status: 'unavailable', note: 'not-saved' };
  }
  return result.outcome;
}
