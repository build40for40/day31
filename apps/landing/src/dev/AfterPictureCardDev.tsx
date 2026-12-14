import { useEffect, useMemo, useState } from 'react';
import { activeCatalogue } from '@day31/catalogue/active';
import { DEFAULT_CONSTRAINTS } from '@day31/journey';
import { concernsFromPicks, planFromConcerns } from '../lib/concerns/picker';
import { AfterPicture } from '../components/AfterPicture';
import type { ScanPhoto } from '../hooks/useGuidedScan';
import '../styles/mirror.css';

/** Dev only: the real opt-in card on the stock portrait, at /day31/?afterpicturecard=1. Never in the production bundle. */
export function AfterPictureCardDev() {
  const [photo, setPhoto] = useState<ScanPhoto | null>(null);
  const plan = useMemo(() => planFromConcerns(concernsFromPicks(['dark-circles']), DEFAULT_CONSTRAINTS, activeCatalogue), []);
  useEffect(() => {
    void fetch(`${import.meta.env.BASE_URL}mirror-placeholder.jpg`)
      .then((r) => r.blob())
      .then(
        (blob) =>
          new Promise<void>((resolve) => {
            const fr = new FileReader();
            fr.onload = () => {
              setPhoto({ blob, dataUrl: String(fr.result), width: 0, height: 0, sharpness: 1, capturedAt: '', angles: [] });
              resolve();
            };
            fr.readAsDataURL(blob);
          }),
      );
  }, []);
  return (
    <div style={{ width: 340, margin: '24px auto', color: 'var(--ink)' }}>
      <AfterPicture plan={plan} photo={photo} />
    </div>
  );
}
