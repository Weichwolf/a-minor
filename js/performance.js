// All incoming MIDI and audio stays in this tab. Times below are seconds.
AM.performance = (() => {
  function part(sequence,name,from,to){
    const ch=AM.midi.channels[name];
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

  function generated(task,role){
    const c=AM.practiceComposer;
    for(let i=0;i<1024;i++){
      const seed=(task.seed+Math.imul(i,0x9e3779b9))>>>0;
      if(c.focusFor(task.grade,seed,'rock')[role]!==task.skill)continue;
      const {piece,bytes,focusSections}=c.generate(task.grade,seed,'rock');
      const s=piece.sections.find(s=>s.name===focusSections[role])||piece.sections[0];
      const seq=AM.midi.decode(bytes),meter=AM.music.meter(piece.time);
      const bar=seq.duration/piece.bars,from=(s.startBar-1)*bar,parts={};
      for(const name of Object.keys(AM.midi.channels))parts[name]=part(seq,name,from,from+4*bar);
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
    AM.midi.bandSetup(events);
    AM.midi.clicks(events,count,pulse);
    for(const [name,rows] of Object.entries(music.parts)){
      const ch=AM.midi.channels[name];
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
        AM.midi.clicks(events,beats,(bars[b+1]-bars[b])/beats,AM.midi.practiceCountChannel,delay+bars[b]);
      }
    }
    const length=bars.at(-1);
    const bytes=AM.midi.encode(events,Math.ceil(480*(length+delay+.35)));
    const grid=music.tempos&&clock(music.ppq,t=>{
      const seconds=Math.max(0,from+t*rate);
      const [tick,base,tempo]=music.tempos.findLast(row=>row[1]<=seconds);
      return tick+Math.round((seconds-base)*music.ppq*1e6/tempo);
    });
    return {bytes,delay,pulse,length,targets,bars,grid};
  }

  function groups(targets){
    const attacks=[];
    for(const n of targets){
      const last=attacks.at(-1);
      if(last&&last.bar===n.bar&&n.t-last.t<.055){
        last.chord??=[last.p];
        last.chord.push(n.p);
      }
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
    // Use the same count-in, soundfont and capture clock as normal playback.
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

  // The Analyser measures absolute MIDI ticks. Use the same positions for
  // matching and export, including tempo changes and the lesson's lead-in.
  function clock(ppq,position){
    const limits=scale=>[.05,.08,.12,.18,.25].map(x=>Math.trunc(Math.fround(ppq*Math.fround(x*scale))));
    return {position,start:limits(1),end:limits(2)};
  }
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
  function compare(targets,played,grid,length){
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

  function replay(take,sequence){
    const played=take.map(([t,p,d])=>({t,p,d}));
    return compare(sequence.targets,played,sequence.grid);
  }

  // Cumulative mean normalized difference (YIN), monophonic range E1–E6.
  function frequency(samples,rate){
    const max=Math.floor(rate/38),min=Math.floor(rate/1400),length=Math.min(samples.length-max,Math.round(rate*.03));
    if(length<rate*.018)return null;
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
      return rate/period;
    }
    return null;
  }

  function pitch(samples,rate){
    const hz=frequency(samples,rate);
    return hz?Math.round(69+12*Math.log2(hz/440)):null;
  }

  // Hann-windowed spectrum of the sustain, independent of the written chord.
  // Shared partials are ambiguous, so prefer a missing octave to inventing one.
  function chordPitches(samples,rate){
    if(samples.length<rate*.08)return [];
    const size=2**Math.ceil(Math.log2(samples.length*2));
    const real=new Float32Array(size),imag=new Float32Array(size);
    for(let i=0;i<samples.length;i++)
      real[i]=samples[i]*(.5-.5*Math.cos(2*Math.PI*i/(samples.length-1)));
    for(let i=1,j=0;i<size;i++){
      let bit=size>>1;
      while(j&bit){j^=bit;bit>>=1;}
      j^=bit;
      if(i<j)[real[i],real[j]]=[real[j],real[i]];
    }
    for(let span=2;span<=size;span*=2){
      const half=span/2;
      for(let k=0;k<half;k++){
        const angle=-2*Math.PI*k/span,c=Math.cos(angle),s=Math.sin(angle);
        for(let i=k;i<size;i+=span){
          const j=i+half,x=real[j]*c-imag[j]*s,y=real[j]*s+imag[j]*c;
          real[j]=real[i]-x;imag[j]=imag[i]-y;
          real[i]+=x;imag[i]+=y;
        }
      }
    }
    const bin=rate/size;
    const power=real.subarray(0,Math.ceil(4000/bin)+2);
    for(let i=0;i<power.length;i++)power[i]=Math.hypot(power[i],imag[i]);
    const peaks=[];
    for(let i=Math.floor(72/bin);i<power.length-1;i++){
      const left=power[i-1],mid=power[i],right=power[i+1];
      if(mid>left&&mid>right){
        const hz=bin*(i+.5*(left-right)/(left+right-2*mid));
        peaks.push({hz,mid});
      }
    }
    const max=Math.max(0,...peaks.map(p=>p.mid)),notes=[];
    // A lower string's partial cannot independently confirm a weak string.
    // For example, 5 × G2 and 2 × B3 fall in the same spectral neighbourhood.
    const shared=hz=>notes.some(n=>{
      const multiple=Math.round(hz/n.hz);
      return multiple>=2&&Math.abs(hz-n.hz*multiple)<Math.max(3,hz*.018);
    });
    for(const peak of peaks){
      if(peak.hz>1400||peak.mid<.1*max)continue;
      const midi=69+12*Math.log2(peak.hz/440);
      if(Math.abs(midi-Math.round(midi))>.4)continue;
      if(shared(peak.hz))continue;
      const supported=peaks.some(p=>p.mid>.035*max&&
        [2,3,4].some(h=>Math.abs(p.hz-peak.hz*h)<Math.max(4,p.hz*.013))&&!shared(p.hz));
      if(supported||peak.mid>.3*max)notes.push({...peak,p:Math.round(midi)});
    }
    return notes.sort((a,b)=>b.mid-a.mid).slice(0,6).map(n=>n.p).sort((a,b)=>a-b);
  }

  function analyze(samples,rate,origin,targets=[]){
    const hits=[],hop=Math.round(rate*.008);
    // Estimate the noise floor from the count-in, before the first possible hit.
    // In particular, do not set a gate from the loudest chord of the passage.
    const frames=Math.floor(samples.length/hop);
    const levels=new Float32Array(frames),edges=new Float32Array(frames);
    let previous=0;
    for(let i=0;i<frames;i++){
      let energy=0,flux=0;
      for(let j=i*hop;j<(i+1)*hop;j++){
        const s=samples[j];
        energy+=s*s;flux+=(s-previous)**2;previous=s;
      }
      levels[i]=Math.sqrt(energy/hop);
      edges[i]=Math.sqrt(flux/hop);
    }
    const lead=levels.slice(0,Math.max(0,Math.floor((origin-.25)*rate/hop))).sort();
    const noise=lead.length>=8?lead[Math.floor(lead.length*.3)]:0;
    const gate=Math.max(.00012,noise*2.8);
    const onsets=[];
    let envelope=0,high=0;
    for(let i=0;i<frames-3;i++){
      const level=levels[i],edge=edges[i],t=i*hop/rate-origin;
      const after=(levels[i+1]+levels[i+2]+levels[i+3])/3;
      const last=onsets.at(-1)??-Infinity;
      const rising=level>envelope*1.9||level>envelope*.75&&edge>high*2.4;
      if(t>=-.22&&level>gate&&rising&&(i-last)*hop/rate>.075&&after>Math.max(gate,level*.15)){
        onsets.push(i);
      }
      envelope=Math.max(level,envelope*.87);high=Math.max(edge,high*.87);
    }
    // A legato chord change need not get louder. Compare short normalized
    // autocorrelation profiles on either side of the change. These describe
    // the spectral shape independently of level and of the requested pitches.
    const chords=groups(targets).filter(n=>n.chord);
    const profiles=new Map();
    function profile(i){
      if(profiles.has(i))return profiles.get(i);
      const start=i*hop,end=start+6*hop,values=[];
      for(let lag=0;lag<=2*hop;lag+=Math.round(rate*.0005)){
        let dot=0;
        for(let j=start;j<end;j+=4)dot+=samples[j]*samples[j+lag];
        values.push(dot);
      }
      const energy=values[0];
      const result=energy>gate*gate*6*hop/4?values.map(x=>x/energy):null;
      profiles.set(i,result);
      return result;
    }
    for(const chord of chords){
      const center=(chord.t+origin)*rate/hop;
      if(onsets.some(i=>Math.abs(i-center)*hop/rate<=.24))continue;
      let best=-1,contrast=.055;
      for(let i=Math.max(8,Math.ceil(center-.24*rate/hop));i<Math.min(frames-8,center+.24*rate/hop);i+=2){
        const before=profile(i-8),after=profile(i);
        if(!before||!after)continue;
        const change=before.reduce((sum,v,j)=>sum+(v-after[j])**2,0)/before.length;
        if(change>contrast){best=i;contrast=change;}
      }
      if(best>=0&&!onsets.some(i=>Math.abs(i-best)*hop/rate<.09))onsets.push(best);
      profiles.clear();
    }
    onsets.sort((a,b)=>a-b);
    for(const [index,i] of onsets.entries()){
      const begin=(i+2)*hop;
      const p=pitch(samples.subarray(begin,begin+8*hop),rate);
      let end=i+3;
      for(let j=end;j<(onsets[index+1]??frames)&&j-end<6;j++){
        if(levels[j]>gate*.6)end=j+1;
      }
      const d=(end-i)*hop/rate,t=i*hop/rate-origin;
      const v=Math.min(127,Math.max(1,Math.round(Math.max(...levels.subarray(i,i+4))*400)));
      hits.push({t,p,d,v});
    }
    for(const hit of hits){
      const chord=chords.find(n=>Math.abs(n.t-hit.t)<=.24);
      if(!chord)continue;
      const frame=offset=>Math.round((hit.t+origin+offset)*rate);
      const spectrum=(from,to)=>chordPitches(samples.subarray(frame(from),frame(Math.min(to,hit.d))),rate);
      hit.pitches=spectrum(.022,.20);
      // When the attack suggests extra strings, verify the entire pitch set
      // in the sustain without using the written pitches to choose winners.
      if(hit.pitches.length>chord.chord.length&&hit.d>=.34){
        const sustained=spectrum(.20,.38);
        if(sustained.length)hit.pitches=hit.pitches.filter(p=>sustained.includes(p));
      }
    }
    return hits;
  }
  // The sequencer reports score seconds. Input and grading use wall seconds.
  // Training, practice and calibration share the same count-in and capture clock.
  let active;
  function stop(){
    if(!active)return;
    const previous=active;
    active=null;
    cancelAnimationFrame(previous.frame);
    previous.input?.close();
    AM.soundfont.stop();
  }
  async function play({bytes,role,delay=0,length,targets,grid,stream,calibrate=false,onTick,onPass,onEnd,...options}){
    stop();
    const rate=options.rate??1;
    const master=AM.audio.master();
    if(calibrate&&master===0)throw Error('silentCalibration');
    const input=role?AM.inputs.recorder(role,stream):null;
    const session=active={input};
    try{
      const [,id]=await Promise.all([AM.soundfont.ready(),input?.open()]);
      if(active!==session)return;
      const correction=input&&!calibrate?AM.inputs.correction(role,id):0;
      function result(){
        if(!input)return;
        const hits=input.finish(length/rate,(samples,sr,origin)=>analyze(samples,sr,origin,targets));
        if(!hits)return null;
        if(calibrate)return {id,hits};
        const played=hits.filter(n=>n.t>=-.24);
        if(!played.length)return null;
        return {...compare(targets,played,grid,length/rate),correction};
      }
      function finish(error){
        if(active!==session)return;
        stop();
        onEnd(error,error?null:result());
      }
      await AM.soundfont.play(bytes,{master,practiceMix:'band',...options,onEnd:finish});
      if(active!==session)return;
      input?.begin(delay,correction/1000,rate);
      let last=-delay;
      function tick(){
        if(active!==session)return;
        const t=AM.soundfont.currentTime-delay;
        if(t<0)input?.sync(t/rate);
        if(options.loop&&input&&last-t>.25){
          onPass?.(result());
          input.sync(t/rate);
        }
        last=t;
        onTick?.(t,input?.hits.length);
        session.frame=requestAnimationFrame(tick);
      }
      tick();
    }catch(error){
      if(active===session){stop();throw error;}
    }
  }
  return {part,generated,prepare,compare,replay,pitch,frequency,analyze,clickTest,measure,play,stop};
})();
