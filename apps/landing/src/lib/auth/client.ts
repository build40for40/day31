import { createClient } from '@workos-inc/authkit-js';

import { workosClientId, workosRedirectUri } from './workos';

export type WorkosClient = Awaited<ReturnType<typeof createClient>>;

let clientPromise: Promise<WorkosClient> | undefined;

/**
 * Lazily initializes the shared browser WorkOS AuthKit PKCE client.
 */
export function getAuth(): Promise<WorkosClient> {
  clientPromise ??= createClient(workosClientId(window.location.hostname), {
    redirectUri: workosRedirectUri(window.location.origin, import.meta.env.BASE_URL),
    // Without a custom auth domain the refresh cookie on api.workos.com is third-party
    // and blocked by browsers, so store the refresh token in localStorage.
    devMode: true,
    onRedirectCallback: () => {
      window.history.replaceState(null, '', import.meta.env.BASE_URL);
    },
  }).catch((error: unknown) => {
    clientPromise = undefined;
    throw error;
  });

  return clientPromise;
}
