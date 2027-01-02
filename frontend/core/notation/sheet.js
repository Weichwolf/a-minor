import Music from '../music/music.js';
import Notation from './notation.js';
import Generator from '../generator/generator.js';
import PracticeRhythm from '../generator/rhythm.js';

// Shared four-bar engraving and playback positioning for practice and training.
function follow(panel,row,bar){
  // Leave room for the last system to reach the same reading position.
  const first=panel.querySelector('.scorewrap');
  const top=row.getBoundingClientRect().top-first.getBoundingClientRect().top;
  panel.style.setProperty('--score-tail',Math.max(0,panel.clientHeight-row.offsetHeight)+'px');
  panel.scrollTop=top;
  const box=row.getBoundingClientRect();
  if(box.top<0||box.bottom>window.innerHeight)
    window.scrollBy(0,box.top-12);
  // On narrow screens follow the barlines of the engraved system.
  const strip=row.firstElementChild;
  if(strip.scrollWidth>strip.clientWidth){
    const lines=strip.querySelectorAll('line.bar'),local=bar%4;
    const x=local?lines[local-1].getBoundingClientRect().left-strip.getBoundingClientRect().left+strip.scrollLeft:0;
    strip.scrollLeft=Math.max(0,x-16);
  }
}
function fitScore(svg) {
  const music=document.createElementNS('http://www.w3.org/2000/svg','g');
  let labelBottom=0;
  for(const child of [...svg.children]){
    if(child.matches('.chord,.section')){
      const box=child.getBBox();
      labelBottom=Math.max(labelBottom,box.y+box.height);
    }else music.append(child);
  }
  svg.append(music);
  const top=music.getBBox().y;
  music.setAttribute('transform',`translate(0,${(labelBottom?labelBottom+7:0)-top})`);
  const box=svg.getBBox(),{x,width}=svg.viewBox.baseVal,y=Math.floor(box.y)-3;
  svg.setAttribute('viewBox',`${x} ${y} ${width} ${Math.ceil(box.y+box.height-y)+5}`);
}
function render(target,sections,instrument,piece){
  const layouts=[],blocks=target.querySelectorAll('.rep-section');
  sections.forEach((s,i)=>{
    blocks[i].querySelectorAll('.svg').forEach((svg,row)=>{
      const bars=s.bars.slice(row*4,row*4+4);
      const part=b=>Generator.part(b,instrument);
      const parts=bars.map(part);
      const incoming=row>0?['notes','bass','inner'].map(v=>{
        const n=part(s.bars[row*4-1])[v]?.at(-1);
        return n?.tie?[].concat(n.p).map(Music.midi):null;
      }):undefined;
      const sc={
        instrument,time:s.time,key:bars[0].key,maxFret:piece.maxFret,groups:s.groups,swing:bars[0].swing,
        measureStart:s.startBar+row*4,singleLine:true,
        sectionLabel:row===0?s.name.match(/^.′?/u)?.[0]:undefined,
        incoming,outgoing:row*4+4<s.bars.length,
        notes:parts.flatMap(p=>p.notes),
        bass:instrument==='bass'||instrument==='guitar'&&parts.every(p=>p.bass.every(n=>n.r))?undefined:parts.flatMap(p=>p.bass),
        inner:parts.some(p=>p.inner)?parts.flatMap(p=>p.inner||PracticeRhythm.held('C4',s.time,true)):undefined,
        chords:instrument==='drums'?undefined:bars.map(b=>b.chord),
        rhythmSlashBars:parts.flatMap((p,j)=>p.rhythmSlash?[j+1]:[]),
        percentRepeats:parts.flatMap((p,j)=>p.percentRepeat&&j>0?[j+1]:[]),
        pedals:instrument==='keys'?parts.map(p=>p.pedal):undefined,repeat:piece.repeat,
        signs:bars.map(b=>b.sign),instructions:bars.map(b=>b.instruction)
      };
      Notation.render(svg,sc);
      layouts.push({svg,sc});
    });
  });
  const justifyWidth=Math.max(...Array.from(target.querySelectorAll('svg.score'),svg=>svg.viewBox.baseVal.width));
  for(const {svg,sc} of layouts)Notation.render(svg,{...sc,justifyWidth});
  for(const svg of target.querySelectorAll('svg.score'))fitScore(svg);
}
export default {render,follow};
