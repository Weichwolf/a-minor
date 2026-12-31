import i18n from '../../i18n/i18n.js';
import {escapeMarkup as esc} from '../../core/escape.js';

export const level=g=>g===6?'Festigung':g?'Grade '+g:'Debut';
const names={warmup:'Einspielen',review:'Wiederholen',study:'Erarbeiten',transfer:'Transfer',full:'Durchlauf'};
const metrics={pitch:'Treffer',timing:'Timing',full:'Originaltempo',review:'Wiederholung',transfer:'Transfer'};
const rate=value=>value==null?'–':value+' %';
const clock=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
const $=id=>document.getElementById(id);

export function progress(plan){
  const {calendar,seconds,goal,targets,blocks,milestones,skills,trends}=plan;
  const active=calendar.instruments[plan.role];
  $('goal').textContent=clock(seconds)+' / '+goal+' min';
  $('steps').value=Math.min(1,seconds/(60*goal));
  $('streak').textContent=active.week+' / 4 Übungstage diese Woche';
  $('guidance').textContent=seconds>=goal*60?'Tagesziel erreicht. Zeit für eine Pause.':
    'Gezählt wird die Spielzeit ausgewerteter Versuche.';
  $('coach-note').textContent=plan.note;
  $('budget').innerHTML=Object.entries(targets).map(([key,target])=>
    `<div class="between"><span>${names[key]}</span><span>${clock(blocks[key]||0)} / ${clock(target)}</span></div>`).join('');
  $('path').innerHTML=`<h2>Ziel Grade 5 · 36 Monate</h2>
    <p>Seit Planbeginn am ${calendar.start.split('-').reverse().join('.')} zählen gemeinsame Übungstage einmal. Die Stufen richten sich nach deinen Durchläufen.</p>
    <div class="numbers">${[['Keyboard',calendar.instruments.keys],['Gitarre',calendar.instruments.guitar],['Gesamt',calendar.shared]].map(([label,data])=>
      `<div><strong>${data.days} / 600</strong>${label}</div>`).join('')}</div>
    <p>Richtwert bis heute · ${calendar.expected} Tage</p>
    ${milestones.map(({end,days,total,secure,perfect},i)=>`<div class="entry"><b>${level(i)}</b>
      <small>bis ${end.split('-').reverse().join('.')}</small><small>Tag ${days}</small>
      <span>${total?secure+' / '+total+' sicher · '+perfect+' perfekt':'Keine Stücke'}</span></div>`).join('')}
    <p>„Sicher“ erfordert drei Durchläufe an verschiedenen Tagen im Originaltempo mit mindestens 95 %, davon einmal 98 %. Bei Grade 5 zählen nur Läufe ab 98 %. „Perfekt“ markiert einen Bestwert von 100 % im Originaltempo.</p>`;
  $('profile').innerHTML=`<h2>Kompetenzprofil</h2>
    <p>Durchschnitt der letzten fünf gewerteten Versuche je Bereich im Vergleich zu den fünf davor. Ein Strich bedeutet, dass noch keine Werte vorliegen.</p>
    ${Object.entries(metrics).map(([key,name])=>`<div class="entry"><b>${name}</b><small>zuvor ${rate(trends[key].previous)}</small>
      <strong>${rate(trends[key].recent)}</strong></div>`).join('')}
    <h2>Generatorübungen nach Stufe</h2>
    ${skills.map(s=>`<div class="entry"><span>${esc(i18n.t('focus_'+s.skill))}</span><small>${level(s.grade)} · ${s.count}×</small>
      <small>zuvor ${rate(s.previous)}</small><strong>${rate(s.recent)}</strong></div>`).join('')||'<p>Nach deiner ersten Generatorübung erscheint hier der geübte Schwerpunkt.</p>'}`;
}
