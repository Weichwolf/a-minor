import json

from django.conf import settings
from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.http import FileResponse, Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils.http import content_disposition_header
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_POST

from . import course, insights, library, performance
from .models import Piece, Progress


@never_cache
def generator(request):
    html = (settings.FRONTEND / 'index.html').read_text()
    label = 'Übungsplan' if request.user.is_authenticated else 'Login'
    return HttpResponse(html.replace('<!--training-->', f'<a href="/training/">{label}</a>'))


def instrument(role):
    if role not in ('keys', 'guitar'):
        raise Http404
    return role


@never_cache
@login_required
@require_GET
def dashboard(request, role):
    return JsonResponse(course.plan(request.user, instrument(role)))


@never_cache
@login_required
@require_GET
def drills(request, role):
    return JsonResponse(performance.best_runs(request.user, instrument(role), None), safe=False)


@never_cache
@login_required
@require_GET
def media(request, role, pk, kind):
    piece = get_object_or_404(Piece, pk=pk, active=True)
    part = piece.parts.get(instrument(role))
    if not part:
        raise Http404
    if kind == 'performance':
        best = get_object_or_404(Progress, user=request.user, piece=piece, role=role, best_file__isnull=False)
        response = HttpResponse(bytes(best.best_file), content_type='audio/midi')
        response['Content-Disposition'] = content_disposition_header(
            True, f'{piece.title} - {best.best_score}.{performance.EXTENSIONS[role]}')
        return response
    folder = library.root(piece.collection)
    try:
        if kind == 'pdf' and part['pdf']:
            path = library.checked(folder, part['pdf'])
            return FileResponse(path.open('rb'), content_type='application/pdf')
        if kind == 'music':
            path = library.checked(folder, piece.path)
            if library.identity(path, piece.collection) == pk:
                music = library.read(path, part['channels'], role)
                music['runs'] = performance.best_runs(request.user, role, piece)
                return JsonResponse(music)
    except FileNotFoundError:
        pass
    raise Http404


@never_cache
@login_required
@require_POST
@transaction.atomic
def submit(request, role):
    role = instrument(role)
    state = course.plan(request.user, role)
    try:
        data = json.loads(request.body)
        if data['version'] != state['version'] or data['day'] != state['day']:
            return JsonResponse({'error':'Plan wurde aktualisiert. Bitte neu laden.'},status=409)
        if data.get('fullRun') is True:
            task = next(t for t in state['library'] if t['piece'] == data['piece'])
            task.update(task.pop('fullPiece'))
        else:
            task = next(t for t in state['tasks']+state['library'] if t['piece']==data['piece'])
            task.pop('fullPiece', None)
            if 'block' not in task:
                task = dict(task, block='full' if task['whole'] else 'study')
        advance = True
        if data.get('retry'):
            if not state['done'] or state['history'][0]['task']['piece'] != task['piece']:
                raise ValueError
            previous = state['history'][0]['task']
            advance = all(previous[k] == task[k] for k in ('stage', 'start', 'end', 'speed'))
            task = dict(previous, best=task['best'])
        result = {k:data[k] for k in ('pitch','timing','worst','missed','extra','offset')}
        for field, low, high in [('pitch',0,100),('timing',0,100),('worst',task['start'],task['end']-1),
                                 ('missed',0,100000),('extra',0,100000),('offset',-1000,1000)]:
            value = result[field]
            if type(value) is not int or not low<=value<=high:
                raise ValueError(field)
        for field, low, high in [('correction', -500, 500), ('jitter', 0, 480), ('grade', 0, 100), ('seconds', 1, 10800)]:
            if field in data:
                if type(data[field]) is not int or not low <= data[field] <= high:
                    raise ValueError(field)
                result[field] = data[field]
        if task['whole'] and data.get('interrupted') is True and result.get('grade', 100) < insights.PASS:
            result['interrupted'] = True
        take = data.get('take')
        if take is not None:
            performance.validate_take(take)
        notes = data.get('performanceTicks')
        if notes is not None:
            if not task['whole'] or task['source'] != 'Gigajam':
                raise ValueError
            performance.validate(notes)
    except (StopIteration, KeyError, TypeError, ValueError):
        return JsonResponse({'error':'Ungültiges Ergebnis.'},status=400)
    attempt = course.record(request.user, role, task, result, advance=advance)
    if take is not None:
        performance.keep_best(attempt, take)
    saved = False
    if notes and (task['best'] is None or attempt.score > task['best']):
        try:
            content = performance.render(attempt.piece, role, task['speed'], notes)
        except (OSError, ValueError, EOFError):
            return JsonResponse({'score': attempt.score, 'exportError': True, 'plan': course.plan(request.user, role)})
        saved = bool(Progress.objects.filter(user=request.user, role=role, piece_id=task['piece'],
                                             best_score=task['best']).update(best_file=content, best_score=attempt.score))
    return JsonResponse({'score':attempt.score, 'saved':saved, 'plan':course.plan(request.user, role)})
