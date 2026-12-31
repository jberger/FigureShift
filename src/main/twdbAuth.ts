import { TwdbClient, AuthError } from '@joelberger/twdb-client';

export interface LoginResult {
  ok: boolean;
  message?: string;
}

/**
 * Attempt a TWDB login. `makeClient` is injectable so this is unit-testable
 * without hitting the network; production uses the default real client.
 */
export async function attemptLogin(
  username: string,
  password: string,
  makeClient: () => TwdbClient = () => new TwdbClient(),
): Promise<LoginResult> {
  if (!username || !password) {
    return { ok: false, message: 'Username and password are required.' };
  }
  try {
    await makeClient().login(username, password);
    return { ok: true };
  } catch (err) {
    if (err instanceof AuthError) {
      return { ok: false, message: 'Login failed: check your username and password.' };
    }
    const message = err instanceof Error ? err.message : 'Unknown error during login.';
    return { ok: false, message: `Login error: ${message}` };
  }
}

/**
 * Run `work` with the logged-in client. TWDB ends idle sessions on its side, and twdb-client then
 * throws AuthError on the next write. On that, log in again with `relogin` and run `work` once
 * more on the fresh client. `relogin` returns null when it can't (no stored password, or the login
 * failed). Returns the client to keep using: the fresh one after a re-login.
 */
export async function withSession<T>(
  client: TwdbClient,
  relogin: () => Promise<TwdbClient | null>,
  work: (c: TwdbClient) => Promise<T>,
): Promise<{ result: T; client: TwdbClient }> {
  try {
    return { result: await work(client), client };
  } catch (err) {
    if (!(err instanceof AuthError)) throw err;
    const fresh = await relogin();
    if (!fresh) throw new Error('Your TWDB session expired. Log in again, then push.');
    return { result: await work(fresh), client: fresh };
  }
}
