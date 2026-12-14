# Architecture Brief — Day 31 ("Mirror on the Wall")

> **Status:** Initial scaffold & architecture brief (Day 31 of 40 for 40).  
> **Live URL:** https://build40for40.com/day31/

## 1. Product & Experience Principles

Day 31 is a **"mirror on the wall"** beauty and skincare assistant designed around empowerment over comparison culture. It is used during morning and evening rituals as a calm daily companion:

- **Mirror-first web app (also the landing page):** There is no separate marketing site. Landing on `/day31/` opens directly into the mirror experience.
- **Calm, uncluttered reflection:** The center of the viewport belongs to the user's face. All copy, routine checklists, and controls live along the left and right edges ("side rails") so text never conflicts with or overlaps the face.
- **Consent before camera:** Until the user explicitly approves camera access, the mirror displays a serene stock portrait backdrop (`mirror-placeholder.jpg`). No camera prompt fires automatically on page load.
- **Local-first by default:** Webcam frames stay on-device. Routine state and daily check-in metadata live in browser storage (`localStorage` now; `IndexedDB` for full daily photo blobs as the journal expands).
- **Capture daily, reflect weekly:** Daily photos are collected quietly for longitudinal data, while before/after comparisons and suggestions are surfaced on a weekly or biweekly cadence to avoid daily preoccupation.

---

## 2. System Architecture & Deployment

```
apps/landing/                      Single web app + landing page (Vite + React + TypeScript)
├── index.html                     Entry HTML
├── public/
│   └── mirror-placeholder.jpg     Calm stock mirror backdrop shown pre-permission
├── src/
│   ├── App.tsx                    3-column mirror shell (LeftRail | Clear Center | RightRail)
│   ├── components/
│   │   ├── MirrorStage.tsx        Full-screen stock image, mirrored <video>, overlay <canvas>
│   │   ├── LeftRail.tsx           Brand mark, grounding reframe, AM/PM routine checklist
│   │   └── RightRail.tsx          Camera consent/controls, daily journal cadence & status
│   ├── hooks/
│   │   ├── useMirrorCamera.ts     getUserMedia lifecycle, mirroring, snapshot capture
│   │   ├── useRoutine.ts          AM/PM routine state (localStorage)
│   │   └── useJournal.ts          Daily check-in tracking & weekly reveal countdown
│   ├── lib/vision/
│   │   └── types.ts               TBC interfaces: FaceTracker, FaceAnalyzer, BackgroundBlurPipeline
│   └── styles/mirror.css          Minimalist design tokens, edge scrims, responsive rails
├── vite.config.ts                 base: '/day31/', build.outDir: 'dist/day31'
└── wrangler.jsonc                 Cloudflare Worker static assets (./dist) + build hook
```

### Hosting & CI/CD

- **Runtime:** Static single-page web app served by the existing `day31` Cloudflare Worker (`apps/landing/wrangler.jsonc`) mounted at `build40for40.com/day31/*`.
- **Build pipeline:** `wrangler.jsonc` runs `pnpm run build` (`tsc -b && vite build`), outputting assets to `apps/landing/dist/day31/` so all routes and static assets resolve cleanly under `/day31/`.
- **CI/CD:** `.github/workflows/ci.yml` runs `wrangler deploy --dry-run` on PRs (posting a preview URL) and deploys automatically on pushes to `main`.
- **Future backend (when needed):** If opt-in cloud vision analysis or sync is added later, API endpoints can live either as Worker routes inside `apps/landing` or a dedicated Worker under `workers/`.

---

## 3. UI Layout & Interaction Model

1. **Full-screen Mirror Stage (`100vw × 100dvh`):**
   - **Pre-permission state:** Displays `mirror-placeholder.jpg` (`object-fit: cover`).
   - **Live state:** Transitions smoothly to a live front-facing `<video>` stream (`facingMode: 'user'`), horizontally flipped (`transform: scaleX(-1)`) to behave like a real mirror.
   - **Overlay layer:** A full-bleed, `pointer-events: none` `<canvas>` sits directly above the video stream, reserved for future face-tracking overlays.
2. **Side-Rail Typography (Desktop & Tablet):**
   - CSS Grid `minmax(210px, 272px) 1fr minmax(210px, 272px)`.
   - **Left rail:** Identity, grounding reframe prompt, and Morning/Evening routine to-do list.
   - **Center column:** Permanently clear of UI chrome and text.
   - **Right rail:** Camera consent / live check-in action, daily photo journal cadence, and colophon links.
   - **Readability today:** Whisper-soft peripheral edge gradients keep light typography legible on the outer edges without touching the center face.
3. **Narrow / Mobile Viewports (`≤ 760px`):**
   - Collapses to top and bottom edge anchors (`auto 1fr auto`), keeping the central face region open.

---

## 4. Still TBC (Open Technical Decisions)

Interface contracts for these areas are stubbed in [`apps/landing/src/lib/vision/types.ts`](../apps/landing/src/lib/vision/types.ts) so the core mirror foundation can ship immediately while these designs are finalised:

### A. Face Tracking & Overlay "Training"
- **Goal:** Detect facial landmarks in real time and allow a lightweight calibration/"training" step so calm visual elements (e.g., application zones, subtle guides, trending-look cues) can be overlaid accurately on top of the live camera feed.
- **Open decisions:**
  - Client-side tracker choice (e.g., MediaPipe Face Landmarker via WASM/WebGPU vs. TensorFlow.js FaceMesh).
  - Calibration/training UX: how the user captures neutral pose / lighting reference without feeling clinical.
  - Rendering target: 2D Canvas vs. WebGL overlay on `.mirror-overlay-canvas`, and frame-rate budget on mobile devices.

### B. Face Analysis (Track & Suggest)
- **Goal:** Analyse captured daily check-in photos across a 7–14 day window to notice subtle trends (hydration, redness, consistency, lighting-normalised progress) and offer gentle, empowerment-first routine adjustments.
- **Open decisions:**
  - **Where analysis runs:** On-device heuristics/models vs. opt-in server-side multimodal vision API (via a Cloudflare Worker).
  - **Storage for daily photos:** Local `IndexedDB` blob store with optional encrypted cloud backup vs. strictly device-only.
  - **Lighting & angle normalisation:** How to handle morning/evening lighting differences so comparisons are fair and trustworthy.
  - **Suggestion guardrails:** Ensuring suggestions favour non-invasive habits, reframing, and skin health rather than insecurities or injectables.

---

## 5. Future Stretch Goals

- **Background blur for text readability:** Use portrait segmentation (e.g., MediaPipe Selfie Segmentation) or selective peripheral blur behind the left/right side rails so minimalist text remains effortlessly readable over bright or cluttered rooms, while keeping the user's face crisp.
- **Feature lanes built on the foundation** (from the Day 31 plan):
  - *Reframe & retrain:* Affirmation and gratitude exercises integrated into the mirror ritual.
  - *The look:* Guided trending looks overlaid calmly on the mirror.
  - *Beauty mark ("You Are [name]"):* Celebrating distinctive features rather than covering them.
  - *Au naturale:* Budget/time-aware routine set lists with realistic projections.
  - *Escalation route:* Education-first pathway if a concern persists after non-invasive alternatives.
