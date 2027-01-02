import {award,level,progress,rating} from './progress.js';
import {instrumentTitle} from '../../i18n/instruments.js';
import {escapeMarkup as esc} from '../../core/escape.js';
import {archived} from '../../core/generator/drill.js';
import {prepare} from '../../core/performance/sequence.js';
import {createPlayer} from '../../components/player/player.js';
import {createMixer, bindMaster} from '../../components/mixer/mixer.js';
import i18n from '../../i18n/i18n.js';
import Devices from '../../core/input/devices.js';
import MidiScore from '../../core/notation/midi-score.js';

(() => {
  const $=id=>document.getElementById(id);
  const store=window.localStorage, csrf=document.querySelector('[name=csrfmiddlewaretoken]').value;
  Devices.migrate($('board').dataset.user);
  let role=store.getItem('trainer-role')==='guitar'?'guitar':'keys';
  let plan,task,music,segment,mixer,selection=0;
  let pending=false,retry=false,showPast=false,selected=null;
  const url=path=>'/training/'+role+'/'+path+'/';
  const text=(id,value)=>$(id).textContent=value;
  const label=t=>t.whole?'Ganzes Stück':'Takt '+(t.start+1)+(t.end>t.start+1?'–'+t.end:'');
  const kind=t=>({bridge:'Übergang',pair:'Verbindung',repair:'Schwachstelle'})[t.stage]||
    (t.block==='warmup'?'Einspielen':t.block==='transfer'?'Transfer':t.due===0?'Wiederholung':t.whole?'Durchlauf':'Passage');
  const rank=t=>t.secure?'Sicher':t.passes?'Festigen':t.whole?'Durchlauf':(t.section+' / '+t.total+' Passagen');
  function notice(message=''){
    $('notice').hidden=!message;text('notice',message);
  }
  async function api(path,body){
    const response=await fetch(url(path),{redirect:'error',...(body?{method:'POST',headers:{'Content-Type':'application/json','X-CSRFToken':csrf},body:JSON.stringify(body)}:{})});
    if(!response.ok)throw Error(response.status===409?'Dein Plan hat sich geändert. Bitte lade die Seite neu.':'Daten nicht verfügbar. Bitte Anmeldung und Bibliothek prüfen.');
    return response.json();
  }
  function disable(){
    const locked=player.busy||pending;
    for(const node of document.querySelectorAll('#views button,#roles button,#queue button,#rows button'))node.disabled=locked;
    for(const id of ['play','listen']){
      $(id).hidden=player.busy||!$('result').hidden;$(id).disabled=!music||locked;
    }
    $('stop').hidden=!player.busy;
  }
  function dashboard(){
    progress(plan);
    for(const metric of ['pitch','timing'])text(metric,plan.averages[metric]===null?'–':plan.averages[metric]+' %');
    $('queue').innerHTML=plan.tasks.map((t,i)=>`<button class="task ${selected===t?'selected':''}" data-queue="${i}"><b>0${i+1}</b><span>${esc(t.title)}</span><small>${kind(t)} · ${t.speed} %</small></button>`).join('');
    rows();
  }
  function rows(){
    $('catalog').setAttribute('aria-pressed',!showPast);$('past').setAttribute('aria-pressed',showPast);
    $('grade').hidden=showPast;
    $('archive').hidden=!showPast||!plan.archive;
    const items=showPast?plan.history.map(({task:t,date,score,result})=>
      `<div class="entry"><span>${esc(t.title)} · ${label(t)}</span><small>${date}</small><small>${t.speed} % Tempo · ${result.pitch} % Treffer · ${result.timing} % Timing${result.jitter!=null?' · Jitter '+result.jitter+' ms':''}${result.correction!=null?' · Nulllinie '+result.correction+' ms':''}</small><strong>${score} % · ${rating(score,plan.levels)}</strong></div>`):
      plan.library.map((t,i)=>t.grade!==Number($('grade').value)?'':`<div class="entry"><span>${esc(t.title)}</span><small>${award(t.stars,plan.levels)}${t.originalBest==null?'':' · '+t.originalBest+' %'}<br>${rank(t)} ${download(t)}</small><small>${t.due===0?'Heute wiederholen':t.due?'In '+t.due+' Übungstagen':label(t)}</small><div class="piece-actions">
        ${t.whole&&t.speed===100?'':`<button data-pick="${i}">${t.whole?'Tempo '+t.speed+' %':'Passage'}</button>`}
        <button data-pick="${i}" data-full>Ganzes Stück</button></div></div>`);
    $('rows').innerHTML=items.join('')||'<p>Hier sind noch keine Einträge.</p>';
    disable();
  }
  const player=createPlayer(document);
  function engrave(){
    try{
      const sections=MidiScore.sections(music,task,role);
      const bars=timeline(music,task,segment);
      let index=0;
      sections.forEach((section,i)=>section.bars.forEach((_,bar)=>{
        Object.assign(bars[index++],{i,bar});
      }));
      segment.timeline=bars;
      player.load(sections,role,music,bars);
    }catch(error){
      console.warn('Score unavailable',error);
      player.hideScore();
      notice('Diese Passage lässt sich nicht als Noten darstellen. Die Auswertung bleibt verfügbar.');
    }
  }
  function download(t){
    if(t.best==null)return '';
    return `<a href="${url(t.piece+'/performance')}" download>Bestwert ${t.best} % ↓ .${role==='keys'?'gkp':'ggp'}</a>`;
  }
  function timeline(data,t,sequence){
    return sequence.bars.slice(1).map((end,i)=>({
      start:sequence.bars[i],end,number:(data.score?.startBar??t.start+1)-1+i
    }));
  }
  function restoreRuns(runs,t){
    const same=run=>run.task.start===t.start&&run.task.end===t.end&&run.task.whole===t.whole;
    player.restore(runs.sort((a,b)=>Number(same(b))-Number(same(a))).map(run=>({
      label:`Bestwert · ${run.task.piece?label(run.task):'Techniktraining'} · ${run.grade} % · Tempo ${run.task.speed} % · ${run.date}`,
      open(){
        if(!run.take)return {result:{...run.result,grade:run.grade}};
        const data=run.task.piece?music:archived(run.task,role);
        const sequence=prepare(data,run.task,role,false);
        return {take:run.take,sequence,role,bars:timeline(data,run.task,sequence)};
      }
    })));
  }
  async function choose(t){
    if(player.busy||pending)return;
    const ticket=++selection;
    retry=false;
    selected=task=t;music=segment=null;
    notice();text('feedback','');$('result').hidden=true;$('sheet').hidden=true;
    text('kind',kind(t)+' · '+level(t.grade));
    text('title',t.title);text('position',label(t));text('tempo',t.speed+' %');
    player.reset();
    mixer=createMixer(role);
    document.querySelector('.rep-mixer').replaceChildren();
    dashboard();
    const last=plan.history.find(a=>a.task.piece===t.piece);
    const weakness=plan.weak==='pitch'?'Tonwechsel':'Einsätze';
    const tip=t.skill?i18n.t('focus_'+t.skill):
      t.due!=null?'Bisher '+t.passes+' erfolgreiche Durchläufe im Originaltempo.':
      last&&last.score<plan.levels.Pass?'Achte auf Takt '+(last.result.worst+1)+'. '+(last.result.timing<last.result.pitch?
        'Zähle die Schläge laut mit und halte den Puls auch in den Pausen.':'Bereite den nächsten Griff schon vor dem Wechsel vor.'):
      plan.history.length&&plan.averages[plan.weak]<plan.levels.Merit?'Dein Schwerpunkt heute: '+weakness+'.': '';
    text('why',tip);
    text('advice',t.due===0?'Spiele ohne vorheriges Anhören. So prüfst du, was du behalten hast.':
      t.whole?'Verbinde die Abschnitte und halte den Puls bis zum Schluss. Ab '+plan.levels.Pass+' % im Originaltempo folgt die Wiederholung an einem anderen Tag.':
      'Höre zuerst zu, dann übernimm deine Stimme. Ab '+plan.levels.Pass+' % steigt das Tempo, ab '+plan.levels.Merit+' % bei mindestens 85 % Tempo geht es weiter.');
    try{
      const data=await api(t.piece+'/music');
      if(ticket!==selection)return;
      mixer.bind(document,instrumentTitle,stop,data.parts);
      music=data;segment=prepare(data,t,role,false);
      if(!segment.targets.length)throw Error('In diesem Abschnitt fehlen Noten.');
      if(t.whole&&t.source==='Gigajam')$('advice').append(' Dein bester Durchlauf wird als Gigajam-Datei gespeichert.');
      if(t.pdf){
        $('sheet').hidden=false;$('sheet').href=url(t.piece+'/pdf');
        text('sheet','Noten als PDF ↗');
      }
      text('tempo',Math.round(60/segment.pulse)+' BPM · '+t.speed+' %');
      engrave();
      if(data.runs?.length)restoreRuns(data.runs,t);
    }catch(e){if(ticket===selection){music=null;notice(e.message);}}
    disable();
  }
  async function load(){
    const ticket=++selection;
    $('board').hidden=true;notice();
    try{
      const [state]=await Promise.all([api('plan'),i18n.ready]);
      if(ticket!==selection)return;
      if(!state.tasks.length){notice('Keine Stücke verfügbar. Bitte Bibliothek einlesen.');return;}
      plan=state;
      $('board').hidden=false;
      for(const el of $('roles').children)el.setAttribute('aria-pressed',el.dataset.role===role);
      text('date',new Date(state.day+'T12:00').toLocaleDateString('de-CH',{weekday:'long',day:'numeric',month:'long'}));
      $('grade').value=state.tasks[0].grade;
      await choose(state.tasks[0]);
    }catch(e){notice('Training konnte nicht geladen werden. Bitte neu anmelden. '+e.message);}
  }
  function stop(){
    player.stop();disable();
    text('feedback','');
  }
  async function start(listen){
    if(player.busy||pending||!music)return;
    notice();
    const guitar=role==='guitar';
    try{
      const sequence=listen?prepare(music,task,role,true):segment;
      const {bytes,delay,pulse,length,targets}=sequence;
      text('feedback','Wiedergabe wird vorbereitet …');
      const finish=(error,result)=>{
        stop();
        if(error){notice('Wiedergabe unterbrochen. Bitte erneut starten.');return;}
        if(listen){text('feedback','Jetzt mitspielen. Deine Stimme wird ausgeblendet.');return;}
        if(!result){text('feedback','Kein durchgängiges Eingangssignal erkannt. Prüfe den Eingang und versuche es erneut. Nichts gespeichert.');return;}
        pending=true;disable();
        save(result);
      };
      const animate=(t,count,bar)=>{
        text('feedback',t<0?'Einzählen · '+Math.ceil(-t/pulse):
          (listen?'Anhören':guitar?'Audioeingang':'MIDI · '+count+' Töne')+' · Takt '+(bar.number+1));
      };
      const started=player.play({instrument:role,mixer,listen,bars:segment.timeline??timeline(music,task,sequence),
        bytes,delay,length,targets,grid:sequence.grid,role:listen?null:role,
        onEnd:finish,onTick:animate});
      disable();
      await started;
    }catch(e){
      stop();
      notice(i18n.t(e.message)||e.message||'Eingang nicht verfügbar.');
    }
  }
  async function save(result){
    const {marks,sample,performanceTicks,...values}=result;
    // A silent ending can mean that the player lost their place or the input dropped.
    const lastHit=marks.findLast(m=>m.hit);
    const silentBars=new Set(marks.filter(m=>m.expected&&m.t>lastHit?.t).map(m=>m.bar));
    if(task.whole&&silentBars.size>=2&&result.grade<plan.levels.Pass)values.interrupted=true;
    if(task.whole&&!values.interrupted&&task.source==='Gigajam'&&result.grade>(task.best??-1)){
      if(performanceTicks.length)values.performanceTicks=performanceTicks;
      else notice('Keine Tonhöhe sicher erkannt. Keine Gigajam-Datei gespeichert.');
    }
    if(sample)values.jitter=sample.jitter;
    try{
      const response=await api('attempt',{...values,retry,fullRun:task.fullRun,version:plan.version,day:plan.day,piece:task.piece,seconds:Math.max(1,Math.round(segment.length))});
      plan=response.plan;
      const timing=result.offset>0?'spät':result.offset<0?'früh':'Abweichung';
      text('report',response.score+' % · '+rating(response.score,plan.levels)+' · '+result.pitch+' % Treffer · '+result.timing+' % Timing');
      text('feedback',result.missed+' verpasst · '+result.extra+' zusätzlich · '+Math.abs(result.offset)+' ms '+timing+(sample?' · Jitter '+sample.jitter+' ms':'')+
        (response.score<100?' · Fokus: Takt '+(result.worst+1):''));
      const best=plan.library.find(t=>t.piece===task.piece);
      task.best=best?.best;
      if(best)$('report').insertAdjacentHTML('beforeend','<br>Stück · '+award(best.stars,plan.levels));
      if(best?.best!=null)$('report').insertAdjacentHTML('beforeend','<br>'+download(best));
      if(values.interrupted)notice('Am Ende fehlen mehrere Takte. Dein Übungsstand bleibt erhalten.');
      if(response.exportError)notice('Der Versuch wurde gewertet, die Gigajam-Datei konnte nicht gespeichert werden.');
      const next=plan.tasks[0];
      text('next',plan.goal.complete?'Freiwillig weiterspielen →':'Weiter · '+next.title+' →');
      $('result').hidden=false;
      selected=null;dashboard();
    }catch(e){notice(e.message+' Ergebnis nicht gespeichert.');}
    finally{pending=false;disable();}
  }
  $('roles').onclick=e=>{
    if(!e.target.dataset.role||player.busy||pending)return;
    role=e.target.dataset.role;store.setItem('trainer-role',role);load();
  };
  bindMaster($('master'));
  $('queue').onclick=e=>{
    const el=e.target.closest('[data-queue]');
    if(!el)return;
    choose(plan.tasks[el.dataset.queue]);
    if(innerWidth<=800)$('listen').scrollIntoView({block:'center'});
  };
  function view(id){
    for(const button of $('views').children){
      const active=button.dataset.view===id;
      button.setAttribute('aria-pressed',active);
      $(button.dataset.view).hidden=!active;
    }
    if(id==='today'&&segment)player.resize();
  }
  $('views').onclick=e=>{if(e.target.dataset.view&&!player.busy&&!pending)view(e.target.dataset.view);};
  $('rows').onclick=e=>{
    const button=e.target.closest('[data-pick]');
    if(!button)return;
    const piece=plan.library[button.dataset.pick];
    view('today');
    choose(button.hasAttribute('data-full')?{...piece,...piece.fullPiece}:piece);
    $('title').scrollIntoView({block:'center'});
  };
  $('archive').onclick=async()=>{
    const ticket=selection;
    try{
      const runs=await api('drills');
      if(ticket!==selection||player.busy||pending||!runs.length)return;
      view('today');
      restoreRuns(runs,task);
      $('analysis-view').click();
      $('analysis').scrollIntoView({block:'center'});
    }catch{notice('Gespeicherte Auswertung nicht verfügbar.');}
  };
  $('retry').onclick=()=>{
    retry=true;
    $('result').hidden=true;
    start(false);
  };
  $('next').onclick=()=>choose(plan.tasks[0]);
  $('listen').onclick=()=>start(true);
  $('play').onclick=()=>start(false);
  $('stop').onclick=stop;
  $('grade').replaceChildren(...Array.from({length:6},(_,i)=>new Option(level(i),i)));
  $('grade').onchange=rows;
  $('catalog').onclick=()=>{showPast=false;rows();};
  $('past').onclick=()=>{showPast=true;rows();};
  window.addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&player.busy)stop();});
  window.addEventListener('resize',()=>{if(!player.busy&&segment)player.resize();});
  load();
})();
