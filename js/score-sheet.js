// Shared four-bar engraving and playback positioning for practice and training.
AM.scoreSheet = (() => {
  function follow(panel,row,bar){
    const offset=row.getBoundingClientRect().top-panel.getBoundingClientRect().top;
    if(offset<8||offset+row.offsetHeight>panel.clientHeight-8)
      panel.scrollTop+=offset-Math.max(8,(panel.clientHeight-row.offsetHeight)*.22);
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
      if(child.matches('.chord,.section,.program-label')){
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
  function render(target,sections,instrument,piece,practice,t){
    const layouts=[],blocks=target.querySelectorAll('.rep-section');
    const labels=Object.fromEntries(['bass','pedal','single','rest'].map(k=>[k,t('reference'+k)]));
    sections.forEach((s,i)=>{
      blocks[i].querySelectorAll('.svg').forEach((svg,row)=>{
        const bars=practice?s.bars.slice(row*4,row*4+4):s.bars;
        const part=b=>practice?AM.practiceGenerator.part(b,instrument):b[instrument];
        const parts=bars.map(part);
        const incoming=practice&&row>0?['notes','bass','inner'].map(v=>{
          const n=part(s.bars[row*4-1])[v]?.at(-1);
          return n?.tie?[].concat(n.p).map(AM.music.midi):null;
        }):undefined;
        const sc={
          instrument,time:s.time,key:bars[0].key,maxFret:piece.maxFret,groups:s.groups,swing:bars[0].swing,
          measureStart:s.startBar+(practice?row*4:0),singleLine:practice,hideReferences:practice,
          sectionLabel:row===0?s.name.match(/^.′?/u)?.[0]:undefined,
          incoming,outgoing:practice&&row*4+4<s.bars.length,
          notes:parts.flatMap(p=>p.notes),
          bass:instrument==='bass'||instrument==='guitar'&&parts.every(p=>p.bass.every(n=>n.r))?undefined:parts.flatMap(p=>p.bass),
          inner:parts.some(p=>p.inner)?parts.flatMap(p=>p.inner||AM.practiceRhythm.held('C4',s.time,true)):undefined,
          chords:instrument==='drums'?undefined:bars.map(b=>b.chord),
          rhythmSlashBars:parts.flatMap((p,j)=>p.rhythmSlash?[j+1]:[]),
          percentRepeats:parts.flatMap((p,j)=>p.percentRepeat&&j>0?[j+1]:[]),
          pedals:instrument==='keys'?parts.map(p=>p.pedal):undefined,repeat:practice?piece.repeat:undefined,
          programLabels:!practice&&instrument==='guitar'?bars.map((b,j)=>b.guitar.program!==undefined&&(j===0||b.guitar.program!==bars[j-1].guitar.program)?t(b.guitar.program===27?'guitarClean':'guitarDrive'):undefined):undefined,
          signs:bars.map(b=>b.sign),instructions:bars.map(b=>b.instruction)
        };
        AM.notation.render(svg,sc,{},labels);
        layouts.push({svg,sc});
      });
    });
    const justifyWidth=Math.max(...Array.from(target.querySelectorAll('svg.score'),svg=>svg.viewBox.baseVal.width));
    for(const {svg,sc} of layouts)AM.notation.render(svg,{...sc,justifyWidth},{},labels);
    for(const svg of target.querySelectorAll('svg.score'))fitScore(svg);
  }
  return {render,follow};
})();
