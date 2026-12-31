"""Read only local MIDI and matching sheet music. Times are seconds at source tempo."""
import bisect
import hashlib
import json
import re
from collections import defaultdict, deque


import mido
from django.conf import settings

CHANNELS = {'keys': 3, 'guitar': 6, 'bass': 5, 'drums': 9}


def root(collection):
    return (settings.LIBRARY if collection == 'Gigajam' else settings.EXTRA).resolve()


def checked(folder, name):
    path = (folder / name).resolve()
    if not path.is_relative_to(folder) or not path.is_file():
        raise FileNotFoundError(name)
    return path


def identity(path, collection):
    return hashlib.sha256(collection.encode() + path.read_bytes()).hexdigest()


def read(path, channels, learner=None):
    midi = mido.MidiFile(path)
    ppq = midi.ticks_per_beat
    if ppq <= 0 or midi.type == 2:
        raise ValueError('MIDI type 0/1 with metrical timing required')
    tick = seconds = 0
    tempos = [(0, 0, 500000)]
    meters = {0: (4, 4)}
    keys = {0: "C"}
    held = defaultdict(deque)
    notes = defaultdict(list)
    for order, event in enumerate(midi.merged_track):
        tick += event.time
        seconds += mido.tick2second(event.time, ppq, tempos[-1][2])
        if event.type == 'set_tempo':
            if not event.tempo:
                raise ValueError('Invalid tempo')
            tempos.append((tick, seconds, event.tempo))
        elif event.type == 'key_signature':
            keys[tick] = event.key
        elif event.type == 'time_signature':
            meters[tick] = (event.numerator, event.denominator)
        elif event.type in ('note_on', 'note_off'):
            key = (event.channel, event.note)
            if event.type == 'note_on' and event.velocity:
                note = [round(seconds, 6), event.note, event.velocity, .2, tick, tick + ppq // 2, order, 0]
                notes[event.channel].append(note)
                held[key].append(note)
            elif held[key]:
                note = held[key].popleft()
                note[5], note[7] = tick, order
                note[3] = round(max(.02, seconds - note[0]), 6)
    if not channels:
        lead = next((ch for ch in notes if ch != 9), None)
        channels = {'keys': lead, 'guitar': lead}
        if 9 in notes:
            channels['drums'] = 9
    # A single melody can be studied on either instrument. Keep it muted
    # under both names when accompanying the selected player.
    parts = {role: notes[ch] for role, ch in channels.items() if notes.get(ch)
             and (not learner or role == learner or ch != channels[learner])}
    if not any(r in parts for r in ('keys', 'guitar')):
        raise ValueError('No playable keyboard or guitar channel')

    def at(t):
        i = bisect.bisect_right(tempos, t, key=lambda item: item[0]) - 1
        start, elapsed, tempo = tempos[i]
        return round(elapsed + mido.tick2second(t - start, ppq, tempo), 6)

    # Remove complete count-in measures, preserving pickups and time changes.
    first = min(ns[0][4] for r, ns in parts.items() if r != 'drums')
    last = max(ns[-1][4] for ns in parts.values())
    ticks = []
    beats = []
    start = 0
    changes = sorted(meters)
    while start <= last:
        i = bisect.bisect_right(changes, start) - 1
        n, d = meters[changes[i]]
        if n < 1 or n > 32 or d > 64 or len(ticks) > 5000:
            raise ValueError('Unsupported meter or length')
        end = start + max(1, round(n * 4 * ppq / d))
        if i + 1 < len(changes):
            end = min(end, changes[i+1])
        if end > first:
            ticks.append(start)
            beats.append(n // 3 if d == 8 and n % 3 == 0 and n >= 6 else n)
        start = end
    ticks.append(start)
    result = {'bars': [at(t) for t in ticks], 'beats': beats, 'parts': {}}
    # Let the last held notes ring.
    result['bars'][-1] = max(result['bars'][-1], max(ns[-1][0]+ns[-1][3] for ns in parts.values()))
    for role, rows in parts.items():
        result['parts'][role] = [row if role == learner else row[:4] for row in rows if row[4] >= ticks[0]]
    if learner:
        # Engrave the selected part in musical time. Playback and grading
        # still use the original seconds, including every tempo change.
        signatures = sorted(keys)
        written = []
        for start in ticks[:-1]:
            n, d = meters[changes[bisect.bisect_right(changes, start)-1]]
            key = keys[signatures[bisect.bisect_right(signatures, start)-1]]
            written.append(dict(time=f'{n}/{d}', key=key, events=[]))
        for _, pitch, _, _, onset, release, *_ in parts[learner]:
            i = bisect.bisect_right(ticks, onset)-1
            if i >= 0:
                written[i]['events'].append([(onset-ticks[i])/ppq, pitch, (release-onset)/ppq])
        result.update(written=written, ppq=ppq, tempos=tempos)
        result['quarters'] = [(b-a)/ppq for a,b in zip(ticks,ticks[1:])]
    return result


def metadata(path, collection):
    folder = root(collection)
    rel = path.relative_to(folder)
    cfg = {}
    if collection == 'Gigajam':
        grade = int(rel.parts[0][:2])
        title = path.parent.name
        mapping = CHANNELS
    else:
        sidecar = path.with_suffix('.json')
        if sidecar.is_file():
            cfg = json.loads(checked(folder, sidecar).read_text())
        title, grade = cfg.get('title', path.stem), cfg.get('grade', 0)
        mapping = {role: ch-1 for role, ch in cfg.get('channels', {}).items()}
        if any(role not in CHANNELS or ch not in range(16) for role, ch in mapping.items()):
            raise ValueError('Unknown role or channel')
    if type(grade) is not int or not 0 <= grade <= 5 or not isinstance(title, str):
        raise ValueError('Invalid title or grade')
    music = read(path, mapping)
    parts = {}
    for role in ('keys', 'guitar'):
        ns = music['parts'].get(role)
        if not ns:
            continue
        bars = music['bars']
        played = sorted({bisect.bisect_right(bars, n[0])-1 for n in ns})
        sections = sorted({bar//4*4 for bar in played})
        if collection == 'Gigajam':
            pattern = r' Piano\.pdf$' if role == 'keys' else r'(?<!Bass) Guitar\.pdf$'
            pdf = next((str(p.relative_to(folder)) for p in path.parent.iterdir()
                        if re.search(pattern, p.name, re.I)), None)
        else:
            pdf = str(rel.with_suffix('.pdf')) if path.with_suffix('.pdf').is_file() else None
        parts[role] = dict(**demands(ns, bars[-1]-bars[0]), played=played, sections=sections,
                           bars=len(bars)-1, pdf=pdf, channels=mapping)
    return dict(collection=collection, title=title, grade=grade, path=str(rel), parts=parts, active=True)


def demands(notes, seconds):
    attacks = []
    for note in notes:
        if not attacks or note[0]-attacks[-1][0] >= .055:
            attacks.append(note)
    seconds = max(.01, seconds)
    movement = sum(min(12, abs(a[1]-b[1])) for a, b in zip(attacks, attacks[1:]))
    return dict(attacks=round(len(attacks)/seconds, 2),
                movement=round((movement + 3*(len(notes)-len(attacks)))/len(attacks), 2),
                density=round(len(notes)/seconds, 2))


def studies():
    """The index contains only seeds and measured metadata, never a second score."""
    index = json.loads((settings.FRONTEND / 'core/generator/transfer.json').read_text())
    labels = json.loads((settings.FRONTEND / 'i18n/de.json').read_text())['ui']
    for item in index:
        grade, seed, bars, style = item['grade'], item['seed'], item['bars'], item['style']
        part = dict(bars=bars, played=list(range(bars)), sections=list(range(0, bars, 4)),
                    **item['demands'], pdf=None, seed=seed, style=style, skill=item['skill'],
                    focus=item['axis'], focusBars=item['focusBars'])
        title = f"{labels['style_'+style]} · {seed}"
        yield item['id'], dict(collection='Generator', grade=grade, active=True,
                               title=title, path='', parts={item['role']: part})
