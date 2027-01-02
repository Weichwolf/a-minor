from pathlib import Path
from tempfile import TemporaryDirectory

import mido
from django.core.management import call_command
from django.test import TestCase, override_settings

from .. import library
from ..models import Piece


class Import(TestCase):
    def test_sheet_music_matches_the_piece_and_role(self):
        with TemporaryDirectory() as tmp, override_settings(EXTRA=Path(tmp)):
            file = Path(tmp)/'Adagio.mid'
            midi = mido.MidiFile()
            track = midi.add_track()
            track.append(mido.Message('note_on', note=60))
            track.append(mido.Message('note_off', note=60, time=480))
            midi.save(file)

            def sheets():
                parts = library.metadata(file, 'MIDI')['parts']
                return [parts[role]['pdf'] for role in ('keys', 'guitar')]

            for name in ['Other Piano', 'Adagio Bass Guitar', 'Adagio']:
                (file.parent/(name+'.pdf')).touch()
            self.assertEqual(sheets(), ['Adagio.pdf', 'Adagio.pdf'])
            for name in ['Adagio Piano', 'Adagio Guitar']:
                (file.parent/(name+'.pdf')).touch()
            self.assertEqual(sheets(), ['Adagio Piano.pdf', 'Adagio Guitar.pdf'])
            (file.parent/'Adagio Rock Guitar.pdf').touch()
            self.assertEqual(sheets(), ['Adagio Piano.pdf', 'Adagio Rock Guitar.pdf'])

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
            Piece.objects.create(id='legacy', collection='Generator', grade=0, title='Old', parts={})
            call_command('scan_music')
            call_command('scan_music')
            self.assertFalse(Piece.objects.filter(collection='Generator', active=True).exists())
            piece=Piece.objects.get(collection='MIDI')
            self.assertEqual(piece.grade,2)
            self.assertNotIn('guitar',piece.parts)
            music=library.read(file, piece.parts['keys']['channels'], 'keys')
            self.assertEqual(music['written'], [dict(time='4/4', key='C', events=[[0,60,2]])])
            self.assertEqual(music['bars'],[0,3.5])
            self.assertEqual(music['parts']['keys'][0][3],1.5)
            file.unlink()
            call_command('scan_music')
            self.assertFalse(Piece.objects.get(pk=piece.pk).active)
