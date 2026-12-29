const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const AM=require('./practice-fixture.cjs')();
vm.runInNewContext(fs.readFileSync('js/training-engine.js','utf8'),{AM});
vm.runInNewContext(fs.readFileSync('js/training-score.js','utf8'),{AM});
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
    const section=AM.trainingScore.sections(music,task,role)[0];
    assert.equal(section.bars.length,4);
    assert(section.bars.every(b=>b[role].notes.length));
    const seed=Number(music.link.split('/').at(-1));
    assert.equal(AM.practiceComposer.focusFor(grade,seed,'rock')[role],skill);
    const segment=prepare(music,task,role,false);
    assert(segment.targets.length>0);
    const notes=AM.midi.decode(segment.bytes).events.filter(e=>e.data[0]>>4===9);
    assert(!notes.some(e=>(e.data[0]&15)===AM.midi.channels[role]));
    assert(notes.some(e=>e.t>=segment.delay-.01));assert.equal(notes[0].data[1],37);
  }
});
test('imported passages preserve chords, triplets, rests, ties and measure numbers',()=>{
  const music={written:[
    {time:'4/4',key:'C',events:[]},
    {time:'4/4',key:'C',events:[[0,48,5],[0,60,1/3],[0,64,1/3],[1/3,62,1/3],[2/3,64,1/3]]},
    {time:'4/4',key:'C',events:[]},
    {time:'12/8',key:'F',events:[[1.5,70,1.5]]}
  ]};
  const [first,last]=AM.trainingScore.sections(music,{start:1,end:4},'keys');
  assert.equal(first.startBar,2);assert.equal(last.startBar,4);
  const {notes,bass}=first.bars[0].keys;
  assert.equal(notes[0].tuplet,3);assert(notes[2].tupletEnd);
  assert.equal(notes[0].p.join(','),'C4,E4');
  assert(bass[0].tie);assert.equal(first.bars[1].keys.bass[0].p,'C3');
  assert.equal(last.bars[0].keys.notes[1].p,'Bb4');
  for(const section of [first,last])for(const {keys} of section.bars)
    for(const part of [keys.notes,keys.bass])assert.equal(part.reduce((t,n)=>t+AM.notation.ticks(n.d),0),AM.music.meter(section.time).len*24);
});

test('calibration uses four lead-in and twelve measured clicks, rejects noisy takes',()=>{
  const {clickTest,measure}=AM.training;
  const {bytes,pulse,delay}=clickTest('keys');
  assert.equal(delay,3);
  const clicks=AM.midi.decode(bytes).events.filter(e=>e.data[0]===153&&e.data[2]>0);
  assert.equal(clicks.length,16);
  const take=offset=>clicks.slice(4).map(({t},i)=>({t:t-delay+offset(i)/1000}));
  const hits=take(i=>i===6?210:80+[0,4,-4][i%3]);
  assert.equal(measure(hits,pulse).center,80);
  assert.equal(measure(hits,pulse).jitter,4);
  assert.equal(measure(hits.slice(0,8),pulse),null);
  assert.equal(measure(take(i=>i*13),pulse),null);
  assert.equal(measure(take(i=>i%2?60:-60),pulse),null);
  assert.equal(measure(take(()=>-50),pulse).center,-50);
});

test('only correct pitches contribute to calibration, chords have one vote',()=>{
  const notes=[60,64,67,69].map((p,i)=>({t:Math.max(0,i-1),p,bar:0}));
  const result=compare(notes,notes.map(({t,p},i)=>({t:t+[.02,.04,.05,.2][i],p:i===3?71:p})),false);
  assert.equal(result.sample.count,2);
  assert.equal(result.sample.center,40);
  assert.equal(result.sample.jitter,10);
});

test('optional tracking requires stable takes, limits steps and preserves the reference',()=>{
  const {calibrate}=AM.training;
  const initial={base:50,value:50,history:[],auto:true};
  const run=(state,raw,changes={})=>calibrate(state,{correction:state.value,pitch:100,
    sample:{center:raw-state.value,count:5,jitter:8,steady:true},...changes});
  assert.equal(run(initial,100,{unverified:true}),initial);
  assert.equal(run(initial,100,{pitch:70}),initial);
  for(const [raw,auto,end] of [[100,true,70],[0,true,30],[60,true,60],[100,false,50]]){
    let state={...initial,auto};
    for(let i=1;i<=25;i++){
      state=run(state,raw);
      if(i<5)assert.equal(state.value,50);
      if(i===5&&auto)assert.equal(Math.abs(state.value-50),5);
    }
    assert.equal(state.history.length,15);
    assert.equal(state.value,end);
  }
});
