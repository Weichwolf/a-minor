import Music from '../music/music.js';
import Notation from './notation.js';

// MIDI files lack written hands, rests and durations. Quantize a display
// copy only, retaining the original events for listening and assessment.
const M=Music,N=Notation;
const values=['w','h.','h','q.','q','e.','e','s'];
function voice(events,len,flats){
  // Use the same 24 ticks per quarter as the notation engine. Select
  // triplets per beat only when their onsets fit better than sixteenths.
  const end=len*24,triplets=new Set(),attacks=new Map();
  for(let pulse=0;pulse+24<=end;pulse+=24){
    const times=events.map(e=>e[0]*24-pulse).filter(t=>t>=0&&t<24);
    const error=step=>times.reduce((v,t)=>v+Math.abs(t-Math.round(t/step)*step),0);
    if(error(8)+1<error(6))triplets.add(pulse);
  }
  const grid=Array.from({length:end+1},(_,t)=>t%(triplets.has(t-t%24)?8:6)===0?t:null).filter(t=>t!==null);
  const nearest=(time,limit)=>grid.reduce((a,b)=>b<=limit&&Math.abs(b-time)<Math.abs(a-time)?b:a,0);
  for(const [at,p,d] of events){
    const t=nearest(at*24,end-1);
    if(!attacks.has(t))attacks.set(t,new Map());
    attacks.get(t).set(p,Math.max(t+1,nearest((at+d)*24,end)));
  }
  const notes=[],active=new Map();
  for(let i=0;i<grid.length-1;){
    const t=grid[i],pulse=t-t%24;
    for(const [p,until] of active)if(until<=t)active.delete(p);
    for(const [p,until] of attacks.get(t)||[])active.set(p,until);
    const pitches=[...active.keys()].sort((a,b)=>a-b).map(p=>M.name(p,flats));
    const n=pitches.length?{p:pitches.length===1?pitches[0]:pitches}:{r:1};
    if(triplets.has(pulse)){
      n.d='et';
      if(t===pulse)n.tuplet=3;
      if(t===pulse+16)n.tupletEnd=true;
      i++;
    }else{
      let j=i+1;
      while(j<grid.length-1&&!attacks.has(grid[j])&&!triplets.has(grid[j])&&
            ![...active.values()].some(until=>until<=grid[j]))j++;
      n.d=values.find(d=>N.ticks(d)<=grid[j]-t);
      i+=N.ticks(n.d)/6;
    }
    const next=grid[i];
    if([...active].some(([p,until])=>until>next&&!attacks.get(next)?.has(p)))n.tie=1;
    notes.push(n);
  }
  return notes;
}

function sections(music,task,role){
  if(music.sections)return music.sections.flatMap(section=>{
    const offset=section.startBar-1,start=Math.max(task.start,offset);
    const end=Math.min(task.end,offset+section.bars.length);
    return start<end?[{...section,startBar:start+1,bars:section.bars.slice(start-offset,end-offset)}]:[];
  });
  const result=[];
  let held=[];
  for(let i=task.start;i<task.end;i++){
    const {time,key,events}=music.written[i],{len}=M.meter(time);
    let section=result.at(-1);
    if(!section||section.time!==time||section.bars[0].key!==key){
      section={time,startBar:i+1,name:'',bars:[]};
      result.push(section);
    }
    // Carry long notes only within this passage. An attack before the
    // selected passage is also absent from the playable targets.
    const attacks=new Set(events.filter(([at])=>at<.125).map(([,p])=>p));
    const sounding=[...held.filter(([,p])=>!attacks.has(p)),...events];
    held=sounding.filter(([at,,d])=>at+d>=len+.125).map(([at,p,d])=>[0,p,at+d-len]);
    const hand=low=>voice(sounding.filter(([,p])=>role==='guitar'||(p<60)===low),len,M.usesFlats(key));
    const notes=hand(false),bass=role==='keys'?hand(true):[];
    if(i+1<task.end&&held.length){
      const next=new Set(music.written[i+1].events.filter(([at])=>at<.125).map(([,p])=>p));
      for(const [,p] of held){
        const last=(role==='keys'&&p<60?bass:notes).at(-1);
        if(!last.r&&!next.has(p))last.tie=1;
      }
    }
    section.bars.push({key,[role]:{notes,bass}});
  }
  return result;
}
export default {sections};
