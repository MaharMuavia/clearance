import { describe, expect, it } from 'vitest';
import { schemaGuard } from '../src/db/ready';

/**
 * On a new site a person can open the app before the install job has created the tables.
 * The guard is what makes that first click work.
 */
describe('the schema guard', () => {
  const counted = (fn: () => Promise<void>) => {
    const calls = { n: 0 };
    return {
      calls,
      run: () => {
        calls.n += 1;
        return fn();
      },
    };
  };

  it('does nothing more when the tables are there', async () => {
    const probe = counted(async () => {});
    const prepare = counted(async () => {});
    const ready = schemaGuard(probe.run, prepare.run);
    await ready();
    expect(probe.calls.n).toBe(1);
    expect(prepare.calls.n).toBe(0);
  });

  it('creates the tables when the probe fails', async () => {
    const probe = counted(async () => {
      throw new Error("Table 'policies' doesn't exist");
    });
    const prepare = counted(async () => {});
    const ready = schemaGuard(probe.run, prepare.run);
    await ready();
    expect(prepare.calls.n).toBe(1);
  });

  it('asks once for the life of the process, however many calls arrive together', async () => {
    const probe = counted(async () => {
      throw new Error('missing');
    });
    const prepare = counted(async () => {});
    const ready = schemaGuard(probe.run, prepare.run);
    await Promise.all([ready(), ready(), ready()]);
    await ready();
    expect(probe.calls.n).toBe(1);
    expect(prepare.calls.n).toBe(1);
  });

  it('fails the call when the tables cannot be created, and tries again on the next call', async () => {
    let broken = true;
    const probe = counted(async () => {
      throw new Error('missing');
    });
    const prepare = counted(async () => {
      if (broken) throw new Error('database unavailable');
    });
    const ready = schemaGuard(probe.run, prepare.run);
    await expect(ready()).rejects.toThrow('database unavailable');
    broken = false;
    await expect(ready()).resolves.toBeUndefined();
    expect(prepare.calls.n).toBe(2);
    // Now that it has worked, it is not asked again.
    await ready();
    expect(prepare.calls.n).toBe(2);
  });
});
