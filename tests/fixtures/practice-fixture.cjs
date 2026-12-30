const createBookmarks = require('../../frontend/features/bookmarks/bookmarks.js').default;
const createPractice = require('../../frontend/features/practice/practice.js').default;
const modules = {
  glyphs: require('../../frontend/core/notation/glyphs.js').default,
  i18n: require('../../frontend/i18n/i18n.js').default,
  midi: require('../../frontend/core/music/midi.js').default,
  music: require('../../frontend/core/music/music.js').default,
  notation: require('../../frontend/core/notation/notation.js').default,
  practiceComposer: require('../../frontend/core/generator/composer.js').default,
  practiceCurriculum: require('../../frontend/core/generator/curriculum.js').default,
  practiceDesign: require('../../frontend/core/generator/design.js').default,
  practiceGenerator: require('../../frontend/core/generator/generator.js').default,
  practiceInfo: require('../../frontend/components/piece/info.js').default,
  practiceMotifs: require('../../frontend/core/generator/motifs.js').default,
  practicePatterns: require('../../frontend/core/generator/patterns.js').default,
  practicePhrasing: require('../../frontend/core/generator/phrasing.js').default,
  practiceRecipes: require('../../frontend/core/generator/recipes.js').default,
  practiceRhythm: require('../../frontend/core/generator/rhythm.js').default,
  trainingScore: require('../../frontend/core/notation/midi-score.js').default,
};

module.exports = (savedStorage=[]) => {
  const storage=new Map(savedStorage);
  const local={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
  const bookmarks=createBookmarks(()=>null,local);
  const practiceComposer={...modules.practiceComposer};
  const practice=createPractice(bookmarks,local,practiceComposer);
  const dictionary=require('../../frontend/i18n/de.json').ui;
  modules.i18n.t=k=>dictionary[k];
  return {...modules,practiceComposer,storage,bookmarks,practice};
};
module.exports.plain=x=>JSON.parse(JSON.stringify(x));

module.exports.singleNote=(midi,pitch,duration,length,start=0)=>midi.encode([
  {tick:0,data:midi.tempo(60)},
  {tick:Math.round(start*480),data:[147,pitch,70]},
  {tick:Math.round((start+duration)*480),data:[131,pitch,0]}
],Math.round(length*480));
