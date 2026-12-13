import { view } from '@forge/bridge';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';

/**
 * Routing for a full-page Forge app. The host owns the address bar, so the path comes from
 * the bridge's history object; paths are relative to the app's own URL. If the bridge has no
 * history to give (the bundle opened outside Jira), the path is kept in memory instead.
 */

/** The part of the bridge's history object this app uses. */
interface HostHistory {
  location: { pathname: string };
  push: (to: string) => void;
  goBack: () => void;
  listen: (listener: (location: { pathname: string }) => void) => () => void;
}

interface Nav {
  path: string;
  go: (to: string) => void;
  back: () => void;
}

const NavContext = createContext<Nav>({ path: '/', go: () => undefined, back: () => undefined });

const clean = (path: string | undefined): string => {
  const trimmed = (path ?? '/').replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
};

export function Router({ children }: { children: ReactNode }) {
  const [path, setPath] = useState('/');
  const history = useRef<HostHistory | null>(null);

  useEffect(() => {
    let alive = true;
    let stop: (() => void) | undefined;
    view
      .createHistory()
      .then((created) => {
        const host = created as unknown as HostHistory;
        if (!alive) return;
        history.current = host;
        setPath(clean(host.location.pathname));
        stop = host.listen((location) => setPath(clean(location.pathname)));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  const go = useCallback((to: string) => {
    history.current?.push(to);
    setPath(clean(to));
  }, []);

  // A new page starts at its top, as a page load would.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  const back = useCallback(() => {
    if (history.current !== null) history.current.goBack();
  }, []);

  const nav = useMemo(() => ({ path, go, back }), [path, go, back]);
  return <NavContext.Provider value={nav}>{children}</NavContext.Provider>;
}

export const useNav = (): Nav => useContext(NavContext);

/** A link inside the app. A real anchor, so it is focusable and announced as a link. */
export function Link({ to, className, current, children, label }: { to: string; className?: string; current?: boolean; children: ReactNode; label?: string }) {
  const { go } = useNav();
  const follow = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    go(to);
  };
  return (
    <a href={`#${to}`} className={className} onClick={follow} aria-current={current === true ? 'page' : undefined} aria-label={label}>
      {children}
    </a>
  );
}
