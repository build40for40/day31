/**
 * The Worker code the evals import (apps/landing/worker) refers to a global `Env`.
 * Here it is just the two fields the routes read, so the harness typechecks
 * without pulling in the Cloudflare runtime types.
 */
declare global {
  interface Env {
    ANTHROPIC_API_KEY?: string;
    LIVE_MODEL?: string;
  }
}

export {};
