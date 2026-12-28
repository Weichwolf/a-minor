import json
from django.conf import settings
from django.contrib.auth import get_user_model, login, logout
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm
from django.core.cache import cache
from django.db import transaction
from django.http import FileResponse, Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_POST

from . import course, library
from .models import Piece


def generator(request):
    html = (settings.ROOT / 'index.html').read_text()
    return HttpResponse(html.replace('<span class="top-tools">', '<a href="/training/">Training</a><span class="top-tools">'))


@never_cache
def home(request):
    if request.user.is_authenticated:
        return render(request, 'trainer.html')
    setup = settings.LOCAL_SETUP and not get_user_model().objects.exists()
    form = UserCreationForm() if setup else AuthenticationForm()
    if request.method == 'POST':
        key = 'login:' + request.POST.get('username','').strip().lower()[:150]
        if cache.get(key, 0) >= 8:
            return HttpResponse('Bitte in fünf Minuten erneut anmelden.', status=429)
        if setup:
            form = UserCreationForm(request.POST)
            if form.is_valid():
                with transaction.atomic():
                    if get_user_model().objects.exists():
                        return redirect(home)
                    user = form.save()
                login(request, user)
                return redirect(home)
        else:
            form = AuthenticationForm(request, data=request.POST)
            if form.is_valid():
                login(request, form.get_user())
                cache.delete(key)
                return redirect(home)
            cache.set(key, cache.get(key, 0)+1, 300)
    return render(request,'login.html',{'form':form, 'setup':setup})


@require_POST
def signout(request):
    logout(request)
    return redirect(home)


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
def media(request, role, pk, kind):
    piece = get_object_or_404(Piece, pk=pk, active=True)
    part = piece.parts.get(instrument(role))
    if not part:
        raise Http404
    folder = library.root(piece.collection)
    try:
        if kind == 'pdf' and part['pdf']:
            path = library.checked(folder, part['pdf'])
            return FileResponse(path.open('rb'), content_type='application/pdf')
        if kind == 'music':
            path = library.checked(folder, piece.path)
            if library.identity(path, piece.collection) == pk:
                return JsonResponse(library.read(path, part['channels'], role))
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
        task = next(t for t in state['tasks']+state['library'] if t['piece']==data['piece'])
        result = {k:data[k] for k in ('pitch','timing','worst','missed','extra','offset','unverified')}
        for field, low, high in [('pitch',0,100),('timing',0,100),('worst',task['start'],task['end']-1),
                                 ('missed',0,100000),('extra',0,100000),('offset',-1000,1000)]:
            value = result[field]
            if type(value) is not int or not low<=value<=high:
                raise ValueError(field)
        if type(result['unverified']) is not bool:
            raise ValueError
    except (StopIteration, KeyError, TypeError, ValueError):
        return JsonResponse({'error':'Ungültiges Ergebnis.'},status=400)
    attempt = course.record(request.user, role, task, result)
    return JsonResponse({'score':attempt.score,'plan':course.plan(request.user, role)})
