import json
import secrets
from datetime import timedelta
from hashlib import sha256
from smtplib import SMTPException

from django import forms
from django.conf import settings
from django.contrib.auth import get_user_model, login, logout
from django.contrib.auth.decorators import login_required
from django.core.cache import cache
from django.core.mail import send_mail
from django.db import transaction
from django.http import FileResponse, Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils.crypto import constant_time_compare, salted_hmac
from django.views.decorators.debug import sensitive_post_parameters
from django.utils import timezone
from django.utils.http import content_disposition_header
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_POST, require_http_methods

from . import course, library, performance
from .models import LoginCode, Piece, Progress


@never_cache
def generator(request):
    html = (settings.ROOT / 'index.html').read_text()
    label = 'Übungsplan' if request.user.is_authenticated else 'Login'
    return HttpResponse(html.replace('<!--training-->', f'<a href="/training/">{label}</a>'))


CODE_LIFETIME = timedelta(minutes=5)
SEND_INTERVAL = timedelta(minutes=1)


def code_digest(challenge, code):
    return salted_hmac('trainer.login', challenge + ':' + code, algorithm='sha256').hexdigest()


def send_code(email, challenge):
    User = get_user_model()
    with transaction.atomic():
        try:
            user = User.objects.select_for_update().get(email__iexact=email)
        except (User.DoesNotExist, User.MultipleObjectsReturned):
            return
        now = timezone.now()
        if not user.is_active or LoginCode.objects.filter(user=user, issued__gt=now-SEND_INTERVAL).exists():
            return
        code = f'{secrets.randbelow(1_000_000):06d}'
        LoginCode.objects.update_or_create(user=user, defaults={
            'email': user.email, 'issued': now, 'challenge': challenge,
            'digest': code_digest(challenge, code),
        })
    try:
        send_mail('Dein Login-Code für a-minor',
                  f'Dein Login-Code: {code}\n\nEr ist 5 Minuten gültig. Du hast genau einen Versuch.\n'
                  'Falls du den Code nicht angefordert hast, kannst du diese E-Mail ignorieren.',
                  settings.DEFAULT_FROM_EMAIL, [user.email])
    except (OSError, SMTPException):
        LoginCode.objects.filter(challenge=challenge).delete()
        raise


@never_cache
@require_http_methods(['GET', 'POST'])
def home(request):
    if request.user.is_authenticated:
        return render(request, 'trainer.html')
    if request.method == 'GET':
        return render(request, 'login.html')
    try:
        email = forms.EmailField(max_length=254).clean(request.POST.get('email')).lower()
    except forms.ValidationError:
        return render(request, 'login.html', {'error': 'Bitte gib eine gültige E-Mail-Adresse ein.'}, status=400)
    key = 'login:' + sha256(email.encode()).hexdigest()
    if not cache.add(key, True, timeout=int(SEND_INTERVAL.total_seconds())):
        return render(request, 'login.html', {
            'error': 'Pro Adresse ist ein Code pro Minute möglich. Bitte warte kurz.',
            'email': email,
        }, status=429)
    # A random form identifier isolates attempts, even across open tabs.
    challenge = secrets.token_urlsafe(32)
    try:
        send_code(email, challenge)
    except (OSError, SMTPException):
        cache.delete(key)
        return render(request, 'login.html', {'error': 'Der Mailversand ist gerade nicht verfügbar.'}, status=503)
    return render(request, 'login.html', {'challenge': challenge, 'local_mail': settings.LOCAL_MAIL})


@never_cache
@sensitive_post_parameters('code')
@require_POST
def confirm_login(request):
    challenge = request.POST.get('challenge', '')
    with transaction.atomic():
        entry = LoginCode.objects.select_related('user').filter(challenge=challenge).first()
        if entry and entry.digest:
            # Claim the only attempt before checking the value. Keep the
            # timestamp for the send limit, including after a failed attempt.
            claimed = LoginCode.objects.filter(challenge=challenge, digest=entry.digest).update(digest='')
            if (claimed and entry.issued > timezone.now()-CODE_LIFETIME and entry.user.is_active
                    and entry.user.email == entry.email
                    and constant_time_compare(entry.digest, code_digest(challenge, request.POST.get('code', '')))):
                login(request, entry.user)
                return redirect(home)
    return render(request, 'login.html', {
        'error': 'Der Code ist falsch, abgelaufen oder bereits verbraucht. Bitte fordere einen neuen an.',
    }, status=400)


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
        task = next(t for t in state['tasks']+state['library'] if t['piece']==data['piece'])
        result = {k:data[k] for k in ('pitch','timing','worst','missed','extra','offset')}
        for field, low, high in [('pitch',0,100),('timing',0,100),('worst',task['start'],task['end']-1),
                                 ('missed',0,100000),('extra',0,100000),('offset',-1000,1000)]:
            value = result[field]
            if type(value) is not int or not low<=value<=high:
                raise ValueError(field)
        for field, low, high in [('correction', -500, 500), ('jitter', 0, 480), ('grade', 0, 100)]:
            if field in data:
                if type(data[field]) is not int or not low <= data[field] <= high:
                    raise ValueError(field)
                result[field] = data[field]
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
    attempt = course.record(request.user, role, task, result)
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
