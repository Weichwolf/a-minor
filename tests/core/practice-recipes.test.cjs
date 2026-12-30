const {test}=require('node:test');
const assert=require('node:assert/strict');
const setup=require('../fixtures/practice-fixture.cjs');
const A=setup(),C=A.practiceComposer,P=A.practiceRecipes,N=A.notation;

function composeWith(grade,seed,style,recipe){
 const select=P.select;
 try{P.select=()=>recipe;return C.generate(grade,seed,style);}finally{P.select=select;}
}

test('each eligible style and level supports contrasting arrangements at the same seed and learning focus',()=>{
 const differingForms=new Set();
 for(let grade=0;grade<=5;grade++)for(const style of C.availableStyles(grade)){
  const recipes=P.recipes[style];
  const seed=style==='blues'?Array.from({length:32},(_,i)=>i).find(i=>!A.practiceMotifs.plan(grade,i,style).accent):17;
  const versions=recipes.map(recipe=>composeWith(grade,seed,style,recipe));
  const [first,second]=versions.map(v=>v.piece);
  const label=style+'/'+grade;
  assert.notEqual(first.recipe,second.recipe,label);
  assert.equal(first.key,second.key,label);
  assert.deepEqual(first.roleFocus,second.roleFocus,label);
  const statement=p=>p.sections.find(s=>s.name==='A').bars.slice(0,4);
  const kickAndSnare=p=>statement(p).map(b=>b.drums.filter(n=>[36,37,38].includes(n.midi)).map(n=>[n.t,n.midi]));
  assert.notDeepEqual(kickAndSnare(first),kickAndSnare(second),label+' groove');
  const degrees=p=>['A','B'].flatMap(name=>p.sections.find(s=>s.name===name).bars.slice(0,4)
   .map(b=>[b.harmony.degree,...(b.harmony.changes||[]).map(c=>c.h.degree)]));
  assert.notDeepEqual(degrees(first),degrees(second),label+' harmonic statement and answer');
  if(first.form!==second.form)differingForms.add(style);
  for(const {piece:p,bytes} of versions){
   assert(Math.abs(A.midi.decode(bytes).duration/C.profiles[grade].durationSeconds-1)<=C.profiles[grade].durationTolerance,label+' duration');
   p.title='Practice';
   assert.doesNotThrow(()=>A.bookmarks.validatePiece(p),label+' bookmark');
  }
  const choices=new Set(Array.from({length:24},(_,seed)=>C.selectionFor(grade,seed,style).recipe));
  assert.equal(choices.size,2,label+' generator selection');
 }
 assert.equal(differingForms.size,C.styles.length,'each style has formal differences among its recipes');
});

test('quick piano chords release before the next attack while slow, tied and final chords sustain',()=>{
 const pitches=['C4','E4','G4'],next=['D4','F4','A4'];
 const voice=[{d:'e',p:pitches},{d:'e',p:next},{d:'e',p:pitches,tie:1},{d:'e',p:pitches},{d:'h',p:next}];
 for(const bpm of [70,120]){
  const notes=JSON.parse(JSON.stringify(voice));
  const score={quarterTempo:bpm,swing:false,sections:[{name:'A',bars:[{keys:{notes,bass:[{d:'w',r:1}]}}]}]};
  A.practicePhrasing.releaseQuickChords(score);
  const events=N.events({notes}).filter(n=>n.midi===60||n.midi===62);
  assert.equal(events[0].dur,bpm===120?.4:.5);
  assert.equal(events[1].t,.5);
  assert.equal(events[2].dur,1);
  assert.equal(events.at(-1).dur,2);
  assert.equal(notes[2].gate,undefined);
 }
});
