// Usage: node scripts/calibrate-practice-mix.mjs /tmp/practice-mix.json
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';
import {SoundBankLoader, SpessaLog, SpessaSynthProcessor} from 'spessasynth_core';
import {practicePresets} from '../js/practice-mix.mjs';

const output = process.argv[2];
if (!output) throw Error('Pass a path for the calibration report');
const require = createRequire(import.meta.url);
const {midi, practiceComposer} = require('../tests/practice-fixture.cjs')();
const roles = Object.keys(practicePresets);
const file = fs.readFileSync('assets/soundfont/FluidR3-a-minor.sf2');
const bank = SoundBankLoader.fromArrayBuffer(new Uint8Array(file).buffer);
const {drumBusDb} = JSON.parse(fs.readFileSync('assets/soundfont/balance.json'));
const drumGain = 10 ** (drumBusDb / 20);
const rate = 24000;
const block = 128;
SpessaLog.setLogLevel(false, false, false);

async function stems(sequence) {
  const synth = new SpessaSynthProcessor(rate, {eventsEnabled: false, effectsEnabled: false});
  synth.soundBankManager.addSoundBank(bank, 'fluid');
  await synth.processorInitialized;
  synth.midiChannels[midi.channels.drums].setSystemParameter('gain', drumGain);
  const makeStereo = size => [new Float32Array(size), new Float32Array(size)];
  const buffer = Array.from({length: 16}, () => makeStereo(block));
  const effects = makeStereo(block);
  const size = Math.ceil((sequence.duration + 1) * rate);
  const tracks = roles.map(() => makeStereo(size));
  let event = 0;
  for (let sample = 0; sample < size; sample += block) {
    while (sequence.events[event]?.t <= sample / rate) synth.processMessage(sequence.events[event++].data);
    for (const stereo of buffer) for (const side of stereo) side.fill(0);
    const length = Math.min(block, size - sample);
    synth.processSplit(buffer, ...effects, 0, length);
    for (const [i, role] of roles.entries()) {
      for (let side = 0; side < 2; side++) tracks[i][side].set(buffer[midi.channels[role]][side].subarray(0, length), sample);
    }
  }
  return tracks.map(stereo => stereo.map(side => Buffer.from(side.buffer).toString('base64')));
}

const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox']});
try {
  const page = await browser.newPage();
  await page.evaluate(async source => {
    const url = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
    window.practiceDSP = await import(url);
    URL.revokeObjectURL(url);
  }, fs.readFileSync('js/practice-mix.mjs', 'utf8'));

  const cases = [];
  for (let level = 0; level <= 5; level++) {
    for (const style of practiceComposer.availableStyles(level)) {
      for (const [seed, section] of [[17, 'A'], [0x5EEC6550, 'B']]) {
        const {bytes} = practiceComposer.generate(level, seed, style);
        const sequence = midi.decode(bytes);
        for (const [role, preset] of Object.entries(practicePresets)) {
          const changes = sequence.events.filter(({data}) => data[0] === (192 | midi.channels[role]));
          if (!changes.length || changes.some(({data}) => data[1] !== preset.program)) {
            throw Error(`Calibration required for ${role} in level ${level} ${style}`);
          }
        }
        const from = sequence.markers.find(marker => marker.label === section)?.t ?? 0;
        const tracks = await stems(midi.decode(midi.excerpt(sequence, {from, to: Math.min(from + 8, sequence.duration)})));
        const measurements = await page.evaluate(async ({tracks, roles, rate, drumGain}) => {
          const {createPracticeMix, createPeakCompressor, createPeakCeiling} = window.practiceDSP;
          const decode = encoded => new Float32Array(Uint8Array.from(atob(encoded), char => char.charCodeAt(0)).buffer);
          const pcm = tracks.map(stereo => stereo.map(decode));
          const audioLength = pcm[0][0].length;
          const leadIn = .25;
          const length = audioLength + Math.round(leadIn * rate);
          const db = amplitude => 20 * Math.log10(Math.max(1e-8, amplitude));
          const rms = stereo => Math.sqrt(stereo.reduce((sum, side) =>
            sum + side.reduce((power, sample) => power + sample ** 2, 0), 0) / (2 * audioLength));
          const reductions = {};
          const levels = {};
          const peak = samples => samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
          const results = [];
          const fullMask = (1 << roles.length) - 1;
          const bands = Array.from({length: fullMask}, (_, i) => ({mask: i + 1, arrangement: 'band'}));
          const solos = roles.map((_, i) => ({mask: 1 << i, arrangement: 'solo'}));
          for (const {mask, arrangement} of [...bands, ...solos]) {
            const included = roles.filter((role, i) => mask & (1 << i));
            const full = mask === fullMask;
            const stereoPairs = full ? 3 + 2 * roles.length : 1;
            const context = new OfflineAudioContext(2 * stereoPairs, length, rate);
            const limiter = createPeakCompressor(context);
            const ceiling = createPeakCeiling(context);
            const masterOut = context.createGain();
            const graph = createPracticeMix(context, masterOut, drumGain);
            graph.setArrangement(arrangement);
            masterOut.connect(limiter).connect(ceiling);
            const channels = context.createChannelMerger(2 * stereoPairs);
            const taps = [ceiling];
            if (full) {
              taps.push(graph.sum, graph.masterOutput);
              for (const {input, output} of Object.values(graph.strips)) taps.push(input, output);
            }
            for (const [i, node] of taps.entries()) {
              const splitter = context.createChannelSplitter(2);
              node.connect(splitter);
              splitter.connect(channels, 0, 2 * i);
              splitter.connect(channels, 1, 2 * i + 1);
            }
            channels.connect(context.destination);
            for (const [i, role] of roles.entries()) {
              if (!included.includes(role)) continue;
              const source = context.createBufferSource();
              source.buffer = context.createBuffer(2, audioLength, rate);
              pcm[i].forEach((samples, side) => source.buffer.copyToChannel(samples, side));
              source.connect(graph.strips[role].input);
              source.start(leadIn);
            }
            const rendered = await context.startRendering();
            const stereoPeak = Math.max(peak(rendered.getChannelData(0)), peak(rendered.getChannelData(1)));
            if (!Number.isFinite(stereoPeak) || stereoPeak >= .9) throw Error(`Unsafe PCM peak for ${included.join('+')}`);
            if (full && stereoPeak < .001) throw Error('Rendered band is unexpectedly silent');
            results.push({arrangement, tracks: included, peakDb: +db(stereoPeak).toFixed(2)});
            if (full) {
              for (const [i, role] of ['master', ...roles].entries()) {
                const first = 2 + 4 * i;
                const input = [rendered.getChannelData(first), rendered.getChannelData(first + 1)];
                const out = [rendered.getChannelData(first + 2), rendered.getChannelData(first + 3)];
                const delay = Math.round(.006 * rate);
                let max = 0;
                for (let at = Math.round(leadIn * rate); at < length - delay - 120; at += 120) {
                  let before = 0;
                  let after = 0;
                  for (let j = at; j < at + 120; j++) for (let side = 0; side < 2; side++) {
                    before += input[side][j] ** 2;
                    after += out[side][j + delay] ** 2;
                  }
                  if (before > .0001) max = Math.max(max, db(Math.sqrt(before / after)));
                }
                reductions[role] = +max.toFixed(2);
                if (role !== 'master') {
                  levels[role] = {dryDb: +db(rms(pcm[i - 1])).toFixed(2), stripDb: +db(rms(out)).toFixed(2)};
                }
              }
            }
          }
          return {reductions, levels, results};
        }, {tracks, roles, rate, drumGain});
        console.log(level, style, section, JSON.stringify(measurements.reductions));
        cases.push({level, style, seed, section, ...measurements});
      }
    }
  }
  fs.writeFileSync(output, JSON.stringify({rate, roles, cases}, null, 2) + '\n');
} finally {
  await browser.close();
}
