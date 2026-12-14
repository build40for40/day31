import { useMemo } from 'react';
import { LeftRail } from './components/LeftRail';
import { MirrorStage } from './components/MirrorStage';
import { RightRail } from './components/RightRail';
import { useAuth } from './hooks/useAuth';
import { useJournal } from './hooks/useJournal';
import { useMirrorCamera } from './hooks/useMirrorCamera';
import { useRoutine } from './hooks/useRoutine';
import { MemoryClient } from './lib/memory/client';

export function App() {
  const auth = useAuth();

  const memoryClient = useMemo(
    () =>
      new MemoryClient({
        isAuthenticated: auth.status === 'signed-in',
        getAccessToken: auth.getAccessToken,
      }),
    [auth.status, auth.getAccessToken],
  );

  const {
    status,
    errorMessage,
    videoRef,
    enableCamera,
    disableCamera,
    captureSnapshot,
  } = useMirrorCamera();

  const {
    period,
    setPeriod,
    steps,
    completedCount,
    totalCount,
    toggleStep,
  } = useRoutine(memoryClient);

  const {
    daysLogged,
    hasCheckedInToday,
    getTodayEntry,
    daysUntilReveal,
    justCaptured,
    recordCheckIn,
    clearJournal,
  } = useJournal(memoryClient);

  const handleCaptureCheckIn = ({ note, includePhoto }: { note: string; includePhoto: boolean }) => {
    const snapshot = includePhoto ? captureSnapshot() : null;
    recordCheckIn({ period, note, snapshotDataUrl: snapshot });
  };

  return (
    <main className="mirror-shell">
      <MirrorStage status={status} videoRef={videoRef} />

      <div className="mirror-rails">
        <LeftRail
          period={period}
          onPeriodChange={setPeriod}
          steps={steps}
          completedCount={completedCount}
          totalCount={totalCount}
          onToggleStep={toggleStep}
        />

        {/* Center column intentionally left open so nothing overlaps the face */}
        <div className="mirror-clear-center" aria-hidden="true" />

        <RightRail
          period={period}
          cameraStatus={status}
          errorMessage={errorMessage}
          onEnableCamera={enableCamera}
          onDisableCamera={disableCamera}
          onCaptureCheckIn={handleCaptureCheckIn}
          onMemoryWiped={clearJournal}
          memoryClient={memoryClient}
          todayEntry={getTodayEntry(period)}
          daysLogged={daysLogged}
          hasCheckedInToday={hasCheckedInToday}
          daysUntilReveal={daysUntilReveal}
          justCaptured={justCaptured}
          authStatus={auth.status}
          authUser={auth.user}
          authBusy={auth.busy}
          authError={auth.errorMessage}
          onSignIn={auth.signIn}
          onSignOut={auth.signOut}
        />
      </div>
    </main>
  );
}
