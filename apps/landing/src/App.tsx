import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AfterPicture } from './components/AfterPicture';
import { ConcernPicker } from './components/ConcernPicker';
import { FitControls } from './components/FitControls';
import { LeftRail } from './components/LeftRail';
import { MirrorStage } from './components/MirrorStage';
import { PlanPreview } from './components/PlanPreview';
import { RightRail } from './components/RightRail';
import { ScanPanel } from './components/ScanPanel';
import { useAuth } from './hooks/useAuth';
import { useFaceMesh, type UseFaceMeshResult } from './hooks/useFaceMesh';
import { HINT_COPY, NO_FACE } from './lib/vision/alignment';
import { ASK_SPOKEN } from './lib/concerns/copy';
import { CORRECTIONS, DONE_LINE, PRAISE, RETRY_LINES, SKIP_HINT_LINE, STEP_LINES } from './lib/scan/voiceLines';
import { useVoiceGuide } from './hooks/useVoiceGuide';
import { nearestByIta } from './lib/vision/skinTone';
import { DEFAULT_GUIDE_ID, GUIDES, ROOM_LIGHT_BIAS, type GuidePose } from './lib/guides';
import { nextGuideId } from './components/GhostGuide';
import { SCAN_STEPS } from './hooks/useGuidedScan';
import { FRAME_COUNT, useGuidedScan, type ScanPhoto } from './hooks/useGuidedScan';
import { useJournal } from './hooks/useJournal';
import { useMirrorCamera } from './hooks/useMirrorCamera';
import { activeCatalogue } from '@day31/catalogue/active';
import { useFreeText } from './hooks/useFreeText';
import { usePlan } from './hooks/usePlan';
import { useSpeechInput } from './hooks/useSpeechInput';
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
  // 'ask' is the ask first screen: what you'd like to work on, before the scan.
  const [journeyView, setJourneyView] = useState<'none' | 'ask' | 'picker' | 'plan'>('none');
  // Signed in people get the model plan once they open the plan. Everyone else, and any failure, keeps the catalogue plan.
  const journey = usePlan({
    isAuthenticated: auth.status === 'signed-in',
    getAccessToken: auth.getAccessToken,
    refine: journeyView === 'plan',
  });
  const answeredRef = useRef(journey.answered);
  answeredRef.current = journey.answered;

  // "Tell me in your own words": typed or spoken text is matched to catalogue concerns and
  // pre-selects the chips below it. Signed in people get the assistant with the offline mapper as
  // fallback; guests only use the offline mapper. It never submits a plan.
  const freeText = useFreeText({
    catalogue: activeCatalogue,
    onUnderstood: journey.addPicks,
    isAuthenticated: auth.status === 'signed-in',
    getAccessToken: auth.getAccessToken,
  });
  const speech = useSpeechInput();
  const { setText: setFreeText, text: freeTextValue } = freeText;
  const toggleDictation = useCallback(() => {
    if (speech.listening) {
      speech.stop();
      return;
    }
    // Hush the mirror's own voice so the mic doesn't hear it
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    const base = freeTextValue.trim();
    speech.start((heard) => setFreeText(base ? `${base} ${heard}` : heard));
  }, [speech, freeTextValue, setFreeText]);

  // Seam for the rest of the journey: card 4 sends photo.blob to Ben's
  // /analyze route here and feeds its Concern[] into usePlan, then card 8
  // shows the results. Until that exists, the scan hands off to the concern
  // picker (the person taps what they want to work on themselves).
  const handleScanComplete = useCallback((photo: ScanPhoto) => {
    setScanPhoto(photo);
    // Told us what they'd like to work on before the scan: straight to the
    // plan. Chose "just look": the picker, until card 4's analysis fills it.
    setJourneyView(answeredRef.current ? 'plan' : 'picker');
  }, []);

  // The scan reads the mesh and the mesh runs during the scan, so the scan
  // reads it through a ref that's filled in just below.
  const meshRef = useRef<UseFaceMeshResult | null>(null);
  const readAlignment = useCallback(
    () => ({
      available: meshRef.current?.status === 'ready',
      metrics: meshRef.current?.readMetrics() ?? NO_FACE,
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

  // Guide face: matched once to the measured skin tone, until they swap it
  const [autoGuideId, setAutoGuideId] = useState<string | null>(null);
  const [pickedGuideId, setPickedGuideId] = useState<string | null>(null);
  useEffect(() => {
    // Camera paused: the next person gets a fresh match
    if (status !== 'live' && autoGuideId !== null) setAutoGuideId(null);
  }, [status, autoGuideId]);
  useEffect(() => {
    if (autoGuideId === null && mesh.skinIta !== null) {
      setAutoGuideId(nearestByIta(GUIDES, mesh.skinIta + ROOM_LIGHT_BIAS).id);
    }
  }, [autoGuideId, mesh.skinIta]);
  const guideId = pickedGuideId ?? autoGuideId ?? DEFAULT_GUIDE_ID;
  const changeGuide = useCallback(() => setPickedGuideId(nextGuideId(guideId)), [guideId]);

  const scanning = scan.phase === 'aligning' || scan.phase === 'capturing';
  const stepId = SCAN_STEPS[scan.stepIndex]?.id;
  const ghostPose: GuidePose =
    stepId === 'left' || stepId === 'right' || stepId === 'up' || stepId === 'down' ? stepId : 'straight';
  // Wait for a skin tone reading (or a dead mesh) so the guide doesn't swap mid fade in
  const guideReady = pickedGuideId !== null || autoGuideId !== null || mesh.status !== 'ready';

  // Voice guide: says each step out loud, plus a nudge if you drift
  const voice = useVoiceGuide();
  const { say } = voice;
  // Ask first, then scan (Jade's order). Asked once per visit; "just look"
  // or an answer lets the scan go ahead without asking again.
  const [askDone, setAskDone] = useState(false);
  const askedRef = useRef(false);
  const openAsk = useCallback(() => {
    askedRef.current = true;
    setJourneyView('ask');
    say(ASK_SPOKEN);
  }, [say]);
  const runScan = useCallback(() => {
    // Speak inside the click so iOS Safari allows it
    say(STEP_LINES.straight);
    scan.start();
  }, [say, scan]);
  const startScan = useCallback(() => {
    if (!journey.answered && !askDone) {
      openAsk();
      return;
    }
    runScan();
  }, [journey.answered, askDone, openAsk, runScan]);
  const scanFromAsk = useCallback(() => {
    setAskDone(true);
    setJourneyView('none');
    runScan();
  }, [runScan]);
  // The moment the mirror opens, it asks
  useEffect(() => {
    if (status === 'live' && !askedRef.current && !journey.answered && scan.phase === 'idle') openAsk();
  }, [status, journey.answered, scan.phase, openAsk]);
  // Read back what it understood, while the ask screen is up
  useEffect(() => {
    // Their own words first, so they know they've been heard, then the match
    if (journeyView === 'ask' && freeText.result?.spoken) say(freeText.result.spoken);
  }, [journeyView, freeText.result, say]);
  const retakeScan = useCallback(() => {
    say(STEP_LINES.straight);
    scan.retake();
  }, [say, scan]);
  const spokenStepRef = useRef(-1);
  const lastNudgeRef = useRef(0);
  // When praise was last said, so the next instruction queues after it
  // instead of cutting it off, and which step it was for (once per step)
  const praisedAtRef = useRef(0);
  const praisedStepRef = useRef(-1);
  useEffect(() => {
    if (scan.phase === 'aligning') {
      if (spokenStepRef.current !== scan.stepIndex) {
        // Step one was already said by the click that started it
        if (scan.stepIndex > 0) {
          const line = STEP_LINES[SCAN_STEPS[scan.stepIndex].id];
          say(line, { queue: Date.now() - praisedAtRef.current < 2500 });
        }
        spokenStepRef.current = scan.stepIndex;
      }
    } else {
      if (scan.phase === 'done') say(DONE_LINE);
      if (scan.phase === 'error' && scan.errorMessage) say(scan.errorMessage);
      spokenStepRef.current = -1;
    }
  }, [scan.phase, scan.stepIndex, scan.errorMessage, say]);

  // Doing it right: say so the moment face tracking sees it, once per step
  const meshLocked = mesh.metrics.aligned;
  useEffect(() => {
    if (scan.phase !== 'aligning' || praisedStepRef.current === scan.stepIndex) return;
    const turning = stepId === 'left' || stepId === 'right' || stepId === 'up' || stepId === 'down';
    const hit = turning ? scan.feedback === 'reached' : stepId === 'straight' && meshLocked;
    if (!hit) return;
    praisedStepRef.current = scan.stepIndex;
    praisedAtRef.current = Date.now();
    // Queued: never cut off the instruction they're still hearing
    say(turning ? PRAISE.pose : PRAISE.locked, { queue: true });
  }, [scan.phase, scan.stepIndex, scan.feedback, stepId, meshLocked, say]);

  // Doing it wrong: tell them straight away what to do instead. Wrong way and
  // lost after a beat, stopped short after a longer one, never more than
  // every 2.5 seconds. The 5 second retry lines below still back this up.
  useEffect(() => {
    if (scan.phase !== 'aligning' || !scan.feedback || scan.feedback === 'reached' || scan.feedback === 'not-yet') return;
    if (stepId !== 'left' && stepId !== 'right' && stepId !== 'up' && stepId !== 'down') return;
    const line = CORRECTIONS[stepId][scan.feedback];
    if (!line) return;
    const t = window.setTimeout(() => {
      if (Date.now() - lastNudgeRef.current < 2500) return;
      lastNudgeRef.current = Date.now();
      say(line);
    }, scan.feedback === 'partway' ? 1500 : 600);
    return () => window.clearTimeout(t);
  }, [scan.feedback, scan.phase, stepId, say]);
  // Not seen yet: say so, ask again, and after the second miss offer the skip
  useEffect(() => {
    if (scan.phase !== 'aligning' || scan.retries === 0 || !stepId) return;
    const line = RETRY_LINES[stepId];
    if (!line) return;
    lastNudgeRef.current = Date.now();
    say(scan.retries >= 2 ? `${line} ${SKIP_HINT_LINE}` : line);
  }, [scan.retries, scan.phase, stepId, say]);
  // Nudges only on straight ahead and hold still, only if the same one has
  // stuck for a couple of seconds, and never more than every 4 seconds
  const hint = mesh.metrics.hint;
  useEffect(() => {
    if (scan.phase !== 'aligning' || (stepId !== 'straight' && stepId !== 'still')) return;
    if (hint === 'locked') return;
    const t = window.setTimeout(() => {
      if (Date.now() - lastNudgeRef.current < 3000) return;
      lastNudgeRef.current = Date.now();
      say(HINT_COPY[hint]);
    }, 1500);
    return () => window.clearTimeout(t);
  }, [hint, scan.phase, stepId, say]);

  const scanStatus = (() => {
    const total = SCAN_STEPS.length;
    if (scan.phase === 'aligning') {
      const step = SCAN_STEPS[scan.stepIndex];
      const tracking = mesh.status === 'ready' && (stepId === 'straight' || stepId === 'still');
      const turning = stepId === 'left' || stepId === 'right' || stepId === 'up' || stepId === 'down';
      const state = tracking
        ? mesh.metrics.aligned ? 'Locked' : mesh.metrics.found ? 'Tracking' : 'Searching'
        : turning && mesh.status === 'ready'
          ? scan.feedback === 'outside'
            ? 'Back in the circle'
            : scan.stepProgress > 0 ? 'Holding' : scan.retries > 0 ? 'Not seen yet' : 'Watching'
          : 'Scanning';
      return `${state} · ${scan.stepIndex + 1}/${total} · ${step.label}`;
    }
    if (scan.phase === 'capturing') return `Capturing · ${Math.min(scan.frameScores.length + 1, FRAME_COUNT)}/${FRAME_COUNT}`;
    if (scan.phase === 'error') return 'Scan paused';
    return null;
  })();

  const {
    period,
    setPeriod,
    steps,
    completedCount,
    totalCount,
    toggleStep,
    followsPlan,
  } = useRoutine(memoryClient, { plan: journey.plan, loading: journey.loading });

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
      {/* Audio on or off, always in reach, remembered on this device */}
      {voice.supported && (
        <button
          type="button"
          className={`audio-toggle ${voice.enabled ? 'is-on' : ''}`}
          onClick={voice.toggle}
          aria-pressed={voice.enabled}
          aria-label={voice.enabled ? 'Turn the mirror voice off' : 'Turn the mirror voice on'}
          title={voice.enabled ? 'Voice on' : 'Voice off'}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9h4l5-4v14l-5-4H4z" />
            {voice.enabled ? (
              <path className="audio-toggle__waves" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" />
            ) : (
              <path className="audio-toggle__waves" d="M16 9l5 6M21 9l-5 6" />
            )}
          </svg>
          <span>{voice.enabled ? 'Voice on' : 'Voice off'}</span>
        </button>
      )}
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
        ghost={
          scanning && guideReady
            ? { guideId, pose: ghostPose, label: SCAN_STEPS[scan.stepIndex]?.label ?? '' }
            : null
        }
        stepProgress={scan.stepProgress}
        shots={scan.shots}
        statusLabel={scanStatus}
      />

      <div className="mirror-rails">
        <LeftRail
          period={period}
          onPeriodChange={setPeriod}
          steps={steps}
          completedCount={completedCount}
          totalCount={totalCount}
          onToggleStep={toggleStep}
          followsPlan={followsPlan}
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
          scanSlot={
            <ScanPanel
              scan={{ ...scan, start: startScan, retake: retakeScan }}
              hasScan={scanPhoto !== null}
              meshStatus={mesh.status}
              alignment={mesh.metrics}
              guideMatched={pickedGuideId === null && autoGuideId !== null}
              onChangeGuide={changeGuide}
              skinIta={mesh.skinIta}
            />
          }
        />
      </div>

      {(journeyView === 'picker' || journeyView === 'ask') && (
        <ConcernPicker
          ask={journeyView === 'ask' ? { onScan: scanFromAsk, onJustLook: scanFromAsk } : undefined}
          options={journey.options}
          picked={journey.picked}
          nothing={journey.nothing}
          answered={journey.answered}
          onToggle={journey.togglePick}
          onToggleNothing={journey.toggleNothing}
          onShowPlan={() => setJourneyView('plan')}
          onClose={() => {
            // Closing the question counts as "not now": don't ask again this visit
            if (journeyView === 'ask') setAskDone(true);
            setJourneyView('none');
          }}
          freeText={{
            text: freeText.text,
            onTextChange: freeText.setText,
            working: freeText.working,
            result: freeText.result,
            onSubmit: () => void freeText.submit(),
            onAnswerClarify: (answer: string) => void freeText.answerClarify(answer),
            speech: {
              supported: speech.supported,
              listening: speech.listening,
              problem: speech.problem,
              onToggle: toggleDictation,
            },
          }}
        />
      )}

      {/* STAND-IN: card 8's results screen replaces PlanPreview here. Keep <FitControls>
          (card 7): render it in the new screen the same way, it only needs plan and constraints. */}
      {journeyView === 'plan' && (
        <PlanPreview
          plan={journey.plan}
          summary={journey.summary}
          refining={journey.loading}
          personalised={journey.source === 'model'}
          placeholder={journey.placeholder}
          controls={
            <FitControls constraints={journey.constraints} onChange={journey.setConstraints} plan={journey.plan} />
          }
          afterPicture={<AfterPicture plan={journey.plan} photo={scanPhoto} />}
          onEdit={() => setJourneyView('picker')}
          onClose={() => setJourneyView('none')}
        />
      )}
    </main>
  );
}
