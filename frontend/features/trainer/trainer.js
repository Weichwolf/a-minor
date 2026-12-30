import {generated} from '../../core/generator/drill.js';
import {prepare} from '../../core/performance/sequence.js';
import {replay} from '../../core/performance/replay.js';
import AudioSettings from '../../core/audio/playback.js';
import i18n from '../../i18n/i18n.js';
import Devices from '../../core/input/devices.js';
import Midi from '../../core/music/midi.js';
import Session from '../../core/performance/session.js';
import ScoreSheet from '../../core/notation/sheet.js';
import MidiScore from '../../core/notation/midi-score.js';

(() => {
  const $=id=>document.getElementById(id), E=Session;
  const store=window.localStorage, csrf=document.querySelector('[name=csrfmiddlewaretoken]').value;
  Devices.migrate($('board').dataset.user);
  let role=store.getItem('trainer-role')==='guitar'?'guitar':'keys';
  let plan,task,music,segment,run=0,selection=0;
  let pending=false,busy=false,showPast=false,selected=null;
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const url=path=>'/training/'+role+'/'+path+'/';
  const text=(id,value)=>$(id).textContent=value;
  const label=t=>t.whole?'Ganzes Stück':'Takt '+(t.start+1)+(t.end>t.start+1?'–'+t.end:'');
  const kind=t=>!t.piece?'Transfer':t.due?'Wiederholung':t.whole?'Durchlauf':'Passage';
  const level=g=>g?'Grade '+g:'Debut';
  const rank=t=>t.passes>=3?'Sicher':t.passes?'Festigen':t.whole?'Durchlauf':(t.section+' / '+t.total+' Passagen');
  function notice(message=''){
    $('notice').hidden=!message;text('notice',message);
  }
  async function api(path,body){
    const response=await fetch(url(path),{redirect:'error',...(body?{method:'POST',headers:{'Content-Type':'application/json','X-CSRFToken':csrf},body:JSON.stringify(body)}:{})});
    if(!response.ok)throw Error(response.status===409?'Dein Plan hat sich geändert. Bitte lade die Seite neu.':'Daten nicht verfügbar. Bitte Anmeldung und Bibliothek prüfen.');
    return response.json();
  }
  function disable(){
    const locked=busy||pending;
    for(const node of document.querySelectorAll('#roles button,#queue button,#rows button'))node.disabled=locked;
    for(const id of ['play','listen']){
      $(id).hidden=busy||!$('result').hidden;$(id).disabled=!music||locked;
    }
    $('stop').hidden=!busy;
  }
  function dashboard(){
    text('goal',plan.done+' / '+plan.goal);
    text('streak',plan.streak?(plan.streak===1?'1 Übetag':plan.streak+' Tage in Folge'):'');
    $('steps').innerHTML=Array.from({length:plan.goal},(_,i)=>'<i class="'+(i<plan.done?'done':'')+'"></i>').join('');
    text('guidance',plan.done>=plan.goal?'Tagesziel erreicht. Gönn dir eine Pause. Morgen wartet dein nächster Plan.':
      'Noch '+(plan.goal-plan.done)+' Durchgänge. Nach jedem Versuch passt sich der Plan an.');
    for(const metric of ['pitch','timing'])text(metric,plan.averages[metric]===null?'–':plan.averages[metric]+' %');
    $('queue').innerHTML=plan.tasks.map((t,i)=>`<button class="task ${selected===t?'selected':''}" data-queue="${i}"><b>0${i+1}</b><span>${esc(t.title)}</span><small>${kind(t)} · ${t.speed} %</small></button>`).join('');
    rows();
  }
  function rows(){
    $('catalog').setAttribute('aria-pressed',!showPast);$('past').setAttribute('aria-pressed',showPast);
    $('grade').hidden=showPast;
    const items=showPast?plan.history.map(({task:t,date,score,result})=>
      `<div class="entry"><span>${esc(t.title)} · ${label(t)}</span><small>${date}</small><small>${t.speed} % Tempo · ${result.pitch} % Treffer · ${result.timing} % Timing${result.jitter!=null?' · Jitter '+result.jitter+' ms':''}${result.correction!=null?' · Nulllinie '+result.correction+' ms':''}</small><strong>${score} %</strong></div>`):
      plan.library.map((t,i)=>t.grade!==Number($('grade').value)?'':`<div class="entry"><span>${esc(t.title)}</span><small>${t.source} · ${rank(t)} ${download(t)}</small><small>${t.due?'Wiederholen ab '+t.due:label(t)}</small><button data-pick="${i}">Üben →</button></div>`);
    $('rows').innerHTML=items.join('')||'<p>Hier sind noch keine Einträge.</p>';
    disable();
  }
  let scoreRows=[],activeBar=-1,displayTime=0;
  const views=ScoreSheet.views(document,'de',()=>{
    if(segment){activeBar=-1;followScore(displayTime);}
  });
  function engrave(){
    const panel=$('rep-scores');
    views.display(true);
    try{
      const sections=MidiScore.sections(music,task,role);
      panel.innerHTML=sections.map(s=>'<div class="rep-section">'+
        '<div class="scorewrap"><div class="svg"></div></div>'.repeat(Math.ceil(s.bars.length/4))+'</div>').join('');
      ScoreSheet.render(panel,sections,role,music);
      panel.querySelectorAll('.rep-section').forEach((block,i)=>{
        const rows=block.querySelectorAll('.scorewrap');
        sections[i].bars.forEach((_,j)=>scoreRows.push({row:rows[Math.floor(j/4)],bar:j}));
      });
      panel.scrollTop=0;
    }catch(error){
      console.warn('Notenansicht nicht verfügbar',error);
      $('staff-view').disabled=true;
      views.display(false);
      notice('Diese Passage lässt sich nicht als Noten darstellen. Die Auswertung bleibt verfügbar.');
    }
  }
  function followScore(time){
    displayTime=time;
    if($('rep-scores').hidden||!scoreRows.length)return;
    const index=Math.max(0,Math.min(scoreRows.length-1,segment.bars.findLastIndex(t=>t<=time)));
    if(index===activeBar)return;
    const {row,bar}=scoreRows[index];
    $('rep-scores').querySelector('.playing-row')?.classList.remove('playing-row');
    activeBar=index;
    row.classList.add('playing-row');
    const panel=$('rep-scores');
    ScoreSheet.follow(panel,row,bar);
    panel.querySelector('.current-bar')?.remove();
    const svg=row.querySelector('svg'),lines=svg.querySelectorAll('line.bar'),local=bar%4;
    const x=local?lines[local-1].x1.baseVal.value:0;
    const right=lines[local].x1.baseVal.value,box=svg.viewBox.baseVal;
    const marker=document.createElementNS('http://www.w3.org/2000/svg','line');
    marker.setAttribute('class','current-bar');
    marker.setAttribute('x1',x);marker.setAttribute('x2',right);
    marker.setAttribute('y1',box.y+box.height-2);
    marker.setAttribute('y2',box.y+box.height-2);
    svg.append(marker);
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
    views.restore(runs.sort((a,b)=>Number(same(b))-Number(same(a))).map(run=>({
      label:`Bestwert · ${run.task.piece?label(run.task):'Techniktraining'} · ${run.grade} % · Tempo ${run.task.speed} % · ${run.date}`,
      open(){
        if(!run.take)return {result:{...run.result,grade:run.grade}};
        const data=run.task.piece?music:generated(run.task,role);
        const sequence=prepare(data,run.task,role,false);
        const result=replay(run.take,sequence);
        return {result,role,bars:timeline(data,run.task,sequence)};
      }
    })));
  }
  async function choose(t){
    if(busy||pending)return;
    const ticket=++selection;
    selected=task=t;music=segment=null;
    notice();text('feedback','');$('result').hidden=true;$('sheet').hidden=true;
    text('kind',kind(t)+' · '+t.source+' · '+level(t.grade));
    text('title',t.title);text('position',label(t));text('tempo',t.speed+' %');
    scoreRows=[];activeBar=-1;displayTime=0;
    views.reset();
    $('rep-scores').replaceChildren();
    dashboard();
    const last=plan.history.find(a=>a.task.piece===t.piece);
    const weakness=plan.weak==='pitch'?'Tonwechsel':'Einsätze';
    const tip=!t.piece?'Übertrage den Schwerpunkt auf eine neue Figur. Danach geht es zurück zum Stück.':
      t.due?'Bisher '+t.passes+' erfolgreiche Durchläufe im Originaltempo. Für „Sicher“ brauchst du drei an verschiedenen Tagen.':
      last&&last.score<85?'Achte auf Takt '+(last.result.worst+1)+'. '+(last.result.timing<last.result.pitch?
        'Zähle die Schläge laut mit und halte den Puls auch in den Pausen.':'Bereite den nächsten Griff schon vor dem Wechsel vor.'):
      plan.history.length&&plan.averages[plan.weak]<85?'Dein Schwerpunkt heute: '+weakness+'.': '';
    text('why',tip);
    text('advice',!t.piece?'Lade Technikübung …':t.due?'Spiele ohne vorheriges Anhören. So prüfst du, was du behalten hast.':
      t.whole?'Verbinde die Abschnitte und halte den Puls bis zum Schluss. Ab 90 % im Originaltempo folgt die Wiederholung an einem anderen Tag.':
      'Höre zuerst zu, dann übernimm deine Stimme. Ab 85 % mit mindestens 80 % je Wert steigt das Tempo oder die nächste Passage beginnt.');
    try{
      const data=t.piece?await api(t.piece+'/music'):generated(t,role);
      if(ticket!==selection)return;
      music=data;segment=prepare(data,t,role,false);
      if(!segment.targets.length)throw Error('In diesem Abschnitt fehlen Noten.');
      if(t.whole&&t.source==='Gigajam')$('advice').append(' Dein bester Durchlauf wird als Gigajam-Datei gespeichert.');
      if(!t.piece){
        text('advice',(t.focus==='pitch'?'Treffsicherheit':'Timing')+' · '+i18n.t('focus_'+t.skill));
        text('position','Abschnitt '+data.section+' · Takt '+data.score.startBar+'–'+(data.score.startBar+3));
      }
      if(t.pdf||data.link){
        $('sheet').hidden=false;$('sheet').href=t.pdf?url(t.piece+'/pdf'):data.link;
        text('sheet',t.pdf?'Noten als PDF ↗':'Zur Partitur ↗');
      }
      text('tempo',Math.round(60/segment.pulse)+' BPM · '+t.speed+' %');
      engrave();
      followScore(0);
      try{
        const runs=t.piece?data.runs:await api('drills');
        if(ticket===selection&&runs?.length)restoreRuns(runs,t);
      }catch{if(ticket===selection)notice('Gespeicherte Auswertung nicht verfügbar.');}
    }catch(e){if(ticket===selection){music=null;notice(e.message);}}
    disable();
  }
  async function load(){
    const ticket=++selection;
    $('board').hidden=true;notice();
    try{
      const [state]=await Promise.all([api('plan'),i18n.ready]);
      if(ticket!==selection)return;
      plan=state;
      $('board').hidden=false;
      for(const el of $('roles').children)el.setAttribute('aria-pressed',el.dataset.role===role);
      text('date',new Date(state.day+'T12:00').toLocaleDateString('de-CH',{weekday:'long',day:'numeric',month:'long'}));
      $('grade').value=state.tasks[0].grade;
      await choose(state.tasks[0]);
    }catch(e){notice('Training konnte nicht geladen werden. Bitte neu anmelden. '+e.message);}
  }
  function stop(){
    run++;E.stop();busy=false;disable();
    text('feedback','');
  }
  async function start(listen){
    if(busy||pending||!music)return;
    notice();busy=true;disable();
    const ticket=++run,guitar=role==='guitar';
    try{
      const sequence=listen?prepare(music,task,role,true):segment;
      const {bytes,delay,pulse,length,targets}=sequence;
      if(!$('staff-view').disabled)views.display(true);
      followScore(0);
      text('feedback','Wiedergabe wird vorbereitet …');
      const finish=(error,result)=>{
        if(ticket!==run)return;
        stop();
        if(error){notice('Wiedergabe unterbrochen. Bitte erneut starten.');return;}
        if(listen){text('feedback','Jetzt mitspielen. Deine Stimme wird ausgeblendet.');return;}
        if(!result){text('feedback','Kein durchgängiges Eingangssignal erkannt. Prüfe den Eingang und versuche es erneut. Nichts gespeichert.');return;}
        views.report(result,role,timeline(music,task,sequence));
        pending=true;disable();
        save(result);
      };
      const animate=(t,count)=>{
        followScore(t);
        const bar=Math.max(0,Math.min(sequence.bars.length-2,sequence.bars.findLastIndex(b=>b<=t)));
        text('feedback',t<0?'Einzählen · '+Math.ceil(-t/pulse):
          (listen?'Anhören':guitar?'Audioeingang':'MIDI · '+count+' Töne')+' · Takt '+((music.score?.startBar??task.start+1)+bar));
      };
      const {levels}=AudioSettings.mixSettings(role);
      levels[Midi.channels[role]]=listen?1:0;
      await E.play({bytes,delay,length,targets,grid:sequence.grid,levels,role:listen?null:role,
        onEnd:finish,onTick:animate});
    }catch(e){
      if(ticket!==run)return;
      stop();
      notice(i18n.t(e.message)||e.message||'Eingang nicht verfügbar.');
    }
  }
  async function save(result){
    const {marks,sample,performanceTicks,...values}=result;
    if(task.whole&&task.source==='Gigajam'&&result.grade>(task.best??-1)){
      if(performanceTicks.length)values.performanceTicks=performanceTicks;
      else notice('Keine Tonhöhe sicher erkannt. Keine Gigajam-Datei gespeichert.');
    }
    if(sample)values.jitter=sample.jitter;
    try{
      const response=await api('attempt',{...values,version:plan.version,day:plan.day,piece:task.piece});
      plan=response.plan;
      const timing=result.offset>0?'spät':result.offset<0?'früh':'Abweichung';
      text('report',response.score+' % · '+result.pitch+' % Treffer · '+result.timing+' % Timing');
      text('feedback',result.missed+' verpasst · '+result.extra+' zusätzlich · '+Math.abs(result.offset)+' ms '+timing+(sample?' · Jitter '+sample.jitter+' ms':'')+
        (response.score<100?' · Fokus: Takt '+(result.worst+1):''));
      const best=plan.library.find(t=>t.piece===task.piece);
      if(best?.best!=null)$('report').insertAdjacentHTML('beforeend','<br>'+download(best));
      if(response.exportError)notice('Der Versuch wurde gewertet, die Gigajam-Datei konnte nicht gespeichert werden.');
      const next=plan.tasks[0];
      text('next','Weiter · '+next.title+' →');
      $('result').hidden=false;
      selected=null;dashboard();
    }catch(e){notice(e.message+' Ergebnis nicht gespeichert.');}
    finally{pending=false;disable();}
  }
  $('roles').onclick=e=>{
    if(!e.target.dataset.role||busy||pending)return;
    role=e.target.dataset.role;store.setItem('trainer-role',role);load();
  };
  AudioSettings.bindMaster($('master'));
  $('queue').onclick=e=>{
    const el=e.target.closest('[data-queue]');
    if(!el)return;
    choose(plan.tasks[el.dataset.queue]);
    if(innerWidth<=800)$('listen').scrollIntoView({block:'center'});
  };
  $('rows').onclick=e=>{if(e.target.dataset.pick){choose(plan.library[e.target.dataset.pick]);$('title').scrollIntoView({block:'center'});}};
  $('next').onclick=()=>choose(plan.tasks[0]);
  $('listen').onclick=()=>start(true);
  $('play').onclick=()=>start(false);
  $('stop').onclick=stop;
  $('grade').replaceChildren(...Array.from({length:6},(_,i)=>new Option(level(i),i)));
  $('grade').onchange=rows;
  $('catalog').onclick=()=>{showPast=false;rows();};
  $('past').onclick=()=>{showPast=true;rows();};
  window.addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&busy)stop();});
  window.addEventListener('resize',()=>{activeBar=-1;if(!busy&&segment)followScore(displayTime);});
  load();
})();
