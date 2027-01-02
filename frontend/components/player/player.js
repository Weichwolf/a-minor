import Session from '../../core/performance/session.js';
import ScoreSheet from '../../core/notation/sheet.js';
import {replay} from '../../core/performance/replay.js';
import {createEvaluation} from '../evaluation/evaluation.js';
import {locate, trackPosition} from './position.js';

export function createPlayer(root,language='de'){
  const panel=root.querySelector('#rep-scores');
  const position=trackPosition(panel);
  let timeline=[],time=0,active,layouts;
  function follow(){
    if(!active||!timeline.length)return;
    const bar=locate(timeline,time);
    position.follow(timeline,bar,time);
    return bar;
  }
  const views=createEvaluation(root,language,follow);
  function reset(){
    stop();
    layouts=null;
    views.reset();
    panel.replaceChildren();
  }
  function stop(){
    active=null;
    Session.stop();
    timeline=[];
    position.clear();
  }
  function resize(){
    if(!layouts)return;
    position.clear();
    ScoreSheet.render(panel,...layouts);
    follow();
  }
  function load(sections,instrument,piece,bars=[]){
    position.clear();
    panel.replaceChildren();
    for(const section of sections){
      const block=document.createElement('section');
      block.className='rep-section';
      if(section.playbackIndices)block.dataset.section=section.playbackIndices[0];
      if(section.name)block.setAttribute('aria-label',section.name);
      block.innerHTML='<div class="scorewrap"><div class="svg"></div></div>'.repeat(Math.ceil(section.bars.length/4));
      panel.append(block);
    }
    layouts=[sections,instrument,piece];
    time=0;
    timeline=bars;
    panel.scrollTop=0;
    resize();
  }
  function restore(runs){
    views.restore(runs.map(({label,open})=>({label,open(){
      const saved=open();
      if(!saved.take)return saved;
      const {take,sequence,role,bars}=saved;
      return {result:replay(take,sequence),role,bars};
    }})));
  }
  async function play({instrument,mixer,listen,bars,onTick,onPass,onEnd,...options}){
    const token=active={};
    timeline=bars;
    time=0;
    if(!root.querySelector('#staff-view').disabled)views.display(true);
    function report(result){
      if(result)views.report(result,instrument,bars,!options.loop);
    }
    try{
      await Session.play({...options,...mixer.start(listen),
        onTick(t,count){
          time=Math.max(0,t)/(options.rate??1);
          const bar=follow();
          onTick?.(t,count,bar);
        },
        onPass(result){report(result);onPass?.(result);},
        onEnd(error,result){
          if(token!==active)return;
          active=null;
          if(!error)report(result);
          onEnd(error,result);
        }
      });
      return token===active;
    }catch(error){
      if(token!==active)return false;
      stop();
      throw error;
    }
  }
  return {load,resize,play,stop,reset,restore,resetEvaluation:views.reset,
    hideScore(){root.querySelector('#staff-view').disabled=true;views.display(false);},
    get busy(){return !!active;}};
}
