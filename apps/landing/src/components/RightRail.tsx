import {
  formatAuthDisplayName,
  type AuthStatus,
  type AuthUser,
} from '../hooks/useAuth';
import type { CameraStatus } from '../hooks/useMirrorCamera';

interface RightRailProps {
  cameraStatus: CameraStatus;
  errorMessage: string | null;
  onEnableCamera: () => void;
  onDisableCamera: () => void;
  onCaptureCheckIn: () => void;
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
}

export function RightRail({
  cameraStatus,
  errorMessage,
  onEnableCamera,
  onDisableCamera,
  onCaptureCheckIn,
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
}: RightRailProps) {
  const isLive = cameraStatus === 'live';
  const isRequesting = cameraStatus === 'requesting';

  return (
    <aside className="side-rail side-rail--right" aria-label="Mirror controls and journal">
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
            <button
              type="button"
              className="mirror-action mirror-action--primary"
              onClick={onCaptureCheckIn}
            >
              {justCaptured
                ? 'Check-in saved'
                : hasCheckedInToday
                  ? 'Retake today’s check-in'
                  : 'Log daily check-in'}
            </button>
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

      <section className="rail-block journal-section" aria-label="Photo journal">
        <p className="eyebrow">Daily journal</p>
        <p className="journal-metric">
          {daysLogged === 0
            ? 'No check-ins yet'
            : `${daysLogged} ${daysLogged === 1 ? 'day' : 'days'} logged`}
        </p>
        <p className="rail-copy rail-copy--muted">
          {daysLogged === 0
            ? 'Capture daily, reflect weekly — so progress stays calm and grounded.'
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
