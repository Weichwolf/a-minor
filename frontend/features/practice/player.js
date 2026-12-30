import {part} from '../../core/performance/sequence.js';
import {createPlayer} from '../../components/player/player.js';
import {locate} from '../../components/player/position.js';
import {createMixer} from '../../components/mixer/mixer.js';
import {practiceTake} from './takes.js';
import AudioSettings from '../../core/audio/playback.js';
import i18n from '../../i18n/i18n.js';
import Midi from '../../core/music/midi.js';
import Music from '../../core/music/music.js';
import PracticeInfo from '../../components/piece/info.js';
import ScorePDF from '../../core/notation/pdf.js';
import Soundfont from '../../core/audio/soundfont.js';

import {identifier} from '../../components/piece/links.js';

const I=i18n,t=I.t,esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={guitar:'guitarInstrument',keys:'keyboardInstrument',bass:'bassInstrument',drums:'drums'};
let player,mount=0,controls,transport,stopAll=()=>{},draws=[],current;
const title=instrument=>t(labels[instrument]);
function stop(){player?.stop();if(transport?.isConnected)transport.querySelectorAll('[data-transport]').forEach(b=>{b.textContent=t(b.dataset.transport);delete b.dataset.playing;});if(controls?.isConnected)controls.querySelector('.rep-status').textContent='';}
function barTimeline(sections,sequence,from,to,rate){
  return sequence.markers.flatMap(({t},marker)=>{
    if(t<from||t>=to)return [];
    const i=sections.findIndex(s=>s.playbackIndices.includes(marker));
    if(i<0)return [];
    const section=sections[i],span=((sequence.markers[marker+1]?.t??to)-t)/section.bars.length;
    return section.bars.map((_,bar)=>({i,bar,number:section.startBar-1+bar,
      start:(t+bar*span-from)/rate,end:(t+(bar+1)*span-from)/rate}));
  });
}
function generated(piece,instrument,score,bytes,options) {
  const token=++mount;draws=[];current=null;
  setTimeout(()=>load(piece,instrument,token,{score,bytes,...options}),0);
  return `<div id="practice-piece" class="practice-piece"><h1>${esc(piece.title)}</h1><p role="status">${t('loadingPiece')}</p></div>`;
}
function load(piece,instrument,token,source) {
  if(token!==mount)return;
  const {score,bytes}=source;
  const target=document.querySelector('#practice-piece');
  try {
    const sequence=Midi.decode(bytes);
    const sections=[];let writtenBars=0;
    score.sections.forEach((section,index)=>{
      const existing=sections.find(s=>s.name===section.name);
      if(existing){existing.playbackIndices.push(index);return;}
      sections.push({...section,startBar:writtenBars+1,playbackIndices:[index]});
      writtenBars+=section.bars.length;
    });
    const preferences=AudioSettings.preferences();
    let arrangement=preferences.arrangements?.[instrument]??(instrument==='keys'?'solo':'band');
    if(!['solo','band'].includes(arrangement))arrangement='solo';
    const mixer=createMixer(instrument,{arrangement,guided:true});
    const {guide}=mixer;
    current={piece,instrument,sequence,bytes,score};
    const midiHref=URL.createObjectURL(new Blob([bytes],{type:'audio/midi'}));
    current.downloadURL=midiHref;
    const meter=Music.meter(piece.time);
    const heading=`
      <h1><span>${title(instrument)} · ${t('style_'+piece.style)} · ${t('difficulty')} ${piece.grade}</span>
        <code>${identifier(piece.seed)}</code></h1>
      <p class="lead">${esc(piece.key)} · ${piece.time} · ${writtenBars} ${t('bars')} · ${meter.symbol} = <span id="rep-current-tempo">${piece.tempo}</span> · <span id="rep-duration"></span></p>
      <details><summary>${t('pieceDetails')}</summary>
        <p class="practice-form small">${esc(source.formText)}</p>${source.infoHTML}
      </details>`;
    const inputRole=['keys','drums'].includes(instrument)?'keys':'guitar';
    target.innerHTML=`
    <div class="rep-player player">
      <div class="playback">
        <span class="rep-transport"><button data-transport="listen">${t('listen')}</button><button class="primary" data-transport="practice">${t('practice')}</button></span>
        <p class="rep-status small" role="status"></p><progress id="rep-progress" max="${sequence.duration}" value="0" aria-label="${t('playbackProgress')}"></progress>
        <label class="master-level" title="${t('masterVolume')}">Master
          <input type="range" id="rep-master" aria-label="${t('masterVolume')}" min="0" max="100">
          <output></output>
        </label>
      </div>
      <div class="row"><label>${t('tempo')} <input id="rep-tempo" type="number" min="30" step="any" max="${240/Music.meter(piece.time).q}" value="${piece.tempo}"> ${Music.meter(piece.time).symbol}/min</label><label>${t('section')} <select id="rep-section"><option value="all">${t('wholePiece')}</option>${sections.map(s=>`<option value="${s.playbackIndices[0]}">${esc(s.name)} · ${s.startBar}–${s.startBar+s.bars.length-1}</option>`).join('')}</select></label><label><input id="rep-loop" type="checkbox"> ${t('loop')}</label><label><input id="rep-count" type="checkbox" checked> ${t('countIn')}</label></div>
      <div class="row"><label>${t('arrangement')} <select id="rep-arrangement"><option value="solo"${arrangement==='solo'?' selected':''}>Solo</option><option value="band"${arrangement==='band'?' selected':''}>Band</option></select></label><label>${t('guideVoice')} <select id="rep-guide"><option value="0"${guide===0?' selected':''}>${t('muted')}</option><option value="0.25"${guide===.25?' selected':''}>${t('quiet')}</option><option value="1"${guide===1?' selected':''}>${t('normal')}</option></select></label></div>
      <div class="rep-mixer"></div>
      <div class="row"><label><input id="rep-evaluate" type="checkbox"> ${t('evaluateInput')} · ${inputRole==='keys'?'MIDI':'Audio'}</label><a href="#/midi">MIDI &amp; Audio</a></div>

      ${source.controlsHTML}
      <div class="row rep-downloads">
        <a download="${esc(piece.title)}.mid" href="${midiHref}">MIDI</a>
        <button id="rep-pdf">${t('downloadScore')}</button>
        <label>${t('instrument')} <select id="rep-part">${source.partOptions.map(p=>`<option value="${p.href}"${p.id===instrument?' selected':''}>${p.title}</option>`).join('')}</select></label>
      </div>
    </div>
    <div class="sheet"><header>${heading}<div id="display"></div></header>
    <div id="rep-scores"></div>
    </div>`;
    controls=target.querySelector('.rep-player');
    transport=controls.querySelector('.rep-transport');current.panel=target.querySelector('#rep-scores');
    player=createPlayer(target,I.language);
    const transportButtons=[...transport.querySelectorAll('[data-transport]')];
    target.querySelector('#rep-part')?.addEventListener('change',e=>{location.hash=e.target.value;});
    target.querySelector('#rep-pdf')?.addEventListener('click',async event=>{
      const button=event.currentTarget,status=target.querySelector('.rep-status');
      button.disabled=true;button.textContent=t('creatingScore');status.textContent='';
      try{await ScorePDF.download(target,{title:piece.title,description:title(instrument)+' · '+t('difficulty')+' '+piece.grade+' · '+target.querySelector('.sheet .lead').textContent,form:source.formText,practiceNotes:PracticeInfo.text(piece,instrument),filename:piece.title+' '+title(instrument)+'.pdf'});}
      catch{status.textContent=t('scoreDownloadError');}
      finally{button.disabled=false;button.textContent=t('downloadScore');}
    });
    AudioSettings.bindMaster(controls.querySelector('#rep-master'));
    mixer.bind(controls,title,stopAll);
    player.load(sections,instrument,piece);
    draws=[player.resize];
    const selection=controls.querySelector('#rep-section');
    const takeKey=index=>[instrument,piece.style,piece.grade,piece.seed,index].join('/');
    function passage(index,rate,evaluate){
      const section=index==='all'?score.sections[0]:score.sections[Number(index)],from=index==='all'?0:sequence.markers[Number(index)].t,to=index==='all'?sequence.duration:sequence.markers[Number(index)+1]?.t??sequence.duration;
      const timeline=barTimeline(sections,sequence,from,to,rate);
      const targets=evaluate?part(sequence,instrument,from,to)
        .map(([time,p,,duration])=>({t:time/rate,p,d:duration/rate,bar:locate(timeline,time/rate).number,
          quarter:60/(rate*(piece.quarterTempo??piece.tempo*Music.meter(section.time).q))})):null;
      return {from,to,section,timeline,targets};
    }
    let generation=0;
    const storageWarning=()=>{controls.querySelector('.rep-status').textContent=I.language==='en'?
      'Local storage unavailable.':'Lokaler Speicher nicht verfügbar.';};
    async function restore(){
      const ticket=++generation,index=selection.value;
      player.resetEvaluation();
      try{
        const saved=await practiceTake(takeKey(index));
        if(!saved||ticket!==generation||!target.isConnected)return;
        const {targets,timeline}=passage(index,saved.rate,true);
        player.restore([{label:[I.language==='en'?'Best take':'Bestwert',saved.grade+' %',
          Math.round(saved.rate*piece.tempo)+' BPM',new Date(saved.date).toLocaleString(I.language)].join(' · '),
          open:()=>({take:saved.take,sequence:{targets},role:instrument,bars:timeline})}]);
      }catch{if(ticket===generation)storageWarning();}
    }
    restore();
    const start=async mode=>{
      const button=transportButtons.find(b=>b.dataset.transport===mode);if(button.dataset.playing){stopAll();return;}
      stopAll();const status=controls.querySelector('.rep-status'),input=controls.querySelector('#rep-tempo');if(!input.reportValidity())return;
      const role=mode==='practice'&&controls.querySelector('#rep-evaluate').checked?inputRole:null;
      const index=selection.value,rate=input.valueAsNumber/piece.tempo;
      const {from,to,section,timeline,targets}=passage(index,rate,role);
      const count=controls.querySelector('#rep-count').checked?Music.meter(section.time).len/Music.meter(section.time).q:0,pulse=60*Music.meter(section.time).q/(piece.quarterTempo??piece.tempo*Music.meter(section.time).q),delay=count*pulse;
      const solo=mixer.arrangement==='solo';
      const muteDrums=instrument==='drums'&&mode==='practice'&&mixer.guide===0;
      const countInChannel=Soundfont.practiceCountChannel;
      const data=index==='all'&&!count&&!solo&&!muteDrums?bytes:Midi.excerpt(sequence,{from,to,countIn:count,pulse,countInChannel,...(solo?{channels:[Midi.channels[instrument]]}:{}),...(muteDrums?{muteChannels:[9]}:{})});
      const loop=controls.querySelector('#rep-loop').checked;
      button.dataset.playing='loading';button.textContent=t('stop');status.textContent=t('soundfontLoading');
      const report=result=>{
        if(result){
          generation++;
          practiceTake(takeKey(index),{grade:result.grade,rate,date:Date.now(),take:result.take}).catch(storageWarning);
        }
        status.textContent=result?
        result.grade+' % · '+result.pitch+' % '+t('hitRate')+' · '+result.timing+' % Timing · '+result.offset+' ms':t('noSignal');
      };
      const finish=(error,result)=>{
        player.stop();delete button.dataset.playing;button.textContent=t(mode);
        status.textContent=error?(t(error.message)||t('playError')):t('pieceFinished');
        if(role&&!error)report(result);
        target.querySelector('#rep-progress').value=error?0:to;
      };
      try {
        const tick=t=>{
          if(!target.isConnected){stopAll();return;}
          const position=Math.max(from,Math.min(to,from+t));
          target.querySelector('#rep-progress').value=position;
        };
        const started=await player.play({instrument,mixer,listen:mode==='listen',bars:timeline,bytes:data,role,delay,length:to-from,targets,rate,loop,loopStart:delay,
          onEnd:finish,onTick:tick,onPass:report});
        if(!started)return;button.dataset.playing='playing';status.textContent=mode==='practice'?t('practice'):'';
      }catch(error){stop();status.textContent=t(error.message)||t(role?'inputError':'soundfontLoadError');}
    };
    transportButtons.forEach(button=>button.onclick=()=>start(button.dataset.transport));
    const updateDuration=()=>{const el=target.querySelector('#rep-duration');if(el){const value=controls.querySelector('#rep-tempo').valueAsNumber,seconds=Math.round(sequence.duration*piece.tempo/value);if(!Number.isFinite(seconds)||seconds<0){el.textContent='—';return;}target.querySelector('#rep-current-tempo').textContent=String(value);el.textContent=t('pieceDuration').replace('{duration}',Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'));}};
    updateDuration();
    controls.querySelector('#rep-tempo').oninput=updateDuration;
    for(const id of ['rep-evaluate','rep-tempo','rep-loop','rep-count'])controls.querySelector('#'+id).onchange=()=>{stopAll();};
    selection.onchange=()=>{stopAll();restore();};
    document.title=piece.title+' · '+title(instrument)+' · a-minor';
    target.dataset.ready='true';
    source.onReady(target);
  }catch(error){if(target.isConnected&&token===mount){transport=null;target.innerHTML=`<p role="alert">${t('pieceLoadError')}</p>`;}}
}
export default {generated,stop,configure:o=>{stopAll=o.stopAll;},resize:()=>draws.forEach(fn=>fn()),leave:()=>{mount++;draws=[];player=null;transport=null;if(current?.downloadURL)URL.revokeObjectURL(current.downloadURL);current=null;},get current(){return current;}};
