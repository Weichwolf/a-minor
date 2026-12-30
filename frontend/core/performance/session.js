import AudioSettings from '../audio/playback.js';
import Devices from '../input/devices.js';
import Soundfont from '../audio/soundfont.js';
import {analyze} from '../input/pitch.js';
import {compare} from './scoring.js';

// All incoming MIDI and audio stays in this tab. Times below are seconds.
// The sequencer reports score seconds. Input and grading use wall seconds.
// Training, practice and calibration share the same count-in and capture clock.
let active;
function stop(){
  if(!active)return;
  const previous=active;
  active=null;
  cancelAnimationFrame(previous.frame);
  previous.input?.close();
  Soundfont.stop();
}
async function play({bytes,role,delay=0,length,targets,grid,stream,calibrate=false,onTick,onPass,onEnd,...options}){
  stop();
  const rate=options.rate??1;
  const master=AudioSettings.master();
  if(calibrate&&master===0)throw Error('silentCalibration');
  const input=role?Devices.recorder(role,stream):null;
  const session=active={input};
  try{
    const [,id]=await Promise.all([Soundfont.ready(),input?.open()]);
    if(active!==session)return;
    const correction=input&&!calibrate?Devices.correction(role,id):0;
    function result(){
      if(!input)return;
      const hits=input.finish(length/rate,(samples,sr,origin)=>analyze(samples,sr,origin,targets));
      if(!hits)return null;
      if(calibrate)return {id,hits};
      const played=hits.filter(n=>n.t>=-.24);
      if(!played.length)return null;
      return {...compare(targets,played,grid,length/rate),correction};
    }
    function finish(error){
      if(active!==session)return;
      stop();
      onEnd(error,error?null:result());
    }
    await Soundfont.play(bytes,{master,practiceMix:'band',...options,onEnd:finish});
    if(active!==session)return;
    input?.begin(delay,correction/1000,rate);
    let last=-delay;
    function tick(){
      if(active!==session)return;
      const t=Soundfont.currentTime-delay;
      if(t<0)input?.sync(t/rate);
      if(options.loop&&input&&last-t>.25){
        onPass?.(result());
        input.sync(t/rate);
      }
      last=t;
      onTick?.(t,input?.hits.length);
      session.frame=requestAnimationFrame(tick);
    }
    tick();
  }catch(error){
    if(active===session){stop();throw error;}
  }
}

export default {play, stop};
