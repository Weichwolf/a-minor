import ScoreSheet from '../../core/notation/sheet.js';

export const locate=(timeline,t)=>timeline.findLast(b=>b.start<=t+.0001)??timeline[0];

export function trackPosition(panel){
  let previous,lastBar,lastWidth,lastHeight;
  function clear(){
    previous?.classList.remove('playing-row');
    previous?.closest('.rep-section')?.classList.remove('current');
    panel.querySelector('.current-bar')?.remove();
    previous=null;
  }
  function follow({i,bar}){
    if(panel.hidden)return;
    const block=panel.querySelectorAll('.rep-section')[i];
    const row=block?.querySelectorAll('.scorewrap')[Math.floor(bar/4)];
    if(!row)return;
    if(row===previous&&lastBar===bar&&lastWidth===panel.clientWidth&&lastHeight===panel.clientHeight)return;
    lastBar=bar;
    lastWidth=panel.clientWidth;
    lastHeight=panel.clientHeight;
    if(row!==previous){
      clear();
      block.classList.add('current');
      row.classList.add('playing-row');
      previous=row;
    }
    ScoreSheet.follow(panel,row,bar);
    panel.querySelector('.current-bar')?.remove();
    const svg=row.querySelector('svg'),lines=svg.querySelectorAll('line.bar'),local=bar%4;
    const x=local?lines[local-1].x1.baseVal.value:0;
    const right=lines[local].x1.baseVal.value,box=svg.viewBox.baseVal;
    const marker=document.createElementNS('http://www.w3.org/2000/svg','line');
    marker.setAttribute('class','current-bar');
    marker.setAttribute('x1',x);marker.setAttribute('x2',right);
    marker.setAttribute('y1',box.y+box.height-2);
    marker.setAttribute('y2',box.y+box.height-2);
    svg.append(marker);
  }
  return {clear,follow};
}
