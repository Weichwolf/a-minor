AM.audio = (() => {
  let ctx;
  const get = () => {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    return ctx;
  };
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
    for(const ch of Object.values(AM.midi.channels)){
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
  function bindMaster(input){
    const label=input.parentElement.querySelector('output');
    const display=()=>{if(label)label.value=input.value+'%';};
    input.value=Math.round(master()*100);
    display();
    input.oninput=()=>{
      const value=input.valueAsNumber/100;
      display();
      AM.soundfont.setMaster(value);
      save({master:value});
    };
  }
  return {get,mixSettings,saveMix,master,bindMaster,preferences,save};
})();
