"""One adaptive queue per musician and instrument."""
from django.utils import timezone

from . import insights
from .models import Attempt, Piece, Progress, StudyPlan

INTERVALS = (1, 3, 7, 14, 30, 60, 90)


def lesson(piece, role, state, day):
    part = piece.parts[role]
    sections = part['sections']
    # Keep stored section indices stable when folding a short ending into its neighbour.
    whole = state.section >= len(sections)
    tail = (len(sections) > 1 and sections[-1] == sections[-2]+4
            and part['bars']-sections[-1] <= 2)
    total = len(sections)-int(tail)
    index = total if whole else min(state.section, total-1)
    start = 0 if whole else sections[index]
    end = part['bars'] if whole or (tail and index == total-1) else min(start+4, part['bars'])
    stage = 'whole' if whole else 'passage'
    if state.bridge and not whole and index == state.section:
        # Practise the two bars on either side of the change, then play both phrases.
        start -= 4
        stage = 'pair'
        if state.tempo < 90 and any(start+2 <= b < start+6 for b in part.get('played', sections)):
            start, end, stage = start+2, min(start+6, end), 'bridge'
    if state.repair_bar is not None and not whole:
        start = max(start, min(state.repair_bar-1, end-2))
        end, stage = min(start+2, end), 'repair'
    # Attribute only passages wholly inside the labelled technique.
    tags = {}
    if all(b//4*4 in part.get('focusBars', ()) for b in range(start, end)):
        tags['skill'] = part['skill']
    focus = part.get('focus') or ('timing' if part.get('attacks', 0) >= 1.5 else 'pitch')
    return dict(**tags, focus=focus, piece=piece.pk, title=piece.title, grade=piece.grade,
                source=piece.collection, style=part.get('style'),
                start=start, end=end, stage=stage, best=state.best_score, whole=whole,
                speed=state.tempo, pdf=bool(part['pdf']), peak=state.peak,
                passes=state.passes, secure=state.passes >= 3 and state.peak >= insights.DISTINCTION,
                section=index, total=total,
                due=max(0, state.review_day-day) if state.review_day is not None else None)


def schedule(library, states, config, recent, evidence, focus, returning):
    """Select blocks by readiness and learning goal, irrespective of origin."""
    if not library:
        return []
    active = [t for t in library if not t['secure']]
    grade = min((t['grade'] for t in active), default=max((t['grade'] for t in library), default=0))
    pool = [t for t in (active or library) if t['grade'] == grade]
    current = [t for t in pool if t['due'] is None]
    last_study = next((a.piece_id for a in recent if a.task.get('block') == 'study'), None)
    current.sort(key=lambda t: (t['piece'] != last_study, t['piece'] not in states))
    due = sorted((t for t in library if t['due'] == 0), key=lambda t: states[t['piece']].review_day)
    pin = next((t for t in library if t['piece'] == config.priority_id), None)
    base = pin or (current or pool)[0]
    grade = base['grade']
    others = [t for t in library if t['grade'] == grade and t['piece'] != base['piece']
              and t['due'] is None]
    stats = {s['skill']: s['recent'] for s in evidence['skills'] if s['grade'] == grade}

    # Keep one transfer piece throughout the session. Next time, favour
    # a different style, then the least recently practised suitable style.
    played = {}
    for task in library:
        state = states.get(task['piece'])
        if state:
            key = task['style'] or task['piece']
            played[key] = max(played.get(key, 0), state.updated.timestamp())

    def priority(t):
        same_style = bool(t['style'] and t['style'] == base['style'])
        return (t['piece'] != evidence['transferPiece'],
                config.focus != 'auto' and t['focus'] != focus, same_style,
                played.get(t['style'] or t['piece'], 0), t['focus'] != focus,
                t['piece'] not in states, stats.get(t.get('skill'), 0))

    used = evidence['blocks']
    tasks = {}
    familiar = [t for t in library if t['piece'] in states and t['due'] != 0 and t['grade'] <= grade]
    if returning and familiar and not evidence['done'] and not due:
        tasks['warmup'] = dict(max(familiar, key=lambda t: (t['secure'], t['peak'])), block='warmup')
    if due:
        tasks['review'] = dict(due[0], block='review')
    tasks['study'] = dict(base, block='study')
    if others:
        tasks['transfer'] = dict(min(others, key=priority), block='transfer')
    whole = [t for t in library if t['whole'] and t['grade'] <= grade]
    if whole:
        tasks['full'] = dict(min(whole, key=lambda t: (-t['grade'], t['peak'])), block='full')
    goal = evidence['goal']
    last = recent[0] if evidence['done'] else None
    vary = goal['confirmed'] or evidence['failures'] >= 3 or (
        last and last.piece_id == base['piece'] and (last.score < insights.PASS or last.task.get('whole')))
    streak = recent[:min(4, evidence['done'])]
    change = len(streak) == 4 and all(a.piece_id == base['piece'] for a in streak)
    if pin:
        primary = 'study'
    elif 'warmup' in tasks:
        primary = 'warmup'
    elif due and not used.get('review'):
        primary = 'review'
    elif 'transfer' in tasks and (change or (vary and not used.get('transfer'))):
        primary = 'transfer'
    elif whole and (base['whole'] or goal['complete']):
        primary = 'full'
    else:
        primary = 'study'
    queue = []
    for key in (primary, 'review', 'study', 'transfer', 'full'):
        task = tasks.get(key)
        if task and all(t['piece'] != task['piece'] for t in queue):
            queue.append(task)
    return queue


def plan(user, role, config=None):
    today = timezone.localdate()
    config = config or StudyPlan.objects.filter(user=user, role=role).first() or StudyPlan(user=user, role=role)
    history = Attempt.objects.filter(user=user, role=role)
    recent = list(history.defer('take')[:12])
    start, dates, calendar = insights.calendar(user, today)
    day = len(dates[role] | {today})
    evidence = insights.evidence(history, recent, today, config.sections)
    averages = {k: evidence['trends'][k]['recent'] for k in ('pitch', 'timing')}
    focus = min(averages, key=averages.get) if recent else 'pitch'
    last = recent[0] if recent else None
    if last and last.score < insights.MERIT:
        focus = min(averages, key=last.result.get)
    if config.focus != 'auto':
        focus = config.focus

    def difficulty(piece):
        part = piece.parts[role]
        cost = part['density']
        if recent and averages[focus] < insights.DISTINCTION:
            cost += part.get('attacks' if focus == 'timing' else 'movement', 0)
        return piece.grade, cost, piece.title, piece.pk

    states = {s.piece_id: s for s in Progress.objects.defer('best_file').filter(user=user, role=role)}
    pieces = sorted((p for p in Piece.objects.filter(active=True) if role in p.parts), key=difficulty)
    library = [lesson(p, role, states.get(p.pk) or Progress(), day) for p in pieces]
    insights.award_pieces(history, library)
    version = last.pk if last else 0
    queue = schedule(library, states, config, recent, evidence, focus, day > 1)
    for task, piece in zip(library, pieces):
        task['fullPiece'] = dict(start=0, end=piece.parts[role]['bars'], speed=100,
                               whole=True, stage='whole', block='full', fullRun=True)
    if config.pk:
        version = f'{version}-{config.updated.isoformat()}'
    return dict(role=role, day=today.isoformat(), note=config.note,
                archive=history.filter(piece=None).exists(),
                weak=focus, levels=insights.LEVELS,
                calendar=calendar, milestones=insights.milestones(start, library), **evidence,
                version=version, averages=averages, tasks=queue, library=library,
                history=[dict(task=a.task, result=a.result, score=a.score,
                              date=timezone.localtime(a.created).strftime('%d.%m. %H:%M')) for a in recent])


def record(user, role, task, result, *, advance=True):
    score = result.get('grade', round((result['pitch'] + result['timing']) / 2))
    attempt = Attempt.objects.create(user=user, role=role, piece_id=task['piece'],
                                     task=task, result=result, score=score)
    # A retry of an earlier assignment counts toward daily goals, not the next lesson.
    if not advance or result.get('interrupted'):
        return attempt
    state, _ = Progress.objects.get_or_create(user=user, piece_id=task['piece'], role=role)
    day = Attempt.objects.filter(user=user, role=role).dates('created', 'day').count()
    original = task['whole'] and task['speed'] == 100
    if original:
        state.peak = max(state.peak, score)
    if state.review_day and state.review_day > day:
        state.save(update_fields=['peak'])
        return attempt
    passed = score >= insights.PASS
    if original and passed:
        state.section = len(state.piece.parts[role]['sections'])
        state.tempo = 100
        state.bridge = False
        state.repair_bar = None
        state.passes += 1
        state.review_day = day + INTERVALS[min(state.passes-1, len(INTERVALS)-1)]
    elif task.get('fullRun'):
        return attempt
    elif not passed:
        recent = Attempt.objects.filter(user=user, role=role, created__date=timezone.localdate())
        if score < 60 or insights.failures(list(recent.defer('take')[:3])) >= 3:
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
    elif task['speed'] < 85 or score < insights.MERIT or task['stage'] == 'bridge':
        state.tempo = min(100, state.tempo+15)
    else:
        sections = state.piece.parts[role]['sections']
        index = task['section']
        if not state.bridge and index and sections[index]-sections[index-1] == 4:
            state.section = index
            state.bridge = True
            state.tempo = 80
        else:
            state.bridge = False
            finished = index+1 == task['total']
            state.section = len(sections) if finished else index+1
            state.tempo = 80 if finished else 70
    state.save()
    return attempt
