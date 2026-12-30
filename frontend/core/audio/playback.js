import Midi from '../music/midi.js';
import {get} from './context.js';

const key='a-minor-playback';
function preferences(){
  try{return JSON.parse(localStorage.getItem(key))||{};}catch{return {};}
}
function save(changes){
  try{localStorage.setItem(key,JSON.stringify({...preferences(),...changes}));}catch{}
}
// Keep the existing browser key so saved fader positions survive updates.
const mixKey=instrument=>'a-minor-repertoire-mix-'+instrument;
function saveMix(instrument,guide,levels){
  try{localStorage.setItem(mixKey(instrument),JSON.stringify({guide,levels}));}catch{}
}
function mixSettings(instrument){
  let value;
  try{value=JSON.parse(localStorage.getItem(mixKey(instrument)));}catch{}
  const guide=[0,.25,1].includes(value?.guide)?value.guide:0;
  const levels={};
  for(const ch of Object.values(Midi.channels)){
    const n=value?.levels?.[ch];
    levels[ch]=Number.isFinite(n)&&n>=0&&n<=1?n:1;
  }
  return {levels,guide};
}
function master(){
  const {master}=preferences();
  if(Number.isFinite(master)&&master>=0&&master<=1)return master;
  const old=localStorage.getItem('trainer-master');
  return old===null?1:Math.min(1,Math.max(0,Number(old)/100));
}
export default {get,mixSettings,saveMix,master,preferences,save};
