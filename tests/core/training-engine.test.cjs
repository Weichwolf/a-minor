const {test}=require('node:test');
const assert=require('node:assert/strict');
const AM=require('../fixtures/practice-fixture.cjs')();
const {pitch,analyze}=require('../../frontend/core/input/pitch.js');
const {compare}=require('../../frontend/core/performance/scoring.js');
const {prepare}=require('../../frontend/core/performance/sequence.js');
const {generated}=require('../fixtures/generated.js');
const {archived}=require('../../frontend/core/generator/drill.js');

test('MIDI chords, wrong pitches, late entries, misses and extra attacks',()=>{
  const expected=[{t:0,p:60,bar:3},{t:0,p:64,bar:3},{t:1,p:67,bar:4}];
  const exact=compare(expected,[expected[1],expected[0],expected[2]]);
  assert.equal(exact.pitch,100);assert.equal(exact.timing,100);
  const attempt=compare(expected,[expected[1],{t:1.15,p:66},{t:2,p:63}]);
  assert.equal(attempt.worst,4);assert.equal(attempt.missed,2);assert.equal(attempt.extra,2);
  assert.equal(attempt.timing,20);assert.equal(attempt.pitch,20);
  const strum=compare(expected,[{t:.01,p:null},expected[2]]);
  assert.equal(strum.missed,2);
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
test('a duet only sets up the two parts in the score',()=>{
  const parts={keys:[[0,60,90,1]],guitar:[[0,52,80,1]],bass:[],drums:[]};
  const {bytes}=prepare({parts,bars:[0,2],beats:[4]},{start:0,end:1,speed:100},'keys',true);
  const events=AM.midi.decode(bytes).events;
  assert.deepEqual(events.filter(e=>e.data[0]>>4===12).map(e=>e.data[0]&15),[3,6]);
  assert(events.every(e=>[3,6,AM.midi.practiceCountChannel].includes(e.data[0]&15)));
});

test('full arrangements silence only the learner and historical takes retain their focus',()=>{
  for(const grade of [0,1,2,3,4,5])for(const role of ['keys','guitar']){
    const skill=AM.practiceComposer.profiles[grade].skills[role][0];
    const task={grade,style:'rock',skill,seed:38478,start:0,end:4,speed:70};
    const music=generated(task,role);
    const old=archived(task,role);
    assert.equal(old.bars.length,5);assert(old.parts[role].length);
    const section=AM.trainingScore.sections(music,task,role)[0];
    assert.equal(section.bars.length,4);
    assert(section.bars.every(b=>b[role].notes.length));
    const seed=Number(music.link.split('/').at(-1));
    assert.equal(seed,task.seed);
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
  const {clickTest,measure}=require('../../frontend/core/input/calibration.js');
  const {bytes,pulse,delay}=clickTest('keys');
  assert.equal(delay,3);
  const clicks=AM.midi.decode(bytes).events.filter(e=>e.data[0]===(144|AM.midi.practiceCountChannel)&&e.data[2]>0);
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
  const result=compare(notes,notes.map(({t,p},i)=>({t:t+[.02,.04,.05,.2][i],p:i===3?71:p})));
  assert.equal(result.sample.count,2);
  assert.equal(result.sample.center,40);
  assert.equal(result.sample.jitter,10);
});

test('FFT reports sustained guitar tones, never fills gaps with expected notes or an overtone',()=>{
  const rate=48000;
  const samples=Float32Array.from({length:rate/4},(_,i)=>
    .25*Math.sin(2*Math.PI*110*i/rate)+.16*Math.sin(2*Math.PI*220*i/rate)+.21*Math.sin(2*Math.PI*164.814*i/rate));
  const targets=[45,52,55,57].map(p=>({p,t:0,bar:0}));
  const hits=analyze(samples,rate,0,targets);
  assert.deepEqual(Array.from(hits[0].pitches),[45,52]);
  assert.equal(compare(targets,hits).missed,2);
});

test('grade weights actual note endings and scales with tempo',()=>{
  const expected=[{bar:0,t:0,p:60,d:.5,quarter:.5}];
  const result=d=>compare(expected,[{t:0,p:60,d}]);
  assert.equal(result(.5).grade,100);
  assert.equal(result(.1).grade,66);
  assert.equal(result(.1).marks[0].end,-.4);
  assert.equal(result(.5).marks[0].start,0);
});

test('four guitar bars: quieter repeated chords survive decay without counting a held note twice',()=>{
  const rate=48000,bar=4,lead=.5;
  const samples=new Float32Array(rate*(lead+bar*4));
  const targets=[];
  for(let i=0;i<samples.length;i++)samples[i]=.00008*Math.sin(2*Math.PI*50*i/rate);
  for(const [index,amplitude] of [.025,.003,.0015,.004].entries()){
    const root=index===0||index===3?45:43;
    for(const p of [root,root+7]){
      targets.push({p,t:index*bar,d:bar,quarter:1,bar:index});
      const frequency=440*2**((p-69)/12);
      for(let i=0;i<rate*bar;i++){
        const t=i/rate,phase=2*Math.PI*frequency*t;
        samples[Math.round((lead+bar*index+.018)*rate)+i]+=amplitude*Math.min(1,t/.015)*Math.exp(-t*.6)*(Math.sin(phase)+.16*Math.sin(phase*2));
      }
    }
  }
  const hits=analyze(samples,rate,lead,targets);
  assert.equal(hits.length,4,JSON.stringify(hits));
  assert.equal(compare(targets,hits).missed,0);
  assert(hits[0].d>3.8);
  assert.deepEqual(Array.from(hits,n=>Array.from(n.pitches)),[[45,52],[43,50],[43,50],[45,52]]);
  const held=Float32Array.from(samples,(_,i)=>.002*Math.sin(2*Math.PI*110*i/rate));
  assert.equal(analyze(held,rate,0,targets).length,1);
});

test('connected guitar chords with equal level need a real change in the signal',()=>{
  const rate=44100,bar=1.5,lead=1;
  const targets=[45,43,43,45].flatMap((root,i)=>[root,root+7].map(p=>({p,t:i*bar,bar:i})));
  const samples=new Float32Array(rate*(lead+bar*4));
  for(const {p,t:start} of targets){
    const hz=440*2**((p-69)/12);
    for(let i=0;i<rate*bar;i++){
      const t=i/rate,phase=2*Math.PI*hz*t;
      samples[Math.round((lead+start+.017)*rate)+i]+=.005*Math.min(1,t/.015)*(Math.sin(phase)+.16*Math.sin(phase*2));
    }
  }
  const hits=analyze(samples,rate,lead,targets);
  assert.equal(hits.length,4);
  assert(hits.every((n,i)=>Math.abs(n.t-i*bar)<.05));
  samples.fill(0,Math.round((lead+bar*2)*rate));
  assert.equal(analyze(samples,rate,lead,targets).length,2);
});

test('trainer keeps original backing velocities and uses the practice band controls',()=>{
  const music={bars:[0,2],beats:[4],parts:{keys:[[0,60,90,.5]],guitar:[[0,45,93,.4]],bass:[[0,40,82,.5]],drums:[[1,38,76,.1]]}};
  const {bytes}=prepare(music,{start:0,end:1,speed:80},'guitar',false);
  const {events}=AM.midi.decode(bytes);
  const setup=[];
  AM.midi.bandSetup(setup);
  for(const {data} of setup)assert(events.some(e=>e.data.join()===data.join()));
  assert.deepEqual(Array.from(events.filter(e=>e.data[0]===147||e.data[0]===153),e=>e.data[2]),[90,76]);
  assert(!events.some(e=>e.data[0]===150));
});

test('Analyser defaults at 480 PPQ including exact boundaries and excess notes',()=>{
  const note=(start,end,p=60)=>({t:start/960,d:(end-start)/960,p,bar:0});
  const target=note(480,960);
  const score=(start,end=0)=>compare([target],[note(480+start,960+end)]).grade;
  assert.deepEqual([23,24,38,57,86,120,121].map(x=>score(x)),[100,93,80,66,53,53,0]);
  assert.deepEqual([47,48,76,115,172,240,241].map(x=>score(0,x)),[100,96,90,83,76,76,66]);
  assert.equal(compare([target],[target,note(480,960,64)]).grade,2);
  assert.equal(compare([target,note(480,960,64)],[{...target,pitches:[60]}]).grade,50);
  assert.equal(compare([note(480,600),note(600,960)],[note(600,960)]).marks[0].grade,20);
  assert.equal(compare([target,note(960,1440)],[note(480,1050),note(960,1440)]).grade,83);
});

test('grade and export share original ticks across tempo changes, lead-in and reduced speed',()=>{
  const music={bars:[2,5],beats:[4],parts:{keys:[[2.5,60,80,1.5]]},ppq:480,
    tempos:[[0,0,500000],[2880,3,1000000]]};
  const {targets,grid}=prepare(music,{start:0,end:1,speed:50},'keys',false);
  const result=compare(targets,[{t:1,p:60,d:3,v:70}],grid);
  assert.equal(result.grade,100);
  assert.deepEqual(Array.from(result.performanceTicks[0]),[2400,60,70,960]);
});

test('source note-on preceding the old note-off at the same tick closes the repeated key',()=>{
  const first={t:0,p:60,d:.5,bar:0,onOrder:1,offOrder:3};
  const next={t:.5,p:60,d:.5,bar:0,onOrder:2,offOrder:4};
  const played=[first,next].map(({t,p,d})=>({t,p,d,v:80}));
  assert.equal(compare([first,next],played).grade,83);
  assert.equal(compare([{...first,offOrder:2},{...next,onOrder:3}],played).grade,100);
});

test('G2 D3 rejects a brief B3 resonance and ambiguous partials but keeps a sustained third string',()=>{
  const targets=[43,50].map(p=>({p,t:0,bar:0,d:.5}));
  for(const rate of [44100,48000]){
    function take(level,decay){
      const samples=Float32Array.from({length:rate/2},(_,i)=>{
        const t=i/rate,osc=hz=>Math.sin(2*Math.PI*hz*t);
        return .25*osc(98)+.20*osc(146.83)+.04*osc(490)+level*Math.exp(-decay*t)*osc(246.94);
      });
      const hits=analyze(samples,rate,0,targets);
      assert.equal(hits.length,1);
      return compare(targets,hits);
    }
    for(const result of [take(.045,0),take(.23,8)]){
      assert.equal(result.extra,0);
      assert.deepEqual(Array.from(result.performanceTicks,n=>n[1]),[43,50]);
    }
    assert.equal(take(.14,0).extra,1);
    assert.equal(compare(targets,targets.concat({p:59,t:0,d:.5})).extra,1);
  }
});

test('every indexed score has stable ranges from two-bar repairs to full takes',()=>{
  const index=require('../fixtures/transfer.json');
  assert.equal(new Set(index.map(row=>row.id)).size,index.length);
  for(const role of ['keys','guitar'])for(const grade of [0,1,2,3,4,5]){
    const styles=new Set(index.filter(e=>e.role===role&&e.grade===grade).map(e=>e.style));
    assert.deepEqual(styles,new Set(AM.practiceComposer.availableStyles(grade)));
  }
  for(const entry of index){
    const {role,style,skill,seed,bars,grade,focusBars}=entry;
    assert.equal(AM.practiceComposer.focusFor(grade,seed,style)[role],skill);
    const music=generated(entry,role);
    assert.equal(music.link,'/#/practice/'+role+'/'+grade+'/'+style+'/'+seed);
    assert.equal(music.bars.length,bars+1);
    assert.deepEqual(music.sections.flatMap(s=>s.name===music.focus?
      Array.from({length:s.bars.length/4},(_,i)=>s.startBar-1+4*i):[]),focusBars);
    const play=(start,end)=>prepare(music,{start,end,speed:85},role,false).targets;
    const full=play(0,bars);
    assert.equal(new Set(full.map(n=>n.bar)).size,bars);
    assert.equal(+(full.length/music.bars.at(-1)).toFixed(2),entry.demands.density);
    for(const [start,end] of [[0,4],[2,6],[0,8],[5,7],[bars-4,bars],[0,bars]]){
      const written=AM.trainingScore.sections(music,{start,end},role);
      assert.equal(written[0].startBar,start+1);
      assert.equal(written.flatMap(s=>s.bars).length,end-start);
      assert.deepEqual(play(start,end).map(n=>n.p),full.filter(n=>n.bar>=start&&n.bar<end).map(n=>n.p));
    }
    const notes=play(focusBars[0],focusBars[0]+4);
    const sizes=[...new Set(notes.map(n=>n.t))].map(t=>notes.filter(n=>n.t===t).length);
    if(role==='guitar'&&grade<2)assert(sizes.every(n=>n===2));
    if(skill==='rightTriads')assert(sizes.some(n=>n>=3));
  }
});
