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
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_POST, require_http_methods

from . import course, library
from .models import LoginLink, Piece


@never_cache
def generator(request):
    html = (settings.ROOT / 'index.html').read_text()
    label = 'Übungsplan' if request.user.is_authenticated else 'Login'
    return HttpResponse(html.replace('<!--training-->', f'<a href="/training/">{label}</a>'))


def digest(value):
    return sha256(value.encode()).hexdigest()


def send_link(request, email):
    User = get_user_model()
    try:
        user = User.objects.get(email__iexact=email)
    except (User.DoesNotExist, User.MultipleObjectsReturned):
        return
    if not user.is_active:
        return
    token = secrets.token_urlsafe(32)
    now = timezone.now()
    LoginLink.objects.filter(expires__lte=now).delete()
    link = LoginLink.objects.create(user=user, email=user.email, digest=digest(token),
                                    expires=now + timedelta(minutes=15))
    # The fragment stays out of HTTP request URLs and access logs.
    origin = f'https://{settings.HOST}' if settings.HOST else request.build_absolute_uri('/').rstrip('/')
    url = origin + reverse('confirm_login') + '#' + token
    try:
        send_mail('Dein Login-Link für a-minor',
                  f'Öffne diesen Link, um deinen Übungsplan aufzurufen. Er gilt einmal für 15 Minuten.\n\n{url}\n\n'
                  'Falls du den Link nicht angefordert hast, kannst du diese E-Mail ignorieren.',
                  settings.DEFAULT_FROM_EMAIL, [user.email])
    except (OSError, SMTPException):
        link.delete()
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
    key = 'login:' + digest(email)
    if cache.add(key, True, timeout=60):
        try:
            send_link(request, email)
        except (OSError, SMTPException):
            cache.delete(key)
            return render(request, 'login.html', {'error': 'Der Mailversand ist gerade nicht verfügbar.'}, status=503)
    return render(request, 'login.html', {'sent': True, 'local_mail': settings.LOCAL_MAIL})


@never_cache
@require_http_methods(['GET', 'POST'])
def confirm_login(request):
    if request.method == 'GET':
        return render(request, 'login.html', {'confirm': True})
    with transaction.atomic():
        link = LoginLink.objects.select_related('user').filter(
            digest=digest(request.POST.get('token', '')), expires__gt=timezone.now(),
            user__is_active=True).first()
        if link and link.email == link.user.email:
            # Only the request that actually deletes the link may log in.
            deleted, _ = LoginLink.objects.filter(pk=link.pk).delete()
            if deleted:
                LoginLink.objects.filter(user=link.user).delete()
                cache.delete('login:' + digest(link.email.lower()))
                login(request, link.user)
                return redirect(home)
    return render(request, 'login.html', {'error': 'Dieser Link ist ungültig oder abgelaufen. Bitte fordere einen neuen an.'}, status=400)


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
