import {prepare} from '../performance/sequence.js';
import {timingSample} from '../performance/timing.js';

export function clickTest(role){
  // Use the same count-in, soundfont and capture clock as normal playback.
  const bars=[0,3,6,9],beats=[4,4,4];
  return prepare({bars,beats,parts:{[role]:[]}},{start:0,end:3,speed:100},role,false);
}

export function measure(hits,pulse){
  const clicks=new Map();
  let extras=0;
  for(const {t} of hits){
    const index=Math.round(t/pulse),delta=Math.round((t-index*pulse)*1000);
    if(index<0||index>=12||Math.abs(delta)>300||clicks.has(index)){extras++;continue;}
    clicks.set(index,[delta]);
  }
  const sample=timingSample(clicks);
  if(!sample||sample.count<9||extras>3||!sample.steady||sample.jitter>35)return null;
  return sample;
}
