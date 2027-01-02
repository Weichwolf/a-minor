import Midi from '../music/midi.js';
import {clock} from './timing.js';

export function part(sequence,name,from,to){
  const ch=Midi.channels[name];
  const held=new Map(),notes=[];
  for(const {t,data:[status,pitch,v]} of sequence.events){
    if((status&15)!==ch)continue;
    if(status>>4===9&&v){
      const note=[t-from,pitch,v,.2];
      if(note[0]>=-.001&&note[0]<to-from-.001){
        note[0]=Math.max(0,note[0]);
        held.set(pitch,note);notes.push(note);
      }
    }else if([8,9].includes(status>>4)&&held.has(pitch)){
      const note=held.get(pitch);
      note[3]=t-from-note[0];held.delete(pitch);
    }
  }
  return notes;
}

export function prepare(music,task,role,listen){
  const {start,end,speed}=task,rate=speed/100,from=music.bars[start],to=music.bars[end];
  const bars=music.bars.slice(start,end+1).map(t=>(t-from)/rate);
  const count=music.beats[start],pulse=bars[1]/count,delay=pulse*count;
  const events=[{tick:0,data:Midi.tempo(60)}],targets=[];
  function note(ch,t,p,v,d){
    const tick=Math.round(t*480);
    events.push({tick,data:[144|ch,p,v],order:2},
      {tick:Math.max(tick+1,Math.round((t+d)*480)),data:[128|ch,p,0],order:1});
  }
  Midi.bandSetup(events,{},music.parts);
  Midi.clicks(events,count,pulse);
  for(const [name,rows] of Object.entries(music.parts)){
    const ch=Midi.channels[name];
    for(const [time,p,v,d,on,off,onOrder,offOrder] of rows){
      if(time<from||time>=to)continue;
      const t=(time-from)/rate,duration=Math.min(d,to-time)/rate;
      if(name===role){
        const i=bars.findLastIndex(b=>b<=t),bar=start+i;
        const quarter=(bars[i+1]-bars[i])/(music.quarters?.[bar]||music.beats[bar]);
        targets.push({t,p,d:duration,bar,quarter,on,onOrder,offOrder,off:(task.whole||d<=to-time)?off:undefined});
      }
      if(name!==role||listen)note(ch,t+delay,p,v,duration);
    }
  }
  // A single-part import needs a pulse when its only voice is muted.
  if(!listen&&!Object.keys(music.parts).some(name=>name!==role&&music.parts[name].length)){
    for(let b=0;b<bars.length-1;b++){
      const beats=music.beats[start+b];
      Midi.clicks(events,beats,(bars[b+1]-bars[b])/beats,Midi.practiceCountChannel,delay+bars[b]);
    }
  }
  const length=bars.at(-1);
  const bytes=Midi.encode(events,Math.ceil(480*(length+delay+.35)));
  const grid=music.tempos&&clock(music.ppq,t=>{
    const seconds=Math.max(0,from+t*rate);
    const [tick,base,tempo]=music.tempos.findLast(row=>row[1]<=seconds);
    return tick+Math.round((seconds-base)*music.ppq*1e6/tempo);
  });
  return {bytes,delay,pulse,length,targets,bars,grid};
}
