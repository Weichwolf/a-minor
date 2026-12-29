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
    const {midi}=require('./practice-fixture.cjs')();
    const sample=midi.notes([{midi:45,velocity:70,t:0,dur:.5}],1);
    fs.writeFileSync(path.join(root,'Test.mid'),sample);
    for(const cmd of ['migrate','scan_music'])execFileSync(python,['manage.py',cmd],{env});
    execFileSync(python,['manage.py','allow_email','test@example.test'],{env});
    server=spawn(python,['-m','gunicorn','trainer.wsgi:application','--bind','127.0.0.1:0'],{env});
    const base=await new Promise((resolve,reject)=>{
      server.on('error',reject);server.on('exit',()=>reject(Error('Server ended')));
      server.stderr.on('data',data=>{
        const match=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);
        if(match)resolve(match[0]);
      });
    });
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',
      args:['--no-sandbox','--disable-audio-output']});
    const page=await browser.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      const port={state:'connected',open:async()=>{}};
      Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>({inputs:new Map([['test',port]])})});
      window.port=port;
    });
    await page.goto(base+'/#/practice');await page.waitForSelector('.tracks');
    const navigation=async()=>page.locator('.top .links a').allTextContents();
    const links=await navigation();
    assert.deepEqual(links,['Login','Theorie','Praxis','Griffbrett','MIDI','Bookmarks']);
    await page.setViewportSize({width:320,height:740});
    for(const route of ['practice','theory','fretboard','midi','bookmarks','practice/keys','credits']){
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
    await page.waitForSelector('#play:enabled');
    await page.waitForSelector('#rep-scores .score .head');
    assert.equal(await page.locator('#rep-scores .score .staff').count(),10);
    assert.equal(await page.locator('#rep-scores .current-bar').count(),1);
    await page.click('#roll-view');
    assert(await page.isVisible('#roll'));
    await page.click('#staff-view');
    assert(await page.isVisible('#rep-scores .score'));
    await page.evaluate(()=>{
      const original=AM.soundfont.play;
      AM.soundfont.play=async(...args)=>{
        AM.soundfont.play=original;
        await original(...args);
        const clicks=AM.midi.decode(args[0]).events.filter(e=>e.data[0]===153&&e.data[2]>0).slice(4);
        const timer=setInterval(()=>{
          const target=clicks[0].t+.05;
          if(AM.soundfont.currentTime<target)return;
          port.onmidimessage({data:[144,45,70],timeStamp:performance.now()+(target-AM.soundfont.currentTime)*1000});
          clicks.shift();if(!clicks.length)clearInterval(timer);
        },5);
      };
    });
    async function measure(expected){
      await page.click('#setup');
      await page.click('#measure-latency');
      await page.waitForFunction(()=>document.querySelector('#measurement').textContent.length>0);
      assert(await page.isVisible('#apply-latency'),await page.innerText('#measurement'));
      assert.equal(await page.innerText('#goal'),'0 / 6');
      assert.equal(await page.inputValue('#latency'),'0');
      await page.click('#apply-latency');
      const measured=Number(await page.inputValue('#latency'));console.log('Calibration',expected,measured);
      assert(Math.abs(measured-expected)<35,String(measured));
      await page.click('#reset-latency');
      await page.click('#setup');
    }
    await measure(50);
    assert.equal(await page.locator('#auto-latency').count(),0);
    await page.evaluate(()=>{
      const key='trainer-timing:'+document.querySelector('#board').dataset.user+':keys:device:default';
      localStorage.setItem(key,JSON.stringify({base:25,value:45,auto:true,history:[]}));
    });
    await page.reload();await page.waitForSelector('#play:enabled');
    assert.equal(await page.inputValue('#latency'),'25');
    const attempt=page.waitForRequest(r=>r.url().endsWith('/keys/attempt/'));
    await page.evaluate(()=>{
      const play=AM.soundfont.play;
      AM.soundfont.play=async(...args)=>{
        await play(...args);
        const song=AM.midi.decode(args[0]);
        const onset=song.events.filter(e=>e.data[0]===153&&e.data[2]>0)[4].t;
        const timer=setInterval(()=>{
          if(AM.soundfont.currentTime<onset)return;
          clearInterval(timer);
          port.onmidimessage({data:[144,45,70],timeStamp:performance.now()});
        },5);
      };
    });
    await page.click('#play');await page.waitForSelector('#next');
    assert.equal((await attempt).postDataJSON().correction,25);
    assert.match(await page.innerText('#report'),/^100 %/);
    await page.reload();await page.waitForSelector('#play:enabled');
    assert.equal(await page.innerText('#goal'),'1 / 6');
    assert.match(await page.innerText('#tempo'),/85 %/);
    await page.click('[data-queue="1"]');await page.waitForSelector('#play:enabled');
    assert.match(await page.innerText('#kind'),/Generator/i);
    await page.waitForSelector('#rep-scores .score .chord');
    await page.setViewportSize({width:390,height:844});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.setViewportSize({width:1280,height:800});
    await page.click('[data-role=guitar]');await page.waitForSelector('#play:enabled');
    assert.equal(await page.innerText('#goal'),'0 / 6');
    await page.waitForSelector('#rep-scores .score .head');
    assert.equal(await page.locator('#rep-scores .score .staff').count(),5);
    await page.evaluate(()=>{
      navigator.mediaDevices.getUserMedia=async()=>{
        const ctx=AM.audio.get(),dest=ctx.createMediaStreamDestination();
        const tone=ctx.createOscillator(),gain=ctx.createGain();
        tone.frequency.value=110;gain.gain.value=0;
        tone.connect(gain).connect(dest);tone.start();
        const play=AM.soundfont.play;
        AM.soundfont.play=async(...args)=>{
          await play(...args);
          const events=AM.midi.decode(args[0]).events.filter(e=>e.data[0]===153&&e.data[2]>0);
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
    });
    await measure(60);
    await page.click('#play');await page.waitForSelector('#next').catch(async e=>{console.error(errors,await page.innerText('#feedback'),await page.innerText('#notice'));throw e;});
    assert.match(await page.innerText('#report'),/100 % Treffer/,await page.innerText('#feedback'));
    await page.click('.account button');await email.waitFor();
    const replay=await page.request.post(base+'/training/login/',{
      form:{challenge,code,csrfmiddlewaretoken:await page.inputValue('[name=csrfmiddlewaretoken]')}
    });
    assert.equal(replay.status(),400);
    assert.equal(await page.locator('[type=password]').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS public generator, email OTP, single use, MIDI, resume, targeted generator, audio input, logout');
  }finally{
    await browser?.close();server?.kill();
    fs.rmSync(root,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
