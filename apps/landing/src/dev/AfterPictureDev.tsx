import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { activeCatalogue } from '@day31/catalogue/active';
import type { Concern, ConcernId, Tier } from '@day31/journey';
import { DEFAULT_CONSTRAINTS } from '@day31/journey';
import { buildPlan } from '@day31/plan';

import { renderAfterPicture, buildRegions, type AfterResult, type Pixels, type Point } from '../lib/afterPicture';
import { checkInvariants } from '../lib/afterPicture/invariants';
import { addSyntheticConcerns } from '../lib/afterPicture/synthetic';
import { labelFor } from '../lib/concerns/picker';

/**
 * DEV ONLY. Reachable at /day31/?afterpicture=1 under `vite dev`, and not
 * bundled into production builds (main.tsx gates it on import.meta.env.DEV).
 * Uses only the repo's own stock portrait. Nothing leaves the browser except
 * what useFaceMesh already fetches (the MediaPipe wasm and model).
 */

const CONCERN_IDS: ConcernId[] = [
  'dry-skin',
  'dull-skin',
  'dark-circles',
  'uneven-tone',
  'breakouts',
  'fine-lines',
  'hollowness',
  'sagging-skin',
  'neck-and-chest',
];
const RUNGS: { tier: Tier; label: string }[] = [
  { tier: 0, label: '0 Habits' },
  { tier: 1, label: '1 Everyday products' },
  { tier: 2, label: '2 Targeted actives' },
  { tier: 3, label: '3 See a professional' },
];
const MEDWORDS: ConcernId[] = [];

const MEDIAPIPE_VERSION = '1.4.0';
const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

async function detectLandmarks(source: HTMLCanvasElement): Promise<Point[]> {
  const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
  const landmarker = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
    runningMode: 'IMAGE',
    numFaces: 1,
  });
  const res = landmarker.detect(source);
  landmarker.close();
  const pts = res.faceLandmarks[0];
  if (!pts) throw new Error('No face found');
  return pts.map((p) => ({ x: p.x, y: p.y, z: p.z }));
}

function placed(z: { x0: number; y0: number; w: number; h: number } | null, before: Pixels | null): React.CSSProperties {
  if (!z || !before) return { position: 'absolute', inset: 0, width: '100%', height: '100%' };
  return {
    position: 'absolute',
    width: `${(before.width / z.w) * 100}%`,
    height: `${(before.height / z.h) * 100}%`,
    left: `${-(z.x0 / z.w) * 100}%`,
    top: `${-(z.y0 / z.h) * 100}%`,
  };
}

function toCanvas(p: Pixels, c: HTMLCanvasElement) {
  c.width = p.width;
  c.height = p.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
}

export function AfterPictureDev() {
  const [before, setBefore] = useState<Pixels | null>(null);
  const [landmarks, setLandmarks] = useState<Point[] | null>(null);
  const [status, setStatus] = useState('Loading the stock portrait');
  const [picked, setPicked] = useState<ConcernId[]>(['dry-skin', 'dark-circles', 'uneven-tone']);
  const [tier, setTier] = useState<Tier>(1);
  const [stress, setStress] = useState(false);
  const [shown, setShown] = useState(true);
  const [reveal, setReveal] = useState(50);
  const [showMasks, setShowMasks] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [result, setResult] = useState<AfterResult | null>(null);
  const [ms, setMs] = useState(0);
  const [shift, setShift] = useState<string>('');
  const [base, setBase] = useState<Pixels | null>(null);
  const beforeRef = useRef<HTMLCanvasElement>(null);
  const afterRef = useRef<HTMLCanvasElement>(null);
  const compareRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const img = new Image();
    img.onload = async () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height);
      setBase({ width: d.width, height: d.height, data: d.data });
      try {
        setStatus('Finding the face map');
        const pts = await detectLandmarks(c);
        (window as unknown as { __landmarks: Point[] }).__landmarks = pts;
        setLandmarks(pts);
        setStatus(`Face map ready: ${pts.length} points`);
      } catch (e) {
        setStatus(`Face map failed: ${(e as Error).message}`);
      }
    };
    img.src = `${import.meta.env.BASE_URL}mirror-placeholder.jpg`;
  }, []);

  // The "before" is the stock portrait, or a copy with painted test concerns
  useEffect(() => {
    if (!base || !landmarks) return;
    setBefore(stress ? addSyntheticConcerns(base, buildRegions(landmarks, base.width, base.height)) : base);
  }, [base, landmarks, stress]);

  const plan = useMemo(() => {
    const concerns: Concern[] = picked.map((id) => ({
      id,
      label: labelFor(id),
      confidence: 1,
      observation: 'You chose this.',
      source: 'user' as const,
      seeAProfessional: MEDWORDS.includes(id),
    }));
    const startTiers = Object.fromEntries(picked.map((id) => [id, tier])) as Record<ConcernId, Tier>;
    return buildPlan({ concerns, constraints: { ...DEFAULT_CONSTRAINTS, minutesPerDay: 40, budgetGBP: 300 }, startTiers }, activeCatalogue);
  }, [picked, tier]);

  const run = useCallback(() => {
    if (!before || !landmarks) return;
    const t0 = performance.now();
    const r = renderAfterPicture({ image: before, landmarks, plan, catalogue: activeCatalogue });
    setMs(Math.round(performance.now() - t0));
    setResult(r);
    if (r.status === 'rendered' && afterRef.current) {
      toCanvas(r.image, afterRef.current);
      // Prove the face did not move: run the face map again on the output
      void detectLandmarks(afterRef.current).then(
        (again) => {
          const rep = checkInvariants(before, r.image, buildRegions(landmarks, before.width, before.height), landmarks, again);
          setShift(rep.maxLandmarkShift === null ? '' : `${(rep.maxLandmarkShift * 100).toFixed(2)}% of face width`);
        },
        () => setShift('could not re-detect'),
      );
    }
  }, [before, landmarks, plan]);

  useEffect(() => {
    run();
  }, [run]);

  useEffect(() => {
    if (!before || !beforeRef.current) return;
    toCanvas(before, beforeRef.current);
    if (showMasks && landmarks) {
      const rg = buildRegions(landmarks, before.width, before.height);
      const ctx = beforeRef.current.getContext('2d')!;
      const img = ctx.getImageData(0, 0, before.width, before.height);
      const tints: [keyof typeof rg.masks, [number, number, number]][] = [
        ['underEyes', [0, 120, 255]],
        ['cheeks', [255, 160, 0]],
        ['forehead', [0, 200, 90]],
        ['nasolabial', [220, 0, 200]],
      ];
      for (const [name, [r, g, b]] of tints) {
        const m = rg.masks[name];
        for (let i = 0; i < m.length; i += 1) {
          const a = m[i] * 0.45;
          img.data[i * 4] = img.data[i * 4] * (1 - a) + r * a;
          img.data[i * 4 + 1] = img.data[i * 4 + 1] * (1 - a) + g * a;
          img.data[i * 4 + 2] = img.data[i * 4 + 2] * (1 - a) + b * a;
        }
      }
      ctx.putImageData(img, 0, 0);
    }
  }, [before, showMasks, landmarks]);

  // Face crop (pixels), for the zoom view
  const crop = useMemo(() => {
    if (!before || !landmarks) return null;
    const rg = buildRegions(landmarks, before.width, before.height);
    const { x0, y0, x1, y1 } = rg.faceBox;
    return { x0, y0, w: x1 - x0, h: y1 - y0 };
  }, [before, landmarks]);
  const z = zoom && crop && before ? crop : null;

  // Side by side: before, after, and the difference blown up so small changes can be seen
  useEffect(() => {
    const c = compareRef.current;
    if (!c || !before || !crop || result?.status !== 'rendered') return;
    const after = result.image;
    const { x0, y0, w, h } = crop;
    c.width = w * 3;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const out = ctx.createImageData(w * 3, h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const si = ((y0 + y) * before.width + (x0 + x)) * 4;
        const put = (panel: number, r: number, g: number, b: number) => {
          const o = (y * w * 3 + panel * w + x) * 4;
          out.data[o] = r;
          out.data[o + 1] = g;
          out.data[o + 2] = b;
          out.data[o + 3] = 255;
        };
        put(0, before.data[si], before.data[si + 1], before.data[si + 2]);
        put(1, after.data[si], after.data[si + 1], after.data[si + 2]);
        const d = [0, 1, 2].map((k) => after.data[si + k] - before.data[si + k]);
        put(2, 128 + d[0] * 8, 128 + d[1] * 8, 128 + d[2] * 8);
      }
    }
    ctx.putImageData(out, 0, 0);
  }, [before, crop, result]);

  const toggle = (id: ConcernId) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const rendered = result?.status === 'rendered' ? result : null;

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 980, margin: '0 auto', padding: 16, color: '#222', background: '#f7f3ee', minHeight: '100vh' }}>
      <h1 style={{ fontSize: 20 }}>After picture spike (dev only)</h1>
      <p style={{ fontSize: 14 }}>{status}. Stock portrait only. Nothing here is a promise.</p>

      <fieldset style={{ border: '1px solid #ccc', marginBottom: 12 }}>
        <legend>Concern areas</legend>
        {CONCERN_IDS.map((id) => (
          <label key={id} style={{ display: 'inline-block', margin: '2px 10px 2px 0', fontSize: 14 }}>
            <input type="checkbox" checked={picked.includes(id)} onChange={() => toggle(id)} /> {id}
          </label>
        ))}
      </fieldset>
      <fieldset style={{ border: '1px solid #ccc', marginBottom: 12 }}>
        <legend>Where the ladder starts</legend>
        {RUNGS.map((r) => (
          <label key={r.tier} style={{ display: 'inline-block', marginRight: 12, fontSize: 14 }}>
            <input type="radio" name="tier" checked={tier === r.tier} onChange={() => setTier(r.tier)} /> {r.label}
          </label>
        ))}
      </fieldset>
      <label style={{ fontSize: 14, marginRight: 12 }}>
        <input type="checkbox" checked={stress} onChange={(e) => setStress(e.target.checked)} /> Paint synthetic test concerns on the before
      </label>
      <label style={{ fontSize: 14, marginRight: 12 }}>
        <input type="checkbox" checked={zoom} onChange={(e) => setZoom(e.target.checked)} /> Zoom to face
      </label>
      <label style={{ fontSize: 14, marginRight: 12 }}>
        <input type="checkbox" checked={showMasks} onChange={(e) => setShowMasks(e.target.checked)} /> Show masks
      </label>
      <button onClick={() => setShown((s) => !s)}>{shown ? 'Hide the after picture' : 'Show the after picture'}</button>

      <p style={{ fontSize: 13 }} data-testid="strengths">
        Steps: {plan.steps.map((s) => `${s.name} (t${s.tier})`).join(', ') || 'none'}. Check-in after {plan.checkInAfterDays} days.
        {result?.strengths && (
          <> Strengths: {result.strengths.render.map((r) => `${r.concern} ${r.strength.toFixed(2)}`).join(', ') || 'none'}. Skipped: {result.strengths.skipped.map((s) => `${s.concern} (${s.why})`).join(', ') || 'none'}.</>
        )}
      </p>

      {result?.status === 'refused' && (
        <p role="status" style={{ background: '#f4efe8', padding: 12, borderRadius: 8 }} data-testid="refusal">
          No picture ({result.reason}). {result.message} {result.invariants?.failures.join('; ')}
        </p>
      )}

      <div
        style={{
          position: 'relative',
          width: '100%',
          lineHeight: 0,
          background: '#eee',
          display: before ? 'block' : 'none',
          overflow: 'hidden',
          aspectRatio: z ? `${z.w} / ${z.h}` : before ? `${before.width} / ${before.height}` : undefined,
        }}
      >
        <canvas ref={beforeRef} style={placed(z, before)} />
        <canvas
          ref={afterRef}
          style={{
            ...placed(z, before),
            display: rendered && shown ? 'block' : 'none',
            clipPath: z && before ? `inset(0 0 0 ${((z.x0 + (reveal / 100) * z.w) / before.width) * 100}%)` : `inset(0 0 0 ${reveal}%)`,
          }}
        />
        {rendered && shown && (
          <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${reveal}%`, width: 2, background: 'white', boxShadow: '0 0 4px #0008' }} />
        )}
      </div>
      {rendered && shown && (
        <>
          <p style={{ fontSize: 12 }}>Before, after, and the change times 8 (grey means no change):</p>
          <canvas ref={compareRef} style={{ width: '100%', height: 'auto' }} />
          <input type="range" min={0} max={100} value={reveal} onChange={(e) => setReveal(Number(e.target.value))} aria-label="Before and after reveal" style={{ width: '100%' }} />
          <p style={{ fontSize: 12 }}>Left: today. Right: illustration.</p>
          <p style={{ fontSize: 14, fontStyle: 'italic' }} data-testid="label">{rendered.label}</p>
          <p style={{ fontSize: 12 }} data-testid="invariants">
            Rendered in {ms} ms. Median skin L change {rendered.invariants.medianLDelta.toFixed(2)}, colour shift {rendered.invariants.medianChromaDelta.toFixed(2)}, biggest pixel change {rendered.invariants.maxPixelDeltaE.toFixed(1)} dE, changed outside face {rendered.invariants.changedOutsideFace}. Landmark shift after re-detect: {shift || 'checking'}.
          </p>
        </>
      )}
    </main>
  );
}
