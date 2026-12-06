const {test}=require('node:test');
const assert=require('node:assert/strict');
const A=require('./practice-fixture.cjs')();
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
