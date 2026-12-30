import Music from '../../core/music/music.js';
import Notation from '../../core/notation/notation.js';

export function createEvaluation(root,language='de',onScore=()=>{}){
  const tr=(de,en)=>language==='en'?en:de;
  const scores=root.querySelector('#rep-scores'),tabs=root.querySelector('#display');
  const panel=document.createElement('div');
  panel.id='analysis';scores.after(panel);
  tabs.innerHTML=`<button id="staff-view">${tr('Noten','Score')}</button><button id="analysis-view">${tr('Auswertung','Analysis')}</button>`;
  const [staff,details]=tabs.children;
  function display(show){
    scores.hidden=!show;panel.hidden=show;
    staff.setAttribute('aria-pressed',show);details.setAttribute('aria-pressed',!show);
    if(show)onScore();
  }
  let saved=[];
  function reset(){
    saved=[];
    panel.onclick=panel.onfocusin=panel.onkeydown=null;
    staff.disabled=false;
    panel.textContent=tr('Nach dem Mitspielen siehst du hier jede Note im Vergleich.','Play with evaluation enabled to compare individual notes here.');
    display(true);
  }
  function restore(runs){
    saved=runs;
    if(runs.length)renderRun(runs,0);
  }
  function renderRun(runs,index){
    const {result,role,bars}=runs[index].open();
    draw(result,role,bars);
    const selector=document.createElement(runs.length>1?'select':'p');
    selector.className='analysis-run';
    if(runs.length>1){
      selector.setAttribute('aria-label',tr('Durchlauf','Take'));
      runs.forEach((run,i)=>selector.add(new Option(run.label,i)));
      selector.selectedIndex=index;
      selector.onchange=()=>renderRun(runs,selector.selectedIndex);
    }else selector.textContent=runs[index].label;
    panel.prepend(selector);
  }
  function report(result,role,bars,show=true){
    if(saved.length){
      const current={label:tr('Aktueller Lauf','Current take')+' · '+result.grade+' %',open:()=>({result,role,bars})};
      renderRun([current,...saved],0);
    }else draw(result,role,bars);
    if(show)display(false);
  }
  function draw(result,role,bars){
    panel.scrollTop=0;
    panel.onclick=panel.onfocusin=panel.onkeydown=null;
    panel.innerHTML=`<div class="summary"><strong>${result.grade} %</strong>
      <span>${result.pitch} % ${tr('Treffer','accuracy')} · ${result.timing} % Timing<br>${result.missed} ${tr('verpasst','missed')} · ${result.extra} ${tr('zusätzlich','extra')}</span></div>`;
    if(!result.marks){
      panel.insertAdjacentHTML('beforeend',`<p>${tr('Für diesen früheren Lauf wurden nur die Kennzahlen gespeichert.','Only summary metrics were saved for this earlier take.')}</p>`);
      return;
    }
    const name=p=>Number.isInteger(p)?Music.name(p):'';
    const ms=value=>value==null?'':Math.round(value*1000);
    const headings=tr(['Takt','Soll','Ist','Einsatz (ms)','Ende (ms)','Wertung (%)','Status','Gesamt (%)'],
      ['Bar','Target','Played','Start (ms)','End (ms)','Grade (%)','Status','Overall (%)']);
    let bar=0;
    const rows=result.marks.map(m=>{
      while(bar+1<bars.length&&bars[bar+1].start<=m.t+.0001)bar++;
      const state=!m.expected?tr('Zusätzlich','Extra'):!m.hit?tr('Fehlt','Missing'):tr('Gespielt','Played');
      return [(bars[bar]?.number??m.bar)+1,name(m.expected?.p),name(m.hit?.p),ms(m.start),ms(m.end),m.grade,state,result.grade];
    });
    const descriptions=rows.map(([number,expected,hit,start,end,grade,state])=>{
      const offset=v=>(v>0?'+':'')+v+' ms';
      const timing=expected&&hit?`${tr('Einsatz','Start')} ${offset(start)} · ${tr('Ende','End')} ${offset(end)}`:state;
      return `${headings[0]} ${number} · ${expected||hit} · ${timing} · ${grade} %`;
    });
    const legend={good:'90–100 %',near:'70 %',off:'0–50 %',missing:tr('Fehlt','Missing'),extra:tr('Zusätzlich','Extra')};
    panel.querySelector('.summary').insertAdjacentHTML('beforeend',
      `<button type="button" class="copy-csv">${tr('CSV kopieren','Copy CSV')}</button>`);
    panel.insertAdjacentHTML('beforeend',`
      <div class="legend">${Object.entries(legend).map(([key,text])=>`<span class="${key}">${text}</span>`).join('')}</div>
      <p>${tr('Notenkopf = Einsatz · Balken = Tonende. Der Einsatz zählt doppelt.','Notehead = start · Bar = ending. Starts count twice.')}
      ${['bass','guitar'].includes(role)?tr('Akkordtöne und Tonenden sind geschätzt.','Chord tones and endings are estimated.'):''}</p>
      <output>${tr('Note auswählen für Details in Millisekunden.','Select a note for details in milliseconds.')}</output>
      ${Notation.comparison(bars,result.marks,role,{bar:headings[0],tracks:headings.slice(1,3),describe:i=>descriptions[i]})}`);
    const button=panel.querySelector('.copy-csv'),output=panel.querySelector('output');
    button.onclick=async()=>{
      const csv=[headings,...rows].map(row=>row.join(',')).join('\r\n');
      try{
        await navigator.clipboard.writeText(csv);
        button.textContent=tr('CSV kopiert ✓','CSV copied ✓');
      }catch{
        let field=panel.querySelector('textarea');
        if(!field){
          field=document.createElement('textarea');
          field.readOnly=true;
          field.setAttribute('aria-label','CSV');
          button.parentElement.after(field);
        }
        field.value=csv;field.focus();field.select();
        output.textContent=tr('Zwischenablage blockiert. Markierten CSV-Text manuell kopieren.','Clipboard blocked. Copy the selected CSV text manually.');
      }
    };
    let selected=[];
    function inspect(event){
      const note=event.target.closest('[data-mark]');
      if(!note)return;
      selected.forEach(el=>el.classList.remove('selected'));
      selected=panel.querySelectorAll(`[data-mark="${note.dataset.mark}"]`);
      selected.forEach(el=>el.classList.add('selected'));
      output.textContent=descriptions[note.dataset.mark];
    }
    panel.onclick=panel.onfocusin=inspect;
    panel.onkeydown=event=>{
      if(event.target.matches('[data-mark]')&&['Enter',' '].includes(event.key)){
        event.preventDefault();inspect(event);
      }
    };

  }
  staff.onclick=()=>display(true);
  details.onclick=()=>display(false);
  reset();
  return {display,report,reset,restore};
}
