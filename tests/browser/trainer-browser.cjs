const newPage=require('../fixtures/page.cjs');
// Run with a Python environment containing requirements.txt on PATH.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {spawn,execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');

(async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'a-minor-training-'));
  const env={...process.env,AM_STATE:root,AM_HOST:'',AM_LOCAL_MAIL:'1',AM_LIBRARY:path.join(root,'absent'),AM_EXTRA:root};
  const python=process.env.AM_PYTHON||'python3';
  let server,browser;
  try{
    const {midi}=require('../fixtures/practice-fixture.cjs')();
    const sample=require('../fixtures/practice-fixture.cjs').singleNote(midi,45,.5,1);
    fs.writeFileSync(path.join(root,'Test.mid'),sample);
    const eightBars=midi.encode([{tick:0,data:midi.tempo(60)},...Array.from({length:16},(_,i)=>[
      {tick:i*960,data:[147,60,70]}, {tick:i*960+480,data:[131,60,0]}
    ]).flat()],32*480);
    fs.writeFileSync(path.join(root,'Eight.mid'),eightBars);
    fs.writeFileSync(path.join(root,'Eight.json'),JSON.stringify({channels:{keys:4}}));
    for(const cmd of ['migrate','scan_music'])execFileSync(python,['backend/manage.py',cmd],{env});
    execFileSync(python,['backend/manage.py','allow_email','test@example.test'],{env});
    server=spawn(python,['-m','gunicorn','--chdir','backend','config.wsgi:application','--bind','127.0.0.1:0'],{env});
    const base=await new Promise((resolve,reject)=>{
      server.on('error',reject);server.on('exit',()=>reject(Error('Server ended')));
      server.stderr.on('data',data=>{
        const match=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);
        if(match)resolve(match[0]);
      });
    });
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',
      args:['--no-sandbox','--disable-audio-output']});
    const page=await newPage(browser),errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    await page.addInitScript(()=>{
      const port={id:'test',name:'Keyboard',state:'connected',connection:'closed',opens:0,
        async open(){this.opens++;this.connection='open';},
        async close(){this.connection='closed';}};
      window.access=new EventTarget();
      access.inputs=new Map([['test',port],['other',{...port,id:'other',name:'Other'}]]);
      Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>access});
      window.port=port;
    });
    await page.goto(base+'/#/practice');await page.waitForSelector('.tracks');
    const navigation=async()=>page.locator('.top .links a').allTextContents();
    const links=await navigation();
    assert.deepEqual(links,['Login','Praxis','Griffbrett','MIDI','Bookmarks']);
    await page.setViewportSize({width:320,height:740});
    for(const route of ['practice','fretboard','midi','bookmarks','practice/keys','credits']){
      await page.goto(base+'/#/'+route);
      await page.waitForSelector('main h1');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route);
    }
    await page.setViewportSize({width:445,height:740});
    await page.selectOption('#language','en');
    assert(await page.locator('.top .links').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await page.selectOption('#language','de');
    await page.click('a[href="/training/"]');
    assert.deepEqual(await navigation(),links);
    assert.equal(await page.locator('.top [aria-current="page"]').innerText(),'Login');
    await page.setViewportSize({width:1280,height:800});
    const email=page.locator('.login input[type=email]');
    assert.equal(await page.locator('.login input:not([type=hidden])').count(),1);
    await email.fill('test@example.test');
    await page.click('.login button');
    await page.waitForSelector('.login input[name=code]');
    const inbox=path.join(root,'outbox');
    const message=fs.readFileSync(path.join(inbox,fs.readdirSync(inbox)[0]),'utf8');
    const code=message.match(/Login-Code: ([0-9]{6})/)[1];
    const challenge=await page.inputValue('[name=challenge]');
    await page.fill('[name=code]',code);
    await page.click('.login button');
    await page.waitForSelector('#play:enabled').catch(async e=>{console.error(await page.innerText('#notice'),errors);throw e;});
    await page.waitForSelector('#rep-scores .score .head');
    assert.equal(await page.locator('#rep-scores .score .staff').count(),10);
    assert.equal(await page.locator('#rep-scores .current-bar').count(),0);
    assert.equal(await page.locator(".rep-mixer [data-mix]").count(),1);
    // Short viewports scroll the page instead of clipping the controls or score.
    await page.click('.lesson summary');
    for(const [width,height] of [[1440,940],[1280,540],[1024,600],[820,450],[740,375],[390,844],[320,520]]){
      await page.setViewportSize({width,height});
      const layout=await page.evaluate(()=>{
        const panel=document.querySelector('#rep-scores');
        const row=panel.querySelector('.scorewrap');
        const boxes=document.querySelectorAll('.dashboard aside, .dashboard aside section, .sheet header');
        return {
          fullWidth:document.documentElement.scrollWidth<=innerWidth,
          unclipped:[...boxes].every(el=>el.scrollHeight<=el.clientHeight+1),
          firstRow:panel.clientHeight>=row.offsetHeight+24
        };
      });
      assert.deepEqual(layout,{fullWidth:true,unclipped:true,firstRow:true},width+'x'+height);
    }
    await page.setViewportSize({width:1280,height:800});
    await page.click('.lesson summary');
    // A tall sidebar can stretch the score beyond the visible page.
    const positions=await page.evaluate(async()=>{
      const {trackPosition}=await import('/components/player/position.js');
      const panel=document.querySelector('#rep-scores'),first=panel.querySelector('.scorewrap');
      const rows=[first,...Array.from({length:4},()=>first.cloneNode(true))];
      first.parentNode.append(...rows.slice(1));
      const position=trackPosition(panel);
      const bars=Array.from({length:20},(_,bar)=>({i:0,bar,start:bar*2,end:bar*2+2}));
      const offsets=[];
      for(let tick=0;tick<=40*20;tick++){
        const time=tick/20;
        position.follow(bars,bars[Math.min(19,Math.floor(time/2))],time);
        offsets.push(panel.scrollTop);
      }
      const top=rows[4].getBoundingClientRect().top-panel.getBoundingClientRect().top;
      position.follow(bars,bars[0],0);
      const reset=panel.scrollTop;
      position.clear();
      rows.slice(1).forEach(row=>row.remove());
      return {offsets,top,reset,rowHeight:first.offsetHeight};
    });
    assert(Math.abs(positions.top-12)<2);
    assert.equal(positions.reset,0);
    assert.equal(positions.offsets[100],0);
    assert(positions.offsets[320]>0);
    const deltas=positions.offsets.slice(1).map((v,i)=>v-positions.offsets[i]);
    assert(Math.min(...deltas)>=0 && Math.max(...deltas)<=Math.ceil(positions.rowHeight*1.5/40));
    assert.equal(await page.locator('#rep-scores .current-bar').count(),0);
    await page.evaluate(()=>document.documentElement.requestFullscreen());
    await page.locator('nav.top').waitFor({state:'hidden'});
    assert(await page.isVisible('#play'));
    await page.evaluate(()=>document.exitFullscreen());
    await page.locator('nav.top').waitFor({state:'visible'});
    await page.click('#analysis-view');
    assert(await page.isVisible('#analysis'));
    await page.click('#staff-view');
    assert(await page.isVisible('#rep-scores .score'));
    assert.equal(await page.locator('#devices,#latency').count(),0);
    await page.goto(base+'/#/midi');
    await page.click('[data-role=keys] .scan');
    await page.selectOption('[data-role=keys] select','test');
    const held=page.locator('.held .notes b');
    const playNotes=(...messages)=>page.evaluate(events=>{
      for(const data of events)port.onmidimessage({data,timeStamp:performance.now()});
    },messages);
    await playNotes([144,67,90],[144,60,90],[144,64,80],[145,60,80]);
    assert.deepEqual(await held.allTextContents(),['C4','E4','G4']);
    await playNotes([128,60,0],[144,64,0],[128,67,1]);
    assert.deepEqual(await held.allTextContents(),['C4']);
    await playNotes([177,123,0]);
    assert.equal(await held.count(),0);
    await playNotes([144,60,90]);
    await page.selectOption('[data-role=keys] select','other');
    assert.equal(await held.count(),0);
    await page.selectOption('[data-role=keys] select','test');
    await playNotes([144,60,90]);
    await page.evaluate(()=>{port.state='disconnected';access.dispatchEvent(new Event('statechange'));});
    assert.equal(await held.count(),0);
    await page.evaluate(()=>{port.state='connected';access.dispatchEvent(new Event('statechange'));});
    await page.evaluate(()=>{
      // Some drivers never resolve a redundant open on the live display port.
      if(port.connection!=='open'||!port.opens)throw Error('MIDI display never opened the input');
      window.openCount=port.opens;
      port.open=()=>new Promise(()=>{});
      const original=AM.soundfont.play;
      AM.soundfont.play=async(...args)=>{
        AM.soundfont.play=original;
        await original(...args);
        const {context,master}=AM.soundfont.engine;
        const meter=context.createAnalyser();
        master.connect(meter);
        const samples=new Float32Array(meter.fftSize);
        window.clickPeak=0;
        const read=setInterval(()=>{
          meter.getFloatTimeDomainData(samples);
          clickPeak=Math.max(clickPeak,...samples);
          if(clickPeak>.005||AM.soundfont.currentTime>3){
            clearInterval(read);master.disconnect(meter);
          }
        },15);
        const clicks=AM.midi.decode(args[0]).events.filter(e=>e.data[0]===(144|AM.midi.practiceCountChannel)&&e.data[2]>0).slice(4);
        const timer=setInterval(()=>{
          const target=clicks[0].t+.05;
          if(AM.soundfont.currentTime<target)return;
          port.onmidimessage({data:[144,45,70],timeStamp:performance.now()+(target-AM.soundfont.currentTime)*1000});
          port.onmidimessage({data:[128,45,0],timeStamp:performance.now()+150});
          clicks.shift();if(!clicks.length)clearInterval(timer);
        },5);
      };
    });
    async function measure(role,expected){
      const panel=page.locator('.device[data-role='+role+']');
      await panel.locator('.measure').click();
      await page.waitForFunction(role=>document.querySelector('[data-role='+role+'] .message').innerText.includes('Einzählen'),role);
      await panel.locator('.end').waitFor({state:'hidden'});
      assert(await panel.locator('.apply').isVisible(),await panel.innerText());
      assert.equal(await panel.locator('input').inputValue(),'0');
      await panel.locator('.apply').click();
      const measured=Number(await panel.locator('input').inputValue());
      console.log('Calibration',expected,measured);
      assert(Math.abs(measured-expected)<35,String(measured));
      await panel.locator('.reset').click();
    }
    await measure('keys',50);
    assert.equal(await page.evaluate(()=>port.opens),await page.evaluate(()=>openCount));
    assert.match(await page.innerText('.midi-status'),/Keyboard · Anschläge: 12/);
    assert(await page.evaluate(()=>clickPeak>.005),'MIDI calibration reaches the master output');
    await playNotes([144,69,100]);
    assert.deepEqual(await held.allTextContents(),['A4']);
    await playNotes([128,69,0]);
    await page.fill('[data-role=keys] input','25');
    await page.locator('[data-role=keys] input').blur();
    await page.reload();await page.waitForSelector('.device');
    assert.equal(await page.inputValue('[data-role=keys] select'),'test');
    assert.equal(await page.inputValue('[data-role=keys] input'),'25');
    // Two simultaneous sources. Opening MIDI must start both, with no tuner click.
    await page.goto(base+'/#/practice');await page.waitForSelector('.tracks');
    await page.evaluate(()=>{
      window.tracks=[];
      navigator.mediaDevices.enumerateDevices=async()=>['mic','line'].map(deviceId=>({kind:'audioinput',label:deviceId,deviceId}));
      navigator.mediaDevices.getUserMedia=async({audio})=>{
        const ctx=AM.audio.get(),tone=ctx.createOscillator(),dest=ctx.createMediaStreamDestination();
        const id=audio.deviceId.exact;
        tone.frequency.value=id==='mic'?220:110;
        tone.connect(dest);tone.start();
        window.tracks.push(dest.stream.getAudioTracks()[0]);
        return dest.stream;
      };
    });
    await page.goto(base+'/#/midi');
    const audio=page.locator('.device[data-role=guitar]');
    await page.waitForSelector('.tuner.in-tune');
    assert.match(await audio.locator('.tuner strong').innerText(),/A3 · 220/);
    await page.waitForFunction(()=>[...document.querySelectorAll('.meter i')].filter(e=>e.style.transform==='scaleX(1)').length===2);
    await page.locator('.meter').filter({hasText:'line'}).click();
    await page.waitForFunction(()=>document.querySelector('.tuner strong').textContent.includes('A2'));
    assert.match(await audio.locator('.tuner strong').innerText(),/A2 · 110\.0 Hz/);
    assert.equal(await audio.locator('select').inputValue(),'line');
    assert.equal(await page.evaluate(()=>window.tracks.length),2);
    await page.goto(base+'/#/practice/keys/0/rock/0x0000002A');
    await page.waitForSelector('#rep-evaluate');
    assert(await page.evaluate(()=>window.tracks.every(track=>track.readyState==='ended')));
    await page.check('#rep-evaluate');
    await page.uncheck('#rep-count');
    await page.evaluate(()=>{
      const sf=AM.soundfont;
      Object.defineProperty(sf,'currentTime',{get:()=>window.time||0});
      sf.play=async(_,options)=>{window.finish=options.onEnd;};
    });
    await page.click('[data-transport=practice]');
    await page.waitForSelector('[data-transport=practice][data-playing=playing]');
    await page.evaluate(()=>{
      const seq=AM.practicePlayer.current.sequence;
      for(const [t,p] of AM.performance.part(seq,'keys',0,seq.duration)){
        window.time=t+.025;
        port.onmidimessage({data:[144,p,70],timeStamp:performance.now()});
      }
      window.finish();
    });
    assert(await page.isVisible('#analysis .target .head'));
    assert(await page.isVisible('#analysis .played .head'));
    assert.match(await page.innerText('.rep-status'),/100 % Treffer · 100 % Timing · 0 ms/);
    const practiceNotes=await page.locator('#analysis .played .head').count();
    await page.reload();await page.click('#analysis-view');
    await page.waitForSelector('#analysis .analysis-run');
    assert.equal(await page.locator('#analysis .played .head').count(),practiceNotes);
    await page.goto(base+'/#/midi');
    await page.reload();await page.waitForSelector('.device');
    assert.equal(await audio.locator('select').inputValue(),'line');
    await page.goto(base+'/training/');await page.waitForSelector('#play:enabled');
    assert.equal(await page.innerText('#goal'),'0 / 2');
    const attempt=page.waitForRequest(r=>r.url().endsWith('/keys/attempt/'));
    await page.evaluate(()=>{
      const play=AM.soundfont.play;
      AM.soundfont.play=async(...args)=>{
        await play(...args);
        const song=AM.midi.decode(args[0]);
        const onset=song.events.filter(e=>e.data[0]===(144|AM.midi.practiceCountChannel)&&e.data[2]>0)[4].t;
        const timer=setInterval(()=>{
          if(AM.soundfont.currentTime<onset)return;
          clearInterval(timer);
          const timeStamp=performance.now()+(onset-AM.soundfont.currentTime)*1000+25;
          port.onmidimessage({data:[144,45,70],timeStamp});
          port.onmidimessage({data:[128,45,0],timeStamp:timeStamp+500/.7});
        },5);
      };
    });
    await page.click('#play');await page.waitForSelector('#next');
    const attemptData=(await attempt).postDataJSON();
    assert.equal(attemptData.correction,25);
    assert(!('performanceTicks' in attemptData));
    assert(await page.isVisible('#analysis .target .head'));
    assert(await page.isVisible('#analysis .played .head'));
    await page.context().grantPermissions(['clipboard-write','clipboard-read'],{origin:base});
    await page.click('#analysis .played .head');
    assert.match(await page.innerText('#analysis output'),/A2 .*Einsatz .*ms/);
    await page.click('#analysis .copy-csv');
    const csv=await page.evaluate(()=>navigator.clipboard.readText());
    // The browser and audio clocks can advance between dispatch and capture.
    // Check the CSV against the exact take sent to Django, including both offsets.
    const [[onset,pitch,duration]]=attemptData.take;
    assert.equal(pitch,45);
    const startMs=Math.round(onset*1000),endMs=Math.round((onset+duration-.5/.7)*1000);
    assert(Math.abs(startMs)<12&&Math.abs(endMs)<12, csv);
    assert.deepEqual(csv.split(/\r?\n/),[
      'Takt,Soll,Ist,Einsatz (ms),Ende (ms),Wertung (%),Status,Gesamt (%)',
      `1,A2,A2,${startMs},${endMs},100,Gespielt,100`
    ]);
    assert.match(await page.innerText('#report'),/^100 %/);
    assert.match(await page.innerText('#report'),/Distinction/);
    assert.equal(await page.locator('#report .award').count(),1);
    const retry=page.waitForRequest(r=>r.url().endsWith('/keys/attempt/'));
    await page.click('#retry');
    await page.waitForSelector('#next');
    assert.equal((await retry).postDataJSON().retry,true);
    assert.match(await page.innerText('#tempo'),/70 %/);
    assert.match(await page.innerText('#report'),/^100 %/);
    await page.click('#analysis .copy-csv');
    await page.waitForFunction(()=>document.querySelector('.copy-csv').textContent.includes('✓'));
    const retryCsv=await page.evaluate(()=>navigator.clipboard.readText());
    await page.reload();await page.waitForSelector('#play:enabled');
    assert.match(await page.innerText('#stats'),/2 Versuche · 0:[0-9]{2} Spielzeit/);
    await page.click('[data-view=course]');
    assert.equal(await page.locator('#path .entry .award').count(),7);
    assert.match(await page.innerText('#path'),/Pass ab 65 %.*Merit ab 75 %.*Distinction ab 85 %/);
    await page.click('[data-view=profile]');
    assert.match(await page.innerText('#profile'),/100 %/);
    await page.click('[data-view=today]');
    // The successful retry confirmed the passage, so transfer now comes first.
    assert.equal(await page.innerText('#goal'),'1 / 2');
    assert.match(await page.innerText('#kind'),/Transfer/i);
    await page.click('[data-queue="1"]');await page.waitForSelector('#play:enabled');
    assert.match(await page.innerText('#tempo'),/85 %/);
    await page.click('#analysis-view');
    assert.match(await page.innerText('#analysis .analysis-run'),/Bestwert .*100 % .*70 %/);
    await page.click('#analysis .copy-csv');
    await page.waitForFunction(()=>document.querySelector('.copy-csv').textContent.includes('✓'));
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),retryCsv);
    await page.click('[data-queue="0"]');await page.waitForSelector('#play:enabled');
    assert.match(await page.innerText('#kind'),/Transfer/i);
    assert.equal(await page.innerText('#title'),'Eight');
    assert.equal(await page.innerText('#position'),'Takt 1–4');
    await page.setViewportSize({width:390,height:844});
    await page.click('[data-view=course]');
    assert.equal(await page.locator('#rows .entry').count(),2);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const entry=page.locator('#rows .entry').filter({hasText:'Eight'});
    await entry.getByRole('button',{name:'Ganzes Stück',exact:true}).click();
    await page.waitForSelector('#play:enabled');
    assert.equal(await page.innerText('#position'),'Ganzes Stück');
    assert.match(await page.innerText('#tempo'),/100 %/);
    assert.equal(await page.locator('#rep-scores .scorewrap').count(),2);
    await page.click('[data-view=course]');
    await entry.getByRole('button',{name:'Passage',exact:true}).click();
    await page.waitForSelector('#play:enabled');
    assert.equal(await page.innerText('#position'),'Takt 1–4');
    assert.equal(await page.locator('#rep-scores .scorewrap').count(),1);
    await page.setViewportSize({width:1280,height:800});
    // A completed session is reconstructed from saved runs on reload.
    execFileSync(python,['backend/manage.py','shell','-c',`
from trainer.models import Attempt
a = Attempt.objects.filter(role='keys').first()
for start in (0, 4):
    for _ in range(2):
        Attempt.objects.create(user=a.user, role=a.role, piece=a.piece, score=95,
            task=dict(a.task, start=start, end=start+4, whole=False), result=a.result)
`],{env});
    await page.reload();await page.waitForSelector('#play:enabled');
    assert.equal(await page.innerText('#goal'),'Erreicht ✓');
    assert.match(await page.innerText('#guidance'),/Einheit abgeschlossen/);
    assert.equal(await page.innerText('#queue-title'),'Freiwillig weiterspielen');
    await page.click('[data-role=guitar]');await page.waitForSelector('#play:enabled');
    assert.equal(await page.innerText('#goal'),'0 / 2');
    await page.waitForSelector('#rep-scores .score .head');
    assert.equal(await page.locator('#rep-scores .score .staff').count(),5);
    const mockAudio=()=>{
      navigator.mediaDevices.getUserMedia=async()=>{
        const ctx=AM.audio.get(),dest=ctx.createMediaStreamDestination();
        const tone=ctx.createOscillator(),gain=ctx.createGain();
        tone.frequency.value=110;gain.gain.value=0;
        tone.connect(gain).connect(dest);tone.start();
        const play=AM.soundfont.play;
        AM.soundfont.play=async(...args)=>{
          await play(...args);
          const events=AM.midi.decode(args[0]).events.filter(e=>e.data[0]===(144|AM.midi.practiceCountChannel)&&e.data[2]>0);
          // Schedule from the live count-in, independently of the trainer's
          // recording origin. The prior song may still be visible at load.
          setTimeout(()=>{
            const time=ctx.currentTime+events[4].t-AM.soundfont.currentTime;
            AM.soundfont.play=play;
            if(events.length===16){
              for(let i=0;i<12;i++){
                gain.gain.setValueAtTime(.35,time+i*.75+.06);
                gain.gain.setValueAtTime(0,time+i*.75+.3);
              }
              return;
            }
            gain.gain.setValueAtTime(.35,time);
            gain.gain.setValueAtTime(0,time+.25);
          },200);
        };
        return dest.stream;
      };
    };
    await page.goto(base+'/#/midi');await page.waitForSelector('.device');
    await page.evaluate(mockAudio);
    await measure('guitar',60);
    await page.goto(base+'/training/');await page.waitForSelector('#play:enabled');
    await page.evaluate(mockAudio);
    await page.click('#play');await page.waitForSelector('#next').catch(async e=>{console.error(errors,await page.innerText('#feedback'),await page.innerText('#notice'));throw e;});
    assert.match(await page.innerText('#report'),/100 % Treffer/,await page.innerText('#feedback'));
    await page.click('.account button');await email.waitFor();
    const replay=await page.request.post(base+'/training/login/',{
      form:{challenge,code,csrfmiddlewaretoken:await page.inputValue('[name=csrfmiddlewaretoken]')}
    });
    assert.equal(replay.status(),400);
    assert.equal(await page.locator('[type=password]').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS public generator, email OTP, single use, MIDI, resume, full pieces and passages, audio input, logout');
  }finally{
    await browser?.close();server?.kill();
    fs.rmSync(root,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
