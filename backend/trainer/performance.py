"""Private Xtractor performances. Only use the mounted lesson and captured events."""
from io import BytesIO
from math import isfinite

import mido
from django.utils import timezone

from . import library
from .models import Attempt

EXTENSIONS = {'keys': 'gkp', 'guitar': 'ggp'}


def validate(notes):
    if not isinstance(notes, list) or not 1 <= len(notes) <= 10000:
        raise ValueError('Invalid performance')
    for note in notes:
        if not isinstance(note, list) or len(note) != 4 or any(type(v) is not int for v in note):
            raise ValueError('Invalid note')
        start, pitch, velocity, duration = note
        if not (0 <= start <= 3600000 and 0 <= pitch <= 127 and
                1 <= velocity <= 127 and 1 <= duration <= 3600000):
            raise ValueError('Invalid MIDI event')


def render(piece, role, speed, notes):
    """Split the original lesson by channel, with the player on channel 16."""
    folder = library.root('Gigajam')
    path = library.checked(folder, piece.path)
    if library.identity(path, 'Gigajam') != piece.pk:
        raise FileNotFoundError
    original = mido.MidiFile(path)
    ppq = original.ticks_per_beat
    song = mido.MidiFile(type=1, ticks_per_beat=ppq)
    tracks = [song.add_track() for _ in range(17)]
    previous = [0]*17
    tick = 0
    for event in original.merged_track:
        tick += event.time
        if event.type == 'end_of_track':
            continue
        if event.type == 'set_tempo':
            event = event.copy(tempo=min(0xffffff, round(event.tempo*100/speed)))
        index = getattr(event, 'channel', -1)+1
        if index == 16:
            raise ValueError('Lesson already uses performance channel')
        tracks[index].append(event.copy(time=tick-previous[index]))
        previous[index] = tick

    # The client grades these exact source ticks before sending the take.
    events = []
    for on, pitch, velocity, duration in notes:
        off = on + duration
        if off > tick + 8 * ppq:
            raise ValueError('Performance outside lesson')
        events.extend([(on, velocity, pitch), (off, 0, pitch)])
    for tick, velocity, pitch in sorted(events):
        tracks[16].append(mido.Message('note_on' if velocity else 'note_off', channel=15,
                                        note=pitch, velocity=velocity, time=tick-previous[16]))
        previous[16] = tick
    output = BytesIO()
    song.save(file=output)
    return output.getvalue()


def validate_take(take):
    # Seconds relative to the passage, MIDI pitch and duration. No PCM.
    if not isinstance(take, list) or len(take) > 10000:
        raise ValueError('Invalid take')
    for event in take:
        if not isinstance(event, list) or len(event) != 3:
            raise ValueError('Invalid event')
        start, pitch, duration = event
        if not (type(pitch) is int and 0 <= pitch <= 127 and
                all(type(v) in (float, int) and -1 <= v <= 7200 and isfinite(v)
                    for v in (start, duration)) and duration > 0):
            raise ValueError('Invalid timing or pitch')


def keep_best(attempt, take):
    # Called under the same transaction as the attempt and progress update.
    previous = Attempt.objects.filter(user=attempt.user, role=attempt.role,
                                     piece_id=attempt.piece_id, take__isnull=False)
    if attempt.piece_id:
        previous = previous.filter(task__start=attempt.task['start'], task__end=attempt.task['end'],
                                   task__whole=attempt.task['whole'])
    else:
        previous = previous.filter(task__seed=attempt.task['seed'])
    if previous.filter(score__gt=attempt.score).exists():
        return
    previous.update(take=None)
    attempt.take = take
    attempt.save(update_fields=['take'])


def best_runs(user, role, piece):
    runs = Attempt.objects.filter(user=user, role=role, piece=piece)
    saved = list(runs.filter(take__isnull=False)[:12 if piece is None else None])
    if not saved:
        # Legacy attempts retain aggregate metrics only.
        saved = list(runs.order_by('-score', '-id')[:1])
    return [dict(task=a.task, take=a.take, grade=a.score, result=a.result,
                 date=timezone.localtime(a.created).strftime('%d.%m.%Y %H:%M')) for a in saved]
