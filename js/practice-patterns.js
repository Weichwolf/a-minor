AM.practicePatterns = (() => {
  const N=AM.notation,R=AM.practiceRhythm;
  const roles=['guitar','keys','bass','drums'],feels=['straight','swing','compound'];
  const prefix=0xf4,shortPrefix=0xf5;
  const section='B',bar=1;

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
    const tag=seed>>>24,short=tag===shortPrefix;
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

  function candidate(seed,role,profile,style){
    const feel=AM.practiceDesign.groove(profile.grade,style,seed/0x100000000);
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

  function percussion(cells,reference){
    const byBeat=voice=>{
      let time=0;const hits=new Map();
      for(const note of voice){if(!note.r)hits.set(Math.round(time*480),note);time+=N.dur(note.d);}
      return hits;
    };
    const upper=byBeat(reference.notes),lower=byBeat(reference.bass);
    const notes=[],bass=[];let beat=0;
    for(const cell of cells){
      const at=Math.round(beat*480),top=upper.get(at),bottom=lower.get(at);
      const hit=(n,fallback)=>n?{...cell,p:n.p,...(n.velocities?{velocities:n.velocities}:{velocity:n.velocity??78})}:
        fallback?{...cell,p:'C2',velocity:76}:{...cell,r:1};
      notes.push(cell.r?{...cell}:hit(top,false));
      bass.push(cell.r?{...cell}:hit(bottom,!top));
      beat+=N.dur(cell.d);
    }
    return {notes,bass};
  }

  return {seedFor,read,candidate,matches,percussion,section,bar};
})();
