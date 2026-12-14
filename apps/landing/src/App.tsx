import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { activeCatalogue } from '@day31/catalogue/active';
import { AfterPicture } from './components/AfterPicture';
import { AltimeterDial } from './components/AltimeterDial';
import { AmbientHeader, type WeatherInfo } from './components/AmbientHeader';
import { BottomDock } from './components/BottomDock';
import { ConcernPicker } from './components/ConcernPicker';
import { DevStateBar, type MirrorPreviewState } from './components/DevStateBar';
import { FitControls } from './components/FitControls';
import { nextGuideId } from './components/GhostGuide';
import { MemoryDrawer } from './components/MemoryDrawer';
import { MirrorStage } from './components/MirrorStage';
import { PastDayOverlay } from './components/PastDayOverlay';
import { PlanPreview } from './components/PlanPreview';
import { RitualOverlay } from './components/RitualOverlay';
import { ScanPanel } from './components/ScanPanel';
import { SettingsSheet } from './components/SettingsSheet';
import { VoiceNoteDock } from './components/VoiceNoteDock';
import { useAmbientClockAndWeather } from './hooks/useAmbientClockAndWeather';
import { useAuth } from './hooks/useAuth';
import { useFaceMesh, type UseFaceMeshResult } from './hooks/useFaceMesh';
import { useFreeText } from './hooks/useFreeText';
import { FRAME_COUNT, SCAN_STEPS, useGuidedScan, type ScanPhoto } from './hooks/useGuidedScan';
import { useJournal } from './hooks/useJournal';
import { useMirrorCamera } from './hooks/useMirrorCamera';
import { usePlan } from './hooks/usePlan';
import { useRoutine } from './hooks/useRoutine';
import { useSpeechInput } from './hooks/useSpeechInput';
import { useVoiceGuide } from './hooks/useVoiceGuide';
import { DEFAULT_GUIDE_ID, GUIDES, ROOM_LIGHT_BIAS, type GuidePose } from './lib/guides';
import { addDays, getDayRecord, toDateKey } from './lib/mirror/demoHistory';
import { MemoryClient } from './lib/memory/client';
import { DONE_LINE, STEP_LINES } from './lib/scan/voiceLines';
import { HINT_COPY, NO_FACE } from './lib/vision/alignment';
import { nearestByIta } from './lib/vision/skinTone';
import './styles/minimal-mirror.css';

const STATE_TIME_AND_WEATHER: Record<MirrorPreviewState, { time: string; weather: WeatherInfo }> = {
  'pre-setup': {
    time: '09:15',
    weather: { condition: 'partly-cloudy', location: 'London', tempC: 9 },
  },
  'post-onboarding': {
    time: '13:20',
    weather: { condition: 'clear-day', location: 'London', tempC: 11 },
  },
  morning: {
    time: '07:45',
    weather: { condition: 'clear-day', location: 'London', tempC: 8 },
  },
  night: {
    time: '21:30',
    weather: { condition: 'clear-night', location: 'London', tempC: 5 },
  },
};

const IS_DEV = import.meta.env.DEV;

function getInitialMirrorState(): MirrorPreviewState {
  if (IS_DEV) return 'morning';
  const hour = new Date().getHours();
  return hour >= 5 && hour < 17 ? 'morning' : 'night';
}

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

  // Simulated / known mirror state & date for quick UI/UX iteration in dev; live clock in prod
  const [mirrorState, setMirrorState] = useState<MirrorPreviewState>(getInitialMirrorState);
  const [todayKey, setTodayKey] = useState<string>(() => toDateKey(new Date()));
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => toDateKey(new Date()));
  const { liveTime, liveWeather } = useAmbientClockAndWeather(!IS_DEV);

  const isViewingPast = selectedDateKey !== todayKey;

  // Settings popover & memory drawer
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);

  // Active ritual state (one step at a time + bottom-left vertical checklist)
  const [ritualActive, setRitualActive] = useState(false);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [photoPromptOpen, setPhotoPromptOpen] = useState(false);

  // Voice note recording (zero text inputs)
  const [noteRecording, setNoteRecording] = useState(false);
  const [liveNoteTranscript, setLiveNoteTranscript] = useState('');
  const [noteExpanded, setNoteExpanded] = useState(false);
  const [savedNoteToast, setSavedNoteToast] = useState<string | null>(null);
  const noteSpeech = useSpeechInput();

  // Accepted scan photo & journey overlays (voice-first concern picker + plan)
  const [scanPhoto, setScanPhoto] = useState<ScanPhoto | null>(null);
  const [journeyView, setJourneyView] = useState<'none' | 'picker' | 'plan'>('none');
  const journey = usePlan();

  const freeText = useFreeText({
    catalogue: activeCatalogue,
    onUnderstood: journey.addPicks,
    isAuthenticated: auth.status === 'signed-in',
    getAccessToken: auth.getAccessToken,
  });
  const concernSpeech = useSpeechInput();
  const { setText: setFreeText, text: freeTextValue } = freeText;
  const toggleConcernDictation = useCallback(() => {
    if (concernSpeech.listening) {
      concernSpeech.stop();
      return;
    }
    const base = freeTextValue.trim();
    concernSpeech.start((heard) => setFreeText(base ? `${base} ${heard}` : heard));
  }, [concernSpeech, freeTextValue, setFreeText]);

  const handleScanComplete = useCallback((photo: ScanPhoto) => {
    setScanPhoto(photo);
    setJourneyView('picker');
  }, []);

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

  const [autoGuideId, setAutoGuideId] = useState<string | null>(null);
  const [pickedGuideId, setPickedGuideId] = useState<string | null>(null);
  useEffect(() => {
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
  const scanActive = scanning || scan.phase === 'done';
  const stepId = SCAN_STEPS[scan.stepIndex]?.id;
  const ghostPose: GuidePose =
    stepId === 'left' || stepId === 'right' || stepId === 'up' || stepId === 'down' ? stepId : 'straight';
  const guideReady = pickedGuideId !== null || autoGuideId !== null || mesh.status !== 'ready';

  const voice = useVoiceGuide();
  const { say } = voice;
  const startScan = useCallback(() => {
    say(STEP_LINES.straight);
    scan.start();
  }, [say, scan]);
  const retakeScan = useCallback(() => {
    say(STEP_LINES.straight);
    scan.retake();
  }, [say, scan]);

  const spokenStepRef = useRef(-1);
  useEffect(() => {
    if (scan.phase === 'aligning') {
      if (spokenStepRef.current !== scan.stepIndex) {
        if (scan.stepIndex > 0) say(STEP_LINES[SCAN_STEPS[scan.stepIndex].id]);
        spokenStepRef.current = scan.stepIndex;
      }
    } else {
      if (scan.phase === 'done') say(DONE_LINE);
      if (scan.phase === 'error' && scan.errorMessage) say(scan.errorMessage);
      spokenStepRef.current = -1;
    }
  }, [scan.phase, scan.stepIndex, scan.errorMessage, say]);

  const lastNudgeRef = useRef(0);
  const hint = mesh.metrics.hint;
  useEffect(() => {
    if (scan.phase !== 'aligning' || (stepId !== 'straight' && stepId !== 'still')) return;
    if (hint === 'locked') return;
    const t = window.setTimeout(() => {
      if (Date.now() - lastNudgeRef.current < 4000) return;
      lastNudgeRef.current = Date.now();
      say(HINT_COPY[hint]);
    }, 2200);
    return () => window.clearTimeout(t);
  }, [hint, scan.phase, stepId, say]);

  const scanStatus = (() => {
    const total = SCAN_STEPS.length;
    if (scan.phase === 'aligning') {
      const step = SCAN_STEPS[scan.stepIndex];
      const tracking = mesh.status === 'ready' && (stepId === 'straight' || stepId === 'still');
      const state = tracking ? (mesh.metrics.aligned ? 'Locked' : mesh.metrics.found ? 'Tracking' : 'Searching') : 'Scanning';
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
  } = useRoutine(memoryClient);

  const {
    checkIns,
    getTodayEntry,
    recordCheckIn,
    clearJournal,
  } = useJournal(memoryClient);

  // Sync routine period when user switches preview state
  const handleChangePreviewState = useCallback(
    (next: MirrorPreviewState) => {
      setMirrorState(next);
      setRitualActive(false);
      setPhotoPromptOpen(false);
      setJourneyView('none');
      setSelectedDateKey(todayKey);
      if (next === 'night') {
        setPeriod('evening');
      } else {
        setPeriod('morning');
      }
    },
    [setPeriod, todayKey],
  );

  const handleChangeTodayKey = useCallback((nextToday: string) => {
    setTodayKey(nextToday);
    setSelectedDateKey(nextToday);
  }, []);

  const handleResetRitual = useCallback(() => {
    steps.forEach((s) => {
      if (s.done) toggleStep(s.id);
    });
    setActiveStepIndex(0);
    setPhotoPromptOpen(false);
    setRitualActive(false);
  }, [steps, toggleStep]);

  // Show quiet toast helper
  const showToast = useCallback((message: string) => {
    setSavedNoteToast(message);
    window.setTimeout(() => {
      setSavedNoteToast((curr) => (curr === message ? null : curr));
    }, 3200);
  }, []);

  // Voice note toggle (Web Speech API when available, graceful fallback otherwise)
  const handleToggleVoiceNote = useCallback(() => {
    if (noteRecording) {
      if (noteSpeech.listening) noteSpeech.stop();
      setNoteRecording(false);
      const finalText =
        liveNoteTranscript.trim() ||
        'Skin felt calm and rested today after keeping the ritual simple.';
      recordCheckIn({ period, note: finalText, snapshotDataUrl: null });
      setLiveNoteTranscript('');
      setNoteExpanded(true);
      return;
    }

    setLiveNoteTranscript('');
    setNoteRecording(true);
    if (noteSpeech.supported) {
      noteSpeech.start((heard) => {
        setLiveNoteTranscript(heard);
      });
    }
  }, [noteRecording, noteSpeech, liveNoteTranscript, recordCheckIn, period, showToast]);

  // Primary central CTA behavior per state
  const allStepsDone = totalCount > 0 && completedCount === totalCount;
  const ctaConfig = useMemo(() => {
    if (mirrorState === 'pre-setup') {
      return { label: 'Set up your mirror', subtle: false };
    }
    if (mirrorState === 'night') {
      return {
        label: allStepsDone ? 'Night ritual complete' : 'Start night ritual',
        subtle: allStepsDone,
      };
    }
    if (mirrorState === 'morning') {
      return {
        label: allStepsDone ? 'Morning ritual complete' : 'Start morning ritual',
        subtle: allStepsDone,
      };
    }
    return {
      label: allStepsDone ? 'Ritual complete · Review' : 'Start morning ritual',
      subtle: allStepsDone,
    };
  }, [mirrorState, allStepsDone]);

  const handlePrimaryCta = useCallback(() => {
    if (mirrorState === 'pre-setup') {
      setJourneyView('picker');
      return;
    }
    const firstIncomplete = steps.findIndex((s) => !s.done);
    setActiveStepIndex(firstIncomplete === -1 ? 0 : firstIncomplete);
    setPhotoPromptOpen(false);
    setRitualActive(true);
  }, [mirrorState, steps]);

  const handleCompleteCurrentStep = useCallback(() => {
    const current = steps[activeStepIndex];
    if (current && !current.done) {
      toggleStep(current.id);
    }
    if (activeStepIndex >= steps.length - 1) {
      setPhotoPromptOpen(true);
    } else {
      setActiveStepIndex((i) => Math.min(steps.length - 1, i + 1));
    }
  }, [activeStepIndex, steps, toggleStep]);

  const handleSnapRitualPhoto = useCallback(() => {
    const snapshot = captureSnapshot();
    recordCheckIn({
      period,
      note: getTodayEntry(period)?.note ?? '',
      snapshotDataUrl: snapshot ?? 'captured-placeholder',
    });
    setPhotoPromptOpen(false);
    setRitualActive(false);
    showToast('Reflection captured');
  }, [captureSnapshot, recordCheckIn, period, getTodayEntry, showToast]);

  const handleSkipRitualPhoto = useCallback(() => {
    setPhotoPromptOpen(false);
    setRitualActive(false);
    showToast(`${period === 'morning' ? 'Morning' : 'Night'} ritual complete`);
  }, [period, showToast]);

  // Logged dates set for the altimeter dots
  const loggedDates = useMemo(() => {
    const set = new Set<string>();
    for (let i = 1; i <= 60; i++) {
      const k = addDays(todayKey, -i);
      const rec = getDayRecord(k, todayKey, checkIns, import.meta.env.BASE_URL);
      if (rec.hasEntry) set.add(k);
    }
    checkIns.forEach((c) => set.add(c.dateKey));
    return set;
  }, [todayKey, checkIns]);

  const selectedDayRecord = useMemo(
    () => getDayRecord(selectedDateKey, todayKey, checkIns, import.meta.env.BASE_URL),
    [selectedDateKey, todayKey, checkIns],
  );

  const presetAmbient = STATE_TIME_AND_WEATHER[mirrorState];
  const displayTime = IS_DEV ? presetAmbient.time : liveTime;
  const displayWeather = IS_DEV ? presetAmbient.weather : liveWeather;
  const todaySavedNote = getTodayEntry(period)?.note ?? '';

  return (
    <main className={`mirror-shell mirror-shell--minimal ${isViewingPast ? 'is-viewing-past' : ''}`}>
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
          scanning && guideReady && stepId !== 'hair'
            ? { guideId, pose: ghostPose, label: SCAN_STEPS[scan.stepIndex]?.label ?? '' }
            : null
        }
        stepProgress={scan.stepProgress}
        shots={scan.shots}
        statusLabel={scanStatus}
      />

      {/* Minimal Ambient Top Layer: Day, Time, Weather (top-left) + Settings Wheel (top-right) */}
      <AmbientHeader
        dateKey={todayKey}
        timeDisplay={displayTime}
        weather={displayWeather}
        showSettings={journeyView === 'none' && !scanActive}
        settingsOpen={settingsOpen}
        onToggleSettings={() => setSettingsOpen((o) => !o)}
      />

      {/* Right-Edge Altimeter Date Dial */}
      {!scanActive && journeyView === 'none' && (
        <AltimeterDial
          todayKey={todayKey}
          selectedDateKey={selectedDateKey}
          loggedDates={loggedDates}
          onSelectDate={(next) => {
            setSelectedDateKey(next);
            if (next !== todayKey) setRitualActive(false);
          }}
        />
      )}

      {/* Past-Day Reflection Overlay when scrolled back on the altimeter */}
      {isViewingPast && !scanActive && journeyView === 'none' && (
        <PastDayOverlay
          record={selectedDayRecord}
          onReturnToday={() => setSelectedDateKey(todayKey)}
        />
      )}

      {/* Active Ritual Mode: bottom-left minimal checklist + bottom-center one-step-at-a-time card */}
      {!isViewingPast && ritualActive && !scanActive && journeyView === 'none' && (
        <RitualOverlay
          period={period}
          steps={steps}
          activeStepIndex={activeStepIndex}
          photoPromptOpen={photoPromptOpen}
          cameraLive={status === 'live'}
          onSelectStep={(idx) => {
            setPhotoPromptOpen(false);
            setActiveStepIndex(idx);
          }}
          onToggleStep={toggleStep}
          onCompleteCurrentStep={handleCompleteCurrentStep}
          onSnapPhoto={handleSnapRitualPhoto}
          onSkipPhoto={handleSkipRitualPhoto}
          onClose={() => {
            setRitualActive(false);
            setPhotoPromptOpen(false);
          }}
        />
      )}

      {/* Idle Mirror Bottom-Center Dock (below chin): Large CTA */}
      {!isViewingPast && !ritualActive && !scanActive && journeyView === 'none' && (
        <BottomDock
          ctaLabel={ctaConfig.label}
          ctaSubtle={ctaConfig.subtle}
          onPrimaryAction={handlePrimaryCta}
          toast={savedNoteToast}
        />
      )}

      {/* Bottom-Right Voice Note Dock (mic + expandable `^` note preview) */}
      {!isViewingPast && !scanActive && journeyView === 'none' && mirrorState !== 'pre-setup' && (
        <VoiceNoteDock
          recording={noteRecording}
          liveTranscript={liveNoteTranscript}
          savedNote={todaySavedNote}
          expanded={noteExpanded}
          onToggleExpand={() => setNoteExpanded((open) => !open)}
          onToggleRecord={handleToggleVoiceNote}
        />
      )}

      {/* Guided Scan Controls (only shown while an active scan is running) */}
      {scanActive && (
        <div className="scan-dock">
          <ScanPanel
            scan={{ ...scan, start: startScan, retake: retakeScan }}
            hasScan={scanPhoto !== null}
            meshStatus={mesh.status}
            voiceSupported={voice.supported}
            voiceOn={voice.enabled}
            onToggleVoice={voice.toggle}
            alignment={mesh.metrics}
            guideMatched={pickedGuideId === null && autoGuideId !== null}
            onChangeGuide={changeGuide}
            skinIta={mesh.skinIta}
          />
        </div>
      )}

      {/* Settings Wheel Popover */}
      <SettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        cameraStatus={status}
        cameraError={errorMessage}
        onEnableCamera={enableCamera}
        onDisableCamera={disableCamera}
        voiceSupported={voice.supported}
        voiceOn={voice.enabled}
        onToggleVoice={voice.toggle}
        onStartScan={startScan}
        onOpenPlan={() => setJourneyView('picker')}
        onOpenMemory={() => setMemoryOpen(true)}
        authStatus={auth.status}
        authUser={auth.user}
        authBusy={auth.busy}
        authError={auth.errorMessage}
        onSignIn={auth.signIn}
        onSignOut={auth.signOut}
      />

      <MemoryDrawer
        open={memoryOpen}
        onClose={() => setMemoryOpen(false)}
        onWiped={clearJournal}
        memoryClient={memoryClient}
      />

      {/* Voice-first Concern Picker */}
      {journeyView === 'picker' && (
        <ConcernPicker
          options={journey.options}
          picked={journey.picked}
          nothing={journey.nothing}
          answered={journey.answered}
          onToggle={journey.togglePick}
          onToggleNothing={journey.toggleNothing}
          onShowPlan={() => {
            setJourneyView('plan');
            if (mirrorState === 'pre-setup') setMirrorState('post-onboarding');
          }}
          onClose={() => setJourneyView('none')}
          freeText={{
            text: freeText.text,
            onTextChange: freeText.setText,
            working: freeText.working,
            result: freeText.result,
            onSubmit: () => void freeText.submit(),
            speech: {
              supported: concernSpeech.supported,
              listening: concernSpeech.listening,
              problem: concernSpeech.problem,
              onToggle: toggleConcernDictation,
            },
          }}
        />
      )}

      {/* Plan Preview + Fit Controls + After Picture */}
      {journeyView === 'plan' && (
        <PlanPreview
          plan={journey.plan}
          placeholder={journey.placeholder}
          controls={
            <FitControls constraints={journey.constraints} onChange={journey.setConstraints} plan={journey.plan} />
          }
          afterPicture={<AfterPicture plan={journey.plan} photo={scanPhoto} />}
          onEdit={() => setJourneyView('picker')}
          onClose={() => setJourneyView('none')}
        />
      )}

      {/* Dev State & Date Switcher */}
      {import.meta.env.DEV && (
        <DevStateBar
          mirrorState={mirrorState}
          onChangeState={handleChangePreviewState}
          todayKey={todayKey}
          onChangeTodayKey={handleChangeTodayKey}
          onResetRitual={handleResetRitual}
        />
      )}
    </main>
  );
}
