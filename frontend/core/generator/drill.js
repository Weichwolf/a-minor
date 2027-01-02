import Midi from '../music/midi.js';
import Music from '../music/music.js';
import Composer from './composer.js';
import {part} from '../performance/sequence.js';

// Read-only replay for the old, relative four-bar takes saved before version 9.
export function archived(task,role){
  for(let i=0;i<1024;i++){
    const seed=(task.seed+Math.imul(i,0x9e3779b9))>>>0;
    if(Composer.focusFor(task.grade,seed,'rock')[role]!==task.skill)continue;
    const {piece,bytes,focusSections}=Composer.generate(task.grade,seed,'rock',8);
    const score=piece.sections.find(s=>s.name===focusSections[role])||piece.sections[0];
    const seq=Midi.decode(bytes),meter=Music.meter(piece.time);
    const bar=seq.duration/piece.bars,from=(score.startBar-1)*bar;
    const notes=part(seq,role,from,from+4*bar);
    if(!notes.length)continue;
    if(task.technique){
      const counts=new Map();
      for(const [t] of notes)counts.set(t,(counts.get(t)||0)+1);
      const widths=[...counts.values()];
      if(role==='guitar'&&task.grade<2&&widths.some(n=>n!==2))continue;
      if(task.skill==='rightTriads'&&Math.max(...widths)<3)continue;
      if(task.skill==='rightMelody'&&Math.max(...widths)>1)continue;
      if(/Power$/.test(task.skill)&&Math.max(...widths)<2)continue;
    }
    return {score,parts:{[role]:notes},bars:Array.from({length:5},(_,i)=>bar*i),beats:Array(4).fill(meter.len/meter.q)};
  }
  throw Error('Gespeicherte Auswertung nicht verfügbar.');
}
