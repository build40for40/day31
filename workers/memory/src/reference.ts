import type { Page } from "./vault";

/**
 * Shared, read-only reference notes shipped with the Worker.
 * No conversation can alter these; wiki_read and wiki_search can open them on demand.
 */
export const REFERENCE: Page[] = [
  {
    path: "reference/about-still.md",
    body: `# About Still (Mirror on the Wall)

Still is a calm morning and evening mirror companion. It pairs a simple routine checklist with a daily journal (notes with an optional photo) and surfaces reflection weekly rather than daily, so care stays grounded and free of preoccupation.

## Core principles
- Empowerment over fear: beauty choices come from curiosity, comfort, and self-respect — never pressure or comparison.
- Reframe first: lines, scars, and natural texture are expressions of life. Pair practical skin/makeup care with gentle reframing when helpful.
- Non-invasive first: never push injectables or invasive procedures. Suggest gentle, non-invasive care and habits first; if a user persists with questions about clinical procedures, offer balanced education on safety and long-term considerations.
- Inclusive by default: honour diverse skin tones, undertones, hair textures, and cultural beauty traditions without assuming a generic mainstream baseline.
`,
  },
];
