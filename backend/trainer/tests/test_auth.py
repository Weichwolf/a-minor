from datetime import timedelta
from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.management import call_command, CommandError
from django.utils import timezone
from django.test import Client, TestCase
from ..models import LoginCode


class EmailLogin(TestCase):
    def setUp(self):
        cache.clear()
        self.email = 'piano@example.test'
        call_command('allow_email', self.email)
        self.user = get_user_model().objects.get(email=self.email)

    def request_code(self):
        response = self.client.post('/training/', {'email': self.email.upper()})
        self.assertEqual(mail.outbox[-1].to, [self.email])
        code = mail.outbox[-1].body.splitlines()[0].split()[-1]
        self.assertRegex(code, r'^[0-9]{6}$')
        return {'challenge': response.context['challenge'], 'code': code}

    def test_only_approved_addresses_and_no_public_setup(self):
        self.assertFalse(self.user.has_usable_password())
        self.assertNotContains(self.client.get('/training/'), 'password')
        unknown = self.client.post('/training/', {'email': 'other@example.test'})
        self.assertEqual(len(mail.outbox), 0)
        self.assertContains(unknown, 'Login-Code eingeben')
        self.assertFalse(LoginCode.objects.exists())
        self.request_code()
        self.assertEqual(get_user_model().objects.count(), 1)
        self.assertEqual(self.client.post('/training/', {'email': self.email}).status_code, 429)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(self.client.post('/training/', {'email': 'invalid'}).status_code, 400)
        self.assertEqual(Client(enforce_csrf_checks=True).post('/training/', {'email': self.email}).status_code, 403)

    def test_leading_zeroes_csrf_and_single_use(self):
        with patch('trainer.auth.secrets.randbelow', return_value=42):
            attempt = self.request_code()
        self.assertEqual(attempt['code'], '000042')
        self.assertNotEqual(LoginCode.objects.get().digest, attempt['code'])
        path = '/training/login/'
        self.assertEqual(Client(enforce_csrf_checks=True).post(path, attempt).status_code, 403)
        self.assertRedirects(self.client.post(path, attempt), '/training/')
        self.assertEqual(self.client.session['_auth_user_id'], str(self.user.pk))
        self.client.post('/training/logout/')
        self.assertEqual(self.client.post(path, attempt).status_code, 400)
        self.assertNotIn('_auth_user_id', self.client.session)

    def test_first_wrong_guess_consumes_code_and_keeps_send_limit(self):
        attempt = self.request_code()
        wrong = '111111' if attempt['code'] != '111111' else '222222'
        self.assertEqual(self.client.post('/training/login/', {**attempt, 'code': wrong}).status_code, 400)
        self.assertEqual(self.client.post('/training/login/', attempt).status_code, 400)
        self.assertNotIn('_auth_user_id', self.client.session)
        cache.clear()
        self.client.post('/training/', {'email': self.email})
        self.assertEqual(len(mail.outbox), 1)

    def test_replacement_and_old_tab(self):
        old = self.request_code()
        cache.clear()
        LoginCode.objects.update(issued=timezone.now()-timedelta(seconds=61))
        new = self.request_code()
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(self.client.post('/training/login/', old).status_code, 400)
        self.assertRedirects(self.client.post('/training/login/', new), '/training/')

    def test_expired(self):
        attempt = self.request_code()
        LoginCode.objects.update(issued=timezone.now()-timedelta(minutes=5))
        self.assertEqual(self.client.post('/training/login/', attempt).status_code, 400)
        self.assertNotIn('_auth_user_id', self.client.session)

    def test_revoked(self):
        attempt = self.request_code()
        self.user.is_active = False
        self.user.save()
        self.assertEqual(self.client.post('/training/login/', attempt).status_code, 400)
        self.assertNotIn('_auth_user_id', self.client.session)

    def test_keep_existing_profile(self):
        existing = get_user_model().objects.create_user('old')
        call_command('allow_email', 'old@example.test', username='old')
        existing.refresh_from_db()
        self.assertEqual(existing.email, 'old@example.test')
        with self.assertRaises(CommandError):
            call_command('allow_email', 'OLD@example.test')
