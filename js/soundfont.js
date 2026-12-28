AM.soundfont = (() => {
  let loading, engine, generation=0, masterLevel=1;
  const practiceCountChannel=15;
  const roles=Object.fromEntries(Object.entries(AM.midi.channels).map(([role,ch])=>[ch,role]));
  // Web Audio startup and worklet messages can also stall after the download.
  async function bounded(task,ms=30000){
    const controller=new AbortController();
    let timer;
    const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('soundfontTimeout')),ms);
    });
    try{return await Promise.race([task(controller.signal),timeout]);}
    catch(error){controller.abort();throw error;}
    finally{clearTimeout(timer);}
  }
  async function fetchBank(signal){
    const response=await fetch('assets/soundfont/FluidR3-practice.sf3',{signal});
    if(!response.ok)throw Error('soundfontLoadError');
    const data=await response.arrayBuffer();
    const view=new DataView(data);
    if(data.byteLength<12||view.getUint32(0)!==0x52494646||view.getUint32(4,true)+8!==data.byteLength||view.getUint32(8)!==0x7366626b)
      throw Error('soundfontLoadError');
    return data;
  }
  async function ready() {
    if(!loading)loading=bounded(async signal=>{
      const context=AM.audio.get();
      const [lib,core,mixGraph,data,balance]=await Promise.all([
        import('../assets/vendor/spessasynth.js'),import('../assets/vendor/spessasynth-core.js'),
        import('./practice-mix.mjs'),fetchBank(signal),
        fetch('assets/soundfont/balance.json',{signal}).then(r=>r.json()),
        context.resume(),context.audioWorklet.addModule('assets/vendor/spessasynth_processor.min.js')
      ]);
      if(!Number.isFinite(balance.drumBusDb)||balance.drumBusDb<0||balance.drumBusDb>12)throw Error('soundfontLoadError');
      signal.throwIfAborted();
      const synth=new lib.WorkletSynthesizer(context,{eventsEnabled:true});synth.setLogLevel(false,false,false);
      const destroy=()=>synth.destroy();
      signal.addEventListener('abort',destroy,{once:true});
      await synth.soundBankManager.addSoundBank(data,'fluid');
      await synth.isReady;
      signal.throwIfAborted();
      const gain=new GainNode(context,{gain:0}), previewMix=new GainNode(context,{gain:.6});
      const limiter=mixGraph.createPeakCompressor(context);
      const peakCeiling=mixGraph.createPeakCeiling(context);
      const master=context.createGain();
      synth.connect(previewMix).connect(gain).connect(limiter).connect(peakCeiling).connect(master).connect(context.destination);
      const sequencer=new lib.Sequencer(synth,{skipToFirstNoteOn:false});
      sequencer.eventHandler.timeDelay=0;
      const drumGain=10**(balance.drumBusDb/20);
      return {practicePresets:mixGraph.practicePresets,context,synth,gain,master,previewMix,limiter,peakCeiling,createPracticeMix:mixGraph.createPracticeMix,
        practiceMixEnabled:false,sequencer,MIDI:core.BasicMIDI,drumGain};
    }).then(value=>engine=value).catch(error=>{loading=null;throw error;});
    return loading;
  }
  function mix(levels={}, smooth=true) {
    if(!engine)return;
    const now=engine.context.currentTime;
    for(let ch=0;ch<16;ch++) {
      const level=levels[ch]??1;
      if(!Number.isFinite(level)||level<0||level>1)throw Error('Invalid mix');
      const strip=engine.practiceMixEnabled&&engine.practice.strips[roles[ch]];
      if(strip){
        const fader=strip.output.gain;
        fader.cancelScheduledValues(now);
        if(smooth)fader.setTargetAtTime(level,now,.008);
        else fader.setValueAtTime(level,now);
      }
      const synthGain=strip?1:level;
      engine.synth.midiChannels[ch].setSystemParameter('gain',synthGain*(ch===9?engine.drumGain:1));
      engine.synth.midiChannels[ch].setSystemParameter('isMuted',synthGain===0);
    }
  }
  function setPracticeMix(e, arrangement) {
    const enabled=arrangement==='band'||arrangement==='solo';
    const {synth,previewMix}=e;
    if(enabled){
      if(!e.practice){
        const output=e.context.createGain();
        e.practice={...e.createPracticeMix(e.context,output,e.drumGain),output};
      }
      e.practice.setArrangement(arrangement);
      // A sequencer load can reset MIDI channel state.
      synth.midiChannels[practiceCountChannel].setDrums(true);
    }
    if(enabled===e.practiceMixEnabled)return;
    const {strips,countIn,output}=e.practice;
    if(enabled){
      synth.disconnect(previewMix);
      output.connect(e.gain);
      for(const [role,ch] of Object.entries(AM.midi.channels))synth.connectChannel(strips[role].input,ch);
      synth.connectChannel(countIn,practiceCountChannel);
    }else{
      output.disconnect(e.gain);
      for(const [role,ch] of Object.entries(AM.midi.channels))synth.disconnectChannel(strips[role].input,ch);
      synth.disconnectChannel(countIn,practiceCountChannel);
      synth.midiChannels[practiceCountChannel].setDrums(false);
      synth.connect(previewMix);
    }
    e.practiceMixEnabled=enabled;
  }
  function setMaster(level) {
    if(!Number.isFinite(level)||level<0||level>1)throw Error('Invalid master volume');
    masterLevel=level;
    if(engine)engine.master.gain.setTargetAtTime(level,engine.context.currentTime,.008);
  }
  function stop() {
    generation++;
    if(!engine)return;
    engine.cancel?.();engine.cancel=null;
    engine.sequencer.pause();engine.synth.stopAll(false);
    const now=engine.context.currentTime,p=engine.gain.gain;
    p.cancelScheduledValues(now);p.setValueAtTime(p.value,now);p.linearRampToValueAtTime(0,now+.03);
  }
  async function play(bytes,{loop=false,loopStart=0,rate=1,levels={},master=1,practiceMix,onEnd=()=>{}}={}) {
    if(!Number.isFinite(rate)||rate<=0||rate>8)throw Error('Invalid playback rate');
    stop();setMaster(master);const run=generation,e=await ready();if(run!==generation)return;
    const decoded=AM.midi.decode(bytes);
    if(e.context.state!=='running')await bounded(()=>e.context.resume(),8000);
    if(run!==generation)return;
    e.synth.stopAll(true);
    const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),parsed=e.MIDI.fromArrayBuffer(buffer,'a-minor.mid');
    // Older scores may request other GM patches. Only change the browser copy.
    for(const track of parsed.tracks)for(const event of track.events){
      if(event.statusByte>>4!==12)continue;
      const role=roles[event.statusByte&15];
      if(role)event.data[0]=e.practicePresets[role].program;
    }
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
    e.master.gain.cancelScheduledValues(e.context.currentTime);
    e.master.gain.setValueAtTime(masterLevel,e.context.currentTime);
    setPracticeMix(e,practiceMix);
    mix(levels,false);e.sequencer.skipToFirstNoteOn=false;e.sequencer.loopCount=loop?Infinity:0;e.sequencer.playbackRate=rate;
    e.sequencer.eventHandler.addEvent('songEnded','finish',()=>{if(run===generation)onEnd();});
    e.sequencer.eventHandler.addEvent('midiError','play',error=>{if(run===generation){stop();onEnd(Error(String(error)));}});
    const now=e.context.currentTime;e.gain.gain.cancelScheduledValues(now);e.gain.gain.setValueAtTime(0,now);e.gain.gain.linearRampToValueAtTime(1,now+.01);
    e.sequencer.play();
  }
  return {ready,play,stop,mix,setMaster,practiceCountChannel,get currentTime(){return engine?.sequencer.currentTime??0;},get engine(){return engine;}};
})();
