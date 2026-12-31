import Music from '../music/music.js';
import PracticeRhythm from './rhythm.js';

const R=PracticeRhythm;
const section=(lead,guitar,keys,line,chords,bass,kit)=>({lead,guitar,keys,line,chords,bass,kit});
// Degrees are zero-based. Each recipe owns both the statement and the answer.
const recipes={
  rock:[
    {id:'riff-refrain',forms:['ABA','ABACAB'],themes:[[0,0,3,0],[0,0,6,0]],answer:[3,0,5,4],bridge:[5,3,4,4],ending:[3,0,4,0],motion:'answer',
      sections:[section('guitar','riff','chords','drive','punch','drive','backbeat'),section('keys','power','melody','sing','pulse','pulse','open'),section('guitar','melody','arpeggio','reply','offbeat','space','half')]},
    {id:'stop-and-answer',forms:['AB','ABA′B'],finalSection:'B′',themes:[[0,3,4,0],[0,3,6,0]],answer:[5,3,4,0],bridge:[3,5,3,4],ending:[5,3,4,0],motion:'call',
      sections:[section('guitar','power','melody','reply','stops','punch','stops'),section('guitar','melody','chords','drive','offbeat','drive','backbeat'),section('keys','arpeggio','melody','sing','space','pedal','half')]}
  ],
  doom:[
    {id:'pedal-and-response',forms:['AB','AABA'],themes:[[0,0,5,0],[0,0,6,0]],answer:[5,5,6,4],bridge:[0,1,5,6],ending:[5,6,6,0],motion:'descent',
      sections:[section('guitar','power','melody','reply','space','pedal','half'),section('keys','riff','arpeggio','sing','punch','space','stops'),section('guitar','power','melody','arch','held','pedal','half')]},
    {id:'slow-march',forms:['ABA′','ABCA'],beginnerForm:'AB',beginnerEnding:'A′',themes:[[0,5,6,0],[0,6,5,0]],answer:[0,6,5,4],bridge:[5,6,1,6],ending:[0,5,6,0],motion:'pedal',
      sections:[section('guitar','riff','arpeggio','march','pulse','march','march'),section('guitar','power','melody','arch','held','pedal','half'),section('keys','arpeggio','chords','reply','stops','punch','stops')]}
  ],
  blues:[
    {id:'shuffle-dialogue',forms:['ABC'],themes:[[0,0,0,0]],motion:'call',
      sections:[section('guitar','riff','chords','call','offbeat','drive','shuffle'),section('keys','melody','arpeggio','reply','offbeat','pulse','shuffle'),section('guitar','riff','chords','drive','punch','walk','open')]},
    {id:'quick-change-stops',forms:['ABC'],themes:[[0,3,0,0]],motion:'answer',
      sections:[section('guitar','power','melody','reply','stops','punch','stops'),section('keys','riff','chords','drive','pulse','walk','backbeat'),section('guitar','melody','arpeggio','call','space','punch','stops')]}
  ],
  gothic:[
    {id:'ostinato-and-thread',forms:['ABA′','ABACB'],themes:[[0,5,6,0],[0,6,5,0]],answer:[5,3,6,4],bridge:[0,3,5,4],ending:[5,6,4,0],motion:'descent',
      sections:[section('keys','arpeggio','melody','arch','space','pedal','march'),section('guitar','melody','chords','sing','punch','march','open'),section('keys','power','arpeggio','flow','held','space','half')]},
    {id:'dark-procession',forms:['ABAB','AABCB'],finalSection:'B′',themes:[[0,3,4,0],[0,6,5,0]],answer:[6,5,3,4],bridge:[5,1,6,4],ending:[6,5,4,0],motion:'sequence',
      sections:[section('guitar','power','arpeggio','march','punch','march','procession'),section('keys','arpeggio','melody','arch','offbeat','pedal','toll'),section('guitar','melody','chords','reply','held','space','half')]}
  ],
  baroque:[
    {id:'answered-invention',forms:['AABB','ABAB'],themes:[[0,3,4,0],[0,4,4,0]],answer:[4,1,3,4],bridge:[5,1,3,4],ending:[1,3,4,0],motion:'call',
      sections:[section('guitar','melody','arpeggio','call','offbeat','walk','continuo'),section('keys','arpeggio','melody','reply','space','pulse','cadence'),section('guitar','melody','arpeggio','flow','pulse','walk','continuo')]},
    {id:'descending-sequence',forms:['ABCA','ABACA'],finalSection:'A′',themes:[[0,1,4,0],[0,5,1,4]],answer:[5,1,3,4],bridge:[0,3,1,4],ending:[5,1,4,0],motion:'sequence',
      sections:[section('keys','arpeggio','melody','flow','pulse','walk','toll'),section('guitar','melody','arpeggio','march','punch','march','continuo'),section('keys','arpeggio','chords','reply','offbeat','pulse','cadence')]}
  ],
  lounge:[
    {id:'offbeat-comping',forms:['ABA','ABAC'],themes:[[0,5,1,4],[0,1,4,0]],answer:[3,2,1,4],bridge:[5,1,4,4],ending:[5,1,4,0],motion:'answer',
      sections:[section('keys','melody','chords','sing','offbeat','walk','lounge'),section('guitar','arpeggio','melody','reply','space','pulse','ride'),section('keys','melody','chords','arch','offbeat','walk','lounge')]},
    {id:'late-night-pedal',forms:['AABA','ABA′C'],finalSection:'A′',themes:[[0,0,3,4],[0,3,5,0]],answer:[1,4,2,5],bridge:[3,5,1,4],ending:[3,1,4,0],motion:'pedal',
      sections:[section('keys','arpeggio','melody','arch','space','pedal','ride'),section('guitar','melody','chords','reply','offbeat','punch','lounge'),section('keys','riff','melody','sing','held','pedal','toll')]}
  ],
  progressive:[
    {id:'accented-cells',forms:['ABA′','ABCA′'],themes:[[0,3,0,4],[0,6,3,0]],answer:[3,0,5,4],bridge:[0,5,3,4],ending:[6,3,4,0],motion:'rotate',
      sections:[section('guitar','riff','chords','cells','punch','march','odd'),section('keys','melody','arpeggio','sing','offbeat','space','open'),section('guitar','power','riff','cells','stops','punch','stops')]},
    {id:'layered-build',forms:['AABCA','ABCB'],finalSection:'B′',themes:[[0,3,5,4],[0,1,3,0]],answer:[1,3,5,4],bridge:[5,3,6,4],ending:[5,1,4,0],motion:'sequence',
      sections:[section('keys','arpeggio','melody','arch','held','pedal','toll'),section('guitar','melody','chords','flow','offbeat','drive','build'),section('guitar','power','riff','cells','punch','march','odd')]}
  ]
};

// Secondary harmony enters at the notated beat, independently of the
// selected key. Unlisted bars keep the full-length harmony.
const turns={
  'riff-refrain':{B:[[1,2,4]],C:[[1,3,4]]},
  'stop-and-answer':{A:[[2,3,4]],B:[[1,2,3]]},
  'slow-march':{B:[[1,2,6]]},
  'ostinato-and-thread':{B:[[1,3,6]]},
  'dark-procession':{A:[[2,2,6]],C:[[1,2,4]]},
  'answered-invention':{B:[[0,2,1],[1,2,4]]},
  'descending-sequence':{B:[[0,2,1],[1,2,4],[2,2,1]],C:[[1,3,4]]},
  'offbeat-comping':{A:[[1,2,4]],B:[[0,2,5],[2,2,4]]},
  'late-night-pedal':{B:[[1,3,4]]},
  'accented-cells':{A:[[1,3,3]],C:[[0,2,6],[2,3,4]]},
  'layered-build':{B:[[1,2,4]],C:[[1,2,3],[2,2,4]]}
};

// Duration symbols describe both attacks and the spaces around them. The
// first cell of each pair also works with quarter-note-only pitched parts.
// The accompaniment develops across grades while the featured technique
// keeps its own rhythm. Eighth-note metres use the actual beat groups below.
const development={
  doom:['march','weight','march','weight'],
  blues:['drive','answer','shuffle','answer'],
  gothic:['march','thread','flow','thread'],
  baroque:['walk','flow','flow','flow'],
  lounge:['offbeat','comp','answer','comp'],
  progressive:['cells','drive','flow','cross']
};
function develop(style,grade,role,bar,meter,profile){
  const level=Number(grade>=4)+2*Number(role==='guitar');
  return rhythm(development[style][level],bar,meter,profile);
}

const cells={
  weight:['q e e q e e','e e e e q -e e'],
  answer:['e e q e e q','-e e e e q e e'],
  shuffle:['e e e e q e e','q e e e e e e'],
  thread:['e e q q e e','e e e e e e q'],
  comp:['-e e q e e q','e e -e e q e e'],
  cross:['e e e q e e e','e q e e e e e'],
  held:['w','h h'],space:['h -q q','q -q h'],pulse:['q q q q','h q q'],
  sing:['q q h','h q q'],arch:['q h q','h q -q'],drive:['q q q q','e e q e e q'],
  punch:['q -q q -q','q -e e q -q'],stops:['q -q -q q','q -q q -q'],
  offbeat:['-q q -q q','-e q -e -e q -e'],march:['h q q','q e e q q'],
  call:['q q -h','e e q -h'],reply:['-h q q','-q e e h'],flow:['q q q q','e e e e e e e e'],
  walk:['q q q q','q q e e q'],pedal:['w','h -h'],cells:['q h q','e q e q q']
};
const sparse=new Set(['held','space','pedal','stops','punch']);
function rhythm(name,bar,meter,profile){
  const decode=cell=>cell.split(' ').map(token=>token[0]==='-'?{d:token.slice(1),r:1}:{d:token});
  const family=cells[name],detailed=decode(family[bar%2]);
  if(meter.d===4)return R.supports(detailed,profile,meter.len)?detailed:decode(family[0]);
  return meter.groups.flatMap((group,i)=>{
    const long=group===3?'q.':'q';
    if(name==='comp')return [{d:'e',r:1},{d:group===3?'q':'e'}];
    if(name==='offbeat'||name==='reply'&&i%2===0)return [{d:'e',r:1},{d:group===3?'q':'e'}];
    if(sparse.has(name)||name==='call'&&i>=meter.groups.length/2)return [{d:long,...(i%2===1&&name!=='held'?{r:1}:{})}];
    if(['drive','flow','cells','walk','shuffle','answer','thread','weight','cross'].includes(name)&&((bar+i)%2||name==='flow'||name==='cross'))return Array.from({length:group},()=>({d:'e'}));
    return [{d:long}];
  });
}

// Eighth-note slots for kick, snare and a single upper limb. Alternative
// bars retain a groove's backbeat while changing its pickup.
const kits={
  backbeat:{kick:[[0,4,5],[0,3,4]],snare:[2,6],upper:[0,2,4,6],cymbal:42},
  open:{kick:[[0,4],[0,4,7]],snare:[2,6],upper:[0,1,2,3,4,5,6,7],cymbal:42},
  half:{kick:[[0,6],[0,3]],snare:[4],upper:[0,4],cymbal:42},
  stops:{kick:[[0,6],[0,4]],snare:[4],upper:[0,4],cymbal:42},
  march:{kick:[[0,4],[0,6]],snare:[4],upper:[0,2,4,6],cymbal:42},
  procession:{kick:[[0,3,6],[0,4]],snare:[4,7],upper:[0,2,4,6],cymbal:45},
  toll:{kick:[[0],[0,4]],snare:[6],upper:[0,4],cymbal:51},
  shuffle:{kick:[[0,4],[0,3,4]],snare:[2,6],upper:[0,1,2,3,4,5,6,7],cymbal:51},
  continuo:{kick:[[0],[0,4]],snare:[6],upper:[0,2,4,6],cymbal:42,sideStick:true},
  cadence:{kick:[[0],[4]],snare:[6],upper:[0,4],cymbal:42,sideStick:true},
  lounge:{kick:[[0,3,5],[0,4,7]],snare:[2,6],upper:[1,3,5,7],cymbal:42,sideStick:true},
  ride:{kick:[[0,4],[0,5]],snare:[6],upper:[0,2,5,7],cymbal:51,sideStick:true},
  odd:{kick:[[0,3,6],[0,2,5]],snare:[3,6],upper:[0,3,6],cymbal:42},
  build:{kick:[[0,4,6],[0,3,5]],snare:[2,6],upper:[0,2,3,4,6,7],cymbal:51}
};
function drums(name,bar,meter,grade,focus){
  const kit=kits[name],count=meter.len*2,compound=meter.compound;
  const slot=i=>compound?Math.floor(i/2)*3+(i%2?2:0):Math.round(i*count/8);
  const swingRide=grade>=5&&focus==='swingGroove'&&meter.d===4;
  const kick=new Set((swingRide?[0,2,4,6]:kit.kick[bar%2]).map(slot));
  const snare=new Set((swingRide?[2,6]:kit.snare).map(slot));
  const upper=new Set((swingRide?[0,2,3,4,6,7]:kit.upper).map(slot));
  if(name==='odd'&&meter.d===8&&!compound){
    let at=0;kick.clear();upper.clear();snare.clear();
    for(const [i,group] of meter.groups.entries()){upper.add(at);(i%2?snare:kick).add(at);at+=group;}
    kick.add(count-1);
  }
  const close=grade>=4&&focus==='openHat'?
    meter.d===8?count-meter.groups.at(-1):count-2:-1;
  const voice=play=>{
    const notes=[];let at=0;
    const groups=meter.d===8?meter.groups:Array(count/2).fill(2);
    for(const size of groups){
      const group=Array.from({length:size},(_,i)=>({d:'e',...play(at+i)}));
      notes.push(...(group.every(n=>n.r)?[{d:size===3?'q.':'q',r:1}]:group));
      at+=size;
    }
    return notes;
  };
  const p=m=>Music.name(m);
  const notes=voice(i=>{
    if(i===close)return{r:1};
    const crash=grade>=3&&bar===0&&i===0&&['open','build'].includes(name);
    const open=close>=0&&i===close-1;
    if(!crash&&!open&&!upper.has(i))return{r:1};
    const ride=swingRide||grade>=4&&focus==='cymbalChanges'&&bar%2;
    const cymbal=ride?(grade>=5&&bar%2&&i===0?53:51):close>=0?42:kit.cymbal;
    return{p:p(crash?49:open?46:cymbal),velocity:crash?76:open?54:i%2?42:kit.sideStick?46:55};
  });
  const bass=voice(i=>{
    const hits=[];
    if(kick.has(i)&&(!snare.has(i)||grade>=4))hits.push([p(36),swingRide?52:i===0?88:kit.sideStick?70:80]);
    if(snare.has(i))hits.push([p(kit.sideStick?37:38),kit.sideStick?61:83]);
    if(i===close)hits.push([p(44),53]);
    if(!hits.length)return{r:1};
    if(hits.length===1)return{p:hits[0][0],velocity:hits[0][1]};
    return{p:hits.map(([pitch])=>pitch),velocities:hits.map(([,velocity])=>velocity)};
  });
  return {notes,bass};
}

function select(style,seed){
  const variants=recipes[style],index=Object.keys(recipes).indexOf(style)+1;
  let hash=(seed^Math.imul(index,0x9e3779b9))>>>0;
  hash=Math.imul(hash^(hash>>>16),0x7feb352d);
  return variants[(hash^(hash>>>15))>>>31];
}
export default {recipes,select,rhythm,develop,drums,turns};
