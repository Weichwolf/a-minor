import Midi from '../music/midi.js';
import Music from '../music/music.js';
import Composer from './composer.js';
import {part} from '../performance/sequence.js';

// Decode the complete arrangement once. Both playback and notation use the
// absolute bar indices selected by the same lesson as for an imported score.
export function generated({grade,seed,style},role){
  const {piece,bytes,focusSections}=Composer.generate(grade,seed,style);
  const seq=Midi.decode(bytes),meter=Music.meter(piece.time);
  const bar=seq.duration/piece.bars,parts={};
  for(const name of Object.keys(Midi.channels)){
    parts[name]=part(seq,name,0,seq.duration);
    for(const note of parts[name]){
      const boundary=Math.round(note[0]/bar)*bar;
      if(Math.abs(note[0]-boundary)<1e-6)note[0]=boundary;
    }
  }
  return {parts,sections:piece.sections,focus:focusSections[role],maxFret:piece.maxFret,
    bars:Array.from({length:piece.bars+1},(_,i)=>bar*i),beats:Array(piece.bars).fill(meter.len/meter.q),
    quarters:Array(piece.bars).fill(meter.len),link:'/#/practice/'+role+'/'+grade+'/'+style+'/'+seed};
}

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
