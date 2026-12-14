import { view } from '@forge/bridge';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { EmptyState, Icon, LoadingState, TipProvider } from '../../ui-kit/src';
import type { IconName } from '../../ui-kit/src';
import { api } from './api';
import type { Me } from './api';
import { ApprovalDetail } from './pages/ApprovalDetail';
import { Approvals } from './pages/Approvals';
import { Bench } from './pages/Bench';
import { Home } from './pages/Home';
import { Ledger } from './pages/Ledger';
import { Mine } from './pages/Mine';
import { Policies } from './pages/Policies';
import { Settings } from './pages/Settings';
import { Link, Router, useNav } from './router';
import { Loaded } from './shared';

/**
 * The shell: a left rail and the page beside it. One bundle serves the admin page and the
 * global page. Which one this is comes from the bridge context and only picks the navigation;
 * every resolver checks the caller again, so a route typed by hand shows nothing it should not.
 */

/** The admin page's module key in manifest.yml. */
const ADMIN_MODULE = 'clearance-admin';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 5_000 } },
});

interface Destination {
  to: string;
  label: string;
  icon: IconName;
}

const ADMIN_NAV: Destination[] = [
  { to: '/', label: 'Home', icon: 'home' },
  { to: '/approvals', label: 'Approvals', icon: 'inbox' },
  { to: '/policies', label: 'Policies', icon: 'rules' },
  { to: '/bench', label: 'Test bench', icon: 'flask' },
  { to: '/ledger', label: 'Ledger', icon: 'link' },
  { to: '/settings', label: 'Settings', icon: 'sliders' },
];
const GLOBAL_NAV: Destination[] = [
  { to: '/approvals', label: 'Approvals', icon: 'inbox' },
  { to: '/ledger', label: 'Ledger', icon: 'link' },
  { to: '/mine', label: 'My requests', icon: 'user' },
];

function Rail({ nav, me, admin, current }: { nav: Destination[]; me: Me; admin: boolean; current: string }) {
  return (
    <aside className="rail">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <Icon name="check" />
        </span>
        <span className="brand-name">Clearance</span>
      </div>
      <nav aria-label="Clearance">
        <ul>
          {nav.map((destination) => (
            <li key={destination.to}>
              <Link to={destination.to} className="rail-link" current={destination.to === current}>
                <Icon name={destination.icon} /> {destination.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <dl className="rail-foot">
        <dt className="ck-label">Mode</dt>
        <dd className={me.mode === 'monitor' ? 'mode monitor' : 'mode'}>{me.mode === 'monitor' ? 'Monitor (not enforced)' : 'Enforce'}</dd>
        <dt className="ck-label">You are</dt>
        <dd>{me.isAdmin ? 'Jira admin' : me.isApprover ? 'Approver' : 'Requester'}</dd>
        <dt className="ck-label">Page</dt>
        <dd>{admin ? 'Admin' : 'Apps'}</dd>
      </dl>
    </aside>
  );
}

const REQUEST = /^\/approvals\/([A-Za-z0-9-]{1,64})$/;
const RULE = /^\/policies\/([A-Za-z0-9-]{1,64})$/;

interface Place {
  /** The rail entry that is lit. */
  section: string;
  requestId: string | null;
  /** "new", or the id of the rule being edited. */
  rule: string | null;
}

/** Where a path lands: which page, and which rail entry is lit. */
function resolve(path: string, me: Me, admin: boolean): Place {
  const request = REQUEST.exec(path)?.[1];
  if (request !== undefined) return { section: me.isApprover ? '/approvals' : '/mine', requestId: request, rule: null };
  const rule = RULE.exec(path)?.[1];
  if (rule !== undefined) return { section: '/policies', requestId: null, rule };
  if (path === '/') return { section: admin ? '/' : me.isApprover ? '/approvals' : '/mine', requestId: null, rule: null };
  // The old address of the list of agent changes, which the ledger replaced.
  if (path === '/changes') return { section: '/ledger', requestId: null, rule: null };
  return { section: path, requestId: null, rule: null };
}

function Page({ section, requestId, rule }: Place) {
  if (requestId !== null) {
    return <ApprovalDetail id={requestId} backTo={section === '/mine' ? { path: '/mine', label: 'My requests' } : { path: '/approvals', label: 'Approvals' }} />;
  }
  if (section === '/') return <Home />;
  if (section === '/approvals') return <Approvals />;
  if (section === '/policies') return <Policies rule={rule} />;
  if (section === '/bench') return <Bench />;
  if (section === '/ledger') return <Ledger />;
  if (section === '/settings') return <Settings />;
  if (section === '/mine') return <Mine />;
  return (
    <EmptyState title="There is no page at this address" action={<Link to="/" className="ck-button quiet">Go to the start</Link>}>
      The link may be old, or mistyped.
    </EmptyState>
  );
}

function Shell() {
  const { path } = useNav();
  const me = useQuery({ queryKey: ['me'], queryFn: api.whoAmI });
  const context = useQuery({ queryKey: ['context'], queryFn: () => view.getContext(), staleTime: Infinity });
  if (context.isPending) return <LoadingState label="Opening Clearance" />;
  const admin = context.data?.moduleKey === ADMIN_MODULE;
  return (
    <Loaded query={me} loading="Opening Clearance">
      {(who) => {
        const place = resolve(path, who, admin);
        return (
          <div className="shell">
            <Rail nav={admin ? ADMIN_NAV : GLOBAL_NAV} me={who} admin={admin} current={place.section} />
            <main className="content">
              {who.mode === 'monitor' && (
                <p className="mode-line" role="note">
                  <strong>Monitor mode.</strong> Verdicts are recorded but not enforced: every change an agent is allowed by Jira to make is made.
                </p>
              )}
              <Page {...place} />
            </main>
          </div>
        );
      }}
    </Loaded>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TipProvider delayDuration={300}>
        <Router>
          <Shell />
        </Router>
      </TipProvider>
    </QueryClientProvider>
  );
}
