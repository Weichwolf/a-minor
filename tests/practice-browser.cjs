const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async(browser,base)=>{
 const context=await browser.newContext({viewport:{width:1920,height:1200}}),page=await context.newPage(),errors=[],pdfRequests=[];let popups=0;
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('/assets/vendor/pdfmake/'))pdfRequests.push(r.url());});
 page.on('dialog',async d=>{errors.push('Unexpected '+d.type());await d.dismiss();});context.on('page',()=>popups++);
 const ready=()=>page.waitForSelector('#repertoire-piece[data-ready]');
 const go=async(instrument,grade,seed,style='rock')=>{await page.goto(base+`/#/practice/${instrument}/${grade}/${style}/${seed}`);await ready();};
 try{
  await page.addInitScript(()=>{
   window.printCalls=0;window.popupCalls=0;window.print=()=>{printCalls++;};window.open=()=>{popupCalls++;return null;};window.sent=[];
   window.ports=new Map(['band','drums'].map(id=>[id,{id,name:id,manufacturer:'test',state:localStorage.getItem('test-midi-offline')===id?'disconnected':'connected',send:(data,t)=>sent.push({id,data:[...data],t}),clear:()=>sent.push({id,clear:true})}]));
   window.access={outputs:ports};Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>access});
  });
  await page.goto(base+'/#/practice');await page.waitForSelector('.tracks');assert.equal(await page.locator('.track').count(),4);
  assert.deepEqual(await page.locator('nav.top a:not(.brand)').allTextContents(),['Theorie','Praxis','Griffbrett','MIDI','Bookmarks']);
  await page.locator('.track[href="#/practice/keys"]').click();await ready();assert.equal(await page.inputValue('#rep-arrangement'),'solo');
  const stylesByGrade=await page.evaluate(()=>AM.practiceComposer.profiles.map(p=>p.styles));
  for(const language of ['de','en']){
   await page.selectOption('#language',language);
   for(const instrument of ['guitar','keys','bass','drums'])for(let grade=0;grade<6;grade++)for(const style of stylesByGrade[grade]){
    await go(instrument,grade,100+grade,style);
    assert.equal(await page.locator('.rep-player [data-transport]').count(),2);
    const p=await page.evaluate(()=>AM.repertoire.current.piece),unique=p.sections.filter((s,i,ss)=>ss.findIndex(x=>x.name===s.name)===i);
    assert.equal(await page.locator('.rep-section').count(),unique.length);
    const rowStarts=[];let first=1;for(const {bars} of unique){for(let i=0;i<bars.length;i+=4)rowStarts.push(String(first+i));first+=bars.length;}
    assert.deepEqual(await page.locator('.rep-section .measure').allTextContents(),rowStarts);
    assert.deepEqual(await page.locator('.rep-section .section').allTextContents(),unique.map(s=>s.name));
    assert.deepEqual(await page.locator('#rep-section option').evaluateAll(es=>es.slice(1).map(e=>e.value)),unique.map(s=>String(p.sections.findIndex(x=>x.name===s.name))));
    assert(!/undefined|NaN/.test(await page.locator('main').innerText()));assert.equal(await page.locator('[data-done],form[data-log],.check,.rep-log,[data-aid],.practice-info').count(),0);
    const level=language==='de'?'Stufe':'Level';
    assert.deepEqual(await page.locator('#practice-grade option').allTextContents(),Array.from({length:6},(_,i)=>level+' '+i));
    assert.equal(await page.locator('#practice-grade').evaluate(e=>e.parentElement.firstChild.textContent.trim()),level);
    assert((await page.locator('h1').innerText()).includes(level+' '+grade));assert((await page.locator('.sheet .lead').innerText()).includes(p.time));
    assert(!/\bGrade\b/.test(await page.locator('main').innerText()));
    assert.equal(await page.locator('.practice-description').count(),1);assert.equal(await page.locator('#practice-grade option').count(),6);assert.equal(await page.locator('#practice-style option').count(),7);assert.equal(await page.locator('#practice-style option:enabled').count(),stylesByGrade[grade].length);assert.equal(await page.inputValue('#practice-style'),style);assert.equal(p.style,style);
    const id='0x'+(100+grade).toString(16).padStart(8,'0').toUpperCase();assert.equal(new URL(page.url()).hash.split('/').at(-1),id);assert((await page.title()).includes(id));
    assert(await page.locator('#practice-controls').evaluate(e=>!!e.closest('.rep-player')&&e.previousElementSibling?.querySelector('a')?.getAttribute('href')==='#/midi'));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
  }
  await page.selectOption('#language','de');
  await go('keys',4,31,'progressive');
  assert(await page.locator('.rep-section svg.score').first().evaluate(svg=>{
   const number=svg.querySelector('.measure'),staff=svg.querySelector('.staff'),letter=svg.querySelector('.section'),chord=svg.querySelector('.chord');
   return number.getBBox().x+number.getBBox().width<=staff.x1.baseVal.value&&
    staff.y1.baseVal.value-number.y.baseVal.getItem(0).value===4&&
    letter.y.baseVal.getItem(0).value===chord.y.baseVal.getItem(0).value&&
    getComputedStyle(svg.closest('.rep-section')).borderTopStyle==='none';
  }),'row-start number is above the first staff line and the section letter sits with the chords');
  const edges=await page.locator('.rep-section svg.score').evaluateAll(rows=>rows.map(svg=>{
   const x=Math.max(...Array.from(svg.querySelectorAll('line.bar'),bar=>bar.x2.baseVal.value));
   return new DOMPoint(x,0).matrixTransform(svg.getScreenCTM()).x;
  }));
  assert(edges.length>1&&Math.max(...edges)-Math.min(...edges)<1,'practice rows share the same right barline');
  await page.selectOption('#practice-grade','3');await page.waitForFunction(()=>AM.repertoire.current?.piece.grade===3);await ready();
  assert.equal(await page.inputValue('#practice-style'),'rock');assert.match(await page.locator('#practice-style option[value=progressive]').innerText(),/ab Stufe 4/);assert(await page.locator('#practice-style option[value=progressive]').evaluate(e=>e.disabled));
  await go('keys',0,31,'blues');assert.equal(await page.inputValue('#practice-style'),'rock');assert(new URL(page.url()).hash.includes('/0/rock/'));
  await page.evaluate(()=>{const p=AM.practiceComposer.generate(0,91,'rock').piece;p.generatorVersion=3;p.style=p.requestedStyle='gothic';p.id='practice-0-gothic-91';p.title='Stück · Gothic · Grade 0 · 0x0000005B';delete p.harmonyScale;AM.bookmarks.toggle(p,'keys',AM.practice.link('keys',0,91,'gothic'));window.legacyNotes=JSON.stringify(p.sections);});
  await page.goto(base+'/#/bookmarks');await page.waitForSelector('.bookmark-card');
  assert((await page.locator('.bookmark-card').innerText()).includes('Stufe 0'));assert(!/\bGrade\b/.test(await page.locator('.bookmark-card').innerText()));
  assert((await page.evaluate(()=>AM.bookmarks.all()[0].piece.title)).includes('Grade 0'),'stored snapshot retains its original title');
  await page.goto(base+'/#/practice/keys/0/gothic/91');await ready();assert.equal(await page.inputValue('#practice-style'),'gothic');assert.equal(await page.evaluate(()=>JSON.stringify(AM.repertoire.current.piece.sections)===legacyNotes),true);
  await page.click('#practice-new');await page.waitForFunction(()=>AM.repertoire.current?.piece.style==='rock');await ready();await page.evaluate(()=>AM.bookmarks.remove('practice-0-gothic-91:keys'));
  assert.equal(pdfRequests.length,0,'PDF assets stay unloaded until a PDF is requested');
  await go('keys',5,2);
  const brackets=await page.evaluate(()=>{
   const svg=[...document.querySelectorAll('svg.score')].find(el=>el.querySelectorAll('.tuplet-number').length===6);
   const staff=[...svg.querySelectorAll('.staff')].map(el=>el.getBoundingClientRect());
   const labels=[...svg.querySelectorAll('.tuplet-number')].map(el=>el.getBoundingClientRect());
   return [labels.filter(b=>b.bottom<staff[0].top).length,labels.filter(b=>b.top>staff.at(-1).bottom).length];
  });
  assert.deepEqual(brackets,[3,3],'both hands have separate triplet labels outside the grand staff');
  const downloadTriplets=page.waitForEvent('download');
  await page.click('#rep-pdf');
  const triplets=await downloadTriplets;
  await triplets.saveAs('test-results/practice-triplets.pdf');
  assert.equal((fs.readFileSync(await triplets.path(),'latin1').match(/\/Type\s*\/Page\b/g)||[]).length,1);
  for(const [grade,seed] of [[1,11],[3,11],[5,6],[5,11]]){
   await go('keys',grade,seed,'blues');await page.click('.sheet summary');assert((await page.locator('.practice-description').innerText()).includes('12-Takt-Blues'));
   const pending=page.waitForEvent('download');await page.click('#rep-pdf');const file=await pending,pdf=fs.readFileSync(await file.path());assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,1);await file.saveAs(`test-results/practice-blues-grade${grade}-seed${seed}.pdf`);
  }
  await go('keys',3,17);
  const original=await page.evaluate(()=>({url:location.hash,bytes:[...AM.repertoire.current.bytes],id:AM.repertoire.current.piece.id}));
  await page.click('#piece-bookmark');assert.equal(await page.getAttribute('#piece-bookmark','aria-pressed'),'true');
  await page.reload();await ready();assert.deepEqual(await page.evaluate(()=>[...AM.repertoire.current.bytes]),original.bytes);assert.equal(await page.getAttribute('#piece-bookmark','aria-pressed'),'true');
  await page.selectOption('#rep-part',await page.locator('#rep-part option').first().getAttribute('value'));await ready();assert.deepEqual(await page.evaluate(()=>[...AM.repertoire.current.bytes]),original.bytes);assert.equal(await page.getAttribute('#piece-bookmark','aria-pressed'),'false','bookmarks are per instrument');
  await page.goto(base+'/#/bookmarks');await page.waitForSelector('.bookmark-card');await page.click('.bookmark-card summary');
  await page.fill('.bookmark-edit [name=name]','Groovegefühl');await page.fill('.bookmark-edit [name=note]','<img src=x onerror=alert(1)> Schöner Bass\n=SUM(1,2)');await page.click('.bookmark-edit button');
  await page.waitForFunction(()=>document.querySelector('.bookmark-open')?.textContent==='Groovegefühl');assert.equal(await page.locator('.bookmark-card img,.bookmark-card script').count(),0);
  const saved=await page.evaluate(()=>AM.bookmarks.all());
  const jsonDownload=page.waitForEvent('download');await page.click('#bookmarks-json');const jsonFile=await jsonDownload,backup=fs.readFileSync(await jsonFile.path());
  assert.equal(JSON.parse(backup).bookmarks[0].piece.sections.length,saved[0].piece.sections.length);assert(JSON.parse(backup).bookmarks[0].analysis.progressions.length);
  const csvDownload=page.waitForEvent('download');await page.click('#bookmarks-csv');const csvFile=await csvDownload;assert(fs.readFileSync(await csvFile.path(),'utf8').includes('Schöner Bass'));
  const fresh=await browser.newContext(),other=await fresh.newPage();await other.goto(base+'/#/bookmarks');await other.waitForSelector('#bookmarks-import',{state:'attached'});
  await other.setInputFiles('#bookmarks-import',{name:'backup.json',mimeType:'application/json',buffer:backup});await other.waitForSelector('.bookmark-card');assert.deepEqual(await other.evaluate(()=>AM.bookmarks.all()),saved);
  await other.setInputFiles('#bookmarks-import',{name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"schema":"wrong"}')});await other.waitForFunction(()=>document.querySelector('#bookmarks-status').textContent.includes('JSON'));assert.deepEqual(await other.evaluate(()=>AM.bookmarks.all()),saved);
  await other.evaluate(()=>AM.practiceComposer.generate=()=>{throw Error('Generator changed');});await other.click('.bookmark-open');await other.waitForSelector('#repertoire-piece[data-ready]');assert.deepEqual(await other.evaluate(()=>[...AM.repertoire.current.bytes]),original.bytes,'saved score opens without regenerating');await other.selectOption('#rep-part',await other.locator('#rep-part option').first().getAttribute('value'));await other.waitForFunction(()=>AM.repertoire.current?.instrument==='guitar'&&document.querySelector('#repertoire-piece[data-ready]'));assert.deepEqual(await other.evaluate(()=>[...AM.repertoire.current.bytes]),original.bytes,'switching instruments preserves the complete saved composition');await fresh.close();
  await page.click('.bookmark-open');await ready();await page.click('#practice-new');
  await page.waitForFunction(id=>{
    const piece=AM.repertoire.current?.piece;
    return piece&&piece.id!==id&&document.querySelector('#repertoire-piece[data-ready]');
  },original.id);
  assert.equal(await page.getAttribute('#piece-bookmark','aria-pressed'),'false');
  await page.selectOption('#practice-style','rock');await page.waitForFunction(()=>AM.repertoire.current?.piece.requestedStyle==='rock');await ready();await page.selectOption('#practice-grade','5');await page.waitForFunction(()=>AM.repertoire.current?.piece.grade===5);await ready();
  await page.reload();await ready();assert.equal(await page.inputValue('#practice-style'),'rock');assert.equal(await page.inputValue('#practice-grade'),'5');
  await page.goto(base+'/#/midi');await page.waitForSelector('#connect');await page.click('#connect');await page.selectOption('#output','band');await page.selectOption('[data-midi-route="9"]','drums');await page.selectOption('[data-midi-route="3"]','band');
  await page.reload();await page.waitForFunction(()=>AM.audio.out.port?.id==='band');assert.equal(await page.inputValue('#output'),'band');assert.equal(await page.inputValue('[data-midi-route="9"]'),'drums');
  await page.evaluate(()=>localStorage.setItem('test-midi-offline','drums'));await page.reload();await page.waitForFunction(()=>AM.audio.out.port?.id==='band');assert.equal(await page.inputValue('[data-midi-route="9"]'),'drums');assert.match(await page.locator('[data-midi-route="9"] option:checked').innerText(),/getrennt/);
  await page.evaluate(()=>{ports.get('drums').state='connected';access.onstatechange();localStorage.removeItem('test-midi-offline');});
  for(const instrument of ['guitar','keys','bass','drums']){
   await go(instrument,0,321);await page.selectOption('#rep-output','midi');await page.selectOption('#rep-arrangement','band');await page.uncheck('#rep-count');await page.evaluate(()=>sent=[]);await page.locator('[data-transport=practice]').click();await page.waitForTimeout(250);
   const sent=await page.evaluate(()=>window.sent),own=({guitar:6,keys:3,bass:5,drums:9})[instrument],otherCh=instrument==='guitar'?3:6;
   assert(!sent.some(e=>e.data?.[0]===(144|own)));assert(sent.some(e=>e.data?.[0]===(144|otherCh)));if(instrument!=='drums')assert(sent.some(e=>e.id==='drums'&&e.data?.[0]===153));
   await page.locator('[data-transport=practice]').click();assert((await page.evaluate(()=>window.sent)).some(e=>e.data?.[1]===120));
  }
  await go('keys',2,42);assert.equal(await page.inputValue('#rep-output'),'midi');await page.selectOption('#rep-arrangement','solo');await page.check('#rep-count');await page.evaluate(()=>sent=[]);await page.locator('[data-transport=listen]').click();await page.waitForTimeout(150);
  assert((await page.evaluate(()=>sent)).some(e=>e.data?.[0]===153&&e.data[1]===37),'solo retains audible count-in');await page.locator('[data-transport=listen]').click();await page.uncheck('#rep-count');await page.evaluate(()=>sent=[]);await page.locator('[data-transport=listen]').click();await page.waitForTimeout(150);
  assert((await page.evaluate(()=>sent)).filter(e=>e.data?.[0]>>4===9&&e.data[2]>0).every(e=>e.data[0]===147),'solo plays only the selected instrument');await page.locator('[data-transport=listen]').click();
  const master=async value=>page.locator('#rep-master').evaluate((input,value)=>{input.value=value;input.dispatchEvent(new Event('input'));},value);
  await master(25);await page.reload();await ready();assert.equal(await page.inputValue('#rep-master'),'25');
  await page.evaluate(()=>sent=[]);await page.locator('[data-transport=listen]').click();
  await page.waitForFunction(()=>sent.some(e=>e.data?.[0]===179&&e.data[1]===11&&e.data[2]===64));
  await page.locator('[data-transport=listen]').click();
  await page.selectOption('#rep-output','browser');await page.selectOption('#rep-arrangement','band');await page.locator('[data-transport=listen]').click();await page.waitForFunction(()=>document.querySelector('[data-transport=listen]').dataset.playing==='playing');assert.equal(await page.locator('.rep-status').innerText(),'');
  await page.waitForFunction(()=>AM.soundfont.engine.master.gain.value===.25);
  await master(0);await page.waitForFunction(()=>AM.soundfont.engine.master.gain.value<.001);
  assert.equal(await page.inputValue('[data-mix="3"]'),'100');
  await master(100);await page.waitForFunction(()=>AM.soundfont.engine.master.gain.value>.999);
  await page.locator('[data-transport=listen]').click();assert.equal(await page.locator('[data-transport=listen]').innerText(),'▶ Anhören');
  await go('keys',4,5,'progressive');await page.uncheck('#rep-count');
  await page.evaluate(()=>{window.originals={play:AM.soundfont.play,stop:AM.soundfont.stop,time:Object.getOwnPropertyDescriptor(AM.soundfont,'currentTime')};window.testPosition=0;AM.soundfont.play=async bytes=>{window.playedSequence=AM.midi.decode(bytes);};AM.soundfont.stop=()=>{};Object.defineProperty(AM.soundfont,'currentTime',{configurable:true,get:()=>testPosition});});
  await page.locator('[data-transport=listen]').click();await page.waitForFunction(()=>document.querySelector('[data-transport=listen]').dataset.playing==='playing');
  await page.evaluate(()=>window.listenButton=document.querySelector('[data-transport=listen]'));
  await page.setViewportSize({width:390,height:844});await page.waitForSelector('.rep-player [data-transport=listen]');
  assert(await page.evaluate(()=>listenButton===document.querySelector('[data-transport=listen]')&&listenButton.dataset.playing==='playing'));
  await page.evaluate(()=>{
   const {markers}=AM.repertoire.current.sequence;
   testPosition=markers[1].t+(markers[2].t-markers[1].t)*.4;
  });
  await page.waitForFunction(()=>document.querySelector('.playing-row .svg')?.scrollLeft>0);
  await page.evaluate(()=>{
   const {markers}=AM.repertoire.current.sequence;
   testPosition=markers[1].t+(markers[2].t-markers[1].t)*.55;
  });
  await page.waitForFunction(()=>document.querySelector('.rep-section.current .scorewrap:nth-child(2).playing-row .svg')?.scrollLeft===0);
  await page.setViewportSize({width:1920,height:1200});await page.waitForSelector('.rep-player [data-transport=listen]');
  assert(await page.evaluate(()=>listenButton===document.querySelector('[data-transport=listen]')&&listenButton.dataset.playing==='playing'));
  await page.setViewportSize({width:1280,height:540});
  await page.evaluate(()=>testPosition=AM.repertoire.current.sequence.duration-.1);
  await page.waitForFunction(()=>document.querySelector('#rep-scores').scrollTop>0);
  await page.evaluate(()=>testPosition=0);
  await page.waitForFunction(()=>document.querySelector('#rep-scores').scrollTop<10&&document.querySelector('.scorewrap').classList.contains('playing-row'));
  for(const marker of await page.evaluate(()=>AM.repertoire.current.sequence.markers)){
   await page.evaluate(t=>testPosition=t,marker.t+.05);await page.waitForFunction(label=>document.querySelectorAll('.rep-section.current').length===1&&document.querySelector('.rep-section.current').getAttribute('aria-label')===label,marker.label);
  }
  await page.locator('[data-transport=listen]').click();assert.equal(await page.locator('.playing-row').count(),0);await page.evaluate(()=>{AM.soundfont.play=originals.play;AM.soundfont.stop=originals.stop;Object.defineProperty(AM.soundfont,'currentTime',originals.time);});
  const midiDownload=page.waitForEvent('download');await page.locator('.rep-downloads a[download]').click();const midiFile=await midiDownload;assert.equal(fs.readFileSync(await midiFile.path()).subarray(0,4).toString(),'MThd');
  await page.setViewportSize({width:390,height:844});
  for(const instrument of ['guitar','keys','bass','drums'])for(let grade=0;grade<6;grade++){
   await go(instrument,grade,900+grade,'progressive');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   assert.equal(await page.locator('.rep-player [data-transport]').count(),2);assert.equal(await page.locator('nav.top [data-transport]').count(),0);
   assert((await page.locator('.rep-section svg.score').evaluateAll(es=>es.map(e=>Number(e.dataset.to)-Number(e.dataset.from)+1))).every(n=>n>0&&n<=4));
  }
  await page.screenshot({path:'test-results/practice-mobile.png',fullPage:true});assert(pdfRequests.length>0,'blues PDF checks loaded the PDF assets');
  await page.reload();await ready();await page.route('**/assets/vendor/pdfmake/pdfmake.min.js',r=>r.abort());await page.click('#rep-pdf');await page.waitForFunction(()=>!document.querySelector('#rep-pdf').disabled&&document.querySelector('.rep-status').textContent.includes('Bitte erneut versuchen'));await page.unroute('**/assets/vendor/pdfmake/pdfmake.min.js');
  await page.setViewportSize({width:1920,height:1200});
  for(const language of ['de','en']){
   await page.selectOption('#language',language);
   for(const instrument of ['guitar','keys','bass','drums'])for(let grade=0;grade<6;grade++){
    await go(instrument,grade,900+grade,grade%2?'rock':'progressive');const pending=page.waitForEvent('download');await page.click('#rep-pdf');const file=await pending;await file.saveAs(`test-results/practice-${instrument}-grade${grade}-${language}.pdf`);
    assert(file.suggestedFilename().includes(new URL(page.url()).hash.split('/').at(-1)));const pdf=fs.readFileSync(await file.path());assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,1,'variable form fits one page');
    assert.deepEqual(await page.evaluate(()=>({print:printCalls,popups:popupCalls})),{print:0,popups:0});
   }
  }
  await go('keys',5,11);await page.screenshot({path:'test-results/practice-desktop.png',fullPage:true});assert.equal(popups,0);assert.deepEqual(errors,[]);
  for(const width of [1920,900,601]){
   await page.setViewportSize({width,height:900});await page.waitForSelector('.rep-player [data-transport=listen]');
   assert(await page.evaluate(()=>{
    const controls=document.querySelector('.rep-player').getBoundingClientRect(),sheet=document.querySelector('.sheet').getBoundingClientRect();
    return (innerWidth>800?controls.right<=sheet.left:controls.bottom<=sheet.top)&&document.documentElement.scrollWidth<=innerWidth;
   }),'controls beside the sheet or above it on narrow screens');
  }
  await page.goto(base+'/#/theory');await page.waitForSelector('.toc');
  for(const width of [390,1920]){await page.setViewportSize({width,height:900});assert.equal(await page.locator('nav.top [data-transport]').count(),0);}
  console.log('PASS 240 available style/grade/instrument/language combinations, grade-dependent styles and legacy scores, four blues PDFs, immutable bookmarks with JSON/CSV backup and import, MIDI persistence/reconnect, solo/band playback, variable forms, four-bar rows and 48 single-page direct PDF downloads');
 }finally{await context.close();}
};
