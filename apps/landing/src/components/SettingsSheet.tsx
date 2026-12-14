import { VOICES, type VoiceId } from '@day31/voice';
import {
  formatAuthDisplayName,
  type AuthStatus,
  type AuthUser,
} from '../hooks/useAuth';
import { useEffect, useState } from 'react';

import type { CameraStatus } from '../hooks/useMirrorCamera';

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  cameraStatus: CameraStatus;
  cameraError: string | null;
  onEnableCamera: () => void;
  onDisableCamera: () => void;
  voiceSupported: boolean;
  voiceOn: boolean;
  voiceId: VoiceId;
  onToggleVoice: () => void;
  onSelectVoice: (id: VoiceId) => void;
  onStartScan: () => void;
  onOpenPlan: () => void;
  onOpenMemory: () => void;
  period?: 'morning' | 'evening';
  onChangePeriod?: (next: 'morning' | 'evening') => void;
  authStatus: AuthStatus;
  authUser: AuthUser | null;
  authBusy: boolean;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  /** Clears everything the mirror has saved and starts again from a first visit. */
  onWipeEverything: () => Promise<void>;
}

/**
 * Minimal frosted glass settings popover tucked behind the top-right gear icon.
 * Houses secondary mirror controls (camera, scan, plan, voice guide, memory, account)
 * so the mirror surface stays uncluttered.
 */
export function SettingsSheet({
  open,
  onClose,
  cameraStatus,
  cameraError,
  onEnableCamera,
  onDisableCamera,
  voiceSupported,
  voiceOn,
  voiceId,
  onToggleVoice,
  onSelectVoice,
  onStartScan,
  onOpenPlan,
  onOpenMemory,
  period,
  onChangePeriod,
  authStatus,
  authUser,
  authBusy,
  authError,
  onSignIn,
  onSignOut,
  onWipeEverything,
}: SettingsSheetProps) {
  // Two taps: the first arms it for a few seconds, the second wipes
  const [wipeArmed, setWipeArmed] = useState(false);
  const [wiping, setWiping] = useState(false);
  useEffect(() => {
    if (!wipeArmed) return;
    const t = window.setTimeout(() => setWipeArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [wipeArmed]);
  useEffect(() => {
    if (!open) setWipeArmed(false);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isLive = cameraStatus === 'live';
  const isRequesting = cameraStatus === 'requesting';

  return (
    <div className="settings-backdrop" onClick={onClose}>
      <aside
        className="settings-sheet"
        aria-label="Mirror settings"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="settings-sheet__header">
          <span className="settings-sheet__title">Still</span>
          <button
            type="button"
            className="settings-sheet__close"
            onClick={onClose}
            aria-label="Close settings"
          >
            ×
          </button>
        </header>

        <div className="settings-sheet__group">
          <button
            type="button"
            className="settings-row"
            onClick={() => {
              if (isLive) {
                onDisableCamera();
              } else {
                onClose();
                onEnableCamera();
              }
            }}
            disabled={isRequesting || cameraStatus === 'unsupported'}
          >
            <span className="settings-row__label">Mirror camera</span>
            <span className="settings-row__value">
              {isRequesting ? 'Opening…' : isLive ? 'Live · Pause' : 'Off · Open'}
            </span>
          </button>

          {cameraError && (
            <p className="settings-sheet__error" role="status">
              {cameraError}
            </p>
          )}

          <button
            type="button"
            className="settings-row"
            onClick={() => {
              onClose();
              onStartScan();
            }}
            disabled={!isLive}
          >
            <span className="settings-row__label">Guided face scan</span>
            <span className="settings-row__value">{isLive ? 'Start' : 'Enable camera'}</span>
          </button>

          <button
            type="button"
            className="settings-row"
            onClick={() => {
              onClose();
              onOpenPlan();
            }}
          >
            <span className="settings-row__label">Concerns &amp; plan</span>
            <span className="settings-row__value">Edit</span>
          </button>

          {period && onChangePeriod && (
            <button
              type="button"
              className="settings-row"
              onClick={() => onChangePeriod(period === 'morning' ? 'evening' : 'morning')}
            >
              <span className="settings-row__label">Ritual</span>
              <span className="settings-row__value">
                {period === 'morning' ? 'Morning' : 'Night'}
              </span>
            </button>
          )}

          {voiceSupported && (
            <>
              <button
                type="button"
                className="settings-row"
                onClick={onToggleVoice}
                aria-pressed={voiceOn}
              >
                <span className="settings-row__label">Voice guide</span>
                <span className="settings-row__value">{voiceOn ? 'On' : 'Off'}</span>
              </button>

              {voiceOn && (
                <div className="settings-voices" role="radiogroup" aria-label="Mirror voice">
                  {VOICES.map((v) => {
                    const selected = v.id === voiceId;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`settings-voice-option ${selected ? 'is-selected' : ''}`}
                        onClick={() => onSelectVoice(v.id)}
                      >
                        <span className="settings-voice-option__label">{v.label}</span>
                        <span className="settings-voice-option__summary">{v.summary}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}

          <button
            type="button"
            className="settings-row"
            onClick={() => {
              onClose();
              onOpenMemory();
            }}
          >
            <span className="settings-row__label">What Still remembers</span>
            <span className="settings-row__value">View</span>
          </button>
        </div>

        <div className="settings-sheet__divider" />

        <div className="settings-sheet__group">
          {authStatus === 'signed-in' && authUser ? (
            <button
              type="button"
              className="settings-row"
              onClick={onSignOut}
              disabled={authBusy}
            >
              <span className="settings-row__label">{formatAuthDisplayName(authUser)}</span>
              <span className="settings-row__value">{authBusy ? 'Signing out…' : 'Sign out'}</span>
            </button>
          ) : (
            <button
              type="button"
              className="settings-row"
              onClick={onSignIn}
              disabled={authBusy || authStatus === 'loading'}
            >
              <span className="settings-row__label">Account</span>
              <span className="settings-row__value">{authBusy ? 'Opening…' : 'Sign in'}</span>
            </button>
          )}
          {authError && (
            <p className="settings-sheet__error" role="status">
              {authError}
            </p>
          )}
        </div>

        <div className="settings-sheet__divider" />

        <div className="settings-sheet__group">
          <button
            type="button"
            className={`settings-row settings-row--danger ${wipeArmed ? 'is-armed' : ''}`}
            disabled={wiping}
            onClick={() => {
              if (!wipeArmed) {
                setWipeArmed(true);
                return;
              }
              setWiping(true);
              void onWipeEverything();
            }}
          >
            <span className="settings-row__label">{wipeArmed ? 'Tap again to wipe' : 'Wipe everything'}</span>
            <span className="settings-row__value">
              {wiping ? 'Wiping…' : wipeArmed ? 'Sure?' : authStatus === 'signed-in' ? 'Here and saved' : 'This browser'}
            </span>
          </button>
          {wipeArmed && (
            <p className="settings-sheet__note" role="status">
              Clears your concerns, scans, routine ticks, journal and photos{authStatus === 'signed-in' ? ', here and on the server' : ''}, then starts fresh. You stay signed in.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
