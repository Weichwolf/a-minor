import {median, timingSample, clock} from './timing.js';

function accuracy(delta,limits){
  const distance=Math.abs(delta);
  const i=limits.findIndex(limit=>distance<limit);
  return i<0?(distance===limits[4]?30:0):[100,90,70,50,30][i];
}
function overall(total,count,starts,ends){
  if(!count||!total)return 0;
  // Single-precision intermediates and integer truncation match DrawGrading.
  const f=Math.fround;
  const ratio=f(Math.min(total,count)/Math.max(total,count));
  const overlap=f(ratio*(count>=2*total?10:100));
  const mean=f(f(2*f(starts/count)+f(ends/count))/300);
  return Math.trunc(f(f(f(mean*overlap)/100)*100));
}
// The next event of the same pitch closes a note, including a repeat.
// Keep the original duration for export so the event stream is unchanged.
function resolveReleases(notes){
  const held=new Map();
  // Source tracks preserve event order at the same tick. The exporter
  // writes releases before attacks for the recorded track.
  const events=notes.flatMap(n=>[
    [n.on,n.onOrder??1,n,n.t,true],
    [n.off,n.offOrder??0,n,n.t+n.d,false]
  ]);
  events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  for(const [tick,,n,time,down] of events){
    const previous=held.get(n.p);
    if(previous){
      previous.off=tick;
      if(previous!==n)previous.d=Math.max(0,time-previous.t);
    }
    if(down)held.set(n.p,n);
    else held.delete(n.p);
  }
}
export function compare(targets,played,grid,length){
  grid??=clock(480,t=>Math.round(t*480/(targets[0]?.quarter||.5)));
  function timed(n){
    const on=n.on??grid.position(n.t),d=n.d??Math.max(.001,(length??n.t)-n.t);
    const off=n.off??Math.max(on+1,grid.position(n.t+d));
    return {...n,d,on,off,duration:off-on};
  }
  const expected=targets.map(timed);
  const notes=played.flatMap(n=>(n.pitches??[n.p]).filter(Number.isInteger)
    .map(p=>timed({t:n.t,d:n.d,v:n.v,p}))).sort((a,b)=>a.on-b.on);
  const take=notes.map(n=>[n.t,n.p,n.d]);
  resolveReleases(expected);
  resolveReleases(notes);
  const pairs=new Map(),free=new Set(notes),errors=new Map(),onsets=new Map(),marks=[];
  let first=0,starts=0,ends=0,onTime=0;
  // Match the first unused lesson note of this pitch in the inclusive window.
  const window=grid.start.at(-1);
  for(const hit of notes){
    while(first<expected.length&&expected[first].on<hit.on-window)first++;
    for(let i=first;i<expected.length&&expected[i].on<=hit.on+window;i++){
      const n=expected[i];
      if(n.p!==hit.p||pairs.has(n))continue;
      pairs.set(n,hit);
      free.delete(hit);
      break;
    }
  }
  const totals=new Map();
  for(const n of expected){
    const hit=pairs.get(n);
    totals.set(n.bar,(totals.get(n.bar)||0)+1);
    const start=hit?hit.t-n.t:null,end=hit?hit.t+hit.d-n.t-n.d:null;
    const attack=hit?accuracy(hit.on-n.on,grid.start):0;
    const release=hit?accuracy(hit.off-n.off,grid.end):0;
    starts+=attack;
    ends+=release;
    if(hit){
      const delta=Math.round(start*1000);
      if(Math.abs(delta)<=95)onTime++;
      if(!onsets.has(n.t))onsets.set(n.t,[]);
      onsets.get(n.t).push(delta);
    }
    const grade=(2*attack+release)/3;
    errors.set(n.bar,(errors.get(n.bar)||0)+2*(1-grade/100));
    marks.push({t:n.t,bar:n.bar,expected:n,hit,start,end,attack,release,grade:Math.trunc(grade)});
  }
  const denominator=Math.max(1,expected.length+free.size);
  for(const hit of free){
    const bar=expected.findLast(n=>n.t<=hit.t)?.bar??expected[0]?.bar;
    errors.set(bar,(errors.get(bar)||0)+2);
    marks.push({t:hit.t,bar,hit,grade:0});
  }
  const worst=[...errors.keys()].sort((a,b)=>errors.get(b)/totals.get(b)-errors.get(a)/totals.get(a))[0]??0;
  const sample=timingSample(onsets);
  const grade=overall(expected.length,notes.length,starts,ends);
  marks.sort((a,b)=>a.t-b.t);
  return {grade,pitch:Math.round(100*pairs.size/denominator),timing:Math.round(100*onTime/denominator),
    worst,missed:expected.length-pairs.size,extra:free.size,marks,take,
    performanceTicks:notes.map(n=>[n.on,n.p,n.v,n.duration]),
    sample,offset:sample?.center??(onsets.size?Math.round(median(onsets.values().next().value)):0)};
}
