/**
 * Tiny scan sounds made with Web Audio, so there are no files to load: a
 * camera shutter when a photo is taken, and a soft tick for each count of
 * 3, 2, 1. Call primeScanAudio() inside a click so iOS lets it play.
 */
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  return ctx;
}

export function primeScanAudio() {
  const a = audio();
  if (a?.state === 'suspended') void a.resume();
}

/** A short two-part click and burst of noise, like a camera shutter. */
export function playShutter() {
  const a = audio();
  if (!a) return;
  const now = a.currentTime;
  for (const [at, length, gain] of [
    [0, 0.045, 0.5],
    [0.07, 0.09, 0.35],
  ] as const) {
    const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * length), a.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
    const src = a.createBufferSource();
    src.buffer = buffer;
    const filter = a.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;
    const g = a.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(a.destination);
    src.start(now + at);
  }
}

/** A soft tick for the countdown. The last count is a little higher. */
export function playTick(last = false) {
  const a = audio();
  if (!a) return;
  const now = a.currentTime;
  const osc = a.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = last ? 1175 : 880;
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.18, now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
  osc.connect(g).connect(a.destination);
  osc.start(now);
  osc.stop(now + 0.14);
}
