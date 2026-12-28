const assert=require('node:assert/strict');
module.exports=async(browser,base)=>{
 const context=await browser.newContext(),page=await context.newPage(),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/\.sf[23]$/.test(r.url()))requests.push(r.url());});
 try{
  await page.goto(base+'/#/unit/ku0-1');await page.waitForSelector('.listen');assert.equal(requests.length,0,'bank loads only on playback');
  let release;const gate=new Promise(r=>release=r);await page.route('**/*.sf3',async r=>{await gate;await r.continue();});
  await page.locator('.listen').first().click();await page.waitForFunction(()=>document.querySelector('.listen').dataset.playing==='loading');await page.locator('.listen').first().click();release();
  await page.waitForFunction(()=>!!AM.soundfont.engine);await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>AM.soundfont.engine.synth.voiceCount),0);assert.equal(await page.locator('.listen[data-playing]').count(),0);await page.unroute('**/*.sf3');
  await page.evaluate(()=>{window.attacks=[];AM.soundfont.engine.synth.eventHandler.addEvent('noteOn','test',e=>attacks.push({...e,time:AM.soundfont.engine.context.currentTime}));const {context,gain}=AM.soundfont.engine;window.analyser=context.createAnalyser();gain.connect(analyser);window.rms=()=>{const a=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(a);return Math.sqrt(a.reduce((s,x)=>s+x*x,0)/a.length);};});
  await page.locator('.listen').first().click();await page.waitForFunction(()=>attacks.length>0&&rms()>.0001);await page.locator('.listen').first().click();await page.waitForTimeout(150);assert(await page.evaluate(()=>rms()<1e-7));
  await page.evaluate(async()=>{attacks=[];const play=await AM.audio.prepare([{midi:60,velocity:80,t:.1,dur:.1}]);play(.5,()=>{throw Error('loop ended');});});
  await page.waitForFunction(()=>attacks.length>=4);const times=await page.evaluate(()=>attacks.map(n=>n.time));for(let i=1;i<times.length;i++)assert(Math.abs(times[i]-times[i-1]-.5)<.08,'loop includes silence and lasts full form');await page.evaluate(()=>AM.audio.silence());await page.waitForTimeout(80);const count=await page.evaluate(()=>attacks.length);await page.waitForTimeout(600);assert.equal(await page.evaluate(()=>attacks.length),count,'stop cancels future loop attacks');assert(await page.evaluate(()=>rms()<1e-7));
  await page.evaluate(async()=>{attacks=[];const seq=AM.midi.decode(AM.midi.notes([{midi:60,velocity:80,t:0,dur:.1}],.4)),bytes=AM.midi.excerpt(seq,{countIn:1,pulse:.2});await AM.soundfont.play(bytes,{loop:true,loopStart:.2});});
  await page.waitForFunction(()=>attacks.filter(n=>n.channel===3).length>=4);assert.equal(await page.evaluate(()=>attacks.filter(n=>n.channel===9&&n.midiNote===37).length),1,'count-in occurs once');await page.evaluate(()=>AM.audio.silence());
  assert.equal(requests.length,1,'bank load is shared and cached');

  const outputLevels=await page.evaluate(async()=>{
    const {createPracticeMix,createPeakCompressor,createPeakCeiling}=await import('/js/practice-mix.mjs');
    async function peak(arrangement,amplitude,input='sum'){
      const context=new OfflineAudioContext(2,12000,24000);
      const limiter=createPeakCompressor(context);
      limiter.connect(createPeakCeiling(context)).connect(context.destination);
      const graph=createPracticeMix(context,limiter,2);
      graph.setArrangement(arrangement);
      const signal=new ConstantSourceNode(context,{offset:amplitude});
      signal.connect(graph[input]);
      signal.start();
      const buffer=await context.startRendering();
      return buffer.getChannelData(0).reduce((max,x)=>Math.max(max,Math.abs(x)),0);
    }
    return {
      band:await peak('band',.002),solo:await peak('solo',.002),
      max:await peak('band',2),
      bandCount:await peak('band',.02,'countIn'),soloCount:await peak('solo',.02,'countIn')
    };
  });
  assert(Math.abs(20*Math.log10(outputLevels.band/outputLevels.solo)-9.5)<.1,'band gain raises the level after the master compressor');
  assert(outputLevels.max<=10**(-1/20)+1e-6&&outputLevels.max>=10**(-2/20),'band output stays near the ceiling on overload');
  assert.equal(outputLevels.bandCount,outputLevels.soloCount,'band gain leaves the count-in level unchanged');

  await page.goto(base+'/#/practice/keys/5/doom/0x5EEC6550');
  await page.waitForSelector('#repertoire-piece[data-ready]');
  await page.uncheck('#rep-count');
  const listen=page.locator('[data-transport=listen]');
  await page.selectOption('#rep-arrangement','band');
  await listen.click();
  await page.waitForFunction(()=>AM.soundfont.engine.practice);
  await page.evaluate(()=>{
    const {context,practice,peakCeiling}=AM.soundfont.engine;
    const rmsOf=node=>{
      const analyser=context.createAnalyser();
      node.connect(analyser);
      const samples=new Float32Array(analyser.fftSize);
      return ()=>{
        analyser.getFloatTimeDomainData(samples);
        return Math.sqrt(samples.reduce((sum,x)=>sum+x*x,0)/samples.length);
      };
    };
    window.stripMeters=Object.fromEntries(Object.entries(practice.strips).map(([role,strip])=>[role,rmsOf(strip.output)]));
    window.countInRms=rmsOf(practice.countIn);
    window.masterRms=rmsOf(practice.masterCompressor);
    window.practiceOutputRms=rmsOf(practice.output);
    window.outputRms=rmsOf(peakCeiling);
  });
  const roles=['keys','bass','guitar','drums'];
  for(const role of roles)await page.waitForFunction(role=>stripMeters[role]()>.0001,role);
  await page.waitForFunction(()=>masterRms()>.0001&&outputRms()>.0001);
  assert.equal(await page.evaluate(()=>AM.soundfont.engine.practice.strips.keys.input.gain.value),-2.5);
  await page.locator('[data-mix="6"]').evaluate(input=>{
    input.value='0';
    input.dispatchEvent(new Event('input'));
  });
  await page.waitForFunction(()=>stripMeters.guitar()<1e-7&&masterRms()>.0001);
  assert.equal(await page.evaluate(()=>AM.soundfont.engine.synth.midiChannels[6].systemParameters.gain),1,
    'the practice fader adjusts the output of the strip and leaves its calibrated input alone');
  await page.locator('[data-mix="6"]').evaluate(input=>{
    input.value='100';
    input.dispatchEvent(new Event('input'));
  });
  await page.selectOption('#rep-arrangement','solo');
  await page.waitForFunction(()=>outputRms()<1e-7);
  await page.check('#rep-count');
  await page.evaluate(()=>{attacks=[];});
  await listen.click();
  await page.waitForFunction(()=>countInRms()>.0001&&masterRms()<1e-7&&outputRms()>.0001&&
    attacks.some(note=>note.channel===AM.soundfont.practiceCountChannel&&note.midiNote===37));
  await page.waitForFunction(()=>stripMeters.keys()>.0001&&masterRms()>.0001&&outputRms()>.0001);
  assert.equal(await page.evaluate(()=>AM.soundfont.engine.practice.strips.keys.input.gain.value),-1);
  await listen.click();
  await page.waitForFunction(()=>outputRms()<1e-7&&practiceOutputRms()<1e-7);
  await page.evaluate(()=>{
    const {context,practice}=AM.soundfont.engine;
    window.mixTestSignal=context.createConstantSource();
    mixTestSignal.offset.value=.01;
    mixTestSignal.connect(practice.output);
    mixTestSignal.start();
  });
  await page.waitForFunction(()=>practiceOutputRms()>.009);
  await page.waitForTimeout(100);
  const quietReference=await page.evaluate(()=>practiceOutputRms());
  await page.evaluate(()=>{
    mixTestSignal.disconnect();
    mixTestSignal.connect(AM.soundfont.engine.practice.masterCompressor);
  });
  await page.waitForTimeout(250);
  const quietCompressed=await page.evaluate(()=>practiceOutputRms());
  assert(Math.abs(20*Math.log10(quietCompressed/quietReference))<.25,'the practice master preserves quiet signals without makeup gain');
  await page.evaluate(()=>{mixTestSignal.offset.value=.15;});
  await page.waitForTimeout(250);
  const loudCompressed=await page.evaluate(()=>practiceOutputRms());
  assert(loudCompressed<quietReference*15*.9,'the practice master attenuates loud signals');
  await page.evaluate(()=>mixTestSignal.stop());

  await page.goto(base+'/#/piece/guitar/r1-4');await page.waitForSelector('#repertoire-piece[data-ready]');await page.uncheck('#rep-count');await page.locator('[data-transport=practice]').click();await page.waitForFunction(()=>AM.soundfont.engine?.synth.midiChannels[6].systemParameters.isMuted&&AM.soundfont.currentTime>.2);
  await page.waitForFunction(()=>stripMeters.keys()<1e-7&&masterRms()<1e-7&&outputRms()>.0001);
  assert.equal(await page.evaluate(()=>AM.soundfont.engine.synth.midiChannels[3].systemParameters.gain),1);assert(Math.abs(await page.evaluate(()=>AM.soundfont.engine.synth.midiChannels[9].systemParameters.gain)-10**(6/20))<1e-6,'calibrated drum gain survives MIDI controller initialization');await page.selectOption('#rep-guide','0.25');await page.waitForFunction(()=>AM.soundfont.engine.synth.midiChannels[6].systemParameters.gain===.25);assert.equal(await page.evaluate(()=>AM.soundfont.engine.synth.midiChannels[6].systemParameters.isMuted),false);
  await page.goto(base+'/#/piece/keys/r1-4');await page.waitForSelector('#repertoire-piece[data-ready]');await page.uncheck('#rep-count');await page.locator('[data-transport=practice]').click();await page.waitForFunction(()=>AM.soundfont.engine?.synth.midiChannels[3].systemParameters.isMuted&&AM.soundfont.currentTime>.2);assert.equal(await page.evaluate(()=>AM.soundfont.engine.synth.midiChannels[6].systemParameters.gain),1);await page.goto(base+'/#/theory');await page.waitForTimeout(200);assert(await page.evaluate(()=>AM.soundfont.engine.gain.gain.value===0));
  assert.deepEqual(requests,[base+'/assets/soundfont/FluidR3-practice.sf3'],'one bank for previews, practice and archived scores');
  assert.deepEqual(errors,[]);
  const stalled=await browser.newPage();
  try{
    await stalled.goto(base+'/#/practice/keys/1/rock/11');
    await stalled.waitForSelector('#repertoire-piece[data-ready]');
    await stalled.evaluate(()=>{
      const original=window.originalTimeout=window.setTimeout;
      window.setTimeout=(fn,ms,...args)=>original(fn,ms===30000?200:ms,...args);
      AM.audio.get().resume=()=>new Promise(()=>{});
    });
    await stalled.click('[data-transport=listen]');
    await stalled.waitForFunction(()=>document.querySelector('.rep-status').textContent.includes('zu lange'));
    assert.equal(await stalled.locator('[data-playing]').count(),0);
    await stalled.evaluate(()=>{delete AM.audio.get().resume;window.setTimeout=window.originalTimeout;});
    await stalled.click('[data-transport=listen]');
    await stalled.waitForFunction(()=>AM.soundfont.currentTime>0);
  }finally{await stalled.close();}
  const failed=await browser.newContext(),retry=await failed.newPage();try{await retry.route('**/*.sf3',r=>r.fulfill({status:503,body:'unavailable'}));await retry.goto(base+'/#/unit/ku0-1');await retry.waitForSelector('.listen');await retry.locator('.listen').first().click();await retry.waitForFunction(()=>document.querySelector('.preview-status').textContent.includes('nicht geladen'));await retry.unroute('**/*.sf3');await retry.locator('.listen').first().click();await retry.waitForFunction(()=>AM.soundfont.engine?.synth.voiceCount>0);}finally{await failed.close();}
  console.log('PASS SoundFont lazy loading, cancellation, retry, native audio, full-form loops, single count-in, stop and practice mix');
 }finally{await context.close();}
};
