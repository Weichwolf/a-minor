import {bindMaster} from '../../components/mixer/mixer.js';
import {clickTest, measure} from '../../core/input/calibration.js';
import i18n from '../../i18n/i18n.js';
import InputMonitor from './monitor.js';
import Devices from '../../core/input/devices.js';
import Music from '../../core/music/music.js';
import Session from '../../core/performance/session.js';

const D=Devices, E=Session;
const tr=(de,en)=>i18n.language==='en'?en:de;
let cancel,monitor,keyboard;
function stop(){cancel?.();monitor?.stop();keyboard?.stop();monitor=keyboard=null;}
function resume(){
  const main=document.querySelector('main');
  if(!document.hidden&&!monitor&&main?.querySelector('.input-panels'))mount(main);
}
document.addEventListener('visibilitychange',resume);
window.addEventListener('pageshow',resume);
function card(role){
  const guitar=role==='guitar';
  return `<section class="device" data-role="${role}">
    <h2>${guitar?tr('Audioeingang','Audio input'):tr('MIDI-Eingang','MIDI input')}</h2>
    <p>${guitar?tr('Gitarre · Sauberes Signal ohne Effekte','Guitar · Clean signal without effects'):tr('Keyboard · Web MIDI benötigt','Keyboard · Requires Web MIDI')}</p>
    <div class="row"><button class="scan">${tr('Eingänge suchen','Find inputs')}</button>
    <select aria-label="${guitar?'Audio':'MIDI'}"></select></div>
    <div class="row"><label>${tr('Korrektur','Correction')} <input type="number" min="-500" max="500" step="1"> ms</label>
    <button class="reset">${tr('Zurücksetzen','Reset')}</button></div>
    <div class="row">
    <button class="measure primary">${tr('Latenz einmessen','Measure latency')}</button>
    <button class="end" hidden>${tr('Stopp','Stop')}</button>
    <button class="apply" hidden>${tr('Übernehmen','Apply')}</button></div>
    ${guitar?`<div class="tuner"><small>${tr('Stimmgerät','Tuner')} · A4 = 440 Hz</small><br>
      <strong>–</strong><div><i hidden></i></div><small>−50 · · · 0 · · · +50 ct</small></div>`:
      `<div class="held"><small>${tr('Gehaltene Noten','Held notes')}</small><div class="notes">–</div><small class="midi-status"></small></div>`}
    <div class="message" role="status"></div>
  </section>`;
}
function page(){
  return `<h1>MIDI &amp; Audio</h1>
    <p class="lead">${tr('Eingänge und Korrekturen bleiben in diesem Browser pro Website und Gerät gespeichert.','Inputs and corrections are saved in this browser per site and device.')}</p>
    <label>Master <input type="range" min="0" max="100" id="setup-master"> <output></output></label>
    <div class="input-panels">${card('keys')}${card('guitar')}</div>
    <section class="device monitor">
      <h2>${tr('Audiomonitor','Audio monitor')}</h2>
      <p>${tr('Spiele einen Ton und wähle den passenden Pegel aus. Die Signale bleiben im Browser.','Play a note and select the matching meter. Signals stay in your browser.')}</p>
      <div class="monitor-status" role="status"></div><div class="meters"></div>
    </section>
    <h2>${tr('So misst du die Latenz','Measuring latency')}</h2>
    <p>${tr('Kopfhörer aufsetzen. Vier Klicks abwarten, dann zwölfmal im Takt dieselbe Taste oder Saite anschlagen. Übernimm den Messwert nur bei gleichmässigem Spiel.','Wear headphones. Wait four clicks, then play the same key or string twelve times on the beat. Apply the result only if your timing was steady.')}</p>
    <p>${tr('Stimmgerät · A4 = 440 Hz. Eine Saite einzeln anschlagen. Grün bedeutet höchstens fünf Cent Abweichung.','Tuner · A4 = 440 Hz. Play one string at a time. Green means within five cents.')}</p>
    ${document.querySelector('a[href="/training/"]')?'<a href="/training/">'+tr('Zum Trainer','Open trainer')+' →</a>':''}`;
}
function midiDisplay(panel,options){
  const notes=panel.querySelector('.notes'),held=new Map();
  const status=panel.querySelector('.midi-status');
  let access,port,subscription,closed=false;
  const hint=tr('Keyboard verbinden und Eingänge suchen','Connect a keyboard and scan inputs');
  function release(){
    const previous=subscription;
    subscription=null;port=null;held.clear();
    previous?.close();
    status.textContent='';
    notes.textContent='–';
  }
  function select(){
    if(!access||closed)return;
    const next=D.portFor(access,D.selected('keys').id);
    if(next&&next===port&&subscription)return;
    release();
    if(!next){notes.textContent=hint;return;}
    port=next;
    let count=0;
    const summary=()=>{status.textContent=next.name+' · '+tr('Anschläge','Note-ons')+': '+count;};
    status.textContent=next.name+' · '+tr('Verbinde …','Connecting…');
    const active=subscription=D.listen(port,event=>{
      D.handleNote(held,event);
      if(event.down){held.set(event.key,event.p);count++;summary();}
      const pitches=[...new Set(held.values())].sort((a,b)=>a-b);
      notes.replaceChildren(...pitches.map(p=>{
        const tag=document.createElement('b');
        tag.textContent=Music.name(p);return tag;
      }));
      if(!pitches.length)notes.textContent='–';
    });
    active.ready.then(()=>{
      if(active===subscription)summary();
    },error=>{
      if(active!==subscription)return;
      notes.textContent='–';
      status.textContent=i18n.t(error.message)||i18n.t('midiUnavailable');
    });
  }
  function update(){
    if(closed)return;
    options(D.ports(access));select();
  }
  async function start(){
    release();
    try{
      const granted=await D.midiAccess();
      if(closed)return;
      access=granted;access.addEventListener?.('statechange',update);
      update();
    }catch{
      if(!closed)notes.textContent=tr('MIDI-Zugriff prüfen und Eingänge suchen','Check MIDI access and scan inputs');
    }
  }
  start();
  return {start,select,stop(){
    closed=true;access?.removeEventListener?.('statechange',update);release();
  }};
}
function mount(main){
  bindMaster(main.querySelector('#setup-master'));
  for(const panel of main.querySelectorAll('.input-panels section')){
    const role=panel.dataset.role, $=s=>panel.querySelector(s), select=$('select'), ms=$('input');
    const guitar=role==='guitar';
    let live;
    const message=value=>$('.message').textContent=value;
    const refresh=()=>{
      ms.value=D.correction(role,select.value);
      $('.apply').hidden=true;
      message('');
    };
    function options(items){
      const {id,name}=D.selected(role);
      select.replaceChildren(new Option(tr('Automatisch','Automatic'),''));
      for(const item of items)select.add(new Option(item.name,item.id));
      if(id&&!items.some(item=>item.id===id))select.add(new Option(name,id));
      select.value=id;
    }
    options([]);refresh();
    select.onchange=()=>{
      D.choose(role,select.value,select.selectedOptions[0].text);
      live.select();
      refresh();
    };
    ms.onchange=()=>{D.save(role,select.value,ms.value);refresh();};
    $('.reset').onclick=()=>{ms.value=0;ms.onchange();};
    function startMeasurement(){
      cancel?.();
      let closed=false;
      const end=$('.end');
      const lock=value=>{
        for(const node of main.querySelectorAll('.device button,.device input,.device select'))node.disabled=value;
        end.hidden=!value;end.disabled=false;
      };
      lock(true);refresh();
      message(guitar?tr('Audio wird vorbereitet …','Preparing audio…'):
        tr('MIDI und Wiedergabe werden vorbereitet …','Preparing MIDI and playback…'));
      function close(){
        if(closed)return;
        closed=true;cancel=null;
        E.stop();
        lock(false);message('');
      }
      cancel=end.onclick=close;
      async function run(){
        const {bytes,delay,pulse,length}=clickTest(role);
        const finish=(error,result)=>{
          if(closed)return;
          close();
          if(!error&&!guitar&&result&&!result.hits.length){
            message(tr('Keine MIDI-Anschläge im Messzeitraum. Prüfe den Eingang und den Anschlagzähler.',
              'No MIDI notes during measurement. Check the input and note counter.'));
            return;
          }
          const sample=!error&&result&&measure(result.hits,pulse);
          if(!sample){message(tr('Zu wenige gleichmässige Anschläge. Bitte erneut messen.','Not enough steady notes. Please try again.'));return;}
          message(sample.count+'/12 · '+tr('Versatz','Offset')+' '+sample.center+' ms · Jitter '+sample.jitter+' ms');
          $('.apply').hidden=false;
          $('.apply').onclick=()=>{
            if(!select.value&&result.id){
              const name=[...select.options].find(o=>o.value===result.id)?.text||tr('Gemessener Eingang','Measured input');
              D.choose(role,result.id,name);
              if(![...select.options].some(o=>o.value===result.id))select.add(new Option(name,result.id));
              select.value=result.id;live.select();
            }
            ms.value=sample.center;ms.onchange();
            message(tr('Korrektur gespeichert.','Correction saved.'));
          };
        };
        function tick(t){
          message(t<0?tr('Einzählen','Count-in')+' · '+Math.ceil(-t/pulse):
            tr('Einmessen','Measuring')+' · '+Math.min(12,Math.floor(t/pulse)+1)+' / 12');
        }
        await E.play({bytes,role,delay,length,stream:guitar?monitor.stream():null,calibrate:true,onEnd:finish,onTick:tick});
      }
      run().catch(error=>{
        if(closed)return;
        close();
        message(i18n.t(error.message)||tr('Eingang nicht verfügbar. Gerät und Browserfreigabe prüfen.','Input unavailable. Check device and browser permissions.'));
      });
    }
    if(guitar)live=monitor=InputMonitor(main,options,tr);
    else live=keyboard=midiDisplay(panel,options);
    $('.scan').onclick=live.start;
    $('.measure').onclick=startMeasurement;
  }
}
export default {page,mount,stop};
