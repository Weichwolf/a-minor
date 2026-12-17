const toGain = db => 10 ** (db / 20);
const compressorDelay = .006;
const butterworthQ = 20 * Math.log10(Math.SQRT1_2);
const bandOutputDb = 9.5;
const peakLimit = toGain(-1), peakKnee = toGain(-2);
// Shape only residual peaks left above the output compressor's working range.
const peakCurve = Float32Array.from({length:2049}, (_,i) => {
  const sample = i / 1024 - 1, amplitude = Math.abs(sample);
  if (amplitude <= peakKnee) return sample;
  const t = Math.min(1,(amplitude - peakKnee) / (2 * (peakLimit - peakKnee)));
  return Math.sign(sample) * (peakKnee + (peakLimit - peakKnee) * t * (2 - t));
});

// Calibrated with the generator's MIDI levels and the bundled FluidR3 presets.
export const practicePresets = {
  keys: {program: 0, shelf: -2.5, soloShelf: -1, threshold: -27, ratio: 2, attack: .004, release: .12, send: -22},
  bass: {program: 33, highpass: 28, threshold: -27, ratio: 2.5, attack: .020, release: .15, send: -Infinity},
  guitar: {program: 27, highpass: 65, threshold: -30, ratio: 1.5, attack: .015, release: .10, send: -18},
  drums: {program: 0, highpass: 25, threshold: -25, ratio: 1.5, attack: .025, release: .10, send: -24}
};

export function createPeakCompressor(context) {
  return new DynamicsCompressorNode(context, {threshold: -6, knee: 6, ratio: 12, attack: .003, release: .15});
}

export function createPeakCeiling(context) {
  return new WaveShaperNode(context, {curve:peakCurve});
}

function compensatedCompressor(context, destination, {threshold, ratio, attack, release}) {
  const node = new DynamicsCompressorNode(context, {threshold, knee: 0, ratio, attack, release});
  // Invert Web Audio's automatic makeup gain for a hard-knee compressor.
  const makeupDb = -.6 * threshold * (1 - 1 / ratio);
  const trim = new GainNode(context, {gain: toGain(-makeupDb)});
  node.connect(trim).connect(destination);
  return {node, output:trim};
}

function roomImpulse(context) {
  const duration = .7;
  const {sampleRate} = context;
  const impulse = context.createBuffer(2, Math.round(duration * sampleRate), sampleRate);
  const reflections = [
    [[.002, .34], [.013, -.26], [.023, .19], [.035, -.13]],
    [[.004, .33], [.011, .24], [.027, -.18], [.033, .14]]
  ];
  let seed = 731;
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const time = i / sampleRate;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 0x80000000 - 1;
      data[i] = noise * Math.min(1, time / .018) * Math.exp(-Math.log(1000) * time / duration);
    }
    const tailGain = .85 / Math.sqrt(data.reduce((sum, sample) => sum + sample ** 2, 0));
    for (let i = 0; i < data.length; i++) data[i] *= tailGain;
    for (const [time, level] of reflections[ch]) data[Math.round(time * sampleRate)] += level;
  }
  return impulse;
}

export function createPracticeMix(context, destination, drumGain) {
  const sum = new GainNode(context, {gain: .6});
  const outputLevel = new GainNode(context);
  outputLevel.connect(destination);
  const {node:masterCompressor, output:masterOutput} = compensatedCompressor(context, outputLevel, {
    threshold: -25, ratio: 1.5, attack: .015, release: .15
  });
  sum.connect(masterCompressor);

  const roomInput = new DelayNode(context, {maxDelayTime: .02, delayTime: .012});
  const impulse = roomImpulse(context);
  const roomHighpass = new BiquadFilterNode(context, {type: 'highpass', frequency: 180, Q: butterworthQ});
  const roomLowpass = new BiquadFilterNode(context, {type: 'lowpass', frequency: 6000, Q: butterworthQ});
  roomHighpass.connect(roomLowpass).connect(sum);
  let room;

  const strips = {};
  for (const [role, preset] of Object.entries(practicePresets)) {
    const input = new BiquadFilterNode(context, preset.highpass
      ? {type: 'highpass', frequency: preset.highpass, Q: butterworthQ}
      : {type: 'lowshelf', frequency: 140, gain: preset.shelf});
    const output = new GainNode(context);
    const {node:dynamics} = compensatedCompressor(context, output, preset);
    input.connect(dynamics);
    output.connect(sum);
    if (Number.isFinite(preset.send)) {
      output.connect(new GainNode(context, {gain: toGain(preset.send)})).connect(roomInput);
    }
    strips[role] = {input, output};
  }

  // Match the two compressor look-aheads while keeping the click out of both.
  const countIn = new GainNode(context, {gain: .6 * drumGain});
  countIn.connect(new DelayNode(context, {maxDelayTime: .02, delayTime: 2 * compressorDelay})).connect(destination);
  function setArrangement(arrangement) {
    const piano = practicePresets.keys;
    outputLevel.gain.value = arrangement === 'band' ? toGain(bandOutputDb) : 1;
    strips.keys.input.gain.value = arrangement === 'solo' ? piano.soloShelf : piano.shelf;
    if (room) {
      roomInput.disconnect(room);
      room.disconnect();
    }
    room = new ConvolverNode(context, {buffer: impulse, disableNormalization: true});
    roomInput.connect(room).connect(roomHighpass);
  }
  return {strips, countIn, sum, masterCompressor, masterOutput, setArrangement};
}
