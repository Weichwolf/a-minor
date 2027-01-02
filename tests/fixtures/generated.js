import Midi from '../../frontend/core/music/midi.js';
import Music from '../../frontend/core/music/music.js';
import Composer from '../../frontend/core/generator/composer.js';
import {part} from '../../frontend/core/performance/sequence.js';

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
