/**
 * The sound of Santa going by (Ames 2026-12-20: "can you make some jingle bells
 * play when he goes by?"): sleigh bells shaken on every half beat, and the
 * chorus of Jingle Bells (1857, anyone may play it) rung on soft bells over
 * them. Made here note by note, with no file to fetch. It comes from the left,
 * crosses with him and fades off to the right.
 *
 * The music that is on (the forest's song, Pyr Radio) drops low while he
 * passes and comes back after. With the game's sound off, or the forest's note
 * switched off, he goes by in silence: Pyr never makes a sound somebody has
 * turned off (Ames 2026-12-02: "no sound if I have the game muted").
 */
import { duckForestMusic, forestMusicOff } from './forest_music';

const BEAT = 60 / 132, START = 0.25;
const C = 523.25, D = 587.33, E = 659.25, F = 698.46, G = 783.99;
/** The chorus: each note and how many beats it lasts. 32 beats in all. */
const TUNE: [number, number][] = [
  [E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4],
  [F, 1], [F, 1], [F, 1.5], [F, 0.5], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [G, 1], [G, 1], [F, 1], [D, 1], [C, 4],
];

/** One shake of a strap of sleigh bells: many small bells, none quite together. */
function shakeOf(ac: BaseAudioContext): AudioBuffer {
  const rate = ac.sampleRate, n = Math.floor(rate * 0.34), buf = ac.createBuffer(1, n, rate), out = buf.getChannelData(0);
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let b = 0; b < 26; b++) {
    const f = 3000 + 6200 * rnd(), at = Math.floor(rate * 0.035 * rnd()), amp = 0.4 + 0.6 * rnd(), fall = 22 + 26 * rnd(), ph = 6.283 * rnd();
    for (let i = at; i < n; i++) { const t = (i - at) / rate; out[i] += amp * Math.exp(-fall * t) * Math.sin(6.28318 * f * t + ph); }
  }
  let top = 0;
  for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(out[i]));
  for (let i = 0; i < n; i++) out[i] /= top || 1;
  return buf;
}

/** Writes the whole crossing into `ac`, from `into` seconds in. `len` is how long he takes. */
export function scheduleBells(ac: BaseAudioContext, len: number, into = 0) {
  const t0 = ac.currentTime + 0.05 - into, now = ac.currentTime + 0.05;
  const master = ac.createGain(), pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
  // nearer, then farther
  const loud = (t: number) => 2.1 * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, Math.max(0, t / len))));
  master.gain.setValueAtTime(0.0001, now);
  master.gain.linearRampToValueAtTime(loud(into), now + 0.12);
  for (let t = Math.ceil(into) + 1; t <= len; t++) master.gain.linearRampToValueAtTime(loud(t), t0 + t);
  master.gain.linearRampToValueAtTime(0.0001, t0 + len + 1.4);
  if (pan) {
    pan.pan.setValueAtTime(-0.75 + 1.5 * Math.min(1, into / len), now);
    pan.pan.linearRampToValueAtTime(0.75, t0 + len);
    master.connect(pan).connect(ac.destination);
  } else master.connect(ac.destination);
  const shake = shakeOf(ac);
  for (let k = 0; k < 64; k++) {
    const at = START + k * BEAT / 2;
    if (at < into) continue;
    const s = ac.createBufferSource(), g = ac.createGain();
    s.buffer = shake;
    s.playbackRate.value = k % 2 ? 1.07 : 0.97;
    g.gain.value = k % 4 === 0 ? 0.11 : k % 2 ? 0.05 : 0.085;
    s.connect(g).connect(master);
    s.start(t0 + at);
  }
  let beat = 0;
  for (const [f, beats] of TUNE) {
    const at = START + beat * BEAT;
    beat += beats;
    if (at < into) continue;
    const t = t0 + at, ring = 0.5 + 0.32 * beats;
    for (const [mul, amp, share] of [[1, 0.1, 1], [2, 0.045, 0.7], [3.01, 0.02, 0.4], [5.4, 0.01, 0.2]]) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = f * mul;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0003, t + ring * share);
      o.connect(g).connect(master);
      o.start(t); o.stop(t + ring * share + 0.03);
    }
  }
}

const onTree = () => { try { return new URLSearchParams(location.search).has('tree'); } catch { return false; } };
/** Has the sound here been turned off? */
const silent = () => onTree() ? forestMusicOff() : (window as any).__ngeGameQuiet !== false;
const duck = (on: boolean) => {
  duckForestMusic(on);
  window.dispatchEvent(new CustomEvent('nge-music-duck', { detail: on }));
};

/** The bells for a crossing of `len` seconds that begins now. Returns what ends them. */
export function santaBells(len: number): () => void {
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctx || silent()) return () => {};
  let ac: AudioContext | null = null, over = false, rung = false;
  const t0 = performance.now();
  const ring = () => {
    const into = (performance.now() - t0) / 1000;
    if (over || rung || !ac || ac.state !== 'running' || silent() || into > len - 3) return;
    rung = true;
    duck(true);
    scheduleBells(ac, len, into);
  };
  // A browser keeps a page quiet until it has been pressed. Pressed while he is passing, the bells join in there.
  const press = () => { void ac?.resume().then(ring).catch(() => {}); };
  const hush = () => { if (rung && silent()) { void ac?.close().catch(() => {}); ac = null; duck(false); rung = false; over = true; } };
  const events = ['pointerup', 'keydown', 'touchend'];
  const watch = setInterval(hush, 250);
  try {
    ac = new Ctx();
    void ac.resume().then(ring).catch(() => {});
    for (const e of events) window.addEventListener(e, press, true);
  } catch { /* he passes in silence */ }
  return () => {
    for (const e of events) window.removeEventListener(e, press, true);
    // the last bell rings out as he goes
    setTimeout(() => {
      clearInterval(watch);
      over = true;
      if (rung) duck(false);
      void ac?.close().catch(() => {});
    }, rung ? 1500 : 0);
  };
}
