import Midi from '../music/midi.js';
import Music from '../music/music.js';
import Composer from './composer.js';
import {part} from '../performance/sequence.js';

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
    if(!parts[role].length)continue;
    return {parts,score:{...s,bars:s.bars.slice(0,4)},maxFret:piece.maxFret,bars:Array.from({length:5},(_,i)=>bar*i),beats:Array(4).fill(meter.len/meter.q),
      link:'/#/practice/'+role+'/'+task.grade+'/rock/'+seed,section:s.name};
  }
  throw Error('Für dieses Lernziel fehlt eine passende Übung.');
}
