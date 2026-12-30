const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {spawn} = require('node:child_process');
let base;
const server = spawn('python3',['-u','-m','http.server','0','--directory','frontend','--bind','127.0.0.1'],{stdio:['ignore','pipe','pipe']});
// Drain request logs: a full unread stderr pipe can block Python before it
// sends the next HTTP response during the larger browser matrix.
let serverErrors='';server.stderr.on('data',chunk=>{serverErrors=(serverErrors+chunk).slice(-8192);});
const serving = new Promise((resolve,reject)=>{server.on('error',reject);server.on('exit',code=>reject(Error('Test server exited: '+code+'\n'+serverErrors)));server.stdout.on('data',chunk=>{const match=/port (\d+)/.exec(String(chunk));if(match){base='http://127.0.0.1:'+match[1];resolve();}});});
(async () => {
  let browser;
  try {
    await serving;
    for (let i=0;i<100;i++) { try { if ((await fetch(base)).ok) break; } catch {} await new Promise(r => setTimeout(r,30)); }
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',headless:true,args:['--no-sandbox']});
    const practiceOnly=process.argv.includes('--practice');
    if(!practiceOnly){
      await require('./soundfont-browser.cjs')(browser,base);
    }
    await require('./practice-browser.cjs')(browser,base);
    await require('./practice-sections-browser.cjs')(browser,base);
    await require('./practice-selection-browser.cjs')(browser,base);
    await require('./practice-motifs-browser.cjs')(browser,base);
    await require('./practice-design-browser.cjs')(browser,base);
    if(practiceOnly)return;
    const context = await browser.newContext(), page = await context.newPage(), errors=[];
    page.on('pageerror',e => errors.push(e.message)); page.on('dialog',() => { throw Error('Unexpected dialog'); });
    await page.addInitScript(() => {
      const inputs=new Map(['a','b'].map(id=>[id,{id,name:'Keyboard '+id,state:'connected',connection:'closed',async open(){this.connection='open';}}]));
      Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>({inputs})});
    });
    await page.goto(base); await page.waitForSelector('.tracks');
    assert.equal(await page.locator('html').getAttribute('lang'),'de');
    await page.goto(base+'/#/midi');
    const keys=page.locator('.device[data-role=keys]');
    await keys.locator('.scan').click();
    await keys.locator('select').selectOption('b');
    await keys.locator('input').fill('42');
    await keys.locator('input').blur();
    await keys.locator('select').selectOption('a');
    assert.equal(await keys.locator('input').inputValue(),'0');
    await keys.locator('select').selectOption('b');
    assert.equal(await keys.locator('input').inputValue(),'42');
    assert.equal(await page.locator('#output,[data-midi-route]').count(),0);
    await page.goto(base+'/#/fretboard');await page.waitForSelector('#fretboard-view svg.fb');
    assert.equal(await page.locator('nav.top a[href="#/fretboard"]').count(),1);
    await page.selectOption('#fretboard-controls [name=root]','C');
    await page.selectOption('#fretboard-controls [name=scale]','lydian');
    await page.selectOption('#fretboard-controls [name=show]','degree');
    assert((await page.locator('#fretboard-view .dot text').allTextContents()).includes('#4'));
    await page.selectOption('#fretboard-controls [name=scale]','minorBlues');assert((await page.locator('#fretboard-view .dot text').allTextContents()).includes('b5'));
    await page.selectOption('#fretboard-controls [name=scale]','majorBlues');assert((await page.locator('#fretboard-view .dot text').allTextContents()).includes('b3'));
    await page.selectOption('#fretboard-controls [name=scale]','lydian');
    await page.selectOption('#language','en');
    assert.equal(await page.locator('#fretboard-controls [name=scale]').inputValue(),'lydian');
    assert(!/undefined|NaN/.test(await page.locator('main').innerText()));
    await page.setViewportSize({width:390,height:844});await page.selectOption('#fretboard-controls [name=frets]','24');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'fretboard scroll stays inside its container');
    await page.goto(base+'/#/midi');await page.waitForSelector('.device');
    assert(!/MX49|SR-?18|Nord Lead|Blofeld/i.test(await page.locator('main').innerText()));
    console.log('PASS fretboard explorer, interval spelling, and MIDI setup');
    assert.deepEqual(errors,[]);
  } finally { await browser?.close(); server.kill(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
