from datetime import timedelta
from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from .. import course, performance
from ..models import Piece, Attempt, Progress
from . import GOOD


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
