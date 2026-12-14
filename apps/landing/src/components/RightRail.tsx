import { useEffect, useState, type ReactNode } from 'react';
import {
  formatAuthDisplayName,
  type AuthStatus,
  type AuthUser,
} from '../hooks/useAuth';
import type { JournalCheckIn } from '../hooks/useJournal';
import type { CameraStatus } from '../hooks/useMirrorCamera';
import type { RitualPeriod } from '../hooks/useRoutine';
import type { MemoryClient } from '../lib/memory/client';
import { MemoryDrawer } from './MemoryDrawer';

interface RightRailProps {
  period: RitualPeriod;
  cameraStatus: CameraStatus;
  errorMessage: string | null;
  onEnableCamera: () => void;
  onDisableCamera: () => void;
  onCaptureCheckIn: (options: { note: string; includePhoto: boolean }) => void;
  onMemoryWiped: () => void;
  memoryClient: MemoryClient;
  todayEntry: JournalCheckIn | null;
  daysLogged: number;
  hasCheckedInToday: boolean;
  daysUntilReveal: number;
  justCaptured: boolean;
  authStatus: AuthStatus;
  authUser: AuthUser | null;
  authBusy: boolean;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  /** Guided scan controls, shown while the camera is live. */
  scanSlot?: ReactNode;
  /** Opens the concern picker directly, no camera or scan needed. */
  onPickConcerns: () => void;
  /** A scan is aligning, capturing or waiting for review: keep the rail quiet. */
  scanActive?: boolean;
}

export function RightRail({
  period,
  cameraStatus,
  errorMessage,
  onEnableCamera,
  onDisableCamera,
  onCaptureCheckIn,
  onMemoryWiped,
  memoryClient,
  todayEntry,
  daysLogged,
  hasCheckedInToday,
  daysUntilReveal,
  justCaptured,
  authStatus,
  authUser,
  authBusy,
  authError,
  onSignIn,
  onSignOut,
  scanSlot,
  onPickConcerns,
  scanActive = false,
}: RightRailProps) {
  const isLive = cameraStatus === 'live';
  const isRequesting = cameraStatus === 'requesting';
  const [note, setNote] = useState(todayEntry?.note ?? '');
  const [memoryOpen, setMemoryOpen] = useState(false);

  useEffect(() => {
    setNote(todayEntry?.note ?? '');
  }, [period, todayEntry?.id]);

  const handleSave = (includePhoto: boolean) => {
    onCaptureCheckIn({ note, includePhoto });
  };

  return (
    <aside
      className={`side-rail side-rail--right ${scanActive ? 'side-rail--scanning' : ''}`}
      aria-label="Mirror controls and journal">
      <section className="rail-block camera-section">
        <p className="eyebrow">
          {isLive ? 'Live reflection' : 'Preview'}
        </p>

        {!isLive ? (
          <>
            <p className="rail-copy">
              Step into your own reflection when you’re ready. Camera stays on your device.
            </p>
            <button
              type="button"
              className="mirror-action mirror-action--primary"
              onClick={onEnableCamera}
              disabled={isRequesting || cameraStatus === 'unsupported'}
            >
              {isRequesting ? 'Opening mirror…' : 'Open mirror'}
            </button>
          </>
        ) : (
          <div className="live-actions">
            {scanSlot}
            {!scanActive && (
              <button
                type="button"
                className="mirror-action mirror-action--primary"
                onClick={() => handleSave(true)}
              >
                {justCaptured
                  ? 'Check-in saved'
                  : hasCheckedInToday
                    ? 'Save with photo'
                    : 'Log check-in + photo'}
              </button>
            )}
            <button
              type="button"
              className="mirror-action mirror-action--ghost"
              onClick={onDisableCamera}
            >
              Pause camera
            </button>
          </div>
        )}

        {errorMessage && (
          <p className="rail-error" role="status">
            {errorMessage}
          </p>
        )}
      </section>

      <section className="rail-block concerns-section" aria-label="Your concerns">
        <p className="eyebrow">Your plan</p>
        <p className="rail-copy rail-copy--muted">No scan needed. Tell the mirror what you would like to work on.</p>
        <button type="button" className="mirror-action mirror-action--primary" onClick={onPickConcerns}>
          Tell me what to work on
        </button>
      </section>

      <section className="rail-block journal-section" aria-label="Daily journal">
        <p className="eyebrow">{period} journal</p>
        <p className="journal-metric">
          {daysLogged === 0
            ? 'No check-ins yet'
            : `${daysLogged} ${daysLogged === 1 ? 'day' : 'days'} logged`}
        </p>
        <textarea
          className="journal-note-input"
          rows={2}
          maxLength={400}
          placeholder={`Quick ${period} note (optional photo)…`}
          aria-label={`${period} journal note`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="journal-actions">
          <button
            type="button"
            className="mirror-action mirror-action--ghost"
            onClick={() => handleSave(false)}
            disabled={!note.trim()}
          >
            {justCaptured ? 'Saved' : todayEntry ? 'Update note' : 'Save note only'}
          </button>
          <button
            type="button"
            className="mirror-action mirror-action--ghost"
            onClick={() => setMemoryOpen((open) => !open)}
          >
            What Still remembers
          </button>
        </div>
        <p className="rail-copy rail-copy--muted">
          {daysLogged === 0
            ? 'Capture daily, reflect weekly, so progress stays calm and grounded.'
            : daysUntilReveal === 0
              ? 'Your weekly reflection window is ready.'
              : `${daysUntilReveal} more ${daysUntilReveal === 1 ? 'day' : 'days'} until your next reflection.`}
        </p>
      </section>

      <section className="rail-block account-section" aria-label="Account">
        <p className="eyebrow">Account</p>
        {authStatus === 'signed-in' && authUser ? (
          <>
            <p className="account-identity">{formatAuthDisplayName(authUser)}</p>
            <button
              type="button"
              className="mirror-action mirror-action--ghost"
              onClick={onSignOut}
              disabled={authBusy}
            >
              {authBusy ? 'Signing out…' : 'Sign out'}
            </button>
          </>
        ) : (
          <>
            <p className="rail-copy rail-copy--muted">
              Sign in to keep your routine and journal with you.
            </p>
            <button
              type="button"
              className="mirror-action mirror-action--ghost account-signin"
              onClick={onSignIn}
              disabled={authBusy || authStatus === 'loading'}
            >
              {authBusy ? 'Opening sign-in…' : 'Sign in'}
            </button>
          </>
        )}
        {authError && (
          <p className="rail-error" role="status">
            {authError}
          </p>
        )}
      </section>

      <MemoryDrawer
        open={memoryOpen}
        onClose={() => setMemoryOpen(false)}
        onWiped={onMemoryWiped}
        memoryClient={memoryClient}
      />

      <footer className="rail-block rail-footer">
        <a href="https://build40for40.com" target="_blank" rel="noreferrer">
          Day 31 · 40 for 40
        </a>
        <a href="https://github.com/build40for40/day31" target="_blank" rel="noreferrer">
          Source
        </a>
      </footer>
    </aside>
  );
}
