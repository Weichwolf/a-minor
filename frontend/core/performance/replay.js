import {compare} from './scoring.js';

export function replay(take,sequence){
  const played=take.map(([t,p,d])=>({t,p,d}));
  return compare(sequence.targets,played,sequence.grid);
}
