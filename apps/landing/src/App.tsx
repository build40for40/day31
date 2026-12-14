import { useCallback, useMemo, useRef, useState } from 'react';
import { ConcernPicker } from './components/ConcernPicker';
import { FitControls } from './components/FitControls';
import { LeftRail } from './components/LeftRail';
import { MirrorStage } from './components/MirrorStage';
import { PlanPreview } from './components/PlanPreview';
import { RightRail } from './components/RightRail';
import { ScanPanel } from './components/ScanPanel';
import { useAuth } from './hooks/useAuth';
import { useFaceMesh, type UseFaceMeshResult } from './hooks/useFaceMesh';
import { FRAME_COUNT, useGuidedScan, type ScanPhoto } from './hooks/useGuidedScan';
import { useJournal } from './hooks/useJournal';
import { useMirrorCamera } from './hooks/useMirrorCamera';
import { usePlan } from './hooks/usePlan';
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
    captureFrame,
    captureSnapshot,
  } = useMirrorCamera();

  // The accepted scan photo. Card 8's results screen reads this.
  const [scanPhoto, setScanPhoto] = useState<ScanPhoto | null>(null);

  // Which journey panel is open on the right. Card 8's results screen takes
  // over the 'plan' view.
  const [journeyView, setJourneyView] = useState<'none' | 'picker' | 'plan'>('none');
  const journey = usePlan();

  // Seam for the rest of the journey: card 4 sends photo.blob to Ben's
  // /analyze route here and feeds its Concern[] into usePlan, then card 8
  // shows the results. Until that exists, the scan hands off to the concern
  // picker (the person taps what they want to work on themselves).
  const handleScanComplete = useCallback((photo: ScanPhoto) => {
    setScanPhoto(photo);
    setJourneyView('picker');
  }, []);

  // The scan reads the mesh and the mesh runs during the scan, so the scan
  // reads it through a ref that's filled in just below.
  const meshRef = useRef<UseFaceMeshResult | null>(null);
  const readAlignment = useCallback(
    () => ({
      available: meshRef.current?.status === 'ready',
      aligned: meshRef.current?.readMetrics().aligned ?? false,
    }),
    [],
  );

  const scan = useGuidedScan({
    captureFrame,
    cameraLive: status === 'live',
    onScanComplete: handleScanComplete,
    readAlignment,
  });

  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mesh = useFaceMesh({
    videoRef,
    canvasRef: overlayCanvasRef,
    enabled: status === 'live',
    active: scan.phase === 'aligning' || scan.phase === 'capturing',
  });
  meshRef.current = mesh;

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
      <MirrorStage
        status={status}
        videoRef={videoRef}
        scanPhase={scan.phase}
        scanPreviewSrc={scan.phase === 'done' ? (scan.photo?.dataUrl ?? null) : null}
        scanStepIndex={scan.stepIndex}
        framesTaken={scan.frameScores.length}
        frameCount={FRAME_COUNT}
        overlayCanvasRef={overlayCanvasRef}
        meshStatus={mesh.status}
        meshPoints={mesh.pointCount}
        faceLocked={mesh.metrics.aligned}
      />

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
          onPickConcerns={() => setJourneyView('picker')}
          scanActive={scan.phase === 'aligning' || scan.phase === 'capturing' || scan.phase === 'done'}
          scanSlot={<ScanPanel scan={scan} hasScan={scanPhoto !== null} meshStatus={mesh.status} alignment={mesh.metrics} />}
        />
      </div>

      {journeyView === 'picker' && (
        <ConcernPicker
          options={journey.options}
          picked={journey.picked}
          nothing={journey.nothing}
          answered={journey.answered}
          onToggle={journey.togglePick}
          onToggleNothing={journey.toggleNothing}
          onShowPlan={() => setJourneyView('plan')}
          onClose={() => setJourneyView('none')}
        />
      )}

      {/* STAND-IN: card 8's results screen replaces PlanPreview here. Keep <FitControls>
          (card 7): render it in the new screen the same way, it only needs plan and constraints. */}
      {journeyView === 'plan' && (
        <PlanPreview
          plan={journey.plan}
          placeholder={journey.placeholder}
          controls={
            <FitControls constraints={journey.constraints} onChange={journey.setConstraints} plan={journey.plan} />
          }
          onEdit={() => setJourneyView('picker')}
          onClose={() => setJourneyView('none')}
        />
      )}
    </main>
  );
}
