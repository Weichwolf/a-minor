import Music from '../music/music.js';
import Notation from '../notation/notation.js';
import PracticeCurriculum from './curriculum.js';
import Generator from './generator.js';

const M=Music,N=Notation;
// Choose a route across a complete phrase. Pitches, attacks and durations stay
// fixed: this is physical planning, not an unnotated playback correction.
function positions(note,tuning,maxFret){
  const pitches=[].concat(note.p).map(M.midi),out=[];
  function visit(index,strings,frets){
    if(index===pitches.length){
      const stopped=frets.filter(f=>f>0);
      if(stopped.length&&Math.max(...stopped)-Math.min(...stopped)>4)return;
      if(frets.length>2&&M.fingerCount(frets)>4)return;
      out.push({strings,frets,position:stopped.length?Math.min(...stopped):0});return;
    }
    for(let s=0;s<tuning.length;s++){
      const f=pitches[index]-M.midi(tuning[s]);
      if(f<0||f>maxFret||strings.includes(s))continue;
      if(index&&s!==strings[index-1]+1)continue;
      visit(index+1,[...strings,s],[...frets,f]);
    }
  }
  visit(0,[],[]);return out;
}
const same=(a,b)=>a.length===b.length&&a.every((s,i)=>s===b[i]);
function movement(a,b,beats){
  const shift=Math.abs(a.position-b.position),cross=Math.abs(a.strings[0]-b.strings[0]);
  return (shift*shift+cross*2+Math.max(0,cross-1)*3)/Math.max(.25,beats);
}
function powerRegisters(notes,{tuning=M.TUNING,maxFret=5,locked=0}={}){
  // Look ahead across the phrase: a low first chord can force an avoidable
  // two-octave jump later on a restricted fingerboard. Single-note motifs
  // remain fixed; only complete root/fifth pairs move by whole octaves.
  const attacks=[];let at=0;
  for(const [index,note] of notes.entries()){
    if(!note.r){
      const shifts=Array.isArray(note.p)&&note.p.length===2&&index>=locked?[-24,-12,0,12,24]:[0];
      const choices=shifts.map(shift=>{
        const p=[].concat(note.p).map(p=>p.replace(/(-?\d+)$/,oct=>String(Number(oct)+shift/12)));
        const voiced={...note,p:Array.isArray(note.p)?p:p[0]};
        return{p:voiced.p,shift,root:M.midi(p[0]),routes:positions(voiced,tuning,maxFret)};
      }).filter(c=>c.routes.length);
      if(!choices.length)throw Error('No playable power-chord register');
      attacks.push({note,choices,at,tied:!!notes[index-1]?.tie&&!notes[index-1]?.r});
    }
    at+=N.dur(note.d);
  }
  if(!attacks.length)return;
  const layers=[];
  for(const [i,a] of attacks.entries())layers.push(a.choices.map(c=>{
    const local=Math.max(0,c.root-40)*.025;
    if(!i)return{cost:local,from:-1};
    const previous=attacks[i-1];let cost=Infinity,from=-1;
    previous.choices.forEach((p,j)=>{
      if(a.tied&&c.shift!==p.shift)return;
      const leap=Math.abs(c.root-p.root),candidate=layers[i-1][j].cost+leap*leap/Math.max(.25,a.at-previous.at)+local;
      if(candidate<cost){cost=candidate;from=j;}
    });
    return{cost,from};
  }));
  let index=layers.at(-1).reduce((best,c,i,row)=>c.cost<row[best].cost?i:best,0);
  if(!Number.isFinite(layers.at(-1)[index].cost))throw Error('No continuous power-chord register');
  for(let i=attacks.length-1;i>=0;i--){const a=attacks[i];a.note.p=Array.isArray(a.choices[index].p)?[...a.choices[index].p]:a.choices[index].p;index=layers[i][index].from;}
}
function place(notes,{tuning=M.TUNING,maxFret=5,locked=0}={}){
  const attacks=[];let elapsed=0;
  for(let index=0;index<notes.length;index++){
    const note=notes[index];
    if(!note.r){
      let choices=positions(note,tuning,maxFret);
      if(index<locked)choices=choices.filter(p=>same(p.strings,[].concat(note.s)));
      if(!choices.length)throw Error('No playable phrase position');
      attacks.push({note,choices,at:elapsed,tiedFrom:notes[index-1]?.tie&&!notes[index-1].r?notes[index-1]:null});
    }
    elapsed+=N.dur(note.d);
  }
  if(!attacks.length)return;
  const layers=[];
  for(let i=0;i<attacks.length;i++){
    const a=attacks[i],previous=attacks[i-1];
    layers.push(a.choices.map(choice=>{
      const local=choice.position*.04;
      if(!previous)return{cost:local,from:-1};
      let cost=Infinity,from=-1;
      previous.choices.forEach((p,j)=>{
        // A tied note must remain on the same string throughout its sustain.
        if(a.tiedFrom){
          const old=[].concat(a.tiedFrom.p).map(M.midi),next=[].concat(a.note.p).map(M.midi);
          if(old.some((pitch,k)=>next.includes(pitch)&&p.strings[k]!==choice.strings[next.indexOf(pitch)]))return;
        }
        const candidate=layers[i-1][j].cost+movement(p,choice,a.at-previous.at)+local;
        if(candidate<cost){cost=candidate;from=j;}
      });
      return{cost,from};
    }));
  }
  let index=layers.at(-1).reduce((best,p,i,all)=>p.cost<all[best].cost?i:best,0);
  if(!Number.isFinite(layers.at(-1)[index].cost))throw Error('No continuous phrase position');
  for(let i=attacks.length-1;i>=0;i--){
    const {note,choices}=attacks[i],strings=choices[index].strings;
    note.s=Array.isArray(note.p)?[...strings]:strings[0];index=layers[i][index].from;
  }
}
function demands(piece){
  const sections=piece.sections,roles={};
  const maxDensity={guitar:[1,2,2,2,4,4],keys:[1,2,2,2,4,4],bass:[2,2,2,2,4,4],drums:[2,4,4,4,4,4]};
  for(const role of ['guitar','keys','bass','drums']){
    let density=0,rapidLeaps=0,transitions=0,asynchronous=0,handAttacks=0;
    const previous={},signature=Object.fromEntries(M.keyAcc(piece.key));let offset=0,peakDensity=0,accidentalCount=0,pitchedAttacks=0;
    for(const section of sections){
      const onsets=new Set(),sectionStart=offset;
      for(const bar of section.bars){
        const part=Generator.part(bar,role),events=N.events({...part,time:piece.time,swing:piece.swing});
        const attacks=new Map();
        if(role!=='drums'&&!part.rhythmSlash&&!part.percentRepeat)for(const voice of ['notes','bass','inner']){
          const state=new Map();let held=[];
          for(const n of part[voice]||[]){
            if(!n.r)for(const pitch of [].concat(n.p)){
              const parsed=M.parse(pitch),tag=parsed.letter+parsed.octave;
              if(!held.includes(parsed.midi)){
                pitchedAttacks++;
                if(parsed.acc!==(state.get(tag)??signature[parsed.letter]??0))accidentalCount++;
                state.set(tag,parsed.acc);
              }
            }
            held=n.tie&&!n.r?[].concat(n.p).map(M.midi):[];
          }
        }
        for(const e of events){
          onsets.add(offset+e.t);const tag=e.voice+':'+e.t;
          if(!attacks.has(tag))attacks.set(tag,{voice:e.voice,at:offset+e.t,pitches:[]});
          attacks.get(tag).pitches.push(e.midi);
        }
        for(const a of [...attacks.values()].sort((a,b)=>a.at-b.at)){
          const center=a.pitches.reduce((s,p)=>s+p,0)/a.pitches.length,last=previous[a.voice];
          if(last&&a.at>last.at+1e-8){peakDensity=Math.max(peakDensity,1/(a.at-last.at));transitions++;if(role!=='drums'&&a.at-last.at<=.5+1e-9&&Math.abs(center-last.center)>7)rapidLeaps++;}
          previous[a.voice]={at:a.at,center};
        }
        if(role==='keys'){
          const right=new Set(events.filter(e=>e.voice!==1).map(e=>e.t)),left=new Set(events.filter(e=>e.voice===1).map(e=>e.t));
          // A held accompaniment under a melody is not the same demand as
          // two moving rhythms. Measure only bars with multiple LH attacks.
          if(right.size>1&&left.size>1){handAttacks+=right.size+left.size;asynchronous+=[...right].filter(t=>!left.has(t)).length+[...left].filter(t=>!right.has(t)).length;}
        }
        offset+=M.meter(piece.time).len;
      }
      density=Math.max(density,onsets.size/(offset-sectionStart));
    }
    roles[role]={density,peakDensity,accidentalCount,accidentalRatio:pitchedAttacks?accidentalCount/pitchedAttacks:0,rapidLeapRatio:transitions?rapidLeaps/transitions:0,independence:handAttacks?asynchronous/handAttacks:0};
  }
  const tonality=Math.min(1,Math.abs(M.KEYS[piece.key])/Math.max(1,PracticeCurriculum[piece.grade].maxSignature));
  let combination=0;
  for(const [role,d] of Object.entries(roles)){
    const reading=role==='drums'?0:Math.max(tonality,Math.min(1,d.accidentalRatio*[8,6,4,3,2,1.5][piece.grade]));
    const axes=[reading,Math.min(1,d.density/maxDensity[role][piece.grade]),Math.min(1,d.rapidLeapRatio*[3,2.5,2,1.5,1.25,1][piece.grade]),d.independence].sort((a,b)=>b-a);
    combination=Math.max(combination,axes[0]+axes[1]);
  }
  return{roles,tonality,combination};
}
function fitTempo(piece,range){
  const measured=demands(piece),requested=piece.quarterTempo;
  // Keep uncomplicated material within its style range. Reserve tempo
  // headroom when reading, movement and coordination demands coincide.
  const headroom=Math.max(0,measured.combination-1.4)/.6;
  const burstLimits={guitar:[2,3.8,4.2,4.8,6,6.8],keys:[2,3.8,4.2,4.8,6,6.8],bass:[3,3.8,4.2,4.8,5.4,6],drums:[3.5,6,6.5,7,8,9]};
  if(piece.generatorVersion>=9&&piece.style==='rock'&&piece.grade>=4){
    // Short sixteenth bursts at 112–120 BPM, still limited by the rest of the band.
    for(const role of ['keys','guitar'])burstLimits[role][piece.grade]=piece.grade===4?7.5:8;
  }
  const speedCeiling=Math.min(...Object.entries(measured.roles).map(([role,d])=>d.peakDensity?60*burstLimits[role][piece.grade]/d.peakDensity:Infinity));
  const ceiling=Math.floor(Math.min(range[1]-(range[1]-range[0])*.55*headroom,speedCeiling));
  piece.quarterTempo=Math.min(requested,ceiling);
  piece.tempo=Math.round(piece.quarterTempo/M.meter(piece.time).q*100)/100;
  return{...measured,requestedTempo:requested,tempoCeiling:ceiling};
}
function releaseQuickChords(piece){
  const beatTime=60/piece.quarterTempo;
  const swing=t=>{
    const beat=Math.floor(t),part=t-beat;
    return piece.swing?beat+(part<=.5?part*4/3:2/3+(part-.5)*2/3):t;
  };
  const chord=n=>!n?.r&&Array.isArray(n?.p)&&n.p.length>=3;
  for(const section of piece.sections)for(const voice of ['notes','bass']){
    const notes=section.bars.flatMap(b=>b.keys[voice]);let beat=0;
    for(const [i,n] of notes.entries()){
      const end=beat+N.dur(n.d),seconds=(swing(end)-swing(beat))*beatTime;
      if(seconds<=.30&&chord(n)&&chord(notes[i+1])&&!notes[i-1]?.tie&&!n.tie&&!n.staccato)n.gate=.8;
      beat=end;
    }
  }
  for(const variation of piece.sections.filter(s=>s.variationOf)){
    const source=piece.sections.find(s=>s.name===variation.variationOf);
    for(let i=0;i<variation.bars.length-2;i++)for(const voice of ['notes','bass']){
      variation.bars[i].keys[voice].forEach((note,j)=>{
        const gate=source.bars[i].keys[voice][j].gate;
        if(gate)note.gate=gate;else delete note.gate;
      });
    }
  }
}
export default {place,powerRegisters,positions,movement,demands,fitTempo,releaseQuickChords};
