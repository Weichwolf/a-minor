import {readFileSync, writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {BasicSoundBank, SoundBankLoader, SpessaLog} from 'spessasynth_core';
import {practicePresets} from '../frontend/core/audio/mixer.mjs';

SpessaLog.setLogLevel(false,false,false);
const dir = 'frontend/assets/soundfont';
const source = readFileSync(dir+'/FluidR3-a-minor.sf2');
const bank = SoundBankLoader.fromArrayBuffer(source.buffer.slice(source.byteOffset,source.byteOffset+source.length));
const practice = preset => Object.entries(practicePresets).some(([role,p]) =>
  (role==='drums')===preset.isGMGSDrum && p.program===preset.program);

async function encode(audio,rate){
  const pcm=Buffer.alloc(audio.length*2);
  audio.forEach((v,i)=>pcm.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(v*32768))),i*2));
  return execFileSync('oggenc',['-Q','-r','-C','1','-R',String(rate),'-q','5','-s','1','-o','-','-'],{input:pcm});
}

const subset = new BasicSoundBank();
subset.soundBankInfo = structuredClone(bank.soundBankInfo);
subset.addCompletePresets(bank.presets.filter(practice));
if(subset.presets.length!==4)throw Error('Expected four practice presets');
await subset.setSampleFormat({format:'compressed',compressionFunction:encode});
if(!subset.samples.length||subset.samples.some(s=>!s.isCompressed))throw Error('Vorbis encoding failed. Install oggenc from vorbis-tools.');
const bytes=Buffer.from(subset.writeSF2({software:'a-minor / SpessaSynth 4.3.22'}));
writeFileSync(dir+'/FluidR3-practice.sf3',bytes);
console.log(bytes.length,subset.presets.map(p=>p.name));
