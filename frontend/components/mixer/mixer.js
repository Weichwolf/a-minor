import Midi from '../../core/music/midi.js';
import AudioSettings from '../../core/audio/playback.js';
import Soundfont from '../../core/audio/soundfont.js';

export function createMixer(instrument, {arrangement='band', guided=false}={}) {
  const saved=AudioSettings.mixSettings(instrument);
  const channel=Midi.channels[instrument];
  const levels=saved.levels;
  let guide=guided?saved.guide:0;
  let mode, sliders=[];

  function effectiveLevels(){
    const mix={...levels};
    if(arrangement==='solo'){
      for(const ch of Object.values(Midi.channels))if(ch!==9&&ch!==channel)mix[ch]=0;
    }
    // A muted drum part is removed from the sequence. Keep the click audible.
    if(instrument==='drums'&&mode==='practice'&&!guide)mix[9]=1;
    return mix;
  }
  function update(){
    for(const input of sliders){
      input.value=Math.round(levels[input.dataset.mix]*100);
      input.nextElementSibling.value=input.value+'%';
    }
    Soundfont.mix(effectiveLevels());
    AudioSettings.saveMix(instrument,guided?guide:saved.guide,levels);
  }
  function bind(root,title,stop,parts){
    const panel=root.querySelector('.rep-mixer');
    panel.replaceChildren();
    for(const role of Midi.bandRoles(parts)){
      const ch=Midi.channels[role];
      const label=document.createElement('label');
      const input=document.createElement('input');
      input.type='range';
      input.dataset.mix=ch;
      input.value=Math.round(levels[ch]*100);
      const output=document.createElement('output');
      output.value=input.value+'%';
      input.oninput=()=>{levels[ch]=input.valueAsNumber/100;update();};
      label.append(title(role),input,output);
      panel.append(label);
    }
    sliders=panel.querySelectorAll('input');
    const voice=root.querySelector('#rep-guide');
    if(voice)voice.onchange=e=>{
      if(instrument==='drums'){stop();mode=null;}
      guide=Number(e.target.value);
      levels[channel]=guide;
      update();
    };
    const selector=root.querySelector('#rep-arrangement');
    if(selector)selector.onchange=e=>{
      stop();
      arrangement=e.target.value;
      update();
      AudioSettings.save({arrangements:{...AudioSettings.preferences().arrangements,[instrument]:arrangement}});
    };
  }
  function start(listen){
    mode=listen?'listen':'practice';
    levels[channel]=listen?1:guide;
    if(guided)update();
    return {levels:effectiveLevels(),practiceMix:arrangement};
  }
  return {bind,start,get guide(){return guide;},get arrangement(){return arrangement;}};
}

export function bindMaster(input){
  const label=input.parentElement.querySelector('output');
  const display=()=>{if(label)label.value=input.value+'%';};
  input.value=Math.round(AudioSettings.master()*100);
  display();
  input.oninput=()=>{
    const value=input.valueAsNumber/100;
    display();
    Soundfont.setMaster(value);
    AudioSettings.save({master:value});
  };
}
