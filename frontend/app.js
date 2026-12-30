import Fretboard from './features/fretboard/fretboard.js';
import i18n from './i18n/i18n.js';
import InputSetup from './features/setup/setup.js';
import Music from './core/music/music.js';
import PracticePlayer from './features/practice/player.js';

import createBookmarks from './features/bookmarks/bookmarks.js';
import createPractice from './features/practice/practice.js';

const bookmarks = createBookmarks(() => PracticePlayer.current);
const practice = createPractice(bookmarks);

(async () => {
  try { await i18n.ready; } catch (error) {
    document.querySelector('main').textContent = 'a-minor konnte nicht geladen werden / a-minor could not load. Use localhost or HTTPS. ' + error.message;
    return;
  }
  const I = i18n, t = I.t, $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const fretView = {root:'E',scale:'aeolian',show:'name',frets:12};
  function stop(){
    InputSetup.stop();
    PracticePlayer.stop();
  }
  const views = {
    practice:spec => practice.page(spec),
    credits:() => `<h1>${t('credits')}</h1><div class="text">${t('creditsText').split('\n\n').map(line=>`<p>${esc(line)}</p>`).join('')}</div><ul class="licenses"><li>FluidR3 GM · Frank Wen · MIT · <a href="assets/soundfont/LICENSE.txt">${t('licenseText')}</a> · <a href="assets/soundfont/README.md">${t('sourceDetails')}</a></li><li>SpessaSynth · Spessasus · Apache-2.0 · <a href="assets/vendor/spessasynth-LICENSE">${t('licenseText')}</a> · <a href="assets/vendor/README.md">${t('sourceDetails')}</a></li><li>SpessaSynth Core · Spessasus · Apache-2.0 · <a href="assets/vendor/spessasynth-core-LICENSE">${t('licenseText')}</a></li><li>stb-vorbis · Apache-2.0 · <a href="assets/vendor/stb-vorbis-LICENSE">${t('licenseText')}</a></li><li>Bravura · Steinberg · SIL Open Font License 1.1 · <a href="assets/glyphs/OFL.txt">${t('licenseText')}</a></li><li>pdfmake · MIT · <a href="assets/vendor/pdfmake/LICENSE">${t('licenseText')}</a> · <a href="assets/vendor/pdfmake/README.md">${t('sourceDetails')}</a></li><li>SVG-to-PDFKit · MIT · <a href="assets/vendor/pdfmake/svg-to-pdfkit-LICENSE">${t('licenseText')}</a></li><li>DejaVu Sans · Bitstream Vera / DejaVu · <a href="assets/vendor/pdfmake/DejaVu-LICENSE">${t('licenseText')}</a></li></ul>`,
    home:() => practice.page(),
    fretboard() {
      const options = (values,current) => values.map(([value,label]) => `<option value="${esc(value)}"${String(current) === String(value) ? ' selected' : ''}>${esc(label)}</option>`).join('');
      setTimeout(() => {
        const el = $('#fretboard-view'); if (!el) return;
        const draw = () => Fretboard.render(el,{...fretView,flats:Music.usesFlats(fretView.root)});
        $('#fretboard-controls').onchange = event => { const {name,value} = event.target; if (!Object.hasOwn(fretView,name)) return; fretView[name] = name === 'frets' ? Number(value) : value; draw(); };
        draw();
      });
      return `<h1>${t('fretboard')}</h1><p class="lead">${t('fretboardLead')}</p><div class="row" id="fretboard-controls"><label>${t('rootNote')} <select name="root">${options(['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'].map(n => [n,n]),fretView.root)}</select></label><label>${t('toneSet')} <select name="scale">${options(Object.keys(Music.SCALES).map(s => [s,t('scale_' + s)]),fretView.scale)}</select></label><label>${t('labels')} <select name="show">${options([['name',t('noteNames')],['degree',t('intervals')]],fretView.show)}</select></label><label>${t('frets')} <select name="frets">${options([[5,'0–5'],[12,'0–12'],[24,'0–24']],fretView.frets)}</select></label></div><div class="diagram"><div id="fretboard-view"></div></div><p class="small">${t('fretboardLegend')}</p>`;
    },
    midi:InputSetup.page,
    bookmarks:() => bookmarks.page()
  };
  function route() {
    stop(); PracticePlayer.leave(); document.title='a-minor';
    const [,v = 'home',id] = location.hash.replace(/^#\/?/,'').match(/^([^/]*)\/?([^#]*)/) || [];
    const main = $('main'); main.innerHTML = (Object.hasOwn(views,v) ? views[v] : views.home)(id); window.scrollTo(0,0);
    document.querySelectorAll('[data-text]').forEach(e => e.textContent = t(e.dataset.text));
    const navView=Object.hasOwn(views,v)&&v!=='home'?v:'practice';
    document.querySelectorAll('nav.top a:not(.brand)').forEach(a=>{const active=a.getAttribute('href')==='#/'+navView;a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
    if(v==='midi')InputSetup.mount(main);

  }
  $('#language').value = I.language;
  $('#language').onchange = e => { I.set(e.target.value); route(); };
  document.addEventListener('visibilitychange',() => { if (document.hidden) stop(); });
  let resizeFrame;
  window.addEventListener('resize',() => { cancelAnimationFrame(resizeFrame); resizeFrame = requestAnimationFrame(() => { PracticePlayer.resize(); }); });
  window.addEventListener('pagehide',stop); window.addEventListener('hashchange',route);
  PracticePlayer.configure({stopAll:stop});

  I.set(I.language); route();
})();
