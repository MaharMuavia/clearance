import { useQuery } from '@tanstack/react-query';
import { EmptyState, Table } from '../../../ui-kit/src';
import { api } from '../api';
import { Loaded, useNow } from '../shared';
import { RequestRows, requestHead } from './Approvals';

/** The caller's own held changes: what their agents asked for and where each one stands. */
export function Mine() {
  const now = useNow(30_000);
  const list = useQuery({ queryKey: ['mine'], queryFn: api.listMine, refetchInterval: 20_000 });
  return (
    <div className="ck-stack lg">
      <header className="ck-stack sm">
        <h1 className="ck-title">My requests</h1>
        <p className="ck-muted">Changes your AI agents asked for that a rule held for approval.</p>
      </header>
      <Loaded query={list} loading="Loading your requests">
        {(data) =>
          data.items.length === 0 ? (
            <EmptyState title="None of your changes has been held">When a rule holds a change one of your agents asks for, you can follow it here.</EmptyState>
          ) : (
            <div className="ck-sheet flush">
              <Table caption="Your held changes" head={requestHead(false)}>
                <RequestRows items={data.items} people={{}} now={now} showRequester={false} />
              </Table>
            </div>
          )
        }
      </Loaded>
    </div>
  );
}
