import AudioSettings from '../../core/audio/playback.js';
import Devices from '../../core/input/devices.js';
import Music from '../../core/music/music.js';
import {frequency} from '../../core/input/pitch.js';

// One analyser per audio input. Only the selected one needs pitch detection.
export default (panel,options,tr)=>{
  const $=s=>panel.querySelector(s),select=$('[data-role=guitar] select'),list=$('.meters'),hint=$('.monitor-status');
  const tuner=$('.tuner'),needle=$('.tuner i'),note=$('.tuner strong');
  const ctx=AudioSettings.get(), devices=navigator.mediaDevices;
  let generation=0,timer,inputs=[],defaultId='',debounce;
  const selected=()=>select.value||defaultId;
  const release=stream=>stream?.getTracks().forEach(track=>track.stop());
  function tune(hz){
    needle.hidden=!hz;
    tuner.classList.remove('in-tune');
    if(!hz){note.textContent='–';return;}
    const midi=69+12*Math.log2(hz/440),n=Math.round(midi),cents=Math.round(100*(midi-n));
    needle.style.left=(50+cents)+'%';
    tuner.classList.toggle('in-tune',Math.abs(cents)<=5);
    note.textContent=Music.name(n)+' · '+hz.toFixed(1)+' Hz · '+(cents>0?'+':'')+cents+' ct';
  }
  function update(){
    let hz=null;
    for(const input of inputs){
      const {id,row,analyser,data}=input,active=id===selected();
      row.setAttribute('aria-pressed',active);
      if(!analyser)continue;
      analyser.getFloatTimeDomainData(data);
      let peak=0;
      for(let i=0;i<data.length;i++)peak=Math.max(peak,Math.abs(data[i]));
      input.peak=Math.max(peak,input.peak*.72);
      const db=20*Math.log10(input.peak);
      input.bar.style.transform='scaleX('+Math.min(1,Math.max(0,1+db/60))+')';
      input.label.textContent=db< -60?'−∞ dB':Math.round(db)+' dB';
      if(active&&peak>.005)hz=frequency(data,ctx.sampleRate);
    }
    tune(hz);
  }
  function clear(){
    generation++;
    clearInterval(timer);clearTimeout(debounce);
    for(const input of inputs){
      input.source?.disconnect();
      release(input.stream);
    }
    inputs=[];list.replaceChildren();tune(null);
  }
  function resume(){
    if(ctx.state!=='running')ctx.resume().catch(()=>{});
  }
  function status(){
    const current=inputs.find(item=>item.id===selected());
    hint.textContent=!current||current.failed?tr('Eingang nicht verfügbar. Anderen Eingang auswählen.','Input unavailable. Choose a different input.'):
      ctx.state!=='running'?tr('Zum Aktivieren die Seite antippen.','Tap the page to activate audio.'):'';
  }
  async function start(){
    clear();
    if(document.hidden)return;
    const token=generation;
    resume();
    hint.textContent=tr('Audioeingänge werden geöffnet …','Opening audio inputs …');
    let granted;
    try{
      let items=await devices.enumerateDevices();
      if(token!==generation)return;
      if(!items.some(d=>d.kind==='audioinput'&&d.deviceId&&d.label)){
        granted=await Devices.microphone('');
        if(token!==generation)return;
        items=await devices.enumerateDevices();
      }
      if(token!==generation)return;
      const audio=items.filter(d=>d.kind==='audioinput'&&d.deviceId);
      defaultId=audio.find(d=>d.deviceId==='default')?.deviceId||audio[0]?.deviceId;
      inputs=audio.map((device,i)=>{
        const id=device.deviceId,name=device.label||'Audio '+(i+1);
        const row=document.createElement('button');
        row.type='button';row.className='meter';row.disabled=select.disabled;
        row.innerHTML='<span></span><small></small><div><i></i></div>';
        row.querySelector('span').textContent=name;
        row.onclick=()=>{select.value=id;select.onchange();};
        list.append(row);
        return {id,name,row,peak:0,bar:row.querySelector('i'),label:row.querySelector('small')};
      });
      options(inputs);
      const grantedId=granted?.getAudioTracks()[0]?.getSettings().deviceId||defaultId;
      // Start the chosen device first on systems with limited concurrent capture.
      const order=[...inputs].sort((a,b)=>Number(b.id===selected())-Number(a.id===selected()));
      if(granted&&!inputs.some(i=>i.id===grantedId)){release(granted);granted=null;}
      timer=setInterval(update,80);
      status();
      for(const input of order){
        if(token!==generation)return;
        try{
          if(granted&&input.id===grantedId){input.stream=granted;granted=null;}
          else input.stream=await Devices.microphone(input.id);
          if(token!==generation){release(input.stream);return;}
          input.source=ctx.createMediaStreamSource(input.stream);
          const analyser=ctx.createAnalyser();
          analyser.fftSize=2**Math.ceil(Math.log2(ctx.sampleRate*.05));
          input.data=new Float32Array(analyser.fftSize);
          input.source.connect(analyser);
          input.analyser=analyser;
          input.stream.getAudioTracks()[0].onended=changed;
        }catch(error){
          if(token!==generation)return;
          release(input.stream);
          input.failed=true;
          input.label.textContent=tr('Nicht verfügbar','Unavailable');
        }
        status();
      }
    }catch(error){
      if(token===generation)hint.textContent=tr('Mikrofonzugriff prüfen und erneut suchen.','Check microphone access and scan again.');
    }finally{release(granted);}
  }
  function changed(){
    clearTimeout(debounce);
    debounce=setTimeout(start,250);
  }
  function stop(){
    devices?.removeEventListener('devicechange',changed);
    ctx.removeEventListener('statechange',status);
    document.removeEventListener('pointerdown',resume);
    document.removeEventListener('keydown',resume);
    clear();
  }
  devices?.addEventListener('devicechange',changed);
  ctx.addEventListener('statechange',status);
  document.addEventListener('pointerdown',resume);
  document.addEventListener('keydown',resume);
  start();
  return {start,stop,select(){
    if(inputs.find(i=>i.id===selected())?.failed)start();
    else {update();status();}
  },stream(){return inputs.find(i=>i.id===selected())?.stream;}};
};
