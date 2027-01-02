"""Read-only evidence shared by the trainer and the local coach command."""
from collections import Counter, defaultdict
from datetime import date, timedelta
from statistics import mean

from django.db.models import IntegerField, Max, Q
from django.utils import timezone

from .models import Attempt

PASS, MERIT, DISTINCTION = 65, 75, 85
LEVELS = {'Pass': PASS, 'Merit': MERIT, 'Distinction': DISTINCTION}
ROLES = ('keys', 'guitar')
MILESTONES = ((2, 33), (5, 83), (9, 150), (15, 250), (24, 400), (33, 550), (36, 600))


def calendar(user, today):
    start = max(date(2027, 1, 1), timezone.localdate(user.date_joined).replace(day=1))
    by_role = {role: set(Attempt.objects.filter(user=user, role=role).dates('created', 'day'))
               for role in ROLES}
    week = today - timedelta(days=today.weekday())

    def counts(days):
        return dict(days=sum(start <= d <= today for d in days),
                    week=sum(week <= d <= today for d in days))

    summary = {role: counts(days) for role, days in by_role.items()}
    shared = counts(set.union(*by_role.values()))
    expected = max(0, min(600, round((today-start).days*200/365.25)))
    return start, by_role, dict(start=start.isoformat(), expected=expected,
                               instruments=summary, shared=shared)


def stars(done, total, score):
    if not total or 2*done < total:
        return 0
    if done < total:
        return 1
    return 2 + sum(score >= limit for limit in LEVELS.values())


def award_pieces(history, library):
    # Re-evaluate historical scores, including zero, without rewriting the attempts.
    original = Q(task__whole=True, task__speed=100, result__interrupted__isnull=True)
    records = history.order_by().values('piece_id').annotate(
        top=Max('score', filter=original), reached=Max('task__section', output_field=IntegerField()))
    by_piece = {row['piece_id']: row for row in records}
    for task in library:
        record = by_piece.get(task['piece'], {})
        score = record.get('top')
        task['originalBest'] = score
        # A later repair task must not remove a previously earned progress star.
        reached = max(task['section'], record.get('reached') or 0)
        task['stars'] = (stars(1, 1, score) if score is not None else
                         int(task['total'] > 0 and reached*2 >= task['total']))


def milestones(start, library):
    rows = []
    for grade, (months, days) in enumerate(MILESTONES):
        year, month = divmod(start.month-1+months, 12)
        end = date(start.year+year, month+1, 1)-timedelta(days=1)
        pieces = [t for t in library if t['grade'] == min(grade, 5)]
        scores = [p['originalBest'] for p in pieces if p['originalBest'] is not None]
        average = mean(scores) if scores else 0
        rows.append(dict(completed=len(scores), stars=stars(len(scores), len(pieces), average),
                         average=round(average, 1) if scores else None, end=end.isoformat(), days=days, total=len(pieces),
                         secure=sum(t['secure'] for t in pieces),
                         perfect=sum(t['peak'] == 100 for t in pieces)))
    return rows


def metrics(values):
    def average(group):
        return round(mean(group)) if group else None
    return dict(count=len(values), recent=average(values[:5]), previous=average(values[5:10]))


def failures(recent):
    count = 0
    for attempt in recent:
        if attempt.piece_id != recent[0].piece_id or attempt.score >= PASS:
            break
        count += 1
    return count


def daily_session(history, today, target):
    runs = history.filter(created__date=today).order_by('id').values_list(
        'piece_id', 'task', 'score', 'result')
    blocks = Counter()
    transfer = previous = None
    confirmed = set()
    full = False
    seconds = 0
    for piece, task, score, result in runs:
        seconds += result.get('seconds', 0)
        block = task.get('block', 'study')
        blocks[block] += 1
        if block == 'transfer':
            transfer = piece
        # Ignore archived drills that have no stable piece identity.
        if not piece:
            previous = None
            continue
        good = score >= PASS
        if task.get('whole'):
            if good and task['speed'] == 100:
                full = True
            previous = None
        else:
            section = (piece, task['start'], task['end'])
            if good and previous == section:
                confirmed.add(section)
            previous = section if good else None
    goal = dict(target=target, confirmed=len(confirmed), full=full,
                complete=full or len(confirmed) >= target)
    return dict(goal=goal, seconds=seconds, done=sum(blocks.values()),
                blocks=dict(blocks), transferPiece=transfer)


def evidence(history, recent, today, target):
    skills = defaultdict(list)
    for grade, skill, score in history.filter(task__has_key='skill').values_list(
            'task__grade', 'task__skill', 'score'):
        skills[grade, skill].append(score)
    profile = [dict(grade=g, skill=k, **metrics(scores)) for (g, k), scores in sorted(skills.items())]
    trends = {key: metrics([a.result[key] for a in recent[:10]]) for key in ('pitch', 'timing')}
    for name, filters in [('full', dict(task__whole=True, task__speed=100)),
                          ('review', dict(task__block='review')), ('transfer', dict(task__block='transfer'))]:
        trends[name] = metrics(list(history.filter(**filters).values_list('score', flat=True)[:10]))
    session = daily_session(history, today, target)
    return dict(**session, failures=failures(recent[:session['done']]), skills=profile, trends=trends)


def coaching_history(user, role):
    """Compare equal periods and identify recurring trouble spots without exporting takes."""
    today = timezone.localdate()
    history = Attempt.objects.filter(user=user, role=role)
    periods = []
    trouble = Counter()
    for weeks in (0, 4):
        end = today-timedelta(weeks=weeks)
        start = end-timedelta(days=27)
        days = set()
        scores = defaultdict(list)
        seconds = 0
        attempts = history.filter(created__date__range=(start, end)).values_list(
            'created', 'score', 'piece_id', 'task__whole', 'task__speed',
            'result__seconds', 'result__worst', 'result__pitch', 'result__timing')
        for created, score, piece, whole, speed, duration, bar, pitch, timing in attempts:
            days.add(timezone.localdate(created))
            seconds += duration or 0
            scores['pitch'].append(pitch)
            scores['timing'].append(timing)
            if whole and speed == 100:
                scores['original'].append(score)
            if not weeks and piece and score < MERIT and bar is not None:
                trouble[piece, bar+1] += 1
        periods.append(dict(start=start.isoformat(), end=end.isoformat(), days=len(days),
                            recordedSeconds=seconds, attempts=len(scores['pitch']),
                            averages={key: round(mean(values)) for key, values in scores.items() if values}))
    return dict(periods=periods, recurringBars=[dict(piece=piece, bar=bar, attempts=count)
                for (piece, bar), count in trouble.most_common(5) if count > 1])
