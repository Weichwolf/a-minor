const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const AM=require('./practice-fixture.cjs')();
vm.runInNewContext(fs.readFileSync('js/training-engine.js','utf8'),{AM});
const {pitch,compare,analyze,prepare,generated}=AM.training;

test('MIDI chords, wrong pitches, late entries, misses and extra attacks',()=>{
  const expected=[{t:0,p:60,bar:3},{t:0,p:64,bar:3},{t:1,p:67,bar:4}];
  const exact=compare(expected,[expected[1],expected[0],expected[2]],false);
  assert.equal(exact.pitch,100);assert.equal(exact.timing,100);
  const attempt=compare(expected,[expected[1],{t:1.15,p:66},{t:2,p:63}],false);
  assert.equal(attempt.worst,4);assert.equal(attempt.missed,1);assert.equal(attempt.extra,1);
  assert.equal(attempt.timing,25);assert.equal(attempt.pitch,25);
  const strum=compare(expected,[{t:.01,p:null},expected[2]],true);
  assert.equal(strum.chords,1);assert.equal(strum.missed,0);
});
test('guitar measures onsets and fundamental frequencies without mistaking silence for a pitch',()=>{
  for(const rate of [44100,48000]){
    const samples=new Float32Array(rate);
    assert.equal(pitch(samples,rate),null);
    for(let i=0;i<rate*.3;i++)samples[i+Math.round(.2*rate)]=.35*Math.sin(2*Math.PI*110*i/rate);
    const hits=analyze(samples,rate,.2);
    assert.equal(hits.length,1);assert.equal(hits[0].p,45);assert(Math.abs(hits[0].t)<.02);
  }
});
test('generator uses the selected focus section at every grade and silences only the learner',()=>{
  for(const grade of [0,1,2,3,4,5])for(const role of ['keys','guitar']){
    const skill=AM.practiceComposer.profiles[grade].skills[role][0];
    const task={grade,skill,seed:38478,start:0,end:4,speed:70};
    const music=generated(task,role);
    const seed=Number(music.link.split('/').at(-1));
    assert.equal(AM.practiceComposer.focusFor(grade,seed,'rock')[role],skill);
    const segment=prepare(music,task,role,false);
    assert(segment.targets.length>0);
    const notes=AM.midi.decode(segment.bytes).events.filter(e=>e.data[0]>>4===9);
    assert(!notes.some(e=>(e.data[0]&15)===AM.midi.channels[role]));
    assert(notes.some(e=>e.t>=segment.delay-.01));assert.equal(notes[0].data[1],37);
  }
});
