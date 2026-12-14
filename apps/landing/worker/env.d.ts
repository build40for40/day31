import type { MirrorMemory } from './memory/brain';

declare global {
  interface Env {
    ASSETS?: Fetcher;
    /** Optional override in .dev.vars because `wrangler dev` sees the production route hostname. */
    WORKOS_CLIENT_ID?: string;
    /** Required for /day31/api/chat, ingest, and lint; chat answers 503 until set. */
    ANTHROPIC_API_KEY?: string;
    LIVE_MODEL?: string;
    RECALL_STRATEGY?: string;
    /** After picture spike (approach B). Off unless "true". See docs/after-picture.md. */
    AFTER_PICTURE_ENABLED?: string;
    GEMINI_API_KEY?: string;
    AFTER_PICTURE_MODEL?: string;
    AFTER_PICTURE_API_REVISION?: string;
    /** Optional R2 bucket for storing optional journal pictures. */
    JOURNAL_PHOTOS?: R2Bucket;
    MIRROR_MEMORY: DurableObjectNamespace<MirrorMemory>;
  }

  namespace Cloudflare {
    interface Env {
      ASSETS?: Fetcher;
      WORKOS_CLIENT_ID?: string;
      ANTHROPIC_API_KEY?: string;
      LIVE_MODEL?: string;
      RECALL_STRATEGY?: string;
      AFTER_PICTURE_ENABLED?: string;
      GEMINI_API_KEY?: string;
      AFTER_PICTURE_MODEL?: string;
      AFTER_PICTURE_API_REVISION?: string;
      JOURNAL_PHOTOS?: R2Bucket;
      MIRROR_MEMORY: DurableObjectNamespace<MirrorMemory>;
    }
  }
}

export {};
