import i18n from '../../i18n/i18n.js';
import {escapeMarkup as esc} from '../../core/escape.js';

export const level=g=>g===6?'Festigung':g?'Grade '+g:'Debut';
const metrics={pitch:'Treffer',timing:'Timing',full:'Originaltempo',review:'Wiederholung',transfer:'Transfer'};
const rate=value=>value==null?'–':value+' %';
const clock=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
const $=id=>document.getElementById(id);

export function award(stars,levels){
  const name=['Noch offen','Hälfte erreicht','Vollständig',...Object.keys(levels)][stars];
  return `<span class="award" aria-label="${stars} von 5 Sternen · ${name}" title="${name}"><span aria-hidden="true">${'★'.repeat(stars)}<span>${'☆'.repeat(5-stars)}</span></span> ${name}</span>`;
}

export function rating(score,levels){
  return Object.keys(levels).filter(key=>score>=levels[key]).at(-1)??'Weiter üben';
}

export function progress(plan){
  const {calendar,seconds,goal,milestones,skills,trends,levels}=plan;
  const active=calendar.instruments[plan.role];
  $('goal').textContent=goal.complete?'Erreicht ✓':goal.confirmed+' / '+goal.target;
  $('steps').value=goal.complete?1:goal.confirmed/goal.target;
  $('streak').textContent=active.week+' / 4 Übungstage diese Woche';
  $('queue-title').textContent=goal.complete?'Freiwillig weiterspielen':'Heute üben';
  $('guidance').textContent=goal.complete?
    'Einheit abgeschlossen. '+(goal.full?'Ganzes Stück im Originaltempo bestanden.':
      goal.confirmed+(goal.confirmed===1?' Abschnitt':' Abschnitte')+' bestätigt.'):
    plan.failures>=3?'Mach eine kurze Pause oder wechsle das Stück.':
    'Bestätige '+goal.target+(goal.target===1?' Abschnitt':' verschiedene Abschnitte')+' oder bestehe ein ganzes Stück im Originaltempo.';
  $('goal-rules').textContent=`Spiele denselben Abschnitt zweimal direkt hintereinander mit mindestens ${levels.Pass} %. Das Tempo darf wechseln. Jeder Abschnitt zählt einmal. Ein ganzes Stück zählt ab ${levels.Pass} % im Originaltempo.`;
  $('coach-note').textContent=plan.note;
  $('stats').textContent=plan.done+(plan.done===1?' Versuch':' Versuche')+' · '+clock(seconds)+' Spielzeit';
  $('path').innerHTML=`<h2>Ziel Grade 5 · 36 Monate</h2>
    <p>Seit Planbeginn am ${calendar.start.split('-').reverse().join('.')} zählen gemeinsame Übungstage einmal. Die Stufen richten sich nach deinen Durchläufen.</p>
    <div class="numbers">${[['Keyboard',calendar.instruments.keys],['Gitarre',calendar.instruments.guitar],['Gesamt',calendar.shared]].map(([label,data])=>
      `<div><strong>${data.days} / 600</strong>${label}</div>`).join('')}</div>
    <p>Richtwert bis heute · ${calendar.expected} Tage</p>
    <p>Pro Stück gibt es einen Stern für die Hälfte der Passagen und zwei für den Durchlauf im Originaltempo. Pro Grade gibt es einen Stern für die Hälfte der Stücke und zwei für alle. Es zählen komplette Durchläufe im Originaltempo. Der Durchschnitt der persönlichen Bestwerte entscheidet über die weiteren Sterne.</p>
    <p>${Object.entries(levels).map(([name,min],i)=>'★'.repeat(i+3)+' '+name+' ab '+min+' %').join(' · ')}</p>
    ${milestones.map(({end,days,total,secure,perfect,completed,stars,average},i)=>`<div class="entry"><b>${level(i)}</b>
      <small>bis ${end.split('-').reverse().join('.')}<br>Tag ${days}</small>
      <small>${award(stars,levels)}<br>${completed} / ${total} gespielt${average==null?'':' · Ø '+average+' %'}</small>
      <span>${total?secure+' / '+total+' sicher · '+perfect+' perfekt':'Keine Stücke'}</span></div>`).join('')}
    <p>„Sicher“ erfordert drei Durchläufe an verschiedenen Tagen im Originaltempo ab Pass, davon einmal Distinction. „Perfekt“ markiert einen Bestwert von 100 % im Originaltempo.</p>`;
  $('profile').innerHTML=`<h2>Kompetenzprofil</h2>
    <p>Durchschnitt der letzten fünf gewerteten Versuche je Bereich im Vergleich zu den fünf davor. Ein Strich bedeutet, dass noch keine Werte vorliegen.</p>
    ${Object.entries(metrics).map(([key,name])=>`<div class="entry"><b>${name}</b><small>zuvor ${rate(trends[key].previous)}</small>
      <strong>${rate(trends[key].recent)}</strong></div>`).join('')}
    <h2>Spieltechniken nach Stufe</h2>
    ${skills.map(s=>`<div class="entry"><span>${esc(i18n.t('focus_'+s.skill))}</span><small>${level(s.grade)} · ${s.count}×</small>
      <small>zuvor ${rate(s.previous)}</small><strong>${rate(s.recent)}</strong></div>`).join('')||'<p>Hier erscheinen die Schwerpunkte der ausgewerteten Passagen.</p>'}`;
}
