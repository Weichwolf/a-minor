const {test}=require('node:test');
const assert=require('node:assert/strict');
const devices=require('../../frontend/core/input/devices.js').default;
const audio=require('../../frontend/core/audio/playback.js').default;

test('MIDI startup recovers from a stalled driver and a late open cannot steal a live port', async t=>{
  let resolveOpen;
  const port={id:'keyboard',state:'connected',open:()=>new Promise(resolve=>{resolveOpen=resolve;})};
  const access={inputs:new Map([[port.id,port]])};
  const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{requestMIDIAccess:async()=>access}});
  t.after(()=>{
    if(previous)Object.defineProperty(globalThis,'navigator',previous);
    else delete globalThis.navigator;
  });
  t.mock.method(audio,'get',()=>({currentTime:0}));
  const schedule=setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>schedule(fn,ms===8000?20:ms));
  const pending=devices.recorder('keys');
  await assert.rejects(pending.open(),/midiTimeout/);
  pending.close();
  const held=[];
  const unsubscribe=devices.listen(port,event=>held.push(event.p));
  const retry=devices.recorder('keys');
  assert.equal(await retry.open(),port.id);
  retry.begin(0,0,1);
  resolveOpen();
  await Promise.resolve();
  port.onmidimessage({data:[144,69,100],timeStamp:performance.now()});
  assert.equal(retry.hits.length,1);
  retry.close();
  port.onmidimessage({data:[144,71,100],timeStamp:performance.now()});
  assert.deepEqual(held,[69,71]);
  unsubscribe();
  assert.equal(port.onmidimessage,null);
});
