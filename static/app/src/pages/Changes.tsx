import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, EmptyState, Icon, Table, toolName, when } from '../../../ui-kit/src';
import { api } from '../api';
import { Link } from '../router';
import { Loaded, OutcomeNotice } from '../shared';

/** What agents changed, newest first, with Revert for the kinds of change that can be undone. */
export function Changes() {
  const client = useQueryClient();
  const list = useQuery({ queryKey: ['changes'], queryFn: api.listChanges });
  const revert = useMutation({ mutationFn: (seq: number) => api.revert(seq), onSuccess: () => client.invalidateQueries() });

  return (
    <div className="ck-stack lg">
      <header className="ck-stack sm">
        <h1 className="ck-title">Agent changes</h1>
        <p className="ck-muted measure">Changes agents made through Clearance. Reverting puts the previous value back, unless someone has changed the field since.</p>
      </header>
      <OutcomeNotice outcome={revert.data ?? null} />
      {revert.isError && (
        <OutcomeNotice outcome={{ ok: false, code: 'ERROR', reason: 'The revert did not reach Clearance, so it may not have happened. Reload before trying again.' }} />
      )}
      <Loaded query={list} loading="Loading changes">
        {(data) =>
          data.items.length === 0 ? (
            <EmptyState title="No agent changes yet">Changes appear here once an agent{'\u{2019}'}s write is cleared or approved.</EmptyState>
          ) : (
            <div className="ck-sheet flush">
              <Table caption="Agent changes" head={[{ label: 'Entry' }, { label: 'Change' }, { label: 'Target' }, { label: 'When' }, { label: 'Undo' }]}>
                {data.items.map((item) => (
                  <tr key={item.seq}>
                    <td className="ck-mono">#{item.seq}</td>
                    <td>
                      {toolName(item.tool)}
                      {item.requestId !== null && (
                        <div className="ck-small">
                          <Link to={`/approvals/${item.requestId}`} className="ck-link">
                            Approved hold
                          </Link>
                        </div>
                      )}
                    </td>
                    <td className="ck-mono">{item.issueKey}</td>
                    <td>{when(item.createdAt)}</td>
                    <td>
                      {item.reverted ? (
                        <span className="ck-muted">
                          <Icon name="undo" /> Reverted
                        </span>
                      ) : item.reversible ? (
                        <Button variant="quiet" disabled={revert.isPending} onClick={() => revert.mutate(item.seq)}>
                          <Icon name="undo" /> Revert
                        </Button>
                      ) : (
                        <span className="ck-muted">Cannot be reverted</span>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            </div>
          )
        }
      </Loaded>
    </div>
  );
}
