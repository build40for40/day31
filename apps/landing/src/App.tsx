import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { activeCatalogue } from '@day31/catalogue/active';
import { getVoice, type VoiceId } from '@day31/voice';
import { AfterPicture } from './components/AfterPicture';
import { AltimeterDial } from './components/AltimeterDial';
import { AmbientHeader, type WeatherInfo } from './components/AmbientHeader';
import { BottomDock } from './components/BottomDock';
import { FreeTextBox } from './components/FreeTextBox';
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
import { ASK_SPOKEN } from './lib/concerns/copy';
import { captureSmallGuideFrame, detectGuideGender } from './lib/guideMatch';
import { DEFAULT_GUIDE_ID, ROOM_LIGHT_BIAS, guidesForGender, type GuideGender, type GuidePose } from './lib/guides';
import { addDays, getDayRecord, toDateKey } from './lib/mirror/demoHistory';
import { MemoryClient } from './lib/memory/client';
import { wipeEverything } from './lib/memory/wipe';
import { playShutter, playTick, primeScanAudio } from './lib/scan/sounds';
import { GOT_IT_LINE, scanLines } from './lib/scan/voiceLines';
import { HINT_COPY, NO_FACE, inOvalForTurn } from './lib/vision/alignment';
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
/** No corrections in the first moments of a step: they're still coming out of the last pose. */
const CORRECTION_GRACE_MS = 2500;

function getInitialMirrorState(): MirrorPreviewState {
  if (IS_DEV) return 'morning';
  const hour = new Date().getHours();
  // Morning until 2pm, then the evening routine
  return hour >= 4 && hour < 14 ? 'morning' : 'night';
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
  const [noteError, setNoteError] = useState<string | null>(null);
  const [savedNoteToast, setSavedNoteToast] = useState<string | null>(null);
  const noteSpeech = useSpeechInput();
  const noteWasListeningRef = useRef(false);

  // Accepted scan photo & journey overlays ('ask' is Jade's ask-first screen before the scan)
  const [scanPhoto, setScanPhoto] = useState<ScanPhoto | null>(null);
  const [journeyView, setJourneyView] = useState<'none' | 'ask' | 'picker' | 'plan'>('none');
  // Claude writes the plan once they open it. Only a failure shows the standard (catalogue) plan.
  const journey = usePlan({
    isAuthenticated: auth.status === 'signed-in',
    getAccessToken: auth.getAccessToken,
    refine: journeyView === 'plan',
  });
  const answeredRef = useRef(journey.answered);
  answeredRef.current = journey.answered;

  const freeText = useFreeText({
    catalogue: activeCatalogue,
    onUnderstood: journey.addPicks,
    isAuthenticated: auth.status === 'signed-in',
    getAccessToken: auth.getAccessToken,
  });
  const voice = useVoiceGuide({ getAccessToken: auth.getAccessToken });
  const { say, stop: stopVoice, setVoiceId } = voice;
  // The scan lines in the chosen tone of voice, read through a ref so changing voice never re-says a line
  const linesRef = useRef(scanLines(voice.voiceId));
  linesRef.current = scanLines(voice.voiceId);
  const handleSelectVoice = useCallback(
    (id: VoiceId) => {
      setVoiceId(id);
      say(getVoice(id).exampleLine, { voiceId: id });
    },
    [say, setVoiceId],
  );

  const concernSpeech = useSpeechInput();
  const { setText: setFreeText, text: freeTextValue } = freeText;
  const toggleConcernDictation = useCallback(() => {
    if (concernSpeech.listening) {
      concernSpeech.stop();
      return;
    }
    // Hush the mirror's own voice so the mic doesn't hear it
    stopVoice();
    const base = freeTextValue.trim();
    concernSpeech.start((heard) => setFreeText(base ? `${base} ${heard}` : heard));
  }, [concernSpeech, freeTextValue, setFreeText, stopVoice]);

  const handleScanComplete = useCallback((photo: ScanPhoto) => {
    setScanPhoto(photo);
    // Told us what they'd like to work on before the scan: straight to the
    // plan. Chose "just look": the picker, until card 4's analysis fills it.
    setJourneyView(answeredRef.current ? 'plan' : 'picker');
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
  // How much of the scanning grid to show: only while a correct hold is
  // filling (and fully while capturing). Set each render, read each frame.
  const scanRevealRef = useRef(0);
  scanRevealRef.current =
    scan.phase === 'capturing' ? 1 : scan.phase === 'aligning' ? scan.stepProgress : 0;
  const mesh = useFaceMesh({
    videoRef,
    canvasRef: overlayCanvasRef,
    enabled: status === 'live',
    active: scan.phase === 'aligning' || scan.phase === 'capturing',
    revealRef: scanRevealRef,
  });
  meshRef.current = mesh;

  const [detectedGender, setDetectedGender] = useState<GuideGender | null>(null);
  const [autoGuideId, setAutoGuideId] = useState<string | null>(null);
  const [pickedGuideId, setPickedGuideId] = useState<string | null>(null);
  const genderMatchStartedRef = useRef(false);
  const hasSkinSample = mesh.skinIta !== null;

  useEffect(() => {
    if (status !== 'live') {
      if (autoGuideId !== null) setAutoGuideId(null);
      if (detectedGender !== null) setDetectedGender(null);
      genderMatchStartedRef.current = false;
    }
  }, [status, autoGuideId, detectedGender]);

  useEffect(() => {
    if (mesh.skinIta === null) return;
    const pool = guidesForGender(detectedGender ?? 'woman');
    const matched = nearestByIta(pool, mesh.skinIta + ROOM_LIGHT_BIAS).id;
    setAutoGuideId((prev) => (prev === matched ? prev : matched));
  }, [mesh.skinIta, detectedGender]);

  useEffect(() => {
    if (status !== 'live' || !hasSkinSample || genderMatchStartedRef.current) return;
    const video = videoRef.current;
    if (!video) return;
    const frame = captureSmallGuideFrame(video);
    if (!frame) return;

    genderMatchStartedRef.current = true;
    const controller = new AbortController();
    void detectGuideGender({
      image: frame,
      getAccessToken: auth.status === 'signed-in' ? auth.getAccessToken : undefined,
      signal: controller.signal,
    }).then((gender) => {
      if (gender && !controller.signal.aborted) {
        setDetectedGender(gender);
      }
    });

    return () => controller.abort();
  }, [status, hasSkinSample, videoRef, auth.status, auth.getAccessToken]);

  const guideId = pickedGuideId ?? autoGuideId ?? DEFAULT_GUIDE_ID;
  const changeGuide = useCallback(() => setPickedGuideId(nextGuideId(guideId)), [guideId]);

  const scanning = scan.phase === 'aligning' || scan.phase === 'capturing';
  const scanActive = scanning || scan.phase === 'done' || scan.phase === 'error';
  const stepId = SCAN_STEPS[scan.stepIndex]?.id;
  const ghostPose: GuidePose =
    stepId === 'left' || stepId === 'right' || stepId === 'up' || stepId === 'down' ? stepId : 'straight';
  const guideReady = pickedGuideId !== null || autoGuideId !== null || mesh.status !== 'ready';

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
    // Speak inside the click so iOS Safari allows it (and the scan sounds)
    primeScanAudio();
    say(linesRef.current.steps.straight);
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
  // The main button's check-in: camera, the question (first time), the scan,
  // the plan, then the ritual. checkInRef is true while it's under way, and
  // pendingScanRef waits for the camera to open before scanning.
  const checkInRef = useRef(false);
  const pendingScanRef = useRef(false);
  useEffect(() => {
    if (!pendingScanRef.current || status !== 'live' || scan.phase !== 'idle') return;
    pendingScanRef.current = false;
    if (journey.answered || askDone) runScan();
    else if (!askedRef.current) openAsk();
    // Otherwise the ask effect above has just opened the question
  }, [status, scan.phase, journey.answered, askDone, runScan, openAsk]);
  // Read back what it understood, while the ask screen is up
  useEffect(() => {
    // Their own words first, so they know they've been heard, then the match
    if (journeyView === 'ask' && freeText.result?.spoken) say(freeText.result.spoken);
  }, [journeyView, freeText.result, say]);
  const retakeScan = useCallback(() => {
    primeScanAudio();
    say(linesRef.current.steps.straight);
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
          const line = linesRef.current.steps[SCAN_STEPS[scan.stepIndex].id];
          say(line, { queue: Date.now() - praisedAtRef.current < 2500 });
        }
        spokenStepRef.current = scan.stepIndex;
      }
    } else {
      if (scan.phase === 'done') say(linesRef.current.done);
      if (scan.phase === 'error' && scan.errorMessage) say(scan.errorMessage);
      spokenStepRef.current = -1;
    }
  }, [scan.phase, scan.stepIndex, scan.errorMessage, say]);

  // Doing it right on straight ahead: say so the moment it locks, once.
  // Turns get no praise mid hold (too much talk at once): the shutter and
  // "Got it" below say it, once the photo is really taken
  const meshLocked = mesh.metrics.aligned;
  useEffect(() => {
    if (scan.phase !== 'aligning' || praisedStepRef.current === scan.stepIndex) return;
    if (stepId !== 'straight' || !meshLocked) return;
    praisedStepRef.current = scan.stepIndex;
    praisedAtRef.current = Date.now();
    // Queued: never cut off the instruction they're still hearing
    say(linesRef.current.praise.locked, { queue: true });
  }, [scan.phase, scan.stepIndex, stepId, meshLocked, say]);

  // Each shot: a shutter, the flash (in MirrorStage) and "Got it". The next
  // instruction queues behind it while the 3, 2, 1 counts in
  const soundOn = voice.enabled;
  useEffect(() => {
    if (!scan.gotIt) return;
    if (soundOn && stepId !== 'straight') playShutter();
    praisedAtRef.current = Date.now();
    say(GOT_IT_LINE, { queue: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scan.gotIt]);
  useEffect(() => {
    if (scan.countdown !== null && soundOn) playTick(scan.countdown === 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scan.countdown]);
  // The main photo at the end gets the shutter too
  useEffect(() => {
    if (scan.phase === 'capturing' && soundOn) playShutter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scan.phase]);
  // A new step starts with them still in the last pose (turned left when
  // asked to turn right). Give them time to hear it and move before any correction
  const stepStartedAtRef = useRef(0);
  useEffect(() => {
    stepStartedAtRef.current = Date.now();
  }, [scan.stepIndex]);

  // Doing it wrong: tell them straight away what to do instead. Wrong way and
  // lost after a beat, stopped short after a longer one, never more than
  // every 2.5 seconds. The 5 second retry lines below still back this up.
  useEffect(() => {
    if (scan.phase !== 'aligning' || !scan.feedback || scan.feedback === 'reached' || scan.feedback === 'not-yet') return;
    if (stepId !== 'left' && stepId !== 'right' && stepId !== 'up' && stepId !== 'down') return;
    const line = linesRef.current.corrections[stepId][scan.feedback];
    if (!line) return;
    const t = window.setTimeout(() => {
      if (Date.now() - lastNudgeRef.current < 2500) return;
      lastNudgeRef.current = Date.now();
      say(line);
    }, Math.max(scan.feedback === 'partway' ? 1500 : 600, stepStartedAtRef.current + CORRECTION_GRACE_MS - Date.now()));
    return () => window.clearTimeout(t);
  }, [scan.feedback, scan.phase, stepId, say]);
  // Not seen yet: say so, ask again, and after the second miss offer the skip
  useEffect(() => {
    if (scan.phase !== 'aligning' || scan.retries === 0 || !stepId) return;
    const line = linesRef.current.retries[stepId];
    if (!line) return;
    lastNudgeRef.current = Date.now();
    say(scan.retries >= 2 ? `${line} ${linesRef.current.skipHint}` : line);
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
    if (scan.phase === 'aligning' && scan.gotIt) return 'Got it ✓';
    if (scan.phase === 'aligning' && scan.countdown !== null) {
      return `Hold it · ${scan.countdown}`;
    }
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
  } = useRoutine(memoryClient, { plan: journey.plan, loading: journey.loading, storable: journey.source === 'model' });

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

  const finalizeVoiceNote = useCallback(
    (transcript: string) => {
      setNoteRecording(false);
      noteWasListeningRef.current = false;
      const trimmed = transcript.trim();
      if (trimmed) {
        recordCheckIn({ period, note: trimmed, dateKey: todayKey });
        setLiveNoteTranscript('');
        setNoteExpanded(true);
        setNoteError(null);
      } else if (IS_DEV && !noteSpeech.supported) {
        // Dev-only convenience when iterating in a browser without Web Speech API
        recordCheckIn({
          period,
          note: 'Skin felt calm and rested today after keeping the ritual simple.',
          dateKey: todayKey,
        });
        setLiveNoteTranscript('');
        setNoteExpanded(true);
        setNoteError(null);
      } else {
        setLiveNoteTranscript('');
      }
    },
    [recordCheckIn, period, todayKey, noteSpeech.supported],
  );

  // Sync when the browser auto-ends Web Speech recognition after a pause
  useEffect(() => {
    if (noteSpeech.listening) {
      noteWasListeningRef.current = true;
      return;
    }
    if (noteRecording && noteWasListeningRef.current) {
      finalizeVoiceNote(liveNoteTranscript);
    }
  }, [noteSpeech.listening, noteRecording, liveNoteTranscript, finalizeVoiceNote]);

  // Surface microphone permission / recognition errors clearly
  useEffect(() => {
    if (noteSpeech.problem === 'blocked') {
      setNoteRecording(false);
      noteWasListeningRef.current = false;
      setNoteError('Microphone access is blocked. Allow mic permission in your browser to dictate notes.');
    } else if (noteSpeech.problem === 'failed') {
      setNoteRecording(false);
      noteWasListeningRef.current = false;
      setNoteError("Couldn't hear that — tap the mic to try again.");
    }
  }, [noteSpeech.problem]);

  // Voice note toggle (Web Speech API when available)
  const handleToggleVoiceNote = useCallback(() => {
    if (noteRecording) {
      if (noteSpeech.listening) noteSpeech.stop();
      finalizeVoiceNote(liveNoteTranscript);
      return;
    }

    if (!noteSpeech.supported && !IS_DEV) {
      setNoteError("Voice dictation isn't supported in this browser.");
      return;
    }

    setNoteError(null);
    setLiveNoteTranscript('');
    noteWasListeningRef.current = false;
    setNoteRecording(true);
    if (noteSpeech.supported) {
      stopVoice();
      noteSpeech.start((heard) => {
        setLiveNoteTranscript(heard);
      });
    }
  }, [noteRecording, noteSpeech, liveNoteTranscript, finalizeVoiceNote, stopVoice]);

  // Effective mirror state: in production, new visitors start in pre-setup until they answer
  const effectiveMirrorState: MirrorPreviewState =
    !IS_DEV && !journey.answered && mirrorState !== 'post-onboarding' ? 'pre-setup' : mirrorState;

  // Primary central CTA behavior per state
  const allStepsDone = totalCount > 0 && completedCount === totalCount;
  const ctaConfig = useMemo(() => {
    if (effectiveMirrorState === 'pre-setup') {
      return { label: 'Set up your mirror', subtle: false };
    }
    if (effectiveMirrorState === 'night') {
      return {
        label: allStepsDone ? 'Night ritual complete' : 'Start night ritual',
        subtle: allStepsDone,
      };
    }
    if (effectiveMirrorState === 'morning') {
      return {
        label: allStepsDone ? 'Morning ritual complete' : 'Start morning ritual',
        subtle: allStepsDone,
      };
    }
    return {
      label: allStepsDone ? 'Ritual complete · Review' : 'Start morning ritual',
      subtle: allStepsDone,
    };
  }, [effectiveMirrorState, allStepsDone]);

  // The routine follows the mirror's time of day (dev starts on the morning preset)
  useEffect(() => {
    setPeriod(mirrorState === 'night' ? 'evening' : 'morning');
    // Only on load: the dev switcher sets both itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const beginRitual = useCallback(() => {
    if (steps.length === 0) {
      // A plan with nothing for this time of day: say so instead of an empty card
      showToast(period === 'morning' ? 'Nothing on your morning list today' : 'Nothing on your evening list tonight');
      return;
    }
    const firstIncomplete = steps.findIndex((s) => !s.done);
    setActiveStepIndex(firstIncomplete === -1 ? 0 : firstIncomplete);
    setPhotoPromptOpen(false);
    setRitualActive(true);
  }, [steps, period, showToast]);

  // End of the check-in (plan closed or started): on to the ritual
  const finishCheckIn = useCallback(() => {
    setJourneyView('none');
    if (!checkInRef.current) return;
    checkInRef.current = false;
    beginRitual();
  }, [beginRitual]);

  // Camera refused: no scan today, so the ritual goes ahead without it
  useEffect(() => {
    if (!pendingScanRef.current || (status !== 'denied' && status !== 'unsupported')) return;
    pendingScanRef.current = false;
    checkInRef.current = false;
    beginRitual();
  }, [status, beginRitual]);

  const handlePrimaryCta = useCallback(() => {
    if (effectiveMirrorState === 'pre-setup') {
      setJourneyView('picker');
      return;
    }
    // Scanned already this visit, ritual done, or no camera to scan with:
    // straight to the steps
    const noCamera = status === 'unsupported' || status === 'denied';
    if (scanPhoto !== null || allStepsDone || noCamera) {
      beginRitual();
      return;
    }
    checkInRef.current = true;
    if (status === 'live') {
      startScan();
      return;
    }
    pendingScanRef.current = true;
    void enableCamera();
  }, [effectiveMirrorState, status, scanPhoto, allStepsDone, beginRitual, startScan, enableCamera]);

  const handleCompleteCurrentStep = useCallback(() => {
    const current = steps[activeStepIndex];
    if (current && !current.done) {
      toggleStep(current.id);
    }
    const nextIncompleteAfter = steps.findIndex((s, idx) => idx > activeStepIndex && !s.done);
    if (nextIncompleteAfter !== -1) {
      setActiveStepIndex(nextIncompleteAfter);
      return;
    }
    const earlierIncomplete = steps.findIndex((s, idx) => idx < activeStepIndex && !s.done);
    if (earlierIncomplete !== -1) {
      setActiveStepIndex(earlierIncomplete);
      return;
    }
    setPhotoPromptOpen(true);
  }, [activeStepIndex, steps, toggleStep]);

  const handleSnapRitualPhoto = useCallback(() => {
    const snapshot = captureSnapshot();
    if (!snapshot) {
      showToast('Turn on your mirror camera to snap a reflection');
      return;
    }
    recordCheckIn({
      period,
      snapshotDataUrl: snapshot,
      dateKey: todayKey,
    });
    setPhotoPromptOpen(false);
    setRitualActive(false);
    showToast('Reflection captured');
  }, [captureSnapshot, recordCheckIn, period, todayKey, showToast]);

  const handleSkipRitualPhoto = useCallback(() => {
    setPhotoPromptOpen(false);
    setRitualActive(false);
    showToast(`${period === 'morning' ? 'Morning' : 'Night'} ritual complete`);
  }, [period, showToast]);

  // Logged dates set for the altimeter dots
  const loggedDates = useMemo(() => {
    const set = new Set<string>();
    if (IS_DEV) {
      for (let i = 1; i <= 60; i++) {
        const k = addDays(todayKey, -i);
        const rec = getDayRecord(k, todayKey, checkIns, import.meta.env.BASE_URL, true);
        if (rec.hasEntry) set.add(k);
      }
    }
    checkIns.forEach((c) => set.add(c.dateKey));
    return set;
  }, [todayKey, checkIns]);

  const selectedDayRecord = useMemo(
    () => getDayRecord(selectedDateKey, todayKey, checkIns, import.meta.env.BASE_URL, IS_DEV),
    [selectedDateKey, todayKey, checkIns],
  );

  const presetAmbient = STATE_TIME_AND_WEATHER[mirrorState];
  const displayTime = IS_DEV ? presetAmbient.time : liveTime;
  const displayWeather = IS_DEV ? presetAmbient.weather : liveWeather;
  const todaySavedNote = getTodayEntry(period, todayKey)?.note ?? '';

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
        ringState={
          scan.phase === 'capturing' || (scan.phase === 'aligning' && scan.stepProgress > 0)
            ? 'holding'
            : scan.phase === 'aligning' && mesh.status === 'ready'
              ? inOvalForTurn(mesh.metrics) ? 'inside' : 'outside'
              : 'idle'
        }
        ghost={
          scanning && guideReady
            ? { guideId, pose: ghostPose, label: SCAN_STEPS[scan.stepIndex]?.label ?? '' }
            : null
        }
        stepProgress={scan.stepProgress}
        shots={scan.shots}
        countdown={scan.phase === 'aligning' ? scan.countdown : null}
        gotIt={scan.phase === 'aligning' && scan.gotIt}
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
          onEnableCamera={enableCamera}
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
          secondaryLabel={
            status !== 'live' && status !== 'unsupported'
              ? status === 'requesting'
                ? 'Opening camera…'
                : 'Open mirror camera'
              : null
          }
          onSecondaryAction={status !== 'live' && status !== 'unsupported' ? enableCamera : undefined}
          toast={savedNoteToast}
        />
      )}

      {/* Bottom-Right Voice Note Dock (mic + expandable `^` note preview) */}
      {!isViewingPast && !scanActive && journeyView === 'none' && effectiveMirrorState !== 'pre-setup' && (
        <VoiceNoteDock
          recording={noteRecording}
          liveTranscript={liveNoteTranscript}
          savedNote={todaySavedNote}
          errorMessage={noteError}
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
        voiceId={voice.voiceId}
        onToggleVoice={voice.toggle}
        onSelectVoice={handleSelectVoice}
        onStartScan={startScan}
        onOpenPlan={() => setJourneyView('picker')}
        onOpenMemory={() => setMemoryOpen(true)}
        period={period}
        onChangePeriod={(next) => {
          setPeriod(next);
          setMirrorState(next === 'evening' ? 'night' : 'morning');
        }}
        onWipeEverything={async () => {
          await wipeEverything(memoryClient);
          // Back to a first visit: fresh state everywhere, simplest by reload
          window.location.reload();
        }}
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

      {(journeyView === 'picker' || journeyView === 'ask') && (
        <ConcernPicker
          ask={journeyView === 'ask' ? { onScan: scanFromAsk, onJustLook: scanFromAsk } : undefined}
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
          onClose={() => {
            // Closing the question counts as "not now": don't ask again this visit
            if (journeyView === 'ask') {
              setAskDone(true);
              setJourneyView('none');
            } else {
              finishCheckIn();
            }
          }}
                  />
      )}

      {/* The chat box: fixed at the bottom of the screen on every step of the journey, so it never moves */}
      {(journeyView === 'ask' || journeyView === 'picker' || journeyView === 'plan') && !scanActive && !ritualActive && (
        <div className="chat-dock">
          <FreeTextBox
            {...{
            text: freeText.text,
            onTextChange: freeText.setText,
            working: freeText.working,
            result: freeText.result,
            onSubmit: () => void freeText.submit(),
            onAnswerClarify: (answer: string) => void freeText.answerClarify(answer),
            speech: {
              supported: concernSpeech.supported,
              listening: concernSpeech.listening,
              problem: concernSpeech.problem,
              onToggle: toggleConcernDictation,
            },
          }}
          />
        </div>
      )}

      {/* Plan Preview + Fit Controls + After Picture */}
      {journeyView === 'plan' && (
        <PlanPreview
          plan={journey.plan}
          voiceId={voice.voiceId}
          summary={journey.summary}
          refining={journey.loading}
          personalised={journey.source === 'model'}
          standardReason="unavailable"
          standardNote={journey.status === 'fallback'}
          placeholder={journey.placeholder}
          controls={
            <FitControls constraints={journey.constraints} onChange={journey.setConstraints} plan={journey.plan} />
          }
          afterPicture={<AfterPicture plan={journey.plan} photo={scanPhoto} />}
          onEdit={() => setJourneyView('picker')}
          onClose={finishCheckIn}
          onStart={checkInRef.current ? finishCheckIn : undefined}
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
