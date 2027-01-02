import ScoreSheet from '../../core/notation/sheet.js';

export const locate=(timeline,t)=>timeline.findLast(b=>b.start<=t+.0001)??timeline[0];

export function trackPosition(panel){
  let previous,lastBar,lastWidth,lastHeight;
  function clear(){
    previous?.classList.remove('playing-row');
    previous?.closest('.rep-section')?.classList.remove('current');
    panel.style.removeProperty('--score-tail');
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
  }
  return {clear,follow};
}
