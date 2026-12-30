const {test}=require('node:test');
const assert=require('node:assert/strict');
const A=require('../fixtures/practice-fixture.cjs')();
const {practiceComposer:C,practicePatterns:P,practiceGenerator:G,music:M,notation:N,midi}=A;

test('rhythm exercise seeds realize the same attack grid in the score and MIDI at the selected level',()=>{
 const cases=[
  ['guitar',0,'doom','straight',[1,0,1,1]],
  ['guitar',0,'rock','straight',[0,0,0,0]],
  ['keys',2,'baroque','straight',[1,0,5,4]],
  ['bass',3,'rock','straight',[5,1,0,4]],
  ['drums',1,'rock','straight',[5,1,13,7]],
  ['guitar',5,'progressive','straight',[1,23,4,1]],
  ['keys',5,'lounge','swing',[5,1,0,5]],
  ['drums',5,'lounge','swing',[5,23,1,5]],
  ['bass',5,'blues','compound',[5,1,7,3]],
  ['drums',5,'doom','compound',[3,0,7,1]]
 ];
 for(const [role,level,style,feel,groups] of cases){
  const seed=P.seedFor(role,feel,groups),study=P.read(seed,C.profiles[level]);
  assert(study,role);
  const {piece,bytes}=C.generate(level,seed,style),section=piece.sections.find(s=>s.name===P.section);
  const bar=section.bars[P.bar],start=Math.round((section.startBeat+P.bar*M.meter(piece.time).len)*480);
  const length=M.meter(piece.time).len*480,sequence=midi.decode(bytes);
  const grid=events=>[...new Set(events.map(n=>Math.round(n.t*480)))].sort((a,b)=>a-b);
  const expected=grid(N.events({notes:study.cells.map(n=>n.r?n:{...n,p:'C4'}),swing:piece.swing}));
  assert.deepEqual(grid(N.events({...G.part(bar,role),swing:piece.swing})),expected,role);
  const heard=[...new Set(sequence.events.filter(e=>e.data[0]===(144|midi.channels[role])&&e.data[2]&&e.tick>=start&&e.tick<start+length)
   .map(e=>e.tick-start))].sort((a,b)=>a-b);
  assert.deepEqual(heard,expected,role);
  assert(Math.abs(sequence.duration/piece.targetDurationSeconds-1)<=C.profiles[level].durationTolerance);
  piece.title='Practice';
  assert.doesNotThrow(()=>A.bookmarks.validatePiece(piece));
 }
});

test('rhythm exercise seeds keep subdivisions and compound metre behind their prerequisites',()=>{
 assert.equal(P.read(P.seedFor('keys','straight',[3,1,0,1]),C.profiles[0]),null);
 assert.equal(P.read(P.seedFor('guitar','straight',[19,1,1,1]),C.profiles[4]),null);
 assert.equal(P.read(P.seedFor('drums','compound',[1,2,4,7]),C.profiles[4]),null);
 const variant=P.candidate(62,'keys',C.profiles[1],'rock');
 const decoded=P.read(variant,C.profiles[1]);
 assert.equal(decoded.role,'keys');
 assert.equal(decoded.feel,'straight');
 assert(decoded.cells.some(n=>!n.r));
});

test('the bracket includes rests at either end of an explicit triplet',()=>{
 const score={clientWidth:Infinity};
 const notes=[{d:'et',r:1,tuplet:3},{d:'et',p:'C4'},{d:'et',r:1,tupletEnd:true},{d:'h.',r:1}];
 N.render(score,{instrument:'keys',time:'4/4',notes});
 assert.match(score.innerHTML,/class="tuplet-number">3<\/text>/);
});

test('a short bass rhythm leaves rests between the same attacks',()=>{
 const grid=[1,1,1,1];
 const a=P.read(P.seedFor('bass','straight',grid),C.profiles[3]);
 const b=P.read(P.seedFor('bass','straight',grid,true),C.profiles[3]);
 const played=cells=>N.events({notes:cells.map(n=>n.r?n:{...n,p:'E2'})});
 assert.deepEqual(played(a.cells).map(n=>n.t),played(b.cells).map(n=>n.t));
 assert(played(b.cells).every((n,i)=>n.dur<played(a.cells)[i].dur));
 assert(b.cells.some(n=>n.r));
});

test('advanced drum patterns couple an open hi-hat with foot closure and vary swing ride articulation',()=>{
 const {piece}=C.generate(4,5,'rock');
 assert.equal(piece.roleFocus.drums,'openHat');
 const groove=piece.sections[0].bars[0];
 const hits=N.events(groove.drumPart);
 const opening=hits.find(n=>n.midi===46),closure=hits.find(n=>n.midi===44);
 assert(opening&&closure&&closure.t===opening.t+.5);
 const swings=C.generate(5,25,'lounge').piece;
 assert.equal(swings.swing,true);
 const drumEvents=swings.sections.flatMap(s=>s.bars.flatMap(b=>b.drums));
 assert(drumEvents.some(n=>n.midi===51));
 assert(drumEvents.some(n=>n.midi===53));
});

test('drum exercise seeds preserve independent cymbal, snare and bass drum lanes',()=>{
 const seed=P.kitSeed(0b00001001,0b01000100,0b01010101,'swing',2);
 assert.equal(P.read(seed,C.profiles[4]),null);
 const {piece,bytes}=C.generate(5,seed,'lounge'),section=piece.sections.find(s=>s.name===P.section);
 const bar=section.bars[P.bar],start=Math.round((section.startBeat+P.bar*4)*480);
 const expected=[[0,36],[0,51],[480,38],[480,51],[800,36],[960,51],[1440,38],[1440,51]];
 const sort=events=>events.sort(([t,p],[u,q])=>t-u||p-q);
 const written=sort(Array.from(N.events({...bar.drumPart,swing:true}),n=>[Math.round(n.t*480),n.midi]));
 assert.deepEqual(written,expected);
 const heard=sort(Array.from(midi.decode(bytes).events.filter(e=>e.data[0]===(144|midi.channels.drums)&&e.data[2]&&e.tick>=start&&e.tick<start+1920),
   e=>[e.tick-start,e.data[1]]));
 assert.deepEqual(heard,expected);
 const impossible=P.kitSeed(1,1,1);
 assert.equal(P.read(impossible,C.profiles[2]),null);
 const compound=P.compoundKitSeed(0x041,0x208);
 assert.equal(P.read(compound,C.profiles[4]),null);
 const arranged=C.generate(5,compound,'blues').piece;
 assert.equal(arranged.time,'12/8');
 const voices=arranged.sections.find(s=>s.name===P.section).bars[P.bar].drumPart;
 assert.deepEqual(Array.from(N.events(voices).filter(n=>n.midi===38),n=>n.t),[1.5,4.5]);
});

test('a seeded fill preserves its snare and tom order and respects the level for longer fills',()=>{
 const short=P.fillSeed(0,[0,0,0,0,2,5,4,3]);
 assert.equal(P.read(short,C.profiles[0]),null);
 const piece=C.generate(1,short,'rock').piece,part=piece.sections.find(s=>s.name===P.section).bars[P.bar].drumPart;
 assert.deepEqual(Array.from(N.events(part).filter(n=>n.t>=3),n=>n.midi),[38,48,45,43]);
 const long=P.fillSeed(0,[2,2,5,5,2,4,3,6]);
 assert.equal(P.read(long,C.profiles[2]),null);
 assert(P.read(long,C.profiles[3]));
});

test('sixteenth-note coordination preserves all three lanes through a portable seed and saved score',()=>{
 const slots=[5,0,4,2,6,0,5,0,7,0,1,0,6,2,4,0];
 const seed=P.coordinationSeed(slots);
 assert(seed>0xffffffff);
 assert.equal(P.read(seed,C.profiles[3]),null);
 assert.equal(Number(A.practice.link('drums',4,seed,'rock').split('/').at(-1)),seed);
 const {piece,bytes}=C.generate(4,seed,'rock'),section=piece.sections.find(s=>s.name===P.section);
 const start=Math.round((section.startBeat+P.bar*4)*480);
 const result=Array(16).fill(0);
 for(const e of midi.decode(bytes).events){
  if(e.data[0]!==153||!e.data[2]||e.tick<start||e.tick>=start+1920)continue;
  result[(e.tick-start)/120]|=e.data[1]===36?1:e.data[1]===42?4:2;
 }
 assert.deepEqual(result,slots);
 piece.title='Practice';
 assert.doesNotThrow(()=>A.bookmarks.validatePiece(piece));
 const swung=P.coordinationSeed([5,0,4,4,2,4,6,0,4,4,0,2],'swing');
 assert.equal(P.read(swung,C.profiles[4]),null);
 const swingKit=P.read(swung,C.profiles[5]).kit;
 assert(swingKit.bass.some(n=>n.tuplet&&n.r));
 assert(swingKit.bass.some(n=>n.tupletEnd));
 const foot=P.coordinationSeed([7,...Array(15).fill(0)],'straight','footHat');
 const footKit=P.read(foot,C.profiles[4]).kit;
 assert.deepEqual(Array.from(N.events(footKit),n=>n.midi),[49,36,44]);
 const twoHands=P.coordinationSeed([6,...Array(15).fill(0)],'straight','middleTom');
 assert.deepEqual(Array.from(N.events(P.read(twoHands,C.profiles[4]).kit),n=>n.midi),[45,38]);
});

test('the keyboard pedal is printed and follows the held harmony in MIDI',()=>{
 const {piece,bytes}=C.generate(4,1,'lounge');
 const bar=piece.sections.flatMap(s=>s.bars).find(b=>b.keys.pedal);
 assert(bar);
 const score={clientWidth:Infinity};
 N.render(score,{instrument:'keys',time:piece.time,key:piece.key,...bar.keys,pedals:[true]});
 assert.match(score.innerHTML,/>Ped\.<\/text>/);
 const channel=midi.channels.keys,from=(bar.number-1)*4*480,to=from+4*480;
 const pedal=midi.decode(bytes).events.filter(e=>e.data[0]===(176|channel)&&e.data[1]===64);
 assert(pedal.some(e=>e.tick===from&&e.data[2]===127));
 assert(pedal.some(e=>e.tick===to&&e.data[2]===0));
 piece.title='Practice';
 assert.doesNotThrow(()=>A.bookmarks.validatePiece(piece));
});

test('a written anticipation sustains across the next bar without restarting the note',()=>{
 for(const [role,level,seed] of [['keys',4,22],['bass',4,4],['bass',5,2]]){
  const {piece,bytes}=C.generate(level,seed,'lounge'),section=piece.sections.find(s=>s.name==='B');
  const anticipation=G.part(section.bars[1],role).notes.at(-1);
  const held=G.part(section.bars[2],role).notes[0],pitch=M.midi(held.p);
  assert.equal(anticipation.tie,1);
  assert.equal(anticipation.p,held.p);
  assert.equal(held.d,'w');
  const at=Math.round((section.startBeat+8)*480),channel=midi.channels[role];
  const events=midi.decode(bytes).events.filter(e=>e.data[1]===pitch);
  assert(!events.some(e=>e.data[0]===(144|channel)&&e.tick>=at&&e.tick<at+1920));
  assert(events.some(e=>e.data[0]===(128|channel)&&e.tick===at+1920));
 }
});

test('offset triplets beam together, independently of adjacent eighths and the other hand',()=>{
 const score={clientWidth:Infinity};
 const voice=p=>['e','et','et','et','e','h'].map((d,i)=>({p,d,tuplet:i===1?3:undefined,tupletEnd:i===3}));
 N.render(score,{instrument:'keys',time:'4/4',notes:voice('G4'),bass:voice('C3')});
 const ys=Array.from(score.innerHTML.matchAll(/y="([\d.-]+)" class="tuplet-number"/g),m=>Number(m[1]));
 assert.equal(ys.length,2);
 assert(ys[0]<104&&ys[1]>204,'one bracket outside each staff');
 const beams=Array.from(score.innerHTML.matchAll(/<line x1="([\d.]+)" [^>]*x2="([\d.]+)" [^>]*class="beam"/g));
 assert.equal(beams.length,4);
 for(const i of [0,2])assert.equal(beams[i][2],beams[i+1][1],'triplet beam crosses the beat without a break');
});
