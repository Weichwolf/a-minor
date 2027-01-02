const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMixer}=require('../../frontend/components/mixer/mixer.js');
const {locate}=require('../../frontend/components/player/position.js');
const settings=require('../../frontend/core/audio/playback.js').default;

test('practice and trainer share accompaniment levels, with the lesson part muted during assessment',t=>{
  const storage=new Map();
  global.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
  t.after(()=>delete global.localStorage);
  settings.saveMix('keys',.25,{3:.8,5:.3,6:.4,9:.6});
  const practice=createMixer('keys',{guided:true});
  const trainer=createMixer('keys');
  assert.deepEqual(practice.start(true),trainer.start(true));
  assert.deepEqual(practice.start(false).levels,{3:.25,5:.3,6:.4,9:.6});
  assert.deepEqual(trainer.start(false).levels,{3:0,5:.3,6:.4,9:.6});
  assert.equal(settings.mixSettings('keys').guide,.25);
  assert.deepEqual(createMixer('keys',{arrangement:'solo',guided:true}).start(true).levels,{3:1,5:0,6:0,9:.6});
});

test('the score cursor follows repeated sections and resets on loop and count-in',()=>{
  const bars=[{i:0,bar:0,start:0},{i:1,bar:0,start:2},{i:0,bar:0,start:4}];
  for(const [time,index] of [[-2,0],[1,0],[2,1],[4,2],[5,2],[0,0]])assert.equal(locate(bars,time),bars[index]);
});

test('scrolling follows score time, including slow practice and backwards repeats',()=>{
  const {scrollOffset}=require('../../frontend/components/player/position.js');
  const first={top:0};
  for(const duration of [4,8,16]){
    const next={top:180,previous:first,from:duration,until:2*duration};
    assert.equal(scrollOffset(first,duration/2),0);
    assert.equal(scrollOffset(next,duration),0);
    assert.equal(scrollOffset(next,1.5*duration),90);
    assert.equal(scrollOffset(next,2*duration),180);
    const repeat={top:0,previous:next,from:2*duration,until:3*duration};
    assert.equal(scrollOffset(repeat,2.5*duration),90);
    assert.equal(scrollOffset(repeat,3*duration),0);
  }
});
