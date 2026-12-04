AM.soundfont = (() => {
  let loading, engine, generation=0;
  function compressor(context, settings) {
    const node=context.createDynamicsCompressor();
    for(const [parameter,value] of Object.entries(settings))node[parameter].value=value;
    return node;
  }
  function practiceCompressor(context, destination, {threshold, ratio, attack, release}) {
    const node=compressor(context,{threshold,knee:0,ratio,attack,release});
    const trim=context.createGain();
    // Cancel Web Audio's automatic makeup gain using the hard-knee curve at 0 dBFS.
    const makeupDb=-.6*threshold*(1-1/ratio);
    trim.gain.value=10**(-makeupDb/20);
    node.connect(trim).connect(destination);
    return node;
  }
  const fetchBuffer = async url => {
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),30000);
    try {const r=await fetch(url,{signal:controller.signal,cache:'no-cache'});if(!r.ok)throw Error('soundfontLoadError');return await r.arrayBuffer();}
    finally {clearTimeout(timer);}
  };
  async function ready() {
    if(!loading)loading=(async()=>{
      const context=AM.audio.get();await context.resume();
      const [lib,core,data,balance]=await Promise.all([import('../assets/vendor/spessasynth.js'),import('../assets/vendor/spessasynth-core.js'),fetchBuffer('assets/soundfont/FluidR3-a-minor.sf2'),fetchBuffer('assets/soundfont/balance.json').then(b=>JSON.parse(new TextDecoder().decode(b)))]);
      if(!Number.isFinite(balance.drumBusDb)||balance.drumBusDb<0||balance.drumBusDb>12)throw Error('soundfontLoadError');
      await context.audioWorklet.addModule('assets/vendor/spessasynth_processor.min.js');
      const synth=new lib.WorkletSynthesizer(context,{eventsEnabled:true});synth.setLogLevel(false,false,false);
      try {
        await synth.soundBankManager.addSoundBank(data,'fluid');await synth.isReady;
        const gain=context.createGain(), pianoShelf=context.createBiquadFilter(), accompaniment=context.createDelay(.01);
        const limiter=compressor(context,{threshold:-6,knee:6,ratio:12,attack:.003,release:.15});
        const pianoCompressor=practiceCompressor(context,gain,{threshold:-27,ratio:2,attack:.004,release:.12});
        const masterCompressor=practiceCompressor(context,limiter,{threshold:-25,ratio:1.5,attack:.015,release:.15});
        gain.gain.value=0;
        pianoShelf.type='lowshelf';pianoShelf.frequency.value=140;
        pianoShelf.connect(pianoCompressor);
        synth.connect(accompaniment).connect(gain).connect(limiter).connect(context.destination);
        const sequencer=new lib.Sequencer(synth,{skipToFirstNoteOn:false});
        sequencer.eventHandler.timeDelay=0;
        engine={context,synth,gain,accompaniment,pianoShelf,masterCompressor,limiter,practiceMixEnabled:false,sequencer,MIDI:core.BasicMIDI,drumGain:10**(balance.drumBusDb/20)};return engine;
      } catch(error){synth.destroy();throw error;}
    })().catch(error=>{loading=null;throw error;});
    return loading;
  }
  function mix(levels={}) {
    if(!engine)return;
    for(let ch=0;ch<16;ch++) {
      const level=levels[ch]??1;
      if(!Number.isFinite(level)||level<0||level>1)throw Error('Invalid mix');
      engine.synth.midiChannels[ch].setSystemParameter('gain',level*(ch===9?engine.drumGain:1));
      engine.synth.midiChannels[ch].setSystemParameter('isMuted',level===0);
    }
  }
  function setPracticeMix(e, arrangement) {
    const enabled=arrangement==='band'||arrangement==='solo';
    if(enabled)e.pianoShelf.gain.value=arrangement==='solo'?-1:-2.5;
    if(enabled===e.practiceMixEnabled)return;
    const {synth,gain,accompaniment,pianoShelf,masterCompressor,limiter}=e;
    const keys=AM.midi.channels.keys;
    // Align the other channels and shared effects with the piano compressor's look-ahead.
    accompaniment.delayTime.value=enabled ? .006 : 0;
    synth.disconnectChannel(enabled?accompaniment:pianoShelf,keys);
    synth.connectChannel(enabled?pianoShelf:accompaniment,keys);
    gain.disconnect(enabled?limiter:masterCompressor);
    gain.connect(enabled?masterCompressor:limiter);
    e.practiceMixEnabled=enabled;
  }
  function stop() {
    generation++;
    if(!engine)return;
    engine.cancel?.();engine.cancel=null;
    engine.sequencer.pause();engine.synth.stopAll(false);
    const now=engine.context.currentTime,p=engine.gain.gain;
    p.cancelScheduledValues(now);p.setValueAtTime(p.value,now);p.linearRampToValueAtTime(0,now+.03);
  }
  async function play(bytes,{loop=false,loopStart=0,rate=1,levels={},practiceMix,onEnd=()=>{}}={}) {
    if(!Number.isFinite(rate)||rate<=0||rate>8)throw Error('Invalid playback rate');
    stop();const run=generation,e=await ready();if(run!==generation)return;
    await e.context.resume();if(run!==generation)return;
    e.synth.stopAll(true);mix(levels);
    const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),parsed=e.MIDI.fromArrayBuffer(buffer,'a-minor.mid'),decoded=AM.midi.decode(bytes);
    if(!Number.isFinite(loopStart)||loopStart<0||loopStart>=decoded.duration)throw Error('Invalid loop start');
    parsed.loop={start:parsed.secondsToMIDITicks(loopStart),end:decoded.endTick,type:'hard'};parsed.lastVoiceEventTick=decoded.endTick;parsed.duration=decoded.duration;
    const loaded=await new Promise((resolve,reject)=>{
      const clear=()=>{clearTimeout(timer);e.sequencer.eventHandler.removeEvent('songChange','load');e.sequencer.eventHandler.removeEvent('midiError','load');e.cancel=null;};
      const timer=setTimeout(()=>{clear();reject(Error('soundfontLoadError'));},15000);
      e.cancel=()=>{clear();resolve(false);};
      e.sequencer.eventHandler.addEvent('songChange','load',()=>{clear();resolve(true);});
      e.sequencer.eventHandler.addEvent('midiError','load',()=>{clear();reject(Error('Invalid MIDI'));});
      e.sequencer.loadNewSongList([parsed]);
    });
    if(!loaded||run!==generation)return;
    setPracticeMix(e,practiceMix);
    mix(levels);e.sequencer.skipToFirstNoteOn=false;e.sequencer.loopCount=loop?Infinity:0;e.sequencer.playbackRate=rate;
    e.sequencer.eventHandler.addEvent('songEnded','finish',()=>{if(run===generation)onEnd();});
    e.sequencer.eventHandler.addEvent('midiError','play',error=>{if(run===generation){stop();onEnd(Error(String(error)));}});
    const now=e.context.currentTime;e.gain.gain.cancelScheduledValues(now);e.gain.gain.setValueAtTime(0,now);e.gain.gain.linearRampToValueAtTime(.6,now+.01);
    e.sequencer.play();
  }
  return {ready,play,stop,mix,get currentTime(){return engine?.sequencer.currentTime??0;},get engine(){return engine;}};
})();
