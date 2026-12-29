// All incoming MIDI and audio stays in this tab. Times below are seconds.
AM.training = (() => {
  function generated(task,role){
    const c=AM.practiceComposer;
    for(let i=0;i<1024;i++){
      const seed=(task.seed+Math.imul(i,0x9e3779b9))>>>0;
      if(c.focusFor(task.grade,seed,'rock')[role]!==task.skill)continue;
      const {piece,bytes,focusSections}=c.generate(task.grade,seed,'rock');
      const s=piece.sections.find(s=>s.name===focusSections[role])||piece.sections[0];
      const seq=AM.midi.decode(bytes),meter=AM.music.meter(piece.time);
      const bar=seq.duration/piece.bars,from=(s.startBar-1)*bar,parts={};
      for(const [name,ch] of Object.entries(AM.midi.channels)){
        const held=new Map(),notes=[];
        for(const {t,data:[status,pitch,v]} of seq.events){
          if((status&15)!==ch)continue;
          if(status>>4===9&&v){
            const note=[t-from,pitch,v,.2];
            if(note[0]>=-.001&&note[0]<4*bar-.001){
              note[0]=Math.max(0,note[0]);
              held.set(pitch,note);notes.push(note);
            }
          }else if([8,9].includes(status>>4)&&held.has(pitch)){
            const note=held.get(pitch);
            note[3]=t-from-note[0];held.delete(pitch);
          }
        }
        parts[name]=notes;
      }
      if(!parts[role].length)continue;
      return {parts,score:{...s,bars:s.bars.slice(0,4)},maxFret:piece.maxFret,bars:Array.from({length:5},(_,i)=>bar*i),beats:Array(4).fill(meter.len/meter.q),
        link:'/#/practice/'+role+'/'+task.grade+'/rock/'+seed,section:s.name};
    }
    throw Error('Für dieses Lernziel fehlt eine passende Übung.');
  }

  function prepare(music,task,role,listen){
    const {start,end,speed}=task,rate=speed/100,from=music.bars[start],to=music.bars[end];
    const bars=music.bars.slice(start,end+1).map(t=>(t-from)/rate);
    const count=music.beats[start],pulse=bars[1]/count,delay=pulse*count;
    const events=[{tick:0,data:AM.midi.tempo(60)}],targets=[];
    function note(ch,t,p,v,d){
      const tick=Math.round(t*480);
      events.push({tick,data:[144|ch,p,v],order:2},
        {tick:Math.max(tick+1,Math.round((t+d)*480)),data:[128|ch,p,0],order:1});
    }
    for(let i=0;i<count;i++)note(9,i*pulse,37,i===0?99:78,.05);
    for(const [name,rows] of Object.entries(music.parts)){
      const ch=AM.midi.channels[name];
      events.push({tick:0,data:[192|ch,{keys:0,guitar:27,bass:33,drums:0}[name]]});
      for(const [time,p,v,d] of rows){
        if(time<from||time>=to)continue;
        const t=(time-from)/rate,duration=Math.min(d,to-time)/rate;
        if(name===role)targets.push({t,p,d:duration,bar:start+bars.findLastIndex(b=>b<=t)});
        if(name!==role||listen)note(ch,t+delay,p,name===role?Math.max(75,v):Math.round(v*.66),duration);
      }
    }
    // A single-part import needs a pulse when its only voice is muted.
    if(!listen&&!Object.keys(music.parts).some(name=>name!==role&&music.parts[name].length)){
      for(let b=0;b<bars.length-1;b++)for(let i=0;i<music.beats[start+b];i++)
        note(9,delay+bars[b]+i*(bars[b+1]-bars[b])/music.beats[start+b],37,i?54:74,.04);
    }
    const length=bars.at(-1);
    const bytes=AM.midi.encode(events,Math.ceil(480*(length+delay+.35)));
    return {bytes,delay,pulse,length,targets,bars};
  }

  function groups(targets){
    const attacks=[];
    for(const n of targets){
      const last=attacks.at(-1);
      if(last&&last.bar===n.bar&&n.t-last.t<.055)last.chord=true;
      else attacks.push({...n});
    }
    return attacks;
  }

  // A chord counts as one onset. Use a robust centre so that a missed
  // subdivision or a single late stroke cannot move the timing reference.
  function median(values){
    const sorted=[...values].sort((a,b)=>a-b),i=Math.floor(sorted.length/2);
    return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2;
  }

  function timingSample(onsets){
    const values=[...onsets.values()].map(median),count=values.length;
    if(count<2)return null;
    const center=median(values),distances=values.map(x=>Math.abs(x-center));
    const half=Math.floor(count/2);
    return {
      center:Math.round(center),count,jitter:Math.round(median(distances)),
      steady:Math.abs(median(values.slice(0,half))-median(values.slice(-half)))<=55&&
        distances.filter(d=>d<=55).length>=count*.75
    };
  }

  function clickTest(role){
    // Use the trainer's own count-in, soundfont and capture clock.
    const bars=[0,3,6,9],beats=[4,4,4];
    return prepare({bars,beats,parts:{[role]:[]}},{start:0,end:3,speed:100},role,false);
  }

  function measure(hits,pulse){
    const clicks=new Map();
    let extras=0;
    for(const {t} of hits){
      const index=Math.round(t/pulse),delta=Math.round((t-index*pulse)*1000);
      if(index<0||index>=12||Math.abs(delta)>300||clicks.has(index)){extras++;continue;}
      clicks.set(index,[delta]);
    }
    const sample=timingSample(clicks);
    if(!sample||sample.count<9||extras>3||!sample.steady||sample.jitter>35)return null;
    return sample;
  }

  function calibrate(state,result){
    const s=result.sample;
    if(!s||s.count<3||result.pitch<80||!s.steady||s.jitter>35||result.unverified)return state;
    // Samples are residuals after correction. Store the original reference
    // so successive adjustments never count the same delay twice.
    const point={center:s.center+result.correction,jitter:s.jitter,count:s.count};
    const history=[...state.history,point].slice(-15);
    let value=state.value;
    if(state.auto&&history.length>=5&&history.reduce((sum,p)=>sum+p.count,0)>=20){
      const center=median(history.map(p=>p.center));
      const consistent=history.filter(p=>Math.abs(p.center-center)<=35).length>=history.length*.75;
      if(consistent&&Math.abs(s.center+result.correction-center)<=35&&Math.abs(center-value)>=5){
        const step=Math.max(-5,Math.min(5,Math.round(center-value)));
        value=Math.max(-500,state.base-20,Math.min(500,state.base+20,value+step));
      }
    }
    return {...state,history,value};
  }

  function compare(targets,played,guitar){
    const expected=guitar?groups(targets):targets;
    const free=new Set(played),errors=new Map(),onsets=new Map(),marks=[];
    let matched=0,onTime=0,right=0,chords=0;
    // Pair each attack once. Reserve matching pitches before assigning errors
    // so one missing chord tone cannot steal the next finger's note.
    const candidates=[],pairs=new Map();
    const ordered=[...played].sort((a,b)=>a.t-b.t);
    let first=0;
    for(const n of expected){
      while(first<ordered.length&&ordered[first].t<n.t-.24)first++;
      for(let i=first;i<ordered.length&&ordered[i].t<=n.t+.24;i++){
        const hit=ordered[i],distance=Math.abs(hit.t-n.t);
        candidates.push({n,hit,cost:distance+(n.chord||n.p===hit.p?0:.14)});
      }
    }
    for(const {n,hit} of candidates.sort((a,b)=>a.cost-b.cost)){
      if(!pairs.has(n)&&free.delete(hit))pairs.set(n,hit);
    }
    const totals=new Map();
    for(const n of expected){
      const best=pairs.get(n);
      totals.set(n.bar,(totals.get(n.bar)||0)+1);
      let correct=false,timely=false;
      if(best){
        matched++;
        const delta=Math.round((best.t-n.t)*1000);
        timely=Math.abs(delta)<=95;
        correct=n.chord||best.p===n.p;
        if(correct){
          if(!onsets.has(n.t))onsets.set(n.t,[]);
          onsets.get(n.t).push(delta);
        }
        if(n.chord)chords++;
        if(timely)onTime++;
        if(correct)right++;
      }
      const faults=Number(!correct)+Number(!timely);
      errors.set(n.bar,(errors.get(n.bar)||0)+faults);
      marks.push({t:n.t,bar:n.bar,ok:!faults});
    }
    const denominator=Math.max(1,expected.length+free.size);
    for(const hit of free){
      const bar=expected.findLast(n=>n.t<=hit.t)?.bar??expected[0]?.bar;
      errors.set(bar,(errors.get(bar)||0)+2);
    }
    const worst=[...errors.keys()].sort((a,b)=>errors.get(b)/totals.get(b)-errors.get(a)/totals.get(a))[0]??0;
    const sample=timingSample(onsets);
    return {pitch:Math.round(100*right/denominator),timing:Math.round(100*onTime/denominator),
      worst,missed:expected.length-matched,extra:free.size,chords,marks,
      sample,offset:sample?.center??(onsets.size?Math.round(median(onsets.values().next().value)):0)};
  }

  // Cumulative mean normalized difference (YIN), monophonic range E2–E6.
  function pitch(samples,rate){
    const max=Math.floor(rate/75),min=Math.floor(rate/1400),length=Math.min(samples.length-max,Math.round(rate*.03));
    if(length<max)return null;
    const diff=new Float32Array(max+1);
    let sum=0;
    for(let lag=1;lag<=max;lag++){
      let d=0;
      for(let i=0;i<length;i++)d+=(samples[i]-samples[i+lag])**2;
      sum+=d;diff[lag]=sum?d*lag/sum:1;
    }
    for(let lag=min;lag<max;lag++){
      if(diff[lag]>.18)continue;
      while(lag<max&&diff[lag+1]<diff[lag])lag++;
      const left=diff[lag-1],mid=diff[lag],right=diff[lag+1]??mid;
      const period=lag+.5*(left-right)/(left+right-2*mid||1);
      return Math.round(69+12*Math.log2(rate/period/440));
    }
    return null;
  }

  function analyze(samples,rate,origin){
    const hits=[],hop=Math.round(rate*.008);
    let envelope=0,high=0,previous=0;
    for(let k=0;k+hop<samples.length;k+=hop){
      let energy=0,flux=0;
      for(let j=k;j<k+hop;j++){
        energy+=samples[j]**2;
        flux+=(samples[j]-previous)**2;previous=samples[j];
      }
      const level=Math.sqrt(energy/hop),edge=Math.sqrt(flux/hop),t=k/rate-origin;
      if(t>=-.22&&level>.006&&(level>envelope*1.9||level>envelope*.75&&edge>high*2.4)&&t-(hits.at(-1)?.t??-1)>.075){
        const begin=k+2*hop;
        // A hard release also produces a high-frequency edge. Require
        // energy after the transient before counting a new pluck.
        let sustain=0;
        for(let j=begin;j<Math.min(samples.length,begin+hop);j++)sustain+=samples[j]**2;
        if(Math.sqrt(sustain/hop)>.15*level)
          hits.push({t,p:pitch(samples.subarray(begin,begin+6*hop),rate)});
      }
      envelope=Math.max(level,envelope*.87);high=Math.max(edge,high*.87);
    }
    return hits;
  }
  return {generated,prepare,compare,pitch,analyze,calibrate,median,clickTest,measure};
})();
