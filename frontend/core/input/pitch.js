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

// Cumulative mean normalized difference (YIN), monophonic range E1–E6.
export function frequency(samples,rate){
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

export function pitch(samples,rate){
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

export function analyze(samples,rate,origin,targets=[]){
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
