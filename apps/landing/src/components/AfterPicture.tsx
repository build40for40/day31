import { useEffect, useRef, useState } from 'react';
import { activeCatalogue } from '@day31/catalogue/active';
import type { Plan } from '@day31/journey';

import { AFTER_COPY } from '../lib/afterPicture/copy';
import { decodePhoto, detectLandmarks } from '../lib/afterPicture/detect';
import { renderAfterPicture, strengthsFromPlan } from '../lib/afterPicture';
import type { Pixels } from '../lib/afterPicture';
import type { ScanPhoto } from '../hooks/useGuidedScan';
import '../styles/after-picture.css';

interface AfterPictureProps {
  plan: Plan;
  /** The accepted scan photo. No photo (they typed or picked their concerns), no card. */
  photo: ScanPhoto | null;
}

type State =
  | { phase: 'idle' }
  | { phase: 'working' }
  | { phase: 'shown'; before: Pixels; after: Pixels; label: string }
  | { phase: 'refused'; message: string };

function paint(canvas: HTMLCanvasElement | null, p: Pixels) {
  if (!canvas) return;
  canvas.width = p.width;
  canvas.height = p.height;
  canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
}

/**
 * Opt in, on device illustration of the under eye area, for dark circles only
 * (decided 14 December 2026, see docs/after-picture.md). Nothing is drawn until
 * the person asks, nothing leaves the device, and "Hide it" puts it away again.
 * Lives beside the plan, so card 8's results screen can mount it as it is:
 * <AfterPicture plan={plan} photo={scanPhoto} />.
 */
export function AfterPicture({ plan, photo }: AfterPictureProps) {
  const [state, setState] = useState<State>({ phase: 'idle' });
  const [reveal, setReveal] = useState(50);
  const beforeRef = useRef<HTMLCanvasElement>(null);
  const afterRef = useRef<HTMLCanvasElement>(null);
  const run = useRef(0);

  // A new plan or a new photo means the old picture no longer matches
  useEffect(() => {
    run.current += 1;
    setState({ phase: 'idle' });
  }, [plan, photo]);

  useEffect(() => {
    if (state.phase !== 'shown') return;
    paint(beforeRef.current, state.before);
    paint(afterRef.current, state.after);
  }, [state]);

  // Only offered when there is a photo and a dark circles step a picture can honestly show
  const offered = photo !== null && strengthsFromPlan(plan, activeCatalogue).render.length > 0;
  if (!photo || !offered) return null;

  const show = async () => {
    const mine = (run.current += 1);
    setState({ phase: 'working' });
    try {
      const { canvas, pixels } = await decodePhoto(photo.dataUrl);
      const landmarks = await detectLandmarks(canvas).catch(() => null);
      if (mine !== run.current) return;
      if (!landmarks) return setState({ phase: 'refused', message: AFTER_COPY.noFace });
      const result = renderAfterPicture({ image: pixels, landmarks, plan, catalogue: activeCatalogue });
      if (result.status === 'refused') return setState({ phase: 'refused', message: result.message });
      setReveal(50);
      setState({ phase: 'shown', before: pixels, after: result.image, label: result.label });
    } catch {
      if (mine === run.current) setState({ phase: 'refused', message: AFTER_COPY.failed });
    }
  };

  const hide = () => {
    run.current += 1;
    setState({ phase: 'idle' });
  };

  return (
    <section className="after-picture" aria-label={AFTER_COPY.heading}>
      <h3 className="after-picture__heading">{AFTER_COPY.heading}</h3>

      {state.phase === 'idle' && (
        <>
          <p className="after-picture__text">{AFTER_COPY.offer}</p>
          <button type="button" className="mirror-action mirror-action--ghost" onClick={show}>
            {AFTER_COPY.show}
          </button>
        </>
      )}

      {state.phase === 'working' && (
        <p className="after-picture__text" role="status">
          {AFTER_COPY.working}
        </p>
      )}

      {state.phase === 'refused' && (
        <>
          <p className="after-picture__text" role="status">
            {state.message}
          </p>
          <button type="button" className="mirror-action mirror-action--ghost" onClick={hide}>
            {AFTER_COPY.hide}
          </button>
        </>
      )}

      {state.phase === 'shown' && (
        <>
          <div className="after-picture__frame" style={{ aspectRatio: `${state.before.width} / ${state.before.height}` }}>
            <canvas ref={beforeRef} className="after-picture__canvas" aria-label={AFTER_COPY.before} />
            <canvas
              ref={afterRef}
              className="after-picture__canvas"
              style={{ clipPath: `inset(0 0 0 ${reveal}%)` }}
              aria-label={AFTER_COPY.after}
            />
            <span className="after-picture__tag after-picture__tag--left">{AFTER_COPY.before}</span>
            <span className="after-picture__tag after-picture__tag--right">{AFTER_COPY.after}</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={reveal}
            onChange={(e) => setReveal(Number(e.target.value))}
            aria-label={AFTER_COPY.slider}
            className="after-picture__slider"
          />
          <p className="after-picture__text">{state.label}</p>
          <button type="button" className="mirror-action mirror-action--ghost" onClick={hide}>
            {AFTER_COPY.hide}
          </button>
        </>
      )}
    </section>
  );
}
