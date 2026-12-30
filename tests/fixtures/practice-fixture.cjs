const fs=require('node:fs'),vm=require('node:vm');
module.exports=(savedStorage=[])=>{
 const storage=new Map(savedStorage),c=vm.createContext({console,TextEncoder,TextDecoder,Uint8Array,localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},location:{href:'https://a-minor.ch/'},crypto:{getRandomValues:a=>{a[0]=77;return a;}}});c.window=c;
 for(const name of ["core/music/music", "core/notation/glyphs", "core/notation/notation", "core/music/midi", "core/generator/generator", "core/generator/rhythm", "core/generator/patterns", "core/generator/curriculum", "core/generator/design", "core/generator/motifs", "core/generator/recipes", "core/generator/phrasing", "core/generator/composer", "features/practice/info", "features/bookmarks/bookmarks", "features/practice/practice"])vm.runInContext(fs.readFileSync('frontend/'+name+'.js','utf8'),c);
 c.AM.i18n={t:k=>JSON.parse(fs.readFileSync('frontend/i18n/de.json')).ui[k]};c.AM.storage=storage;return c.AM;
};
module.exports.plain=x=>JSON.parse(JSON.stringify(x));

module.exports.singleNote=(midi,pitch,duration,length,start=0)=>midi.encode([
  {tick:0,data:midi.tempo(60)},
  {tick:Math.round(start*480),data:[147,pitch,70]},
  {tick:Math.round((start+duration)*480),data:[131,pitch,0]}
],Math.round(length*480));
