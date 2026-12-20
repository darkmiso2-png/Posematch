/**
 * Низкоуровневые примитивы синтеза Web Audio API и выходной лимитер.
 * Выделено из `audioEngine.js` для соблюдения бюджета строк.
 */
const OUTPUT_BOOST_GAIN = 2.5;

/**
 * Возвращает конструктор Web Audio Context из глобального окна.
 * @returns {typeof AudioContext | null}
 */
export function resolveAudioContextCtor() {
  if (typeof window === "undefined") return null;
  const win =
    /** @type {Window & { AudioContext?: typeof AudioContext, webkitAudioContext?: typeof AudioContext }} */ (
      window
    );
  return win.AudioContext || win.webkitAudioContext || null;
}

/**
 * Создаёт выходную шину усиления с динамическим лимитером (или прямым выходом).
 * @param {AudioContext} ctx
 * @returns {GainNode}
 */
export function createOutputBus(ctx) {
  const boost = ctx.createGain();
  boost.gain.value = OUTPUT_BOOST_GAIN;
  boost.gain.setValueAtTime(OUTPUT_BOOST_GAIN, ctx.currentTime);
  try {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-3, ctx.currentTime);
    limiter.knee.setValueAtTime(6, ctx.currentTime);
    limiter.ratio.setValueAtTime(10, ctx.currentTime);
    limiter.attack.setValueAtTime(0.002, ctx.currentTime);
    limiter.release.setValueAtTime(0.08, ctx.currentTime);
    boost.connect(limiter);
    limiter.connect(ctx.destination);
  } catch {
    boost.connect(ctx.destination);
  }
  return boost;
}

/**
 * Прогревает аппаратную шину AudioContext 1-сэмпловым тихим буфером.
 * @param {AudioContext} ctx
 * @returns {boolean}
 */
export function primeHardwareAudioBus(ctx) {
  try {
    const buf = ctx.createBuffer(1, 1, Math.max(22050, ctx.sampleRate || 44100));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Создаёт буфер экспоненциально затухающего шума.
 * @param {AudioContext} ctx
 * @param {number} durationSec
 * @returns {AudioBuffer}
 */
export function createDecayingNoiseBuffer(ctx, durationSec) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
  }
  return buf;
}

/**
 * Планирует высокочастотный шумовой импульс через highpass + bandpass.
 * @param {AudioContext} ctx
 * @param {AudioNode} outputBus
 * @param {number} startTime
 * @param {number} durationSec
 * @param {number} bpFreq
 * @param {number} bpQ
 * @param {number} hpFreq
 * @param {number} gainVal
 * @returns {void}
 */
export function scheduleHighPassedBurst(
  ctx,
  outputBus,
  startTime,
  durationSec,
  bpFreq,
  bpQ,
  hpFreq,
  gainVal
) {
  const src = ctx.createBufferSource();
  src.buffer = createDecayingNoiseBuffer(ctx, durationSec);
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.setValueAtTime(hpFreq, startTime);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(bpFreq, startTime);
  bp.Q.setValueAtTime(bpQ, startTime);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, startTime);
  g.gain.linearRampToValueAtTime(gainVal, startTime + 0.0018);
  g.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);
  src.connect(hp);
  hp.connect(bp);
  bp.connect(g);
  g.connect(outputBus);
  src.start(startTime);
  src.stop(startTime + durationSec + 0.005);
}

/**
 * Планирует тональный осциллятор с экспоненциальным затуханием.
 * @param {AudioContext} ctx
 * @param {AudioNode} outputBus
 * @param {number} startTime
 * @param {number} freq
 * @param {number} durationSec
 * @param {number} gainVal
 * @param {OscillatorType} [type]
 * @param {number | null} [endFreq]
 * @param {number} [attackSec]
 * @returns {void}
 */
export function scheduleTone(
  ctx,
  outputBus,
  startTime,
  freq,
  durationSec,
  gainVal,
  type = "sine",
  endFreq = null,
  attackSec = 0.004
) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);
  if (endFreq !== null) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + durationSec * 0.85);
  }
  g.gain.setValueAtTime(0.0001, startTime);
  g.gain.linearRampToValueAtTime(gainVal, startTime + attackSec);
  g.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);
  osc.connect(g);
  g.connect(outputBus);
  osc.start(startTime);
  osc.stop(startTime + durationSec + 0.01);
}
