import secrets
from datetime import timedelta
from hashlib import sha256
from smtplib import SMTPException

from django import forms
from django.conf import settings
from django.contrib.auth import get_user_model, login, logout
from django.core.cache import cache
from django.core.mail import send_mail
from django.db import transaction
from django.shortcuts import redirect, render
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from django.views.decorators.cache import never_cache
from django.views.decorators.debug import sensitive_post_parameters
from django.views.decorators.http import require_http_methods, require_POST

from .models import LoginCode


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
