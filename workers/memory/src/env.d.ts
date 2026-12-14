declare global {
  interface Env {
    JOURNAL_PHOTOS?: R2Bucket;
    ANTHROPIC_API_KEY?: string;
    AUTH_SHARED_SECRET?: string;
  }

  namespace Cloudflare {
    interface Env {
      JOURNAL_PHOTOS?: R2Bucket;
      ANTHROPIC_API_KEY?: string;
      AUTH_SHARED_SECRET?: string;
    }
  }
}

export {};
