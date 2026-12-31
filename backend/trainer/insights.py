"""Read-only evidence shared by the trainer and the local coach command."""
from collections import Counter, defaultdict
from datetime import date, timedelta
from statistics import mean

from django.utils import timezone

from .models import Attempt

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


def milestones(start, library):
    rows = []
    for grade, (months, days) in enumerate(MILESTONES):
        year, month = divmod(start.month-1+months, 12)
        end = date(start.year+year, month+1, 1)-timedelta(days=1)
        pieces = [t for t in library if t['grade'] == min(grade, 5)]
        rows.append(dict(end=end.isoformat(), days=days, total=len(pieces),
                         secure=sum(t['secure'] for t in pieces),
                         perfect=sum(t['peak'] == 100 for t in pieces)))
    return rows


def metrics(values):
    def average(group):
        return round(mean(group)) if group else None
    return dict(count=len(values), recent=average(values[:5]), previous=average(values[5:10]))


def evidence(history, recent, today):
    totals = defaultdict(int)
    transfer = None
    today_runs = history.filter(created__date=today).values_list('task__block', 'result__seconds', 'piece_id')
    for block, seconds, piece in today_runs:
        if block == 'transfer' and transfer is None:
            transfer = piece
        totals[block or 'study'] += seconds or 0
    skills = defaultdict(list)
    for grade, skill, score in history.filter(task__has_key='skill').values_list(
            'task__grade', 'task__skill', 'score'):
        skills[grade, skill].append(score)
    profile = [dict(grade=g, skill=k, **metrics(scores)) for (g, k), scores in sorted(skills.items())]
    trends = {key: metrics([a.result[key] for a in recent[:10]]) for key in ('pitch', 'timing')}
    for name, filters in [('full', dict(task__whole=True, task__speed=100)),
                          ('review', dict(task__block='review')), ('transfer', dict(task__block='transfer'))]:
        trends[name] = metrics(list(history.filter(**filters).values_list('score', flat=True)[:10]))
    return dict(seconds=sum(totals.values()), blocks=dict(totals), skills=profile, trends=trends,
                transferPiece=transfer)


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
            if not weeks and piece and score < 85 and bar is not None:
                trouble[piece, bar+1] += 1
        periods.append(dict(start=start.isoformat(), end=end.isoformat(), days=len(days),
                            recordedSeconds=seconds, attempts=len(scores['pitch']),
                            averages={key: round(mean(values)) for key, values in scores.items() if values}))
    return dict(periods=periods, recurringBars=[dict(piece=piece, bar=bar, attempts=count)
                for (piece, bar), count in trouble.most_common(5) if count > 1])
