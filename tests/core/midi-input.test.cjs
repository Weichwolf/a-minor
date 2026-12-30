const {test}=require('node:test');
const assert=require('node:assert/strict');
const devices=require('../../frontend/core/input/devices.js').default;
const audio=require('../../frontend/core/audio/playback.js').default;

test('display and calibration wait for one successful open, recover from a stall and release independently', async t=>{
  let resolveFirst,resolveRetry,opens=0;
  const port={
    id:'keyboard',state:'connected',connection:'closed',
    async open(){
      opens++;
      await new Promise(resolve=>{if(opens===1)resolveFirst=resolve;else resolveRetry=resolve;});
      this.connection='open';
    },
    async close(){this.connection='closed';}
  };
  const access={inputs:new Map([[port.id,port]])};
  const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{requestMIDIAccess:async()=>access}});
  t.after(()=>{
    if(previous)Object.defineProperty(globalThis,'navigator',previous);
    else delete globalThis.navigator;
  });
  t.mock.method(audio,'get',()=>({currentTime:0}));
  const schedule=setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>schedule(fn,ms===8000?50:ms));
  const pending=devices.recorder('keys');
  await assert.rejects(pending.open(),/midiTimeout/);
  pending.close();
  const held=[];
  const display=devices.listen(port,event=>held.push(event.p));
  const retry=devices.recorder('keys');
  let ready=false;
  const opening=retry.open().then(id=>{ready=true;return id;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(ready,false);
  assert.equal(opens,2);
  resolveRetry();
  await display.ready;
  assert.equal(await opening,port.id);
  retry.begin(0,0,1);
  resolveFirst();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(port.connection,'open');
  port.onmidimessage({data:[144,69,100],timeStamp:performance.now()});
  assert.equal(retry.hits.length,1);
  retry.close();
  port.onmidimessage({data:[144,71,100],timeStamp:performance.now()});
  assert.deepEqual(held,[69,71]);
  display.close();
  assert.equal(port.onmidimessage,null);
  assert.equal(port.connection,'closed');
});

test('a connected but pending input is never reported as ready',async()=>{
  const port={state:'connected',connection:'pending',open:async()=>{}};
  const display=devices.listen(port,()=>{});
  await assert.rejects(display.ready,/midiUnavailable/);
  assert.equal(port.onmidimessage,undefined);
  display.close();
});

test('a rescan waits for the previous close before reopening',async()=>{
  let finish;
  const port={state:'connected',connection:'open',async close(){
    await new Promise(resolve=>{finish=resolve;});this.connection='closed';
  },async open(){this.connection='open';}};
  const first=devices.listen(port,()=>{});
  await first.ready;
  first.close();
  const next=devices.listen(port,()=>{});
  finish();
  await next.ready;
  assert.equal(port.connection,'open');
  assert.equal(typeof port.onmidimessage,'function');
  next.close();
  finish();
});
