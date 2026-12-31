import Midi from '../music/midi.js';
import Music from '../music/music.js';
import Composer from './composer.js';
import {part} from '../performance/sequence.js';

// Earlier saved takes must resolve to their original seed. Only new trainer
// tasks verify the sounding texture after arrangement and voicing fallbacks.
function matches(task,role,notes){
  const sizes=new Map();
  for(const [onset] of notes)sizes.set(onset,(sizes.get(onset)||0)+1);
  const widths=[...sizes.values()];
  if(role==='guitar'&&task.grade<2)return widths.every(n=>n===2);
  if(task.skill==='rightTriads')return widths.some(n=>n>=3);
  if(task.skill==='rightMelody')return widths.every(n=>n===1);
  if(/Power$/.test(task.skill))return widths.some(n=>n>=2);
  return true;
}

export function generated(task,role){
  const c=Composer;
  for(let i=0;i<1024;i++){
    const seed=(task.seed+Math.imul(i,0x9e3779b9))>>>0;
    if(c.focusFor(task.grade,seed,'rock')[role]!==task.skill)continue;
    const {piece,bytes,focusSections}=c.generate(task.grade,seed,'rock');
    const s=piece.sections.find(s=>s.name===focusSections[role])||piece.sections[0];
    const seq=Midi.decode(bytes),meter=Music.meter(piece.time);
    const bar=seq.duration/piece.bars,from=(s.startBar-1)*bar,parts={};
    for(const name of Object.keys(Midi.channels))parts[name]=part(seq,name,from,from+4*bar);
    if(!parts[role].length||task.technique&&!matches(task,role,parts[role]))continue;
    return {parts,score:{...s,bars:s.bars.slice(0,4)},maxFret:piece.maxFret,bars:Array.from({length:5},(_,i)=>bar*i),beats:Array(4).fill(meter.len/meter.q),
      link:'/#/practice/'+role+'/'+task.grade+'/rock/'+seed,section:s.name};
  }
  throw Error('Für dieses Lernziel fehlt eine passende Übung.');
}
