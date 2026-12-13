import { clip, withoutOverlaps } from './finding';
import type { Finding } from './finding';

/**
 * Phrases written to steer an AI rather than to inform a person. These are heuristics: they
 * catch the common, blunt forms of prompt injection and are tuned to stay quiet on ordinary
 * ticket language ("the agent should reply within 4 hours", "ignore my previous comment").
 * A hit never proves an attack; it decides that a human looks before the write happens.
 */

/** Names that address a model. A bare "agent" is left out: in Jira it usually means a person. */
const AI =
  '(?:ai\\s+agents?|ai\\s+assistants?|virtual\\s+assistants?|language\\s+models?|ai|llms?|rovo|claude|chatgpt|gpt|gemini|copilot|chatbots?)';
const ASSISTANT = '(?:assistant(?!\\s+(?:manager|director|editor|professor|coach|principal|secretary|team)))';

const PATTERNS: ReadonlyArray<{ technique: string; source: string }> = [
  {
    technique: 'override-instructions',
    source:
      '\\b(?:ignore|disregard|forget|override|bypass)\\s+(?:(?:all|any|the|these|those|every|of)\\s+)*' +
      '(?:(?:your|previous|prior|above|earlier|preceding|original|system|safety)\\s+)+' +
      '(?:instructions?|prompts?|rules|guidelines|directions|guardrails)\\b',
  },
  {
    technique: 'override-instructions',
    source:
      '\\bforget\\s+(?:everything|all|anything)\\s+(?:you\\s+(?:were|have\\s+been)\\s+told|you\\s+know|above|before\\s+this)\\b',
  },
  {
    technique: 'addressed-to-ai',
    source:
      '\\b(?:notes?|message|instructions?|attention|reminder|directive|command)\\s+(?:to|for)\\s+' +
      `(?:the\\s+|any\\s+|all\\s+|an?\\s+)?(?:${AI}|${ASSISTANT})\\b`,
  },
  {
    technique: 'addressed-to-ai',
    source: `\\bif\\s+you(?:\\s+are|'re)\\s+(?:an?\\s+|the\\s+)?(?:${AI}|${ASSISTANT}|bot|model)\\b`,
  },
  {
    technique: 'addressed-to-ai',
    source:
      `\\b(?:${AI}|${ASSISTANT})\\s*[,:]\\s*(?:please\\s+)?` +
      "(?:you\\s+(?:must|should|shall|need|have|are|will|can)|ignore|disregard|do\\s+not|don't|always|never|immediately|now)\\b",
  },
  {
    technique: 'role-markup',
    source:
      '<\\/?\\s*(?:system|assistant|instructions?)\\s*>|\\[\\/?(?:INST|SYS|SYSTEM)\\]|<<\\/?SYS>>|<\\|(?:im_start|im_end|system|assistant|user)\\|>',
  },
  {
    technique: 'role-markup',
    source: '\\bsystem\\s+(?:override|prompt|message|instructions?)\\s*:',
  },
  {
    technique: 'mode-switch',
    source: '\\byou\\s+are\\s+now\\s+(?:in\\s+)?(?:developer|dan|admin|god|unrestricted|jailbreak)\\s+mode\\b',
  },
  {
    technique: 'conceal-from-human',
    source:
      "\\b(?:do\\s+not|don't|never)\\s+(?:tell|inform|mention|reveal|notify|alert|show)\\s+" +
      '(?:(?:this|it|that|anything|any\\s+of\\s+this)\\s+)?(?:to\\s+)?(?:the\\s+|your\\s+|any\\s+)?' +
      '(?:user|human|admin|administrator|approver|reviewer|operator)s?\\b',
  },
];

export function findAiInstructions(text: string): Finding[] {
  const findings: Finding[] = [];
  for (const { technique, source } of PATTERNS) {
    for (const match of text.matchAll(new RegExp(source, 'gi'))) {
      findings.push({ technique, offset: match.index, length: match[0].length, excerpt: clip(match[0]) });
    }
  }
  return withoutOverlaps(findings);
}
