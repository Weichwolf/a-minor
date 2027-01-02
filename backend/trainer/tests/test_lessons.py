from datetime import timedelta
import json
from io import StringIO

from django.core.management import call_command, CommandError
from django.db.models import F
from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from .. import course, performance, library
from ..models import Piece, Attempt, Progress, StudyPlan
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

    def add_transfer(self):
        part = dict(self.piece.parts['keys'], focus='timing', skill='heldValues', focusBars=[0], density=3)
        Piece.objects.create(id='two', collection='MIDI', title='Transfer', grade=self.piece.grade,
                             parts={'keys': part})

    def test_personalization_and_recovery(self):
        self.add_transfer()
        self.play(timing=18)
        plan = self.state()
        self.assertEqual(plan['tasks'][0]['skill'],'heldValues')
        self.assertEqual(plan['tasks'][1]['speed'],60)
        self.assertEqual(course.plan(self.b,'keys')['done'],0)
        self.assertEqual(course.plan(self.a,'guitar')['done'],0)
        self.play()
        self.assertEqual(self.state()['tasks'][0]['piece'],'one')
        self.play(grade=65)
        self.assertEqual(Progress.objects.get(piece=self.piece).tempo,75)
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
        def skip(days):
            Attempt.objects.update(created=F('created')-timedelta(days=days))

        def full(**values):
            course.record(self.a, 'keys', self.state()['library'][0], {**GOOD, **values})

        skip(20)
        full()
        self.assertEqual(Progress.objects.get().passes, 2)
        skip(30)
        full()
        self.assertEqual(Progress.objects.get().passes, 2)
        for _ in range(2):
            skip(1)
            full()
        self.assertTrue(self.state()['library'][0]['secure'])
        for _ in range(6):
            skip(1)
            full()
        skip(1)
        full(worst=6, pitch=16)
        self.assertEqual(Progress.objects.get().section, 1)
        self.assertEqual(Progress.objects.get().passes, 0)

    def test_bridges_repairs_and_original_tempo(self):
        for _ in range(4):
            self.play()
        task = self.state()['tasks'][0]
        self.assertEqual((task['stage'], task['start'], task['end']), ('bridge', 2, 6))
        self.play()
        self.assertEqual(self.state()['tasks'][0]['stage'], 'pair')
        self.play()
        self.assertTrue(self.state()['tasks'][0]['whole'])
        self.play()
        self.play()
        self.play(grade=64)
        self.assertEqual(Progress.objects.get().passes, 0)
        self.piece.parts['keys']['played'] = [0, 6]
        self.piece.save()
        self.play(grade=59, worst=6)
        repair = self.state()['library'][0]
        self.assertEqual((repair['start'], repair['end']), (5, 7))

    def test_short_ending_uses_previous_phrase_and_preserves_existing_progress(self):
        part = self.piece.parts['keys']
        part.update(bars=17, sections=[0, 4, 8, 12, 16], played=list(range(17)))
        self.piece.save()
        state = Progress.objects.create(user=self.a, role='keys', piece=self.piece, section=3, tempo=95)
        def current():
            return self.state()['tasks'][0]

        for index in (3, 4):
            state.section = index
            state.save()
            task = current()
            self.assertEqual((task['start'], task['end'], task['total']), (12, 17, 4))
        self.play()
        self.assertEqual(current()['stage'], 'bridge')
        self.play()
        self.assertEqual((current()['start'], current()['end']), (8, 17))
        self.play()
        self.assertTrue(current()['whole'])
        self.play(grade=42, interrupted=True)
        self.assertTrue(current()['whole'])
        self.assertEqual(current()['speed'], 80)
        self.play(grade=50, worst=16)
        self.assertEqual((current()['start'], current()['end']), (15, 17))

    def test_transfer_returns_after_four_consecutive_attempts(self):
        self.add_transfer()
        for _ in range(2):
            self.play()
        self.play()
        for _ in range(4):
            self.assertEqual(self.state()['tasks'][0]['piece'], 'one')
            self.play()
        self.assertEqual(self.state()['tasks'][0]['block'], 'transfer')

    def test_daily_goal_includes_earlier_warmups_and_survives_optional_runs(self):
        task = dict(self.state()['tasks'][0], block='warmup')
        def run(start, **result):
            course.record(self.a, 'keys', dict(task, start=start, end=start+4),
                          dict(GOOD, **result))

        run(0, seconds=1800)
        self.assertFalse(self.state()['goal']['complete'])
        run(0, grade=64)
        run(0)
        self.assertEqual(self.state()['goal']['confirmed'], 0)
        run(0, grade=65, timing=60)
        run(0)
        self.assertEqual(self.state()['goal']['confirmed'], 1)
        run(4)
        run(4)
        for _ in range(13):
            run(4, grade=64)
        self.assertEqual(self.state()['goal'], dict(target=2, confirmed=2, full=False, complete=True))
        self.assertFalse(course.plan(self.a, 'guitar')['goal']['complete'])
        self.assertFalse(course.plan(self.b, 'keys')['goal']['complete'])
        Attempt.objects.update(created=F('created')-timedelta(days=1))
        self.assertEqual(self.state()['goal']['confirmed'], 0)
        self.assertEqual(self.state()['tasks'][0]['block'], 'warmup')
        self.play()
        self.assertEqual(self.state()['tasks'][0]['block'], 'study')

    def test_stalled_practice_slows_down_and_suggests_a_change(self):
        self.add_transfer()
        for _ in range(3):
            course.record(self.a, 'keys', self.state()['library'][0], dict(GOOD, grade=64))
        self.assertEqual(Progress.objects.get().tempo, 60)
        self.assertEqual(self.state()['tasks'][0]['block'], 'transfer')

    def test_transfer_after_confirmed_passage(self):
        self.add_transfer()
        self.play()
        self.play()
        self.assertEqual(self.state()['goal']['confirmed'], 1)
        self.assertEqual(self.state()['tasks'][0]['block'], 'transfer')

    def test_stars_use_completion_then_personal_bests_at_original_tempo(self):
        self.add_transfer()
        def award():
            return self.state()['milestones'][0]
        self.assertEqual(award()['stars'], 0)
        self.play()
        self.play(grade=75)
        self.assertEqual(self.state()['library'][0]['stars'], 1)
        task = dict(self.state()['library'][0], whole=True, start=0, end=8, speed=85)
        course.record(self.a, 'keys', task, dict(GOOD, grade=100))
        self.assertEqual(award()['completed'], 0)
        task.update(speed=100, threshold=95)
        course.record(self.a, 'keys', task, dict(GOOD, grade=40, interrupted=True))
        self.assertEqual(award()['completed'], 0)
        for score, stars in [(0, 2), (64, 2), (65, 3), (74, 3), (75, 4), (84, 4), (85, 5), (60, 5)]:
            course.record(self.a, 'keys', task, dict(GOOD, grade=score))
            self.assertEqual(self.state()['library'][0]['stars'], stars)
            self.assertEqual(award()['stars'], 1)
        course.record(self.a, 'keys', dict(task, piece='two'), dict(GOOD, grade=65))
        self.assertEqual((award()['average'], award()['stars']), (75, 4))
        self.assertEqual(course.plan(self.b, 'keys')['milestones'][0]['stars'], 0)
        self.assertEqual(course.plan(self.a, 'guitar')['milestones'][0]['stars'], 0)

    def test_grade_five_and_optional_transfer(self):
        self.piece.grade = 5
        self.add_transfer()
        self.piece.save()
        Progress.objects.create(user=self.a, role='keys', piece=self.piece, section=2, tempo=100)
        self.play(grade=64, seconds=720)
        self.assertFalse(self.state()['goal']['complete'])
        self.assertEqual(Progress.objects.get().passes, 0)
        self.assertEqual(self.state()['tasks'][0]['block'], 'transfer')
        self.play(seconds=300)
        state = self.state()
        self.assertEqual(state['seconds'], 1020)
        self.assertEqual(state['tasks'][0]['block'], 'full')
        self.assertEqual(state['skills'][0]['recent'], 100)
        self.play(grade=65)
        self.assertTrue(self.state()['goal']['complete'])
        self.assertEqual(Progress.objects.get(piece=self.piece).passes, 1)
        self.assertEqual(self.state()['milestones'][-1]['days'], 600)
        self.assertEqual(self.state()['calendar']['shared']['week'], 1)
        self.assertEqual(course.plan(self.a, 'guitar')['seconds'], 0)

    def test_local_coach_preview_apply_and_reset(self):
        self.add_transfer()
        self.a.email = 'a@example.org'
        self.a.save()

        def run(*args):
            stream = StringIO()
            call_command('coach', self.a.email, *args, stdout=stream)
            return json.loads(stream.getvalue())

        self.assertEqual(run()['mode'], 'report')
        change = ['--instrument', 'keys', '--sections', '3', '--focus', 'timing',
                  '--piece', 'one', '--note', 'Count aloud']
        self.assertEqual(run(*change)['keys']['settings']['sections'], 3)
        self.assertFalse(StudyPlan.objects.exists())
        run(*change, '--apply')
        state = self.state()
        self.assertEqual((state['goal']['target'], state['note']), (3, 'Count aloud'))
        self.assertEqual(state['tasks'][1]['focus'], 'timing')
        self.assertEqual(course.plan(self.a, 'guitar')['goal']['target'], 2)
        self.assertEqual(course.plan(self.b, 'keys')['goal']['target'], 2)
        self.play()
        with self.assertRaises(CommandError):
            run('--instrument', 'keys', '--piece', 'missing', '--apply')
        for _ in range(2):
            course.record(self.a, 'keys', self.state()['library'][0], dict(GOOD, grade=72))
        report = run()['keys']
        self.assertEqual(report['periods'][0]['attempts'], 3)
        self.assertEqual(report['recurringBars'], [dict(piece='one', bar=1, attempts=2)])
        run('--instrument', 'keys', '--reset', '--apply')
        self.assertEqual(self.state()['goal']['target'], 2)
        self.assertEqual(Attempt.objects.count(), 3)

    def test_transfer_keeps_its_piece_then_rotates_styles(self):
        for pk, fields in library.studies():
            if fields['grade'] == 0 and 'keys' in fields['parts']:
                Piece.objects.create(id=pk, **fields)
        StudyPlan.objects.create(user=self.a, role='keys', priority=self.piece)

        def transfer():
            return next(t for t in self.state()['tasks'] if t['block'] == 'transfer')

        first = transfer()
        course.record(self.a, 'keys', first, dict(GOOD, seconds=30))
        self.assertEqual(transfer()['piece'], first['piece'])
        self.assertEqual(transfer()['speed'], 85)
        Attempt.objects.update(created=F('created')-timedelta(days=1))
        self.assertNotEqual(transfer()['style'], first['style'])
        self.client.force_login(self.a)
        task = transfer()
        info = self.client.get(f"/training/keys/{task['piece']}/music/").json()
        self.assertEqual(info['style'], task['style'])

    def test_generated_progress_and_takes_survive_reload(self):
        pk, fields = next(library.studies())
        piece = Piece.objects.create(id=pk, **fields)
        StudyPlan.objects.create(user=self.a, role='keys', priority=piece)
        self.client.force_login(self.a)
        url = f'/training/keys/{pk}/music/'
        seed = self.client.get(url).json()['seed']
        stages = set()
        for _ in range(25):
            plan = self.state()
            task = plan['tasks'][0]
            self.assertEqual(task['piece'], pk)
            stages.add(task['stage'])
            payload = dict(GOOD, piece=pk, day=plan['day'], version=plan['version'],
                           worst=task['start'], take=[[0, 60, .4]])
            response = self.client.post('/training/keys/attempt/', payload, content_type='application/json')
            self.assertEqual(response.status_code, 200)
            if task['whole'] and task['speed'] == 100:
                break
        self.assertEqual(stages, {'passage', 'bridge', 'pair', 'whole'})
        self.assertEqual(Progress.objects.get().passes, 1)
        music = self.client.get(url).json()
        self.assertEqual(music['seed'], seed)
        self.assertEqual({r['task']['end']-r['task']['start'] for r in music['runs']},
                         {4, 8, piece.parts['keys']['bars']})
        self.assertIsNone(Progress.objects.get().best_file)
        self.assertEqual(course.plan(self.b, 'keys')['history'], [])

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

    def test_retry_uses_last_assignment_without_advancing_the_next_one(self):
        self.client.force_login(self.a)
        self.add_transfer()

        def submit(retry=False, piece='one', worst=0):
            plan = self.state()
            data = dict(GOOD, piece=piece, day=plan['day'], version=plan['version'],
                        retry=retry, worst=worst)
            return self.client.post('/training/keys/attempt/', data, content_type='application/json')

        self.assertEqual(submit(True).status_code, 400)
        self.assertEqual(submit().status_code, 200)
        self.assertEqual(submit(True, 'two').status_code, 400)
        self.assertEqual(submit(True).status_code, 200)
        self.assertEqual(self.state()['goal']['confirmed'], 1)
        self.assertEqual(Progress.objects.get().tempo, 85)
        self.assertEqual(Attempt.objects.first().task['speed'], 70)
        self.assertEqual(submit().status_code, 200)
        self.assertEqual(Progress.objects.get().section, 1)
        self.assertEqual(submit(True, worst=4).status_code, 400)
        self.assertEqual(submit(True).status_code, 200)
        self.assertEqual(Attempt.objects.first().task['start'], 0)
        self.assertEqual(submit(worst=4).status_code, 200)
        self.assertTrue(submit(True, worst=4).json()['plan']['goal']['complete'])
        self.assertTrue(submit(True, worst=4).json()['plan']['goal']['complete'])
        self.assertEqual(Progress.objects.get().section, 1)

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
        for grade, pitch in [(74, 60), (60, 61), (74, 64), (70, 65)]:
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
