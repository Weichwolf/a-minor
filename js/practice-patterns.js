AM.practicePatterns = (() => {
  const N=AM.notation,R=AM.practiceRhythm;
  const roles=['guitar','keys','bass','drums'],feels=['straight','swing','compound'];
  const prefix=0xf4,shortPrefix=0xf5;
  const fillPrefix=0xf0,compoundKitPrefix=0xf6,kitPrefix=0xf8;
  const coordinationPrefix=2**48;
  const layouts=['standard','highTom','middleTom','lowTom','twoCymbals','footHat'];
  const toms={highTom:'C3',middleTom:'A2',lowTom:'G2'};
  const fillLeads=[[1,4,15],[9,4,5],[5,8,15],[0,0,0]];
  const fillVoices=[null,'C2','D2','G2','A2','C3','C#3','D2'];
  const section='B',bar=1;
  const validSeed=n=>Number.isSafeInteger(n)&&n>=0&&(n<=0xffffffff||
    n>=coordinationPrefix&&n<(layouts.length*feels.length+1)*coordinationPrefix);

  // One reserved seed range describes an original rhythm exercise. The four
  // five-bit groups are pulses. Bits 0–3 mark attacks, bit 4 selects triplets.
  // Tonality, voicing, accompaniment and form still come from the style recipe.
  function seedFor(role,feel,groups,short=false){
    const instrument=roles.indexOf(role),groove=feels.indexOf(feel);
    if(instrument<0||groove<0||groups.length!==4||groups.some(g=>!Number.isInteger(g)||g<0||g>31))throw Error('Invalid rhythm exercise');
    const mask=groups.reduce((n,group,i)=>n|(group<<(i*5)),0);
    return (((short?shortPrefix:prefix)<<24)|(groove<<22)|(instrument<<20)|mask)>>>0;
  }

  function straight(group,profile,short=false){
    const steps=Array.from({length:4},(_,i)=>i).filter(i=>group&(1<<i));
    if(!steps.length)return [{d:'q',r:1}];
    const values=R.values(profile).filter(d=>!d.endsWith('t')&&N.dur(d)<=1);
    function fill(units,rest){
      const result=[];
      while(units>0){
        const fits=values.filter(d=>N.dur(d)*4<=units);
        const d=short&&!rest?fits.reduce((best,d)=>N.dur(d)<N.dur(best)?d:best,fits[0]):fits[0];
        if(!d)return null;
        result.push({d,...(rest?{r:1}:{})});
        units-=N.dur(d)*4;
        rest=true;
      }
      return result;
    }
    const chunks=[fill(steps[0],true),...steps.map((i,j)=>fill((steps[j+1]??4)-i,false))];
    return chunks.every(Boolean)?chunks.flat():null;
  }

  function read(seed,profile){
    if(!validSeed(seed))return null;
    if(seed>=coordinationPrefix)return readCoordination(seed,profile);
    const tag=seed>>>24,short=tag===shortPrefix;
    if(tag>=fillPrefix&&tag<fillPrefix+fillLeads.length)return readFill(seed,profile);
    if(tag>=kitPrefix)return readKit(seed,profile);
    if(tag===compoundKitPrefix||tag===compoundKitPrefix+1){
      if(profile.grade<5)return null;
      const kick=seed&4095,snare=(seed>>>12)&4095,upper=tag===compoundKitPrefix?0x249:0xfff;
      return {role:'drums',feel:'compound',kit:kitVoices(kick,snare,upper,12,0,'compound')};
    }
    if(tag!==prefix&&!short)return null;
    const role=roles[(seed>>>20)&3],feel=feels[(seed>>>22)&3],rhythms=profile.rhythms[role];
    if(!feel||(feel!=='straight'&&profile.grade<5)||short&&(role==='drums'||profile.grade<2))return null;
    const cells=[];
    for(let i=0;i<4;i++){
      const group=(seed>>>(i*5))&31;
      if(feel==='compound'||group&16){
        if(group&8||(feel!=='compound'&&!rhythms.triplets))return null;
        const tuplet=feel!=='compound';
        const notes=Array.from({length:3},(_,j)=>({d:tuplet?'et':'e',...(group&(1<<j)?{}:{r:1}),
          ...(tuplet&&j===0?{tuplet:3}:tuplet&&j===2?{tupletEnd:true}:{})}));
        cells.push(...notes);
      }else{
        const subdivision=feel==='swing'?{...rhythms,shortest:'e'}:rhythms;
        const notes=straight(group,subdivision,short);
        if(!notes)return null;
        cells.push(...notes);
      }
    }
    return {role,feel,cells};
  }

  // Three eighth-note lanes fit in the low bytes. The header selects
  // straight/swing and a playable pair of hand voices.
  function kitSeed(kick,snare,upper,feel='straight',kit=0){
    if(![kick,snare,upper,kit].every(Number.isInteger)||[kick,snare,upper].some(n=>n<0||n>255)||kit<0||kit>3||
      !['straight','swing'].includes(feel))throw Error('Invalid drum exercise');
    return (((kitPrefix|kit|(feel==='swing'?4:0))<<24)|(upper<<16)|(snare<<8)|kick)>>>0;
  }

  // Each sixteenth has one bit for kick, snare/tom and cymbal. The
  // high bit keeps these exercises distinct from existing 32-bit seeds.
  function coordinationSeed(cells,feel='straight',layout='standard'){
    const groove=feels.indexOf(feel),part=layouts.indexOf(layout);
    if(groove<0||part<0||cells.length!==(groove===0?16:12)||cells.some(n=>!Number.isInteger(n)||n<0||n>7))throw Error('Invalid coordination exercise');
    return coordinationPrefix*(1+groove+part*feels.length)+cells.reduce((n,cell,i)=>n+cell*8**i,0);
  }

  function readCoordination(seed,profile){
    const grade=profile.grade,tag=Math.floor(seed/coordinationPrefix)-1;
    const feel=feels[tag%feels.length],layout=layouts[Math.floor(tag/feels.length)],straight=feel==='straight',pulse=straight?4:3;
    const slots=Array.from({length:4*pulse},(_,i)=>Math.floor((seed%coordinationPrefix)/8**i)%8);
    if(!straight&&grade<5||grade<4&&(layout!=='standard'||slots.includes(7))||grade<1&&slots.some((n,i)=>i%2&&n)||
      grade<4&&slots.some((n,i)=>(n&1)&&(slots[i-1]&1)))return null;
    const notes=[],bass=[];
    let tomStroke=0;
    function stroke(i,rhythm){
      const value=slots[i],next=slots[i+1];
      const cymbal=value&4,kick=value&1,hand=value&2;
      const moving=layout==='standard'&&i>=2*pulse&&grade>=2&&!cymbal&&hand&&(i%pulse||((slots[i-1]|next)&2));
      const snare=layout==='twoCymbals'&&value===7?'C#3':layout==='footHat'&&i===0&&value===7?'G#2':
        moving?['D2','C3','A2','G2'][tomStroke++%4]:'D2';
      const cymbalPitch=toms[layout]??(layout==='footHat'&&i===0&&value===7?'C#3':feel==='swing'?'D#3':'F#2');
      const kickVelocity=feel==='swing'?54:82;
      notes.push(cymbal?{...rhythm,p:cymbalPitch,velocity:i%pulse?45:58}:{...rhythm,r:1});
      bass.push(kick&&hand?{...rhythm,p:['C2',snare],velocities:[kickVelocity,77]}:
        kick||hand?{...rhythm,p:kick?'C2':snare,velocity:kick?kickVelocity:i%pulse?66:81}:{...rhythm,r:1});
    }
    for(let at=0;at<slots.length;at+=pulse){
      if(straight){
        for(let i=at;i<at+pulse;){
          const paired=i%2===0&&!slots[i+1];
          stroke(i,{d:paired?'e':'s'});i+=paired?2:1;
        }
      }else if(feel==='compound'){
        for(let i=at;i<at+pulse;i++)stroke(i,{d:'e'});
      }else if(slots[at+1]){
        stroke(at,{d:'et',tuplet:3});stroke(at+1,{d:'et'});stroke(at+2,{d:'et',tupletEnd:true});
      }else{
        stroke(at,{d:'e'});stroke(at+2,{d:'e'});
      }
    }
    return {role:'drums',feel,kit:{notes,bass}};
  }

  function fillSeed(lead,strokes){
    if(!Number.isInteger(lead)||!fillLeads[lead]||strokes.length!==8||strokes.some(n=>!Number.isInteger(n)||n<0||n>=fillVoices.length))throw Error('Invalid fill exercise');
    return (((fillPrefix+lead)<<24)|strokes.reduce((mask,n,i)=>mask|(n<<(i*3)),0))>>>0;
  }

  function readFill(seed,profile){
    if(profile.grade<1)return null;
    const strokes=Array.from({length:8},(_,i)=>(seed>>>(i*3))&7);
    const hasPickup=strokes.slice(0,4).some(Boolean);
    if(profile.grade<3&&(hasPickup||strokes.includes(6))||
      profile.grade<4&&(strokes.includes(7)||strokes.some((n,i)=>n===1&&strokes[i-1]===1)))return null;
    const [kick,snare,upper]=fillLeads[(seed>>>24)-fillPrefix],kit=kitVoices(kick,snare,upper,4,0,'straight');
    const first=hasPickup?0:4;
    if(first)for(const voice of [kit.notes,kit.bass])voice.push({d:'q',r:1});
    for(let i=first;i<strokes.length;i++){
      const stroke=strokes[i];
      const p=fillVoices[stroke],ghost=stroke===7;
      const hand=p&&stroke!==1?{d:'s',p,velocity:ghost?44:i%2?66:82,...(ghost?{ghost:1}:{})}:{d:'s',r:1};
      kit.notes.push(hand);
      kit.bass.push(stroke===1?{d:'s',p,velocity:80}:{d:'s',r:1});
    }
    return {role:'drums',feel:'straight',kit};
  }

  function compoundKitSeed(kick,snare,fullHat=false){
    if([kick,snare].some(n=>!Number.isInteger(n)||n<0||n>4095))throw Error('Invalid compound drum exercise');
    return (((compoundKitPrefix|(fullHat?1:0))<<24)|(snare<<12)|kick)>>>0;
  }

  function readKit(seed,profile){
    const kit=(seed>>>24)&3,feel=(seed>>>26)&1?'swing':'straight';
    const kick=seed&255,snare=(seed>>>8)&255,upper=(seed>>>16)&255;
    if(feel==='swing'&&profile.grade<5||kit===1&&profile.grade<4||kit>=2&&profile.grade<3||
      profile.grade<4&&(kick&snare&upper)||profile.grade===0&&(snare&0xaa))return null;
    return {role:'drums',feel,kit:kitVoices(kick,snare,upper,8,kit,feel)};
  }

  function kitVoices(kick,snare,upper,count,kit,feel){
    const notes=[],bass=[],cymbal=kit>=2?'D#3':'F#2',stick=kit===3?'C#2':'D2',kickVelocity=feel==='swing'?54:82;
    const pulse=feel==='compound'?3:2;
    for(let i=0;i<count;i++){
      const bit=1<<i;
      const top=upper&bit?kit===1&&i%2?'A#2':cymbal:null;
      notes.push(top?{d:'e',p:top,velocity:i%pulse?47:59}:{d:'e',r:1});
      const low=kick&bit,snap=snare&bit;
      bass.push(low&&snap?{d:'e',p:['C2',stick],velocities:[kickVelocity,80]}:
        low||snap?{d:'e',p:low?'C2':stick,velocity:low?kickVelocity:80}:{d:'e',r:1});
    }
    return {notes,bass};
  }

  function kitCandidate(seed,profile,feel){
    const grade=profile.grade;
    const kick=1|((seed>>>4)&(grade===0?0x32:0xb9));
    const snare=0x44|((seed>>>11)&(grade<2?0:0x22));
    let upper=0x55|((seed>>>17)&0xaa);
    if(grade<4)upper&=~(kick&snare);
    const kit=grade>=3&&((seed>>>23)&1)?2+((seed>>>25)&1):0;
    return kitSeed(kick,snare,upper,feel,kit);
  }

  function candidate(seed,role,profile,style){
    const feel=AM.practiceDesign.groove(profile.grade,style,seed/0x100000000);
    if(role==='drums'&&profile.grade>=3&&seed%8===3){
      const slots=feel==='straight'?Array.from({length:16},(_,i)=>
        (i%2===0&&i<12?4:0)|(i%8===0||i===11&&seed&256?1:0)|(i%8===4||i>=12&&((seed>>>i)&1)?2:0)):
        [5,0,4,6,0,4,5,(seed>>>7)&3,4,6,(seed>>>9)&2,4];
      const layout=profile.grade>=4&&feel==='straight'&&seed%16===11?layouts[1+(seed>>>20)%5]:'standard';
      if(['twoCymbals','footHat'].includes(layout))slots[0]=7;
      return coordinationSeed(slots,feel,layout);
    }
    if(role==='drums'&&feel==='straight'&&profile.grade>=1&&['rock','progressive'].includes(style)&&seed%16===7){
      const pickup=profile.grade<3?[0,0,0,0]:[2,2,5,5];
      const tom=3+(seed>>>21)%3;
      return fillSeed((seed>>>26)%3,[...pickup,2,seed&32?tom:2,tom,3]);
    }
    if(role==='drums'&&seed%4===1){
      if(feel==='compound')return compoundKitSeed(1|((seed>>>8)&0x6e8),0x208|((seed>>>20)&0x460),!!(seed&256));
      return kitCandidate(seed,profile,feel);
    }
    const {shortest,triplets}=profile.rhythms[role];
    const pulse=feel==='compound'?[0,1,5,7,1,5]:shortest==='q'?[0,1,1,1]:[0,1,4,5,5,1,1,5];
    const subdivisions=feel==='compound'?[2,3,4,6]:feel==='straight'&&shortest==='s'?
      [2,3,6,7,8,9,10,11,12,13,14,15]:[];
    const options=[...pulse,...subdivisions,...(triplets&&feel!=='compound'?[17,18,19,20,21,22,23]:[])];
    const groups=Array.from({length:4},(_,i)=>options[((seed>>>(i*7))&127)%options.length]);
    const short=feel==='straight'&&role!=='drums'&&profile.grade>=2&&seed%8===3;
    return seedFor(role,feel,groups,short);
  }

  const matches=(study,role,name,index)=>study?.role===role&&name===section&&index===bar;

  function percussion(cells,reference,{grade,fill}){
    const byBeat=voice=>{
      let time=0;const hits=new Map();
      for(const note of voice){if(!note.r)hits.set(Math.round(time*480),note);time+=N.dur(note.d);}
      return hits;
    };
    const upper=byBeat(reference.notes),lower=byBeat(reference.bass);
    const notes=[],bass=[];let beat=0,fillStroke=0;
    for(const cell of cells){
      const at=Math.round(beat*480),top=upper.get(at),bottom=lower.get(at);
      const rapidly=at%240!==0||N.dur(cell.d)<.5;
      const hit=n=>n?{...cell,p:n.p,...(n.velocities?{velocities:n.velocities}:{velocity:n.velocity??78}),
        ...(n.ghost?{ghost:1}:{})}:{...cell,r:1};
      if(cell.r){notes.push({...cell});bass.push({...cell});}
      else if(rapidly){
        // Short subdivisions belong to the hands. Leave the kick on the
        // pulse while the fill moves between snare and toms.
        const p=fill?['D2','D2','C3','A2','G2'][fillStroke%5]:'D2';
        const ghost=grade>=4&&p==='D2'&&at%480!==0&&fillStroke%2===1;
        notes.push(hit({p,velocity:ghost?44:fillStroke%2?64:83,ghost}));
        bass.push(hit(at%480===0&&[].concat(bottom?.p).includes('C2')?{p:'C2',velocity:76}:null));
        fillStroke++;
      }else{
        notes.push(hit(top));
        bass.push(hit(bottom||(!top?{p:'C2',velocity:76}:null)));
        fillStroke=0;
      }
      beat+=N.dur(cell.d);
    }
    return {notes,bass};
  }

  return {validSeed,seedFor,kitSeed,fillSeed,coordinationSeed,compoundKitSeed,read,candidate,matches,percussion,section,bar};
})();
