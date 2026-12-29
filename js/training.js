(() => {
  const $=id=>document.getElementById(id), E=AM.training;
  const store=window.localStorage, csrf=document.querySelector('[name=csrfmiddlewaretoken]').value;
  let role=store.getItem('trainer-role')==='guitar'?'guitar':'keys';
  let plan,task,music,segment,midi,stream,source,capture,worklet,frame,run=0,selection=0;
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
  // Only aggregate timing information is kept, separately for each input.
  let profile,profileKey;
  const namespace=()=>['trainer-timing',$('board').dataset.user,role].join(':');
  const clamp=ms=>Math.max(-500,Math.min(500,Math.round(Number(ms)||0)));
  function updateProfile(){
    $('latency').value=profile.base;
    $('auto-latency').checked=profile.auto;
    const history=profile.history;
    const spread=history.length?' · Jitter '+Math.round(E.median(history.map(s=>s.jitter)))+' ms':'';
    text('calibration','Nulllinie '+profile.value+' ms'+spread+' · '+history.length+' stabile Durchgänge');
  }
  function selectProfile(device){
    const prefix=namespace();
    if(device)store.setItem(prefix+':last',device);
    const id=device||$('input').value||store.getItem(prefix+':last')||'';
    profileKey=prefix+':device:'+id;
    const base=clamp(store.getItem('trainer-latency-'+role));
    profile={base,value:base,auto:false,history:[]};
    try{
      const saved=JSON.parse(store.getItem(profileKey)||(!store.getItem(prefix+':initialized')&&store.getItem(prefix+':device:'))||'null');
      if(saved&&Array.isArray(saved.history))profile=saved;
    }catch{}
    if(device&&!store.getItem(prefix+':initialized')){
      store.setItem(profileKey,JSON.stringify(profile));
      store.setItem(prefix+':initialized','1');
    }
    $('apply-latency').hidden=true;
    text('measurement','');
    updateProfile();
  }
  function persist(next){
    profile=next;
    store.setItem(profileKey,JSON.stringify(profile));
    updateProfile();
  }
  function setBaseline(ms){
    const base=clamp(ms);
    persist({base,value:base,auto:profile.auto,history:[]});
    $('apply-latency').hidden=true;
    text('measurement','');
  }
  function showMeasurement(sample){
    if(!sample){
      text('measurement','Zu wenige gleichmäßige Anschläge. Bitte erneut einmessen.');
      return;
    }
    text('measurement',sample.count+' von 12 · Versatz '+sample.center+' ms · Jitter '+sample.jitter+' ms');
    $('apply-latency').hidden=false;
    $('apply-latency').onclick=()=>{
      setBaseline(sample.center);
      text('measurement','Korrektur übernommen.');
    };
  }
  function disable(){
    const locked=busy||pending;
    for(const node of document.querySelectorAll('#roles button,#queue button,#rows button,#devices input,#devices select,#devices button'))node.disabled=locked;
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
      plan.library.map((t,i)=>t.grade!==Number($('grade').value)?'':`<div class="entry"><span>${esc(t.title)}</span><small>${t.source} · ${rank(t)}</small><small>${t.due?'Wiederholen ab '+t.due:label(t)}</small><button data-pick="${i}">Üben →</button></div>`);
    $('rows').innerHTML=items.join('')||'<p>Hier sind noch keine Einträge.</p>';
    disable();
  }
  let scoreRows=[],activeBar=-1,displayTime=0;
  function display(staff){
    $('rep-scores').hidden=!staff;
    $('chart').hidden=staff;
    $('staff-view').setAttribute('aria-pressed',staff);
    $('roll-view').setAttribute('aria-pressed',!staff);
    if(staff&&segment){activeBar=-1;followScore(displayTime);}
  }
  function engrave(){
    const panel=$('rep-scores');
    display(true);
    try{
      const sections=AM.trainingScore.sections(music,task,role);
      panel.innerHTML=sections.map(s=>'<div class="rep-section">'+
        '<div class="scorewrap"><div class="svg"></div></div>'.repeat(Math.ceil(s.bars.length/4))+'</div>').join('');
      AM.scoreSheet.render(panel,sections,role,music,true,AM.i18n.t);
      panel.querySelectorAll('.rep-section').forEach((block,i)=>{
        const rows=block.querySelectorAll('.scorewrap');
        sections[i].bars.forEach((_,j)=>scoreRows.push({row:rows[Math.floor(j/4)],bar:j}));
      });
      panel.scrollTop=0;
    }catch(error){
      console.warn('Notenansicht nicht verfügbar',error);
      $('staff-view').disabled=true;
      display(false);
      notice('Diese Passage lässt sich nicht als Noten darstellen. Die Spielspur ist verfügbar.');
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
    AM.scoreSheet.follow(panel,row,bar);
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
  function draw(time=0,marks=[]){
    followScore(time);
    const {targets,bars}=segment;
    const where=Math.max(0,Math.min(bars.length-2,bars.findLastIndex(t=>t<=time)));
    const width=innerWidth<650?1:2,first=Math.floor(where/width)*width,last=Math.min(first+width,bars.length-1);
    const screen=innerWidth<650?440:800;
    $('roll').setAttribute('viewBox','0 0 '+screen+' 245');
    const x=t=>28+(screen-56)*(t-bars[first])/(bars[last]-bars[first]);
    const notes=targets.filter(n=>n.t>=bars[first]&&n.t<bars[last]);
    const pitches=[...new Set(notes.map(n=>n.p))].sort((a,b)=>b-a);
    const step=Math.min(31,184/Math.max(1,pitches.length)),height=Math.max(2,Math.min(22,step-1));
    let svg='';
    for(let i=first;i<last;i++){
      const beats=music.beats[task.start+i];
      for(let b=0;b<beats;b++){
        const u=x(bars[i]+b*(bars[i+1]-bars[i])/beats);
        svg+=`<path d="M${u} 36V230" stroke="${b?'#e2e5e2':'#aeb6b2'}"/>`;
      }
      svg+=`<text x="${x(bars[i])+4}" y="24" fill="#505957">Takt ${task.start+i+1}</text>`;
    }
    for(const n of notes){
      const y=133+(pitches.indexOf(n.p)-(pitches.length-1)/2)*step;
      const w=Math.max(4,x(Math.min(n.t+n.d,bars[last]))-x(n.t)-2);
      const missed=marks.some(m=>!m.ok&&Math.abs(m.t-n.t)<.055);
      const fill=missed?'#ae422c':'#26342c';
      svg+=`<rect x="${x(n.t)}" y="${y-height/2}" width="${w}" height="${height}" rx="3" fill="${fill}"/>`;
      if(height>=13&&w>24)svg+=`<text x="${x(n.t)+3}" y="${y+4}" fill="#fff">${esc(AM.music.name(n.p))}</text>`;
    }
    svg+='<path id="cursor" stroke="#289958" stroke-width="3" d="M0 31V235"/>';
    $('roll').innerHTML=svg;
    const cursor=$('cursor');
    return t=>{
      followScore(t);
      if(t>=bars[last]&&last<bars.length-1)return draw(t);
      cursor.setAttribute('transform','translate('+x(Math.min(bars[last],Math.max(t,bars[first])))+',0)');
      return null;
    };
  }
  async function choose(t){
    if(busy||pending)return;
    const ticket=++selection;
    selected=task=t;music=segment=null;
    notice();text('feedback','');$('result').hidden=true;$('confirm').hidden=true;$('sheet').hidden=true;
    text('kind',kind(t)+' · '+t.source+' · '+level(t.grade));
    text('title',t.title);text('position',label(t));text('tempo',t.speed+' %');
    scoreRows=[];activeBar=-1;displayTime=0;
    $('staff-view').disabled=false;
    $('rep-scores').replaceChildren();
    $('roll').replaceChildren();dashboard();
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
      const data=t.piece?await api(t.piece+'/music'):E.generated(t,role);
      if(ticket!==selection)return;
      music=data;segment=E.prepare(data,t,role,false);
      if(!segment.targets.length)throw Error('In diesem Abschnitt fehlen Noten.');
      if(!t.piece){
        text('advice',(t.focus==='pitch'?'Treffsicherheit':'Timing')+' · '+AM.i18n.t('focus_'+t.skill));
        text('position','Abschnitt '+data.section+' · Takt '+data.score.startBar+'–'+(data.score.startBar+3));
      }
      if(t.pdf||data.link){
        $('sheet').hidden=false;$('sheet').href=t.pdf?url(t.piece+'/pdf'):data.link;
        text('sheet',t.pdf?'Noten als PDF ↗':'Zur Partitur ↗');
      }
      text('tempo',Math.round(60/segment.pulse)+' BPM · '+t.speed+' %');
      engrave();
      draw()(0);
    }catch(e){if(ticket===selection){music=null;notice(e.message);}}
    disable();
  }
  async function load(){
    const ticket=++selection;
    $('board').hidden=true;notice();
    try{
      const [state]=await Promise.all([api('plan'),AM.i18n.ready]);
      if(ticket!==selection)return;
      plan=state;
      $('board').hidden=false;
      for(const el of $('roles').children)el.setAttribute('aria-pressed',el.dataset.role===role);
      text('date',new Date(state.day+'T12:00').toLocaleDateString('de-CH',{weekday:'long',day:'numeric',month:'long'}));
      text('setup',role==='keys'?'MIDI-Eingang & Latenz':'Audioeingang & Latenz');
      text('help',role==='keys'?'Verbinde dein Keyboard vor dem Start. Gespielt wird über Web MIDI, am besten in Chromium.':
        'Nutze Kopfhörer und ein sauberes Gitarrensignal ohne Effekte. Einzelnoten werden auf Tonhöhe und Timing geprüft, Akkorde auf Anschläge.');
      $('input').replaceChildren(new Option('Automatisch',''));
      selectProfile();
      $('grade').value=state.tasks[0].grade;
      await choose(state.tasks[0]);
    }catch(e){notice('Training konnte nicht geladen werden. Bitte neu anmelden. '+e.message);}
  }
  async function midiInput(){
    if(!navigator.requestMIDIAccess)throw Error('Dieser Browser unterstützt Web MIDI nicht. Bitte Chromium verwenden.');
    const access=await navigator.requestMIDIAccess();
    return [...access.inputs.values()].filter(i=>i.state==='connected');
  }
  const constraints=()=>({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,
    ...($('input').value?{deviceId:{exact:$('input').value}}:{})}});
  $('connect').onclick=async()=>{
    const instrument=role;notice();
    try{
      let choices;
      if(role==='keys')choices=(await midiInput()).map(p=>[p.name,p.id]);
      else{
        const stream=await navigator.mediaDevices.getUserMedia({audio:true});
        stream.getTracks().forEach(t=>t.stop());
        choices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput').map(d=>[d.label,d.deviceId]);
      }
      if(role!==instrument||busy||pending)return;
      $('input').replaceChildren(new Option('Automatisch',''),...choices.map(([name,id])=>new Option(name,id)));
      selectProfile();
      if(!choices.length)throw Error('Kein Eingang gefunden.');
    }catch(e){notice(e.message);}
  };
  function release(){
    cancelAnimationFrame(frame);
    if(midi){midi.onmidimessage=null;midi.close?.();}
    midi=null;
    source?.disconnect();capture?.disconnect();
    if(capture)capture.port.onmessage=null;
    stream?.getTracks().forEach(t=>t.stop());
    source=capture=stream=null;
  }
  function stop(){
    run++;release();AM.soundfont.stop();busy=false;disable();
    text('feedback','');
  }
  async function start(listen,measuring=false){
    if(busy||pending||(!music&&!measuring))return;
    notice();busy=true;disable();
    const ticket=++run,guitar=role==='guitar',hits=[],blocks=[];
    let correction=0;
    $('apply-latency').hidden=true;
    text('measurement','');
    try{
      const ctx=AM.audio.get();
      const sequence=measuring?E.clickTest(role):E.prepare(music,task,role,listen);
      const {bytes,delay,pulse,length,targets}=sequence;
      let origin=null,paint=measuring?null:draw();
      text('feedback','Wiedergabe wird vorbereitet …');
      // Resume on the initiating gesture before a device prompt takes focus.
      const ready=AM.soundfont.ready().catch(error=>{
        if(ticket===run){stop();notice(AM.i18n.t(error.message)||AM.i18n.t('soundfontLoadError'));}
      });
      if(!listen&&guitar){
        const device=await navigator.mediaDevices.getUserMedia(constraints());
        if(ticket!==run){device.getTracks().forEach(t=>t.stop());return;}
        stream=device;
        const settings=stream.getAudioTracks()[0].getSettings();
        selectProfile(settings.deviceId||$('input').value||'default');
        worklet??=ctx.audioWorklet.addModule('/js/training-capture.js').catch(e=>{worklet=null;throw e;});
        await worklet;
        if(ticket!==run)return;
        source=ctx.createMediaStreamSource(stream);
        capture=new AudioWorkletNode(ctx,'practice-capture',{channelCount:1,channelCountMode:'explicit'});
        capture.port.onmessage=({data})=>{if(origin!==null)blocks.push(data);};
        source.connect(capture).connect(ctx.destination);
      }else if(!listen){
        const inputs=await midiInput();
        if(ticket!==run)return;
        midi=$('input').value?inputs.find(p=>p.id===$('input').value):inputs[0];
        if(!midi)throw Error('Kein MIDI-Eingang. Keyboard verbinden und Eingang auswählen.');
        await midi.open();
        if(ticket!==run)return;
        selectProfile(midi.id||$('input').value||'default');
        midi.onmidimessage=e=>{
          const [status,p,v]=e.data;
          if(origin===null||status>>4!==9||!v)return;
          const t=AM.soundfont.currentTime+(e.timeStamp-performance.now())/1000-delay-correction;
          if(t>=(measuring?-.30:-.24)&&t<=length+.24)hits.push({t,p});
        };
      }
      if(!measuring&&!listen)correction=profile.value/1000;
      await ready;
      if(ticket!==run)return;
      const finish=error=>{
        if(ticket!==run)return;
        stop();
        if(error){notice('Wiedergabe unterbrochen. Bitte erneut starten.');return;}
        if(listen){text('feedback','Jetzt mitspielen. Deine Stimme wird ausgeblendet.');return;}
        if(guitar&&blocks.length){
          const first=blocks[0].frame,last=blocks.at(-1);
          const audio=new Float32Array(last.frame+last.data.length-first);
          for(const block of blocks)audio.set(block.data,block.frame-first);
          hits.push(...E.analyze(audio,ctx.sampleRate,origin+correction-first/ctx.sampleRate).filter(n=>n.t<=length+.24));
        }
        if(measuring){showMeasurement(E.measure(hits,pulse));return;}
        if(!hits.length){text('feedback','Kein Signal erkannt. Prüfe den Eingang und versuche es erneut. Nichts gespeichert.');$('devices').open=true;return;}
        const result=E.compare(targets,hits,guitar);
        result.correction=Math.round(correction*1000);
        draw(sequence.bars[result.worst-task.start],result.marks)(sequence.bars[result.worst-task.start]);
        pending=true;disable();
        if(result.chords){
          $('confirm').hidden=false;
          $('yes').onclick=()=>save(result,false);
          $('no').onclick=()=>save(result,true);
        }else save(result,false);
      };
      await AM.soundfont.play(bytes,{master:Number($('master').value)/100,onEnd:finish});
      if(ticket!==run)return;
      // A new song can still report the previous playback position until
      // the audio thread synchronizes. Anchor capture during the count-in.
      origin=ctx.currentTime+delay;
      const animate=()=>{
        if(ticket!==run)return;
        const t=AM.soundfont.currentTime-delay;
        if(t<0)origin=ctx.currentTime-t;
        if(paint)paint=paint(t)||paint;
        const bar=Math.max(0,Math.min(sequence.bars.length-2,sequence.bars.findLastIndex(b=>b<=t)));
        text('feedback',t<0?'Einzählen · '+Math.ceil(-t/pulse):
          measuring?'Einmessen · '+Math.min(12,Math.floor(t/pulse)+1)+' / 12':
          (listen?'Anhören':guitar?'Audioeingang':'MIDI · '+hits.length+' Töne')+' · Takt '+((music.score?.startBar??task.start+1)+bar));
        frame=requestAnimationFrame(animate);
      };
      animate();
    }catch(e){
      if(ticket!==run)return;
      stop();$('devices').open=true;
      notice(AM.i18n.t(e.message)||e.message||'Eingang nicht verfügbar.');
    }
  }
  async function save(result,unverified){
    $('confirm').hidden=true;
    const {marks,chords,sample,...values}=result;
    if(sample)values.jitter=sample.jitter;
    try{
      const response=await api('attempt',{...values,unverified,version:plan.version,day:plan.day,piece:task.piece});
      plan=response.plan;
      const nextProfile=E.calibrate(profile,{...result,unverified});
      if(nextProfile!==profile)persist(nextProfile);
      const timing=result.offset>0?'spät':result.offset<0?'früh':'Abweichung';
      text('report',response.score+' % · '+result.pitch+' % Treffer · '+result.timing+' % Timing');
      text('feedback',result.missed+' verpasst · '+result.extra+' zusätzlich · '+Math.abs(result.offset)+' ms '+timing+(sample?' · Jitter '+sample.jitter+' ms':'')+
        (response.score<100?' · Fokus: Takt '+(result.worst+1):'')+(chords?' · Akkordgriffe selbst bewertet':''));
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
  $('input').onchange=()=>selectProfile();
  $('latency').onchange=()=>setBaseline($('latency').value);
  $('measure-latency').onclick=()=>start(false,true);
  $('auto-latency').onchange=()=>{
    const auto=$('auto-latency').checked;
    persist({...profile,auto,value:auto?profile.value:profile.base});
  };
  $('reset-latency').onclick=()=>setBaseline(0);
  $('master').value=store.getItem('trainer-master')??75;
  $('master').oninput=e=>{AM.soundfont.setMaster(Number(e.target.value)/100);store.setItem('trainer-master',e.target.value);};
  $('queue').onclick=e=>{
    const el=e.target.closest('[data-queue]');
    if(!el)return;
    choose(plan.tasks[el.dataset.queue]);
    if(innerWidth<=800)$('listen').scrollIntoView({block:'center'});
  };
  $('rows').onclick=e=>{if(e.target.dataset.pick){choose(plan.library[e.target.dataset.pick]);$('title').scrollIntoView({block:'center'});}};
  $('next').onclick=()=>choose(plan.tasks[0]);
  $('staff-view').onclick=()=>display(true);
  $('roll-view').onclick=()=>display(false);
  $('listen').onclick=()=>start(true);
  $('play').onclick=()=>start(false);
  $('stop').onclick=stop;
  $('grade').replaceChildren(...Array.from({length:6},(_,i)=>new Option(level(i),i)));
  $('grade').onchange=rows;
  $('catalog').onclick=()=>{showPast=false;rows();};
  $('past').onclick=()=>{showPast=true;rows();};
  window.addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&busy)stop();});
  window.addEventListener('resize',()=>{activeBar=-1;if(!busy&&segment)draw(displayTime)(displayTime);});
  load();
})();
