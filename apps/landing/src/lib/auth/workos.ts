export const PRODUCTION_HOST = 'build40for40.com';

export const WORKOS_CLIENT_IDS = {
  production: 'client_01M6E5ZDQ9XBYYE28XYN7H3XTJ',
  staging: 'client_01M6E5ZDCH31RFHPJTD8N5JQZY',
} as const;

export const isProductionHost = (hostname: string): boolean =>
  hostname === PRODUCTION_HOST;

/**
 * The live site uses the shared 40 for 40 production WorkOS client.
 * Localhost and PR preview Workers use the staging client.
 */
export function workosClientId(hostname: string): string {
  return isProductionHost(hostname)
    ? WORKOS_CLIENT_IDS.production
    : WORKOS_CLIENT_IDS.staging;
}

/**
 * Builds the WorkOS AuthKit redirect URI for the app's base path (e.g. /day31/).
 */
export function workosRedirectUri(origin: string, baseUrl: string): string {
  return new URL(baseUrl, origin).href;
}
