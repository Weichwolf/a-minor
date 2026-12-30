const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {notation:N}=require('../fixtures/practice-fixture.cjs')();
const {plain}=require('../fixtures/practice-fixture.cjs');

test('both languages expose the same interface',()=>{
  const keys=lang=>Object.keys(JSON.parse(fs.readFileSync('frontend/i18n/'+lang+'.json')).ui).sort();
  assert.deepEqual(keys('de'),keys('en'));
});

test('ties sustain notes and chords, rests interrupt chains, voices remain independent', () => {
  assert.deepEqual(plain(N.events({notes:[{p:'E4',d:'h',tie:1},{p:'E4',d:'w',tie:1},{p:'E4',d:'h'},{r:1,d:'q'},{p:'E4',d:'q'}],bass:[{p:['E3','B3'],d:'w',tie:1},{p:['E3','B3'],d:'w'}]})), [
    {t:0,midi:64,dur:8,voice:0},{t:9,midi:64,dur:1,voice:0},{t:0,midi:52,dur:8,voice:1},{t:0,midi:59,dur:8,voice:1}
  ]);
});

test('odd-meter beams respect group boundaries and never bridge bars', () => {
  for (const [time,groups] of [['5/8',[2,3]],['5/8',[3,2]],['7/8',[2,2,3]],['7/8',[3,2,2]]]) {
    const n=Number(time.split('/')[0]), el={};
    N.render(el,{time,groups,notes:Array.from({length:n*2},()=>({p:'E4',d:'e'}))});
    const stems=[...el.innerHTML.matchAll(/<line x1="([\d.]+)"[^>]+class="stem"/g)].map(m=>Number(m[1]));
    const beams=[...el.innerHTML.matchAll(/<line x1="([\d.]+)"[^>]+x2="([\d.]+)"[^>]+class="beam"/g)].map(m=>[Number(m[1]),Number(m[2])]);
    let at=0; const expected=[];
    for(let bar=0;bar<2;bar++) for(const size of groups) {for(let i=0;i<size-1;i++)expected.push([stems[at+i],stems[at+i+1]]);at+=size;}
    assert.deepEqual(beams,expected,time+' '+groups);
  }
});

test('accidentals belong to the shared staff and tied continuations do not rearticulate', () => {
  const sc={key:'C',time:'4/4',notes:[{p:'F#4',d:'q'},{r:1,d:'h.'}],inner:[{r:1,d:'q'},{p:'F4',d:'h.'}]},el={};
  N.render(el,sc);
  assert.equal((el.innerHTML.match(/class="acc"/g)||[]).length,2,'natural cancels the other voice’s sharp');
  N.render(el,{key:'C',time:'4/4',notes:[{p:'F#4',d:'w',tie:1},{p:'F#4',d:'h'},{p:'F4',d:'h'}]});
  assert.equal((el.innerHTML.match(/class="acc"/g)||[]).length,1,'tie carries the pitch, not a new accidental for the whole bar');
});

test('close three-note chords alternate displaced heads', () => {
  const el={};N.render(el,{time:'4/4',key:'C',notes:[{p:['C4','D4','E4'],d:'w'}]},{});
  const xs=[...el.innerHTML.matchAll(/<ellipse cx="([\d.]+)"/g)].map(m=>Number(m[1]));
  assert.equal(xs.length,3);assert.equal(xs[0],xs[2]);assert.equal(Math.abs(xs[1]-xs[0]),11);
});
