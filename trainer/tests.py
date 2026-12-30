from datetime import timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import mido
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.management import call_command, CommandError
from django.utils import timezone
from django.test import Client, TestCase, override_settings

from . import course, library, performance
from .models import Piece, Attempt, Progress, LoginCode

GOOD = dict(pitch=100, timing=100, missed=0, extra=0, offset=0, worst=0)


class Lessons(TestCase):
    def setUp(self):
        self.a = get_user_model().objects.create_user('test-a')
        self.b = get_user_model().objects.create_user('test-b')
        part = dict(bars=8, sections=[0,4], pdf=None, density=1)
        self.piece = Piece.objects.create(id='one', collection='Gigajam', title='Test',
                                          grade=0, parts={'keys':part, 'guitar':part})

    def state(self):
        return course.plan(self.a, 'keys')

    def play(self, **values):
        task = self.state()['tasks'][0]
        course.record(self.a,'keys',task,{**GOOD,'worst':task['start'],**values})

    def test_personalization_and_recovery(self):
        self.play(timing=20)
        plan = self.state()
        self.assertEqual(plan['tasks'][0]['skill'],'heldValues')
        self.assertEqual(plan['tasks'][1]['speed'],60)
        self.assertEqual(course.plan(self.b,'keys')['done'],0)
        self.assertEqual(course.plan(self.a,'guitar')['done'],0)
        self.play()
        self.assertEqual(self.state()['tasks'][0]['piece'],'one')
        self.play(grade=75)
        self.assertEqual(Progress.objects.get().tempo,50)
        self.assertEqual(self.state()['done'],3)

    def test_full_tempo_and_recall_on_separate_days(self):
        for _ in range(15):
            self.play()
            if Progress.objects.get().passes:
                break
        state=Progress.objects.get()
        self.assertEqual((state.tempo,state.passes),(100,1))
        course.record(self.a,'keys',self.state()['library'][0],GOOD)
        self.assertEqual(Progress.objects.get().passes,1)
        with patch('trainer.course.timezone.localdate',return_value=state.due):
            self.play()
            self.assertEqual(Progress.objects.get().passes,2)
        with patch('trainer.course.timezone.localdate',return_value=state.due+timedelta(days=3)):
            self.play()
            self.assertEqual(Progress.objects.get().passes,3)
        with patch('trainer.course.timezone.localdate',return_value=state.due+timedelta(days=10)):
            self.play(worst=6,pitch=36)
            self.assertEqual(Progress.objects.get().section,1)
            self.assertEqual(Progress.objects.get().passes,0)

    def test_private_routes_and_validated_attempts(self):
        self.assertContains(self.client.get('/'),'Login')
        for route in ('plan', 'one/music','one/pdf'):
            self.assertEqual(self.client.get('/training/keys/'+route+'/').status_code,302)
        self.client.force_login(self.a)
        url='/training/keys/attempt/'
        payload=dict(GOOD,day=self.state()['day'],piece='one',version=0)
        post=lambda data:self.client.post(url,data,content_type='application/json')
        self.assertEqual(post({**payload,'pitch':101}).status_code,400)
        self.assertEqual(post({**payload,'worst':4}).status_code,400)
        self.assertEqual(post({**payload,'correction':501}).status_code,400)
        self.assertEqual(post({**payload,'jitter':-1}).status_code,400)
        self.assertEqual(post({**payload,'correction':55,'jitter':12}).status_code,200)
        self.assertEqual(post(payload).status_code,409)
        self.assertEqual(Attempt.objects.count(),1)
        self.client.force_login(self.b)
        self.assertEqual(self.client.get('/training/keys/plan/').json()['history'],[])
        self.assertEqual(self.client.get('/training/keys/one/pdf/').status_code,404)

    def test_saved_analysis_is_private_and_retains_latest_best_per_passage(self):
        self.client.force_login(self.a)
        url = '/training/keys/attempt/'

        def submit(score, take):
            plan = self.state()
            data = dict(GOOD, piece='one', day=plan['day'], version=plan['version'],
                        grade=score, take=take)
            return self.client.post(url, data, content_type='application/json')

        self.assertEqual(submit(75, [[0, 128, .5]]).status_code, 400)
        self.assertEqual(submit(75, [[0, 60, -1]]).status_code, 400)
        self.assertEqual(Attempt.objects.count(), 0)
        for grade, pitch in [(75, 60), (60, 61), (75, 64), (70, 65)]:
            response = submit(grade, [[.015, pitch, .5]])
            self.assertEqual(response.status_code, 200)
            self.assertNotIn('take', response.json()['plan']['history'][0]['result'])
        best = performance.best_runs(self.a, 'keys', self.piece)
        self.assertEqual([r['take'] for r in best], [[[.015, 64, .5]]])
        self.assertEqual(performance.best_runs(self.b, 'keys', self.piece), [])
        self.assertEqual(performance.best_runs(self.a, 'guitar', self.piece), [])
        progress = Progress.objects.get()
        progress.section = 1
        progress.save()
        task = self.state()['library'][0]
        attempt = course.record(self.a, 'keys', task, {**GOOD, 'grade': 80, 'worst': 4})
        performance.keep_best(attempt, [[0, 65, .25]])
        self.assertEqual([r['task']['start'] for r in performance.best_runs(self.a, 'keys', self.piece)], [4, 0])
        self.assertIsNone(Progress.objects.get().best_file)

    def test_legacy_summary_without_notes(self):
        self.play(grade=69)
        saved, = performance.best_runs(self.a, 'keys', self.piece)
        self.assertEqual(saved['grade'], 69)
        self.assertIsNone(saved['take'])

    def test_csrf_and_closed_registration(self):
        client=Client(enforce_csrf_checks=True)
        client.force_login(self.a)
        self.assertEqual(client.post('/training/keys/attempt/',{}).status_code,403)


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
        with patch('trainer.views.secrets.randbelow', return_value=42):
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


class Import(TestCase):
    def test_rescan_keeps_state_and_tempo_map(self):
        with TemporaryDirectory() as tmp, override_settings(EXTRA=Path(tmp),LIBRARY=Path(tmp)/'absent'):
            file=Path(tmp)/'Test.mid'
            midi=mido.MidiFile()
            track=midi.add_track()
            track.append(mido.Message('note_on',note=60))
            track.append(mido.MetaMessage('set_tempo',tempo=1000000,time=480))
            track.append(mido.Message('note_off',note=60,time=480))
            midi.save(file)
            file.with_suffix('.json').write_text('{"grade":2,"channels":{"keys":1}}')
            call_command('scan_music')
            call_command('scan_music')
            piece=Piece.objects.get()
            self.assertEqual(piece.grade,2)
            self.assertNotIn('guitar',piece.parts)
            music=library.read(file, piece.parts['keys']['channels'], 'keys')
            self.assertEqual(music['written'], [dict(time='4/4', key='C', events=[[0,60,2]])])
            self.assertEqual(music['bars'],[0,3.5])
            self.assertEqual(music['parts']['keys'][0][3],1.5)
            file.unlink()
            call_command('scan_music')
            self.assertFalse(Piece.objects.get().active)


class PerformanceFiles(TestCase):
    def test_only_best_whole_take_is_downloadable(self):
        from io import BytesIO
        user = get_user_model().objects.create_user('student')
        other = get_user_model().objects.create_user('other')
        self.client.force_login(user)
        with TemporaryDirectory() as folder, override_settings(LIBRARY=Path(folder)):
            path = Path(folder)/'00 Demo'/'Exercise'/'Exercise.mid'
            path.parent.mkdir(parents=True)
            original = mido.MidiFile(type=0, ticks_per_beat=480)
            track = original.add_track()
            track.append(mido.MetaMessage('text', text='test'))
            track.append(mido.MetaMessage('set_tempo', tempo=500000))
            for ch in [3,6]:
                track.append(mido.Message('note_on', channel=ch, note=60, time=1920 if ch==3 else 0))
            track.append(mido.Message('note_off', channel=3, note=60, time=480))
            track.append(mido.Message('note_off', channel=6, note=60))
            original.save(path)
            piece = Piece.objects.create(id=library.identity(path,'Gigajam'), **library.metadata(path,'Gigajam'))
            url = f'/training/keys/{piece.pk}/performance/'

            def submit(grade, pitch):
                state = course.plan(user, 'keys')
                body = dict(GOOD, piece=piece.pk, version=state['version'], day=state['day'],
                            grade=grade, performanceTicks=[[2016,pitch,70,240]])
                return self.client.post('/training/keys/attempt/',body,content_type='application/json')

            self.assertEqual(submit(100, 62).status_code,400)
            self.assertEqual(self.client.get(url).status_code,404)
            Progress.objects.create(user=user,piece=piece,role='keys',section=1,tempo=100)
            self.assertTrue(submit(94,61).json()['saved'])
            first = self.client.get(url)
            self.assertIn('.gkp', first['Content-Disposition'])
            for grade in (90,94):
                self.assertFalse(submit(grade,62).json()['saved'])
                self.assertEqual(self.client.get(url).content,first.content)
            self.assertTrue(submit(99,60).json()['saved'])
            song = mido.MidiFile(file=BytesIO(self.client.get(url).content))
            self.assertEqual((song.type,len(song.tracks)),(1,17))
            self.assertEqual(song.tracks[4][0].note,60)
            self.assertEqual(song.tracks[7][0].note,60)
            on,off = song.tracks[16][:2]
            self.assertEqual((on.note,on.channel,on.time,off.time),(60,15,2016,240))
            self.assertFalse(any('performanceTicks' in a.result for a in Attempt.objects.all()))
            self.assertEqual(self.client.get(url.replace('keys','guitar')).status_code,404)
            self.client.force_login(other)
            self.assertEqual(self.client.get(url).status_code,404)
