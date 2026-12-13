import type { ReactNode } from 'react';
import { Icon } from './Icon';

/** The four states every screen has besides its content. */

export function LoadingState({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="ck-skeleton" role="status" aria-live="polite">
      <span />
      <span />
      <span />
      <span className="ck-sr">{label}</span>
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ck-state">
      <p className="ck-heading">{title}</p>
      {children !== undefined && <div className="ck-muted">{children}</div>}
      {action}
    </div>
  );
}

export function ErrorState({ title = 'This could not be loaded', reason, onRetry }: { title?: string; reason: string; onRetry?: () => void }) {
  return (
    <div className="ck-state error" role="alert">
      <p className="ck-heading">
        <Icon name="alert" size="lg" /> {title}
      </p>
      <p>{reason}</p>
      {onRetry !== undefined && (
        <button type="button" className="ck-button quiet" onClick={onRetry}>
          <Icon name="refresh" /> Try again
        </button>
      )}
    </div>
  );
}

export function NoPermission({ children }: { children: ReactNode }) {
  return (
    <div className="ck-state">
      <p className="ck-heading">
        <Icon name="shield" size="lg" /> Not for your role
      </p>
      <div className="ck-muted">{children}</div>
    </div>
  );
}

/** A one-line message with an icon. `tone` picks the verdict colour of its edge. */
export function Notice({ tone = 'neutral', icon = 'info', children }: { tone?: 'cleared' | 'held' | 'refused' | 'neutral'; icon?: 'info' | 'alert' | 'check' | 'clock'; children: ReactNode }) {
  return (
    <div className={`ck-notice v-${tone}`} role={tone === 'refused' ? 'alert' : 'status'}>
      <Icon name={icon} />
      <div>{children}</div>
    </div>
  );
}
