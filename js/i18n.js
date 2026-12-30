AM.i18n = (() => {
  let language = 'de', bundles;
  try { language = localStorage.getItem('a-minor-language') === 'en' ? 'en' : 'de'; } catch {}
  const json = async path => { const r = await fetch(path); if (!r.ok) throw Error(path + ': ' + r.status); return r.json(); };
  const ready=Promise.all(['de','en'].map(async lang=>[lang,(await json('locales/'+lang+'.json')).ui]))
    .then(entries=>{bundles=Object.fromEntries(entries);});
  const t = key => bundles[language][key];
  return {ready, t, get language() { return language; }, set:lang => {
    if (!['de','en'].includes(lang)) throw Error('Unknown language');
    language = lang; try { localStorage.setItem('a-minor-language', lang); } catch {}
    document.documentElement.lang = lang;
  }};
})();
