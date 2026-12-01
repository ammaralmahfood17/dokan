import { describe, expect, it } from 'vitest';
import { checkPushEndpoint } from './push-endpoint';

describe('checkPushEndpoint (C2 — SSRF guard)', () => {
  it('accepts the hosts real push services use', () => {
    for (const url of [
      'https://fcm.googleapis.com/fcm/send/abc123',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://push.services.mozilla.com/wpush/v1/abc',
      'https://web.push.apple.com/QGx9abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
      'https://abc.push.apple.com/x',
    ]) {
      expect(checkPushEndpoint(url), url).toEqual({ ok: true, endpoint: new URL(url).toString() });
    }
  });

  it('refuses plain http — the shape of an SSRF probe', () => {
    expect(checkPushEndpoint('http://fcm.googleapis.com/fcm/send/abc')).toEqual({
      ok: false,
      reason: 'not_https',
    });
  });

  it('refuses internal, metadata and loopback addresses', () => {
    for (const url of [
      'https://169.254.169.254/latest/meta-data/',
      'https://127.0.0.1/x',
      'https://localhost/x',
      'https://10.0.0.5/x',
      'https://[::1]/x',
    ]) {
      expect(checkPushEndpoint(url), url).toEqual({ ok: false, reason: 'host' });
    }
  });

  it('refuses an arbitrary external host', () => {
    expect(checkPushEndpoint('https://evil.example.com/collect')).toEqual({
      ok: false,
      reason: 'host',
    });
  });

  it('refuses embedded credentials and look-alike domains', () => {
    expect(checkPushEndpoint('https://user:pass@fcm.googleapis.com/x')).toEqual({
      ok: false,
      reason: 'credentials',
    });
    // Suffix matching must be on a label boundary, not a substring.
    expect(checkPushEndpoint('https://fcm.googleapis.com.evil.example/x')).toEqual({
      ok: false,
      reason: 'host',
    });
    expect(checkPushEndpoint('https://notify.windows.com.evil.example/x')).toEqual({
      ok: false,
      reason: 'host',
    });
  });

  it('refuses non-strings, empty and oversized values', () => {
    expect(checkPushEndpoint(undefined)).toEqual({ ok: false, reason: 'malformed' });
    expect(checkPushEndpoint('')).toEqual({ ok: false, reason: 'malformed' });
    expect(checkPushEndpoint(`https://fcm.googleapis.com/${'a'.repeat(600)}`)).toEqual({
      ok: false,
      reason: 'malformed',
    });
    expect(checkPushEndpoint('not a url')).toEqual({ ok: false, reason: 'malformed' });
  });
});
