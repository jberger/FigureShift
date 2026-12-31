import { describe, it, expect } from 'vitest';
import { AuthError } from '@joelberger/twdb-client';
import { attemptLogin, withSession } from './twdbAuth';

const okClient = () => ({ login: async () => {} }) as never;
const authFailClient = () =>
  ({ login: async () => { throw new AuthError('bad creds'); } }) as never;

describe('attemptLogin', () => {
  it('returns ok on successful login', async () => {
    const res = await attemptLogin('user', 'pass', okClient);
    expect(res).toEqual({ ok: true });
  });

  it('maps AuthError to a friendly failure message', async () => {
    const res = await attemptLogin('user', 'bad', authFailClient);
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/check your username/i);
  });

  it('rejects empty credentials without constructing a client', async () => {
    const res = await attemptLogin('', '', () => { throw new Error('should not construct'); });
    expect(res.ok).toBe(false);
  });
});

describe('withSession', () => {
  const client = (name: string) => ({ name }) as never;
  const expired = () => new AuthError('TWDB session expired: log in again');

  it('runs the work once when the session is good', async () => {
    let relogins = 0;
    const out = await withSession(client('a'), async () => { relogins++; return client('b'); }, async () => 'done');
    expect(out).toEqual({ result: 'done', client: client('a') });
    expect(relogins).toBe(0);
  });

  it('logs in again and retries once on the fresh client after an expired session', async () => {
    const seen: string[] = [];
    const out = await withSession(client('a'), async () => client('b'), async (c) => {
      const { name } = c as unknown as { name: string };
      seen.push(name);
      if (name === 'a') throw expired();
      return 'done';
    });
    expect(seen).toEqual(['a', 'b']);
    expect(out).toEqual({ result: 'done', client: client('b') });
  });

  it('asks the user to log in when it cannot log in again', async () => {
    await expect(
      withSession(client('a'), async () => null, async () => { throw expired(); }),
    ).rejects.toThrow(/session expired.*log in/i);
  });

  it('does not retry a second time', async () => {
    let runs = 0;
    await expect(
      withSession(client('a'), async () => client('b'), async () => { runs++; throw expired(); }),
    ).rejects.toThrow(AuthError);
    expect(runs).toBe(2);
  });

  it('passes other errors through without logging in again', async () => {
    let relogins = 0;
    await expect(
      withSession(client('a'), async () => { relogins++; return client('b'); }, async () => { throw new Error('boom'); }),
    ).rejects.toThrow('boom');
    expect(relogins).toBe(0);
  });
});
