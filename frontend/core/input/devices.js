import {bounded} from '../bounded.js';
import AudioSettings from '../audio/playback.js';
import Soundfont from '../audio/soundfont.js';

// localStorage is origin-scoped. Never substitute another port for an explicit choice.
const key=role=>'a-minor:input:'+role;
function selected(role){
  try{
    const item=JSON.parse(localStorage.getItem(key(role)));
    if(typeof item?.id==='string'&&typeof item.name==='string')return item;
  }catch{}
  return {id:'',name:''};
}
const choose=(role,id,name)=>localStorage.setItem(key(role),JSON.stringify({id,name}));
const timing=(role,id)=>key(role)+':ms:'+id;
const clamp=value=>Math.max(-500,Math.min(500,Math.round(Number(value)||0)));
const save=(role,id,value)=>localStorage.setItem(timing(role,id),clamp(value));
function correction(role,id){
  const value=localStorage.getItem(timing(role,id));
  return clamp(value??(!selected(role).id?localStorage.getItem(timing(role,'')):0));
}
// Import confirmed corrections only. Never copy a learned performance offset.
function migrate(user){
  for(const role of ['keys','guitar']){
    const prefix='trainer-timing:'+user+':'+role+':device:';
    for(const k of Object.keys(localStorage)){
      if(!k.startsWith(prefix))continue;
      const id=k.slice(prefix.length);
      if(localStorage.getItem(timing(role,id))!==null)continue;
      try{
        const old=JSON.parse(localStorage.getItem(k));
        if(Number.isFinite(old?.base))save(role,id,old.base);
      }catch{}
    }
  }
}
let access;
async function midiAccess(){
  if(!navigator.requestMIDIAccess)throw Error('Web MIDI unavailable');
  return access??=await navigator.requestMIDIAccess();
}
const ports=access=>[...access.inputs.values()].filter(p=>p.state==='connected');
const portFor=(access,id)=>id?ports(access).find(p=>p.id===id):ports(access)[0];
// The live display and the recorder can share the same open MIDI port.
const listeners=new Map();
function listen(port,callback){
  if(!listeners.has(port)){
    const subscribers=new Set();
    listeners.set(port,subscribers);
    port.onmidimessage=event=>{
      const [status,p,v]=event.data,type=status>>4,channel=status&15;
      if(![8,9].includes(type)&&!(type===11&&[120,123].includes(p))&&status!==255)return;
      for(const fn of subscribers)fn({key:channel*128+p,p,v,down:type===9&&v>0,
        clear:type===11||status===255,channel:status===255?null:channel,time:event.timeStamp});
    };
  }
  const subscribers=listeners.get(port);
  subscribers.add(callback);
  return ()=>{
    subscribers.delete(callback);
    if(!subscribers.size&&listeners.get(port)===subscribers){
      listeners.delete(port);port.onmidimessage=null;port.close?.()?.catch(()=>{});
    }
  };
}
function handleNote(held,event,release){
  const {key,clear,channel}=event;
  function remove(k){
    if(held.has(k))release?.(held.get(k));
    held.delete(k);
  }
  if(!clear)remove(key);
  else for(const k of held.keys())if(channel===null||k>>7===channel)remove(k);
}
function microphone(id){
  return navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,
    autoGainControl:false,...(id?{deviceId:{exact:id}}:{})}});
}
let worklet;
function recorder(role,monitored){
  const ctx=AudioSettings.get(), guitar=role==='guitar', choice=selected(role);
  const hits=[],blocks=[],held=new Map();
  let stream,source,capture,unsubscribe,interrupted=false,closed=false,origin=null,delay,correction=0,rate=1;
  function close(){
    closed=true;
    unsubscribe?.();
    source?.disconnect();capture?.disconnect();
    if(capture)capture.port.onmessage=null;
    stream?.getTracks().forEach(t=>t.stop());
  }
  async function open(){
    if(guitar){
      stream=monitored?.active?monitored.clone():await microphone(choice.id);
      if(closed)return close();
      const track=stream.getAudioTracks()[0];
      const id=track.getSettings().deviceId||choice.id||'default';
      track.onended=track.onmute=()=>{if(!closed&&origin!==null)interrupted=true;};
      worklet??=ctx.audioWorklet.addModule('/core/input/capture.js').catch(e=>{worklet=null;throw e;});
      await worklet;
      if(closed)return;
      source=ctx.createMediaStreamSource(stream);
      capture=new AudioWorkletNode(ctx,'practice-capture',{channelCount:1,channelCountMode:'explicit'});
      capture.port.onmessage=({data})=>{if(origin!==null)blocks.push(data);};
      source.connect(capture).connect(ctx.destination);
      return id;
    }
    return bounded(openMidi,8000,'midiTimeout');
  }
  async function openMidi(){
    const midi=portFor(await midiAccess(),choice.id);
    if(closed)return;
    if(!midi)throw Error('midiUnavailable');
    // Assigning onmidimessage already opens the port for the held-note display.
    // Avoid a second open request while that listener is active.
    if(!listeners.has(midi)&&midi.connection!=='open'){
      await midi.open();
      if(closed){
        if(!listeners.has(midi))midi.close?.()?.catch(()=>{});
        return;
      }
    }
    unsubscribe=listen(midi,event=>{
      if(origin===null)return;
      const t=(Soundfont.currentTime-delay)/rate+(event.time-performance.now())/1000-correction;
      handleNote(held,event,old=>{old.d=Math.max(.001,t-old.t);});
      if(event.down&&t>=-.30){
        const hit={t,p:event.p,v:event.v};hits.push(hit);held.set(event.key,hit);
      }
    });
    return midi.id||'default';
  }
  function sync(t){origin=ctx.currentTime-t;}
  function begin(countIn,seconds,speed){
    delay=countIn;correction=seconds;rate=speed;
    sync(-delay/rate);
  }
  function finish(length,analyze){
    if(interrupted)return null;
    if(blocks.length){
      const first=blocks[0].frame,last=blocks.at(-1);
      const audio=new Float32Array(last.frame+last.data.length-first);
      const start=(origin+correction)*ctx.sampleRate-first;
      const end=start+length*ctx.sampleRate;
      let offset=0;
      for(const block of blocks){
        // Missing frames during device startup or the count-in are harmless.
        const position=block.frame-first;
        const gap=Math.min(position,end)-Math.max(offset,start);
        if(position<offset||gap>ctx.sampleRate*.05)return null;
        audio.set(block.data,position);
        offset=position+block.data.length;
      }
      hits.push(...analyze(audio,ctx.sampleRate,start/ctx.sampleRate));
    }
    blocks.length=0;held.clear();
    return hits.splice(0).filter(n=>n.t<=length+.24);
  }
  return {open,close,begin,sync,finish,hits};
}
export default {selected,choose,correction,save,migrate,midiAccess,ports,portFor,listen,handleNote,microphone,recorder};
