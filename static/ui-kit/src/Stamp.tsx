import { Icon } from './Icon';
import type { IconName } from './Icon';

/**
 * The signature element: a verdict stamped on a manifest. The word and the icon carry the
 * meaning; the colour only repeats it. In monitor mode the stamp is dashed and says so.
 */

export type Verdict = 'cleared' | 'held' | 'refused' | 'neutral';

const ICONS: Record<Verdict, IconName> = { cleared: 'check', held: 'hold', refused: 'refuse', neutral: 'clock' };

export function Stamp({
  verdict,
  children,
  size = 'md',
  enforced = true,
}: {
  verdict: Verdict;
  /** The word on the stamp. Defaults to the verdict. */
  children?: string;
  size?: 'sm' | 'md' | 'lg';
  enforced?: boolean;
}) {
  const classes = ['ck-stamp', `v-${verdict}`, size === 'md' ? '' : size, enforced ? '' : 'dashed'].filter(Boolean).join(' ');
  return (
    <span className={classes}>
      <span className="ck-stamp-box">
        <Icon name={ICONS[verdict]} />
        {children ?? verdict}
      </span>
      {!enforced && <span className="ck-stamp-caption">not enforced</span>}
    </span>
  );
}

/** How a held request's status reads as a stamp. */
export function statusStamp(status: string): { verdict: Verdict; word: string } {
  switch (status) {
    case 'pending':
      return { verdict: 'held', word: 'Held' };
    case 'approved':
    case 'executed':
      return { verdict: 'cleared', word: status === 'executed' ? 'Executed' : 'Approved' };
    case 'rejected':
      return { verdict: 'refused', word: 'Rejected' };
    case 'failed':
      return { verdict: 'refused', word: 'Failed' };
    case 'expired':
      return { verdict: 'neutral', word: 'Expired' };
    default:
      return { verdict: 'neutral', word: status };
  }
}

/** A ledger decision as a verdict. */
export function decisionVerdict(decision: string | null): Verdict {
  return decision === 'cleared' ? 'cleared' : decision === 'held' ? 'held' : decision === 'refused' ? 'refused' : 'neutral';
}
