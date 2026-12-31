"""One adaptive queue per musician and instrument."""
from django.utils import timezone

from . import insights
from .models import Attempt, Piece, Progress, StudyPlan

INTERVALS = (1, 3, 7, 14, 30, 60, 90)
BLOCKS = dict(warmup=3, review=5, study=12, transfer=5, full=5)


def lesson(piece, role, state, day):
    part = piece.parts[role]
    sections = part['sections']
    index = state.section
    whole = index >= len(sections)
    start = 0 if whole else sections[index]
    end = part['bars'] if whole else min(start+4, part['bars'])
    stage = 'whole' if whole else 'passage'
    if state.bridge and not whole:
        # Practise the two bars on either side of the change, then play both phrases.
        start -= 4
        stage = 'pair'
        if state.tempo < 90 and any(start+2 <= b < start+6 for b in part.get('played', sections)):
            start, end, stage = start+2, min(start+6, end), 'bridge'
    if state.repair_bar is not None and not whole:
        start = max(start, min(state.repair_bar-1, end-2))
        end, stage = min(start+2, end), 'repair'
    return dict(piece=piece.pk, title=piece.title, grade=piece.grade, source=piece.collection,
                start=start, end=end, stage=stage, best=state.best_score, whole=whole,
                speed=state.tempo, pdf=bool(part['pdf']), peak=state.peak,
                passes=state.passes, secure=state.passes >= 3 and state.peak >= 98,
                section=index, total=len(sections), threshold=98 if piece.grade == 5 else 95,
                due=max(0, state.review_day-day) if state.review_day is not None else None)


def drill(role, grade, speed, focus, evidence, seed, warmup, fixed=False):
    options = insights.SKILLS[role][grade]
    stats = {s['skill']: s for s in evidence['skills'] if s['grade'] == grade}
    choices = [(axis, skill) for axis, group in options.items() for skill in group]
    if warmup:
        axis, skill = max(choices, key=lambda x: stats.get(x[1], {}).get('recent', -1))
    else:
        def priority(item):
            axis, skill = item
            sample = stats.get(skill, {})
            # Sample new techniques, then favour weak ones without starving the rest.
            return (sample.get('count', 0) + sample.get('recent', 0)/10 + (axis != focus)*2,
                    axis != focus)
        axis, skill = min((item for item in choices if not fixed or item[0] == focus), key=priority)
    return dict(piece=None, title='Einspielen' if warmup else 'Techniktraining',
                source='Generator', grade=grade, skill=skill, focus=axis, start=0, end=4,
                speed=65 if warmup else max(55, min(95, speed)), whole=False,
                seed=seed, block='warmup' if warmup else 'transfer', technique=True)


def schedule(library, states, config, recent, evidence, role, focus, seed, returning):
    active = [t for t in library if not t['secure']]
    grade = min((t['grade'] for t in active), default=max((t['grade'] for t in library), default=0))
    pool = [t for t in (active or library) if t['grade'] == grade]
    current = [t for t in pool if t['due'] is None]
    current.sort(key=lambda t: states[t['piece']].updated.timestamp() if t['piece'] in states else 0,
                 reverse=True)
    due = sorted((t for t in library if t['due'] == 0), key=lambda t: states[t['piece']].review_day)
    pin = next((t for t in library if t['piece'] == config.priority_id), None)
    base = pin or next(iter(current or pool or due), None)
    if base:
        grade = base['grade']
    speed = base['speed'] if base else 80
    used = evidence['blocks']
    targets = {k: round(v*config.minutes*60/sum(BLOCKS.values())) for k, v in BLOCKS.items()}
    tasks = {}
    if returning:
        tasks['warmup'] = drill(role, grade, speed, focus, evidence, seed, True)
    if due:
        tasks['review'] = dict(due[0], block='review')
    if base:
        tasks['study'] = dict(base, block='study')
    tasks['transfer'] = drill(role, grade, speed, focus, evidence, seed, False, config.focus != 'auto')
    whole = [t for t in library if t['whole'] and t['grade'] <= grade]
    if whole:
        tasks['full'] = dict(min(whole, key=lambda t: (-t['grade'], t['peak'])), block='full')
    primary = next((k for k in tasks if used.get(k, 0) < targets[k]), 'study' if base else 'transfer')
    last = recent[0] if recent else None
    if (primary == 'study' and last and last.piece_id and last.score < 70
            and used.get('transfer', 0) < targets['transfer']):
        primary = 'transfer'
    queue = []
    for key in (primary, 'study', 'transfer', 'review', 'full'):
        task = tasks.get(key)
        if task and all(t['piece'] != task['piece'] for t in queue):
            queue.append(task)
    return queue, targets


def plan(user, role, config=None):
    today = timezone.localdate()
    config = config or StudyPlan.objects.filter(user=user, role=role).first() or StudyPlan(user=user, role=role)
    history = Attempt.objects.filter(user=user, role=role)
    recent = list(history.defer('take')[:12])
    start, dates, calendar = insights.calendar(user, today)
    day = len(dates[role] | {today})
    evidence = insights.evidence(history, recent, today)
    averages = {k: evidence['trends'][k]['recent'] for k in ('pitch', 'timing')}
    focus = min(averages, key=averages.get) if recent else 'pitch'
    last = recent[0] if recent else None
    if last and last.score < 80:
        focus = min(averages, key=last.result.get)
    if config.focus != 'auto':
        focus = config.focus

    def difficulty(piece):
        part = piece.parts[role]
        cost = part['density']
        if recent and averages[focus] < 85:
            cost += part.get('attacks' if focus == 'timing' else 'movement', 0)
        return piece.grade, piece.collection, cost, piece.title, piece.pk

    states = {s.piece_id: s for s in Progress.objects.defer('best_file').filter(user=user, role=role)}
    pieces = [p for p in Piece.objects.filter(active=True) if role in p.parts]
    library = [lesson(p, role, states.get(p.pk) or Progress(), day) for p in sorted(pieces, key=difficulty)]
    version = last.pk if last else 0
    seed = (today.toordinal()*31337 + user.pk*101 + version*7411) % (2**32)
    queue, targets = schedule(library, states, config, recent, evidence, role, focus, seed, day > 1)
    if config.pk:
        version = f'{version}-{config.updated.isoformat()}'
    return dict(role=role, day=today.isoformat(), goal=config.minutes, note=config.note,
                done=history.filter(created__date=today).count(), weak=focus, targets=targets,
                calendar=calendar, milestones=insights.milestones(start, library), **evidence,
                version=version, averages=averages, tasks=queue, library=library,
                history=[dict(task=a.task, result=a.result, score=a.score,
                              date=timezone.localtime(a.created).strftime('%d.%m. %H:%M')) for a in recent])


def record(user, role, task, result):
    score = result.get('grade', round((result['pitch'] + result['timing']) / 2))
    attempt = Attempt.objects.create(user=user, role=role, piece_id=task['piece'],
                                     task=task, result=result, score=score)
    if not task['piece']:
        return attempt
    state, _ = Progress.objects.get_or_create(user=user, piece_id=task['piece'], role=role)
    day = Attempt.objects.filter(user=user, role=role).dates('created', 'day').count()
    original = task['whole'] and task['speed'] == 100
    if original:
        state.peak = max(state.peak, score)
    if state.review_day and state.review_day > day:
        state.save(update_fields=['peak'])
        return attempt
    passed = score >= 85 and min(result['pitch'], result['timing']) >= 80
    if original and passed and score >= task['threshold']:
        state.passes += 1
        state.review_day = day + INTERVALS[min(state.passes-1, len(INTERVALS)-1)]
    elif not passed:
        if score < 70:
            state.tempo = max(50, state.tempo-10)
            part = state.piece.parts[role]
            worst = result['worst']
            if task['whole']:
                state.review_day = None
                state.passes = 0
                state.section = min(range(task['total']), key=lambda i: abs(part['sections'][i]-worst//4*4))
                state.tempo = min(80, state.tempo)
            if worst in part.get('played', []):
                state.repair_bar = worst
    elif state.repair_bar is not None:
        state.repair_bar = None
    elif task['whole']:
        state.tempo = min(100, state.tempo+10)
    elif task['speed'] < 85 or score < 90 or task['stage'] == 'bridge':
        state.tempo = min(100, state.tempo+15)
    else:
        sections = state.piece.parts[role]['sections']
        if not state.bridge and state.section and sections[state.section]-sections[state.section-1] == 4:
            state.bridge = True
            state.tempo = 80
        else:
            state.bridge = False
            state.section += 1
            state.tempo = 80 if state.section == task['total'] else 70
    state.save()
    return attempt
