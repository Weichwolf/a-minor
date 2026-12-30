from pathlib import Path
from tempfile import TemporaryDirectory

import mido
from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from .. import course, library
from ..models import Piece, Attempt, Progress
from . import GOOD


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
