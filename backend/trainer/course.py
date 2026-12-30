"""One adaptive queue per musician and instrument."""
from datetime import timedelta
from django.utils import timezone

from .models import Attempt, Piece, Progress

GOAL = 6
INTERVALS = (1, 3, 7, 14, 30)
SKILLS = {
    'keys': [
        ('rightMelody', 'heldValues'), ('leftTriads', 'handDialogue'),
        ('chordsWithBass', 'homorhythm'), ('chordChanges', 'melodyOverChords'),
        ('seventhVoicing', 'syncopation'), ('independentHands', 'swingComping')],
    'guitar': [
        ('melodyReading', 'quarterPower'), ('powerChanges', 'eighthPower'),
        ('chromaticPower', 'palmMute'), ('majorMinorArpeggio', 'powerChanges'),
        ('triadArpeggio', 'syncopatedPower'), ('fifthSixthLine', 'shuffleRiff')],
}


def lesson(piece, role, state):
    part = piece.parts[role]
    sections = part['sections']
    index = state.section if state else 0
    whole = index >= len(sections)
    start = 0 if whole else sections[index]
    return dict(piece=piece.pk, title=piece.title, grade=piece.grade, source=piece.collection,
                start=start, end=part['bars'] if whole else min(start+4, part['bars']),
                best=state.best_score if state else None, whole=whole, speed=state.tempo if state else 70, pdf=bool(part['pdf']),
                passes=state.passes if state else 0, section=index, total=len(sections),
                due=state.due.isoformat() if state and state.due else None)


def plan(user, role):
    today = timezone.localdate()
    history = Attempt.objects.filter(user=user, role=role)
    recent = list(history.defer('take')[:12])
    done = history.filter(created__date=today).count()
    states = {s.piece_id: s for s in Progress.objects.defer('best_file').filter(user=user, role=role)}
    pieces = [p for p in Piece.objects.filter(active=True) if role in p.parts]
    averages = {key: round(sum(a.result[key] for a in recent[:5])/min(len(recent),5))
                if recent else None for key in ('pitch','timing')}
    focus = 'timing' if recent and averages['timing'] < averages['pitch'] else 'pitch'
    last = recent[0] if recent else None
    if last and last.score < 80:
        focus = min(('pitch','timing'), key=last.result.get)

    def difficulty(piece):
        part = piece.parts[role]
        cost = part['density']
        if recent and averages[focus] < 85:
            # Reduce the struggling dimension when choosing the next new piece.
            cost += part.get('attacks' if focus == 'timing' else 'movement', 0)
        return piece.grade, piece.collection, cost, piece.title

    pieces.sort(key=difficulty)
    library = [lesson(p, role, states.get(p.pk)) for p in pieces]
    due = sorted((t for t in library if t['due'] and t['due'] <= today.isoformat()), key=lambda t:t['due'])
    current = [t for t in library if t['piece'] in states and not t['due']]
    current.sort(key=lambda t: states[t['piece']].updated, reverse=True)
    fresh = [t for t in library if t['piece'] not in states]
    # Prioritize due recall, then resume the current piece before adding new material.
    targets = due + current + fresh
    base = targets[0] if targets else None
    grade = base['grade'] if base else max((t['grade'] for t in library), default=0)
    drill = dict(piece=None, title='Techniktraining', source='Generator', grade=grade,
                 skill=SKILLS[role][grade][int(focus=='timing')], focus=focus, start=0, end=4,
                 speed=max(55, min(90, base['speed'] if base else 80)), whole=False,
                 seed=(today.toordinal()*31337 + user.pk*101 + (last.pk if last else 0)*7411) % (2**32))
    # One transfer task after a difficult attempt or two library attempts.
    transfer = (last and last.piece_id and (last.score < 70 or
                (len(recent)>1 and recent[1].piece_id and done%3==2)))
    queue = targets[:2]
    queue.insert(0 if transfer or not queue else 1, drill)
    days = history.dates('created', 'day', order='DESC')
    expected = today if done else today-timedelta(days=1)
    streak = 0
    for day in days:
        if day != expected:
            break
        streak += 1
        expected -= timedelta(days=1)
    return dict(role=role, day=today.isoformat(), goal=GOAL, done=done, weak=focus, streak=streak,
                version=last.pk if last else 0, averages=averages, tasks=queue, library=library,
                history=[dict(task=a.task, result=a.result, score=a.score,
                              date=timezone.localtime(a.created).strftime('%d.%m. %H:%M')) for a in recent])


def record(user, role, task, result):
    score = result.get('grade', round((result['pitch'] + result['timing']) / 2))
    attempt = Attempt.objects.create(user=user, role=role, piece_id=task['piece'],
                                     task=task, result=result, score=score)
    if not task['piece']:
        return attempt
    state, _ = Progress.objects.get_or_create(user=user, piece_id=task['piece'], role=role)
    today = timezone.localdate()
    if state.due and state.due > today:
        return attempt
    passed = score >= (90 if task['whole'] else 85) and min(result['pitch'],result['timing']) >= 80
    if passed and task['whole'] and task['speed'] == 100:
        state.passes += 1
        state.due = today + timedelta(days=INTERVALS[min(state.passes-1,len(INTERVALS)-1)])
    elif passed:
        if not task['whole'] and task['speed'] >= 85:
            state.section += 1
            state.tempo = 80 if state.section == task['total'] else 70
        else:
            state.tempo = min(100, state.tempo + (10 if task['whole'] else 15))
    else:
        state.tempo = max(50, state.tempo-10)
        if task['whole']:
            state.due = None
            state.passes = 0
            sections = state.piece.parts[role]['sections']
            state.section = min(range(len(sections)), key=lambda i: abs(sections[i]-result['worst']//4*4))
            state.tempo = min(80, state.tempo)
    state.save()
    return attempt
