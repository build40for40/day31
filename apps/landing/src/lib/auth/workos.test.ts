import { describe, expect, it } from 'vitest';

import {
  WORKOS_CLIENT_IDS,
  workosClientId,
  workosRedirectUri,
} from './workos';

describe('workosClientId', () => {
  it('uses production on build40for40.com and staging everywhere else', () => {
    expect(workosClientId('build40for40.com')).toBe(WORKOS_CLIENT_IDS.production);
    expect(workosClientId('localhost')).toBe(WORKOS_CLIENT_IDS.staging);
    expect(workosClientId('127.0.0.1')).toBe(WORKOS_CLIENT_IDS.staging);
    expect(workosClientId('pr-3-day31.40for40.workers.dev')).toBe(
      WORKOS_CLIENT_IDS.staging,
    );
  });
});

describe('workosRedirectUri', () => {
  it('resolves the redirect URI against origin and BASE_URL', () => {
    expect(workosRedirectUri('https://build40for40.com', '/day31/')).toBe(
      'https://build40for40.com/day31/',
    );
    expect(workosRedirectUri('http://localhost:8787', '/day31/')).toBe(
      'http://localhost:8787/day31/',
    );
    expect(
      workosRedirectUri('https://pr-3-day31.40for40.workers.dev', '/day31/'),
    ).toBe('https://pr-3-day31.40for40.workers.dev/day31/');
  });
});
