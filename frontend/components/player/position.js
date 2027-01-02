export const locate=(timeline,t)=>timeline.findLast(b=>b.start<=t+.0001)??timeline[0];
const clamp=x=>Math.max(0,Math.min(1,x));

export function scrollOffset(line,time){
  if(!line.previous)return line.top;
  const {previous,from,until}=line;
  const fraction=clamp((time-from)/(until-from));
  const eased=fraction*fraction*(3-2*fraction);
  return previous.top+(line.top-previous.top)*eased;
}

// Measure once per layout. A repeated system has the same position but a new
// interval on the playback clock.
function layout(panel,timeline){
  const blocks=Array.from(panel.querySelectorAll('.rep-section'),b=>b.querySelectorAll('.scorewrap'));
  const first=panel.querySelector('.scorewrap');
  if(!first)return new Map();
  const origin=first.getBoundingClientRect().top;
  const lines=[],byBar=new Map();
  for(const beat of timeline){
    const row=blocks[beat.i]?.[Math.floor(beat.bar/4)];
    if(!row)continue;
    let line=lines.at(-1);
    if(row!==line?.row||beat.bar===0){
      const box=row.getBoundingClientRect();
      line={row,top:box.top-origin,height:box.height,start:beat.start,previous:line};
      lines.push(line);
    }
    line.end=beat.end;
    byBar.set(beat,line);
  }
  const rect=panel.getBoundingClientRect();
  const needed=Math.min(panel.clientHeight,first.offsetHeight*2+24,window.innerHeight);
  const align=rect.top<0||rect.top+needed>window.innerHeight;
  if(align)
    window.scrollBy({top:rect.top,behavior:'smooth'});
  const room=Math.min(panel.clientHeight,window.innerHeight-(align?0:rect.top))-24;
  for(const line of lines){
    const prev=line.previous;
    if(!prev)continue;
    line.from=line.start;
    line.until=line.end;
    if(line.top<prev.top||line.top-prev.top+line.height>room){
      // Limited space or a repeat: cross the boundary over a fraction of a bar.
      const span=Math.min(prev.end-prev.start,line.end-line.start)/8;
      line.from=line.start-span;
      line.until=line.start+span;
      prev.until=Math.min(prev.until,line.from);
      prev.next=line;
    }
  }
  if(lines.length>1)panel.style.setProperty('--score-tail',panel.clientHeight+'px');
  return byBar;
}

export function trackPosition(panel){
  let previous,positions,lastBar,strip,width,height,left,right;
  function unmark(){
    previous?.classList.remove('playing-row');
    previous?.closest('.rep-section')?.classList.remove('current');
    previous=null;
  }
  function clear(){
    unmark();
    panel.style.removeProperty('--score-tail');
    positions=lastBar=strip=null;
  }
  function follow(timeline,bar,time){
    if(panel.hidden||!panel.clientHeight)return;
    if(!positions||width!==panel.clientWidth||height!==panel.clientHeight){
      width=panel.clientWidth;height=panel.clientHeight;
      positions=layout(panel,timeline);
      lastBar=null;
    }
    const line=positions.get(bar);
    if(!line)return;
    const {row}=line;
    if(row!==previous){
      unmark();
      row.closest('.rep-section').classList.add('current');
      row.classList.add('playing-row');
      previous=row;
    }
    panel.scrollTop=scrollOffset(line.next&&time>=line.next.from?line.next:line,time);
    if(lastBar!==bar){
      lastBar=bar;
      strip=row.firstElementChild;
      if(strip.scrollWidth>strip.clientWidth){
        const bars=strip.querySelectorAll('line.bar'),local=bar.bar%4;
        const origin=strip.getBoundingClientRect().left-strip.scrollLeft;
        left=local?bars[local-1].getBoundingClientRect().left-origin:0;
        right=bars[local].getBoundingClientRect().left-origin;
      }else strip=null;
    }
    if(strip){
      const fraction=clamp((time-bar.start)/(bar.end-bar.start));
      strip.scrollLeft=left+(right-left)*fraction-strip.clientWidth/2;
    }
  }
  return {clear,follow};
}
