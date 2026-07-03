import { describe, it, expect, vi } from 'vitest';

// credentials.ts imports { app, safeStorage } from 'electron' at module scope;
// stub it so the module loads under vitest. The test exercises the pure
// decision function, so these stubs are never actually called.
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp' },
  safeStorage: {
    isEncryptionAvailable: () => false,
    getSelectedStorageBackend: () => 'unknown',
    encryptString: () => Buffer.alloc(0),
    decryptString: () => '',
  },
}));

import { keyringIsTrustworthy } from './credentials';

describe('keyringIsTrustworthy', () => {
  it('is false whenever encryption is unavailable, on any platform', () => {
    expect(keyringIsTrustworthy('linux', false, 'gnome_libsecret')).toBe(false);
    expect(keyringIsTrustworthy('darwin', false, 'n/a')).toBe(false);
    expect(keyringIsTrustworthy('win32', false, 'n/a')).toBe(false);
  });

  it('trusts macOS and Windows when encryption is available (keyring is the OS store)', () => {
    expect(keyringIsTrustworthy('darwin', true, 'n/a')).toBe(true);
    expect(keyringIsTrustworthy('win32', true, 'n/a')).toBe(true);
  });

  it('on Linux trusts only a real keyring backend', () => {
    expect(keyringIsTrustworthy('linux', true, 'gnome_libsecret')).toBe(true);
    expect(keyringIsTrustworthy('linux', true, 'kwallet')).toBe(true);
    expect(keyringIsTrustworthy('linux', true, 'kwallet5')).toBe(true);
    expect(keyringIsTrustworthy('linux', true, 'kwallet6')).toBe(true);
  });

  it('on Linux REFUSES the weak basic_text backend even when isEncryptionAvailable() is true', () => {
    expect(keyringIsTrustworthy('linux', true, 'basic_text')).toBe(false);
  });

  it('on Linux refuses the pre-ready "unknown" backend', () => {
    expect(keyringIsTrustworthy('linux', true, 'unknown')).toBe(false);
  });

  it('on Linux fails safe: refuses any unrecognized backend rather than trusting it', () => {
    // A hypothetical future backend name (e.g. a new KWallet major) is refused
    // until explicitly added to the allowlist — never trusted by prefix/guesswork.
    expect(keyringIsTrustworthy('linux', true, 'kwallet7')).toBe(false);
    expect(keyringIsTrustworthy('linux', true, 'kwallet_basic')).toBe(false);
    expect(keyringIsTrustworthy('linux', true, 'something_new')).toBe(false);
  });
});
