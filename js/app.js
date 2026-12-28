(async () => {
  try { await Promise.all([AM.i18n.ready,AM.repertoire.ready]); } catch (error) {
    document.querySelector('main').textContent = 'a-minor konnte nicht geladen werden / a-minor could not load. Use localhost or HTTPS. ' + error.message;
    return;
  }
  const I = AM.i18n, t = I.t, $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(„»])\*([^*\n]+?)\*(?=[\s.,;:)“«]|$)/g, '$1<i>$2</i>');
  const md = text => text.trim().split(/\n\s*\n/).map(b => /^- /m.test(b) ? '<ul>' + b.split('\n').map(l => '<li>' + inline(l.replace(/^- /, '')) + '</li>').join('') + '</ul>' : '<p>' + inline(b) + '</p>').join('');
  let tracks, phases, units, player, playerUI, serial = 0;
  const generated = new Map(), scoreDraws = new Set();
  const fretView = {root:'E',scale:'aeolian',show:'name',frets:12};
  function stop() {
    resetPreview(); AM.repertoire.stop(); AM.audio.silence(); player?.stop();
    if (playerUI?.isConnected) playerUI.querySelector('.play').textContent = t('start');
    player = null; playerUI = null;
    document.querySelectorAll('.beats .on').forEach(e => e.classList.remove('on'));
  }
  function index() {
    tracks = Object.entries(I.tracks()).map(([id, track]) => ({id,...track}));
    phases = tracks.flatMap(track => track.phases.map(p => ({...p,track})));
    units = phases.flatMap(phase => phase.units.map(u => ({...u,phase,track:phase.track})));
  }
  function playerControls(cfg, tempo) {
    const c = {time:'4/4',bars:4,drums:'half',...cfg}, meter = AM.music.meter(c.time,c.groups), id = 'pl' + serial++;
    const html = `<div class="player" id="${id}"><div class="row"><button class="play">${t('start')}</button>
      <label>${t('tempo')} <input type="number" value="${tempo || 60}" min="30" max="160" step="1"> ${meter.symbol}/min</label>
      <label>${t('accompaniment')} <select><option value="click">${t('click')}</option><option value="drums"${c.type === 'drums' ? ' selected' : ''}>${t('drums')}</option></select></label>
      <span>${c.time} · ${c.bars} ${t('bars')}</span></div><p class="status small" role="status"></p><div class="beats"></div></div>`;
    setTimeout(() => {
      const el = document.getElementById(id); if (!el) return;
      const button = el.querySelector('.play'), input = el.querySelector('input'), select = el.querySelector('select'), status = el.querySelector('.status');
      const seq = () => AM.backing.build({...c,type:select.value});
      const grid = () => { const current = seq(); el.querySelector('.beats').innerHTML = current.steps.map((s,i) => `<span class="${s.strong ? 'b1' : ''}"><em>${Math.floor(i / current.beats) + 1}</em><b>${i % current.beats + 1}</b></span>`).join(''); };
      const start = () => {
        stop(); if (!input.reportValidity() || !Number.isFinite(input.valueAsNumber)) return;
        if (AM.audio.out.port?.state !== 'connected') { status.innerHTML = `<a href="#/midi">${t('connectFirst')}</a>`; return; }
        status.textContent = AM.audio.out.port.name;
        player = new AM.audio.Player(); playerUI = el; player.load(seq(),input.valueAsNumber);
        player.onBeat = b => el.querySelectorAll('.beats span').forEach((e,i) => e.classList.toggle('on',i === b));
        player.onError = error => { stop(); status.textContent = t(error.message) || t('playError'); };
        button.textContent = t('stop'); player.play();
      };
      button.onclick = () => playerUI === el ? stop() : start();
      input.onchange = select.onchange = () => { const active = playerUI === el; if (el.closest('.ex')?.querySelector('.listen[data-playing]')) stop(); grid(); if (active) start(); };
      status.innerHTML = AM.audio.out.port ? esc(AM.audio.out.port.name) : `<a href="#/midi">${t('midiSetup')}</a>`;
      grid();
    });
    return html;
  }
  function diagram(cfg,type,expanded = false) {
    const id = 'diagram' + serial++;
    setTimeout(() => {
      const el = document.getElementById(id); if (!el) return;
      AM[type].render(el,{...cfg,flats:AM.music.usesFlats(cfg.root)});
      if (expanded && type === 'piano') {
        const dots = [...el.querySelectorAll('.dot:not(.dim)')];
        if (dots.length) {
          const bounds = dots.map(dot => dot.getBoundingClientRect()), center = (Math.min(...bounds.map(b => b.left)) + Math.max(...bounds.map(b => b.right))) / 2;
          el.scrollLeft = center - el.getBoundingClientRect().left - el.clientWidth / 2;
        }
      }
    });
    if (expanded) return `<section class="diagram illustration"><h3>${esc(cfg.title || t(type))}</h3><p class="map-hint small">${t('diagramScroll')}</p><div id="${id}" tabindex="0" role="region" aria-label="${esc(cfg.title || t(type))}"></div>${cfg.text ? md(cfg.text) : ''}</section>`;
    return `<details class="diagram"><summary>${t(type)}</summary><div id="${id}"></div></details>`;
  }
  function illustration(v) {
    if (['fretboard','piano'].includes(v.type)) return diagram(v,v.type,true);
    let content = '';
    if (v.type === 'rhythm') content = `<div class="rhythm-grid">${v.rows.map(row => `<div class="rhythm-row"><b>${esc(row.label)}</b><div style="grid-template-columns:repeat(${row.cells.length},minmax(28px,1fr))">${row.cells.map(cell => `<span class="${cell ? 'hit' : ''}">${esc(cell || '·')}</span>`).join('')}</div></div>`).join('')}</div>`;
    if (v.type === 'flow' || v.type === 'form') content = `<ol class="visual-flow">${v.steps.map(step => `<li>${esc(step)}</li>`).join('')}</ol>`;
    if (v.type === 'envelope') content = `<svg viewBox="0 0 620 190" class="envelope" role="img" aria-label="${esc(v.title)}"><path d="M30 15 V150 H595" class="axis"/><path d="M40 150 L130 30 L235 80 H410 L565 150" class="curve"/><path d="M410 20 V150" class="release-line"/>${v.steps.map((label,i) => `<text x="${[85,180,320,490][i]}" y="178">${esc(label)}</text>`).join('')}<text x="410" y="14">${esc(v.releaseLabel)}</text></svg>`;
    return `<section class="illustration"><h3>${esc(v.title)}</h3>${content}${v.text ? md(v.text) : ''}</section>`;
  }
  function scoreBlock(ex,instrument) {
    const id = 'sc' + ex.id, shown = ex.show || [];
    const html = `<div class="scorewrap" id="${id}"><div class="row small">
      ${ex.generate ? `<button class="gen">${t('generate')}</button>` : ''}<button class="listen">${t('listen')}</button><span>${t('preview')}</span></div><p class="preview-status small" role="status"></p><div class="svg"></div>${ex.score.swing ? `<p class="small">${t('swingFeel')}</p>` : ''}${ex.score.repeat || ex.score.jump ? `<p class="small">${t('playOrder')}: ${AM.notation.barOrder(ex.score).join(' → ')}</p>` : ''}</div>`;
    setTimeout(() => {
      const el = document.getElementById(id); if (!el) return;
      const generate = () => AM.notation.generate({...ex.generate,time:ex.score.time});
      if (ex.generate && !generated.has(ex.id)) generated.set(ex.id,generate());
      const sc = () => ({...ex.score,notes:ex.generate ? generated.get(ex.id) : ex.score.notes,instrument});
      const draw = () => AM.notation.render(el.querySelector('.svg'),sc(),Object.fromEntries(shown.map(k => [k,true])),Object.fromEntries(['bass','pedal','single','rest'].map(k => [k,t('reference' + k)])));
      el.querySelector('.gen')?.addEventListener('click',() => { stop(); generated.set(ex.id,generate()); draw(); });
      el.querySelector('.listen').onclick = async () => {
        const button = el.querySelector('.listen'), status = el.querySelector('.preview-status');
        if (button.dataset.playing) { stop(); return; }
        stop(); const run = previewRun, bpm = el.closest('.ex')?.querySelector('.player input[type=number]')?.valueAsNumber || ex.tempo || 60;
        const preview = AM.notation.performance(sc(),Math.min(160,Math.max(30,bpm)));
        const events = preview.events.map(e => ({...e,velocity:(e.voice === 1 ? 46 : e.voice === 2 ? 62 : 78) + (e.accent ? 18 : 0)}));
        button.dataset.playing = 'loading'; button.textContent = t('stop'); status.textContent = t('soundfontLoading');
        try {
          const play = await AM.audio.prepare(events,{instrument});
          if (run !== previewRun || !button.isConnected) return;
          button.dataset.playing = 'playing'; status.textContent = '';
          play(preview.duration,error => {
            if (run !== previewRun) return;
            resetPreview(); if (error) status.textContent = t('previewInterrupted');
          });
        } catch (error) {
          if (run !== previewRun || !button.isConnected) return;
          resetPreview(); status.textContent = t(error.message==='soundfontTimeout'?'soundfontTimeout':'soundfontLoadError');
        }
      };
      scoreDraws.add(draw); draw();
    });
    return html;
  }
  let previewRun = 0;
  function resetPreview() {
    previewRun++;
    document.querySelectorAll('.listen[data-playing]').forEach(b => { delete b.dataset.playing; b.textContent = t('listen'); b.closest('.scorewrap').querySelector('.preview-status').textContent = ''; });
  }
  function exerciseCard(ex,unit) {
    return `<article class="ex" id="${ex.id}"><header><h3>${esc(ex.title)}</h3></header>
      ${ex.position ? `<p class="position">${esc(ex.position)}</p>` : ''}<p>${inline(ex.instructions || '')}</p>
      ${ex.score ? scoreBlock(ex,unit.track.instrument) : ''}${ex.fretboard ? diagram(ex.fretboard,'fretboard') : ''}${ex.piano ? diagram(ex.piano,'piano') : ''}
      ${ex.backing ? playerControls(ex.backing,ex.tempo) : ''}</article>`;
  }
  const courseLink = () => `<a href="#/practice">${t('practiceMode')}</a>`;
  const chapterNumbers = b => { const n = new Map(); let i = 0, a = 0; for (const part of b.parts) for (const c of part.chapters) n.set(c.id, part.appendix ? String.fromCharCode(65 + a++) : String(++i)); return n; };
  const views = {
    practice:spec => AM.practice.page(spec),
    repertoire:spec => AM.practice.page(spec.split('/')[0]),
    piece:spec => AM.repertoire.page(spec),
    credits:() => `<h1>${t('credits')}</h1><div class="text">${md(t('creditsText'))}</div><ul class="licenses"><li>FluidR3 GM · Frank Wen · MIT · <a href="assets/soundfont/LICENSE.txt">${t('licenseText')}</a> · <a href="assets/soundfont/README.md">${t('sourceDetails')}</a></li><li>SpessaSynth · Spessasus · Apache-2.0 · <a href="assets/vendor/spessasynth-LICENSE">${t('licenseText')}</a> · <a href="assets/vendor/README.md">${t('sourceDetails')}</a></li><li>SpessaSynth Core · Spessasus · Apache-2.0 · <a href="assets/vendor/spessasynth-core-LICENSE">${t('licenseText')}</a></li><li>stb-vorbis · Apache-2.0 · <a href="assets/vendor/stb-vorbis-LICENSE">${t('licenseText')}</a></li><li>Bravura · Steinberg · SIL Open Font License 1.1 · <a href="assets/glyphs/OFL.txt">${t('licenseText')}</a></li><li>pdfmake · MIT · <a href="assets/vendor/pdfmake/LICENSE">${t('licenseText')}</a> · <a href="assets/vendor/pdfmake/README.md">${t('sourceDetails')}</a></li><li>SVG-to-PDFKit · MIT · <a href="assets/vendor/pdfmake/svg-to-pdfkit-LICENSE">${t('licenseText')}</a></li><li>DejaVu Sans · Bitstream Vera / DejaVu · <a href="assets/vendor/pdfmake/DejaVu-LICENSE">${t('licenseText')}</a></li></ul>`,
    home:() => AM.practice.page(),
    track:id => AM.practice.page(id==='keys'?'keys':'guitar'),
    phase:id => AM.practice.page(id?.startsWith('k')?'keys':'guitar'),
    unit(id) {
      const u = units.find(x => x.id === id); if (!u) return views.home();
      const siblings = units.filter(x => x.track === u.track && !x.phase.planned), k = siblings.indexOf(u), pi = u.track.phases.findIndex(p => p.id === u.phase.id);
      return `<nav class="crumbs">${courseLink()} › <a href="#/track/${u.track.id}">${esc(u.track.title)}</a> › <a href="#/phase/${u.phase.id}">${t('phase')} ${pi}</a></nav>
        <h1>${esc(u.title)}</h1><p class="lead">${esc(u.goal)}</p><div class="text">${md(u.text || '')}</div>
        ${u.track.instrument === 'guitar' ? `<p class="small">${t('guitarAttack')}</p>` : ''}
        ${u.exercises.length ? u.exercises.map(e => exerciseCard(e,u)).join('') : `<p>${t('plannedDetail')}</p>`}
        <nav class="pn">${k > 0 ? `<a href="#/unit/${siblings[k - 1].id}">‹ ${esc(siblings[k - 1].title)}</a>` : '<span></span>'}${k >= 0 && k < siblings.length - 1 ? `<a href="#/unit/${siblings[k + 1].id}">${esc(siblings[k + 1].title)} ›</a>` : ''}</nav>`;
    },
    theory() {
      const b = I.book(), n = chapterNumbers(b);
      return `<h1>${esc(b.title)}</h1><p class="lead">${esc(b.lead)}</p><details class="help"><summary>${t('theoryIntro')}</summary><div class="text">${md(b.intro || '')}</div></details>
        <div class="contents">${b.parts.map(part => `<section class="toc"><h2>${esc(part.title)}</h2><ol>${part.chapters.map(c => `<li><a href="#/chapter/${c.id}"><span class="num">${n.get(c.id)}</span> ${esc(c.title)}</a></li>`).join('')}</ol></section>`).join('')}</div>`;
    },
    fretboard() {
      const options = (values,current) => values.map(([value,label]) => `<option value="${esc(value)}"${String(current) === String(value) ? ' selected' : ''}>${esc(label)}</option>`).join('');
      setTimeout(() => {
        const el = $('#fretboard-view'); if (!el) return;
        const draw = () => AM.fretboard.render(el,{...fretView,flats:AM.music.usesFlats(fretView.root)});
        $('#fretboard-controls').onchange = event => { const {name,value} = event.target; if (!Object.hasOwn(fretView,name)) return; fretView[name] = name === 'frets' ? Number(value) : value; draw(); };
        draw();
      });
      return `<h1>${t('fretboard')}</h1><p class="lead">${t('fretboardLead')}</p><div class="row" id="fretboard-controls"><label>${t('rootNote')} <select name="root">${options(['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'].map(n => [n,n]),fretView.root)}</select></label><label>${t('toneSet')} <select name="scale">${options(Object.keys(AM.music.SCALES).map(s => [s,t('scale_' + s)]),fretView.scale)}</select></label><label>${t('labels')} <select name="show">${options([['name',t('noteNames')],['degree',t('intervals')]],fretView.show)}</select></label><label>${t('frets')} <select name="frets">${options([[5,'0–5'],[12,'0–12'],[24,'0–24']],fretView.frets)}</select></label></div><div class="diagram"><div id="fretboard-view"></div></div><p class="small">${t('fretboardLegend')}</p>`;
    },
    chapter(id) {
      const b = I.book(), n = chapterNumbers(b), all = b.parts.flatMap(p => p.chapters.map(c => ({...c,part:p}))), k = all.findIndex(c => c.id === id);
      if (k < 0) return views.theory();
      const c = all[k], examples = new Map(c.examples.map(e => [e.id,e]));
      let count = 0;
      const blocks = c.text.trim().split(/\n\s*\n/).map(block => {
        const heading = /^(##+) (.*)$/.exec(block), place = /^\[\[(.+)\]\]$/.exec(block.trim());
        if (heading) return `<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`;
        if (place) { const e = examples.get(place[1]); if (!e) return ''; count++; return `<figure class="figure" id="${e.id}"><figcaption>${t('example')} ${n.get(c.id)}.${count} · ${esc(e.title)}</figcaption>${(e.visuals || []).map(illustration).join('')}${scoreBlock(e,e.instrument || 'theory')}</figure>`; }
        return md(block);
      }).join('');
      return `<nav class="crumbs"><a href="#/theory">${esc(b.title)}</a> › ${esc(c.part.title)}</nav><h1><span class="chapter-number">${n.get(c.id)}</span> ${esc(c.title)}</h1><article class="chapter">${blocks}</article>
        <nav class="pn">${k > 0 ? `<a href="#/chapter/${all[k - 1].id}">‹ ${n.get(all[k - 1].id)} ${esc(all[k - 1].title)}</a>` : '<span></span>'}${k < all.length - 1 ? `<a href="#/chapter/${all[k + 1].id}">${n.get(all[k + 1].id)} ${esc(all[k + 1].title)} ›</a>` : ''}</nav>`;
    },
    midi:() => `<h1>MIDI</h1><p class="lead">${t('midiLead')}</p><section class="device"><div class="row"><button class="primary" id="connect">${t('findOutputs')}</button><label>${t('output')} <select id="output"><option value="">${t('chooseDevice')}</option></select></label></div>
      <p id="midi-status" role="status"></p><details class="help"><summary>${t('midiHelp')}</summary><div class="text">${md(t('hardware'))}</div></details></section>
      <h2>${t('repertoireRouting')}</h2><p>${t('repertoireRoutingLead')}</p><div class="routing">${Object.entries(AM.midi.channels).map(([role,ch])=>`<label>${t(role==='keys'?'keyboardInstrument':role==='guitar'?'guitarInstrument':role==='bass'?'bassInstrument':'drums')} · ${ch+1} <select data-midi-route="${ch}"></select></label>`).join('')}</div>${playerControls({type:'drums',drums:'half',time:'4/4',bars:2},60)}<p>${t('midiTest')}</p>`,
    bookmarks:() => AM.bookmarks.page(),
    log:() => AM.bookmarks.page()
  };
  function route() {
    stop(); resetPreview(); AM.repertoire.leave(); scoreDraws.clear(); document.title='a-minor';
    const [,v = 'home',id] = location.hash.replace(/^#\/?/,'').match(/^([^/]*)\/?([^#]*)/) || [];
    const main = $('main'); main.innerHTML = (Object.hasOwn(views,v) ? views[v] : views.home)(id); window.scrollTo(0,0);
    document.querySelectorAll('[data-text]').forEach(e => e.textContent = t(e.dataset.text));
    const navView=['track','phase','unit','home','repertoire','piece',''].includes(v)?'practice':v==='chapter'?'theory':v==='log'?'bookmarks':v;
    document.querySelectorAll('nav.top a:not(.brand)').forEach(a=>{const active=a.getAttribute('href')==='#/'+navView;a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
    const output = $('#output');
    if (output) {
      const refresh = ps => {
        if (!output.isConnected) return;
        const options=(id,placeholder)=>`<option value="">${t(placeholder)}</option>`+ps.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')+(id&&!ps.some(p=>p.id===id)?`<option value="${esc(id)}">${esc(AM.audio.deviceName(id))} · ${t('disconnected')}</option>`:'');
        output.innerHTML = options(AM.audio.out.outputId,'chooseDevice');
        output.value = AM.audio.out.outputId;
        document.querySelectorAll('[data-midi-route]').forEach(select=>{const id=AM.audio.out.routes[select.dataset.midiRoute]||'';select.innerHTML=options(id,'defaultOutput');select.value=id;select.onchange=()=>{stop();AM.audio.routeSelect(Number(select.dataset.midiRoute),select.value);};});
        $('#midi-status').textContent = (t(AM.audio.out.status) || t('findHint')) + (AM.audio.out.port ? ': ' + AM.audio.out.port.name : '');
      };
      refresh(AM.audio.out.access ? [...AM.audio.out.access.outputs.values()].filter(p => p.state === 'connected') : []);
      AM.audio.out.onchange = ps => { refresh(ps); };
      $('#connect').onclick = () => AM.audio.midiInit().then(refresh);
      output.onchange = () => { stop(); AM.audio.midiSelect(output.value); refresh(AM.audio.out.access ? [...AM.audio.out.access.outputs.values()].filter(p => p.state === 'connected') : []); };
    }
    const anchor = location.hash.split('#')[2]; if (anchor) document.getElementById(anchor)?.scrollIntoView();

  }
  $('#language').value = I.language;
  $('#language').onchange = e => { stop(); resetPreview(); I.set(e.target.value); index(); route(); };
  document.addEventListener('visibilitychange',() => { if (document.hidden) { stop(); resetPreview(); } });
  let resizeFrame;
  window.addEventListener('resize',() => { cancelAnimationFrame(resizeFrame); resizeFrame = requestAnimationFrame(() => { scoreDraws.forEach(draw => draw()); AM.repertoire.resize(); }); });
  window.addEventListener('pagehide',stop); window.addEventListener('hashchange',route);
  AM.repertoire.configure({stopAll:stop});
  AM.audio.restoreMidi();
  I.set(I.language); index(); route();
})();
