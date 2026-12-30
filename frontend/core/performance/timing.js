// A chord counts as one onset. Use a robust centre so that a missed
// subdivision or a single late stroke cannot move the timing reference.
export function median(values){
  const sorted=[...values].sort((a,b)=>a-b),i=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2;
}

export function timingSample(onsets){
  const values=[...onsets.values()].map(median),count=values.length;
  if(count<2)return null;
  const center=median(values),distances=values.map(x=>Math.abs(x-center));
  const half=Math.floor(count/2);
  return {
    center:Math.round(center),count,jitter:Math.round(median(distances)),
    steady:Math.abs(median(values.slice(0,half))-median(values.slice(-half)))<=55&&
      distances.filter(d=>d<=55).length>=count*.75
  };
}

// The Analyser measures absolute MIDI ticks. Use the same positions for
// matching and export, including tempo changes and the lesson's lead-in.
export function clock(ppq,position){
  const limits=scale=>[.05,.08,.12,.18,.25].map(x=>Math.trunc(Math.fround(ppq*Math.fround(x*scale))));
  return {position,start:limits(1),end:limits(2)};
}
