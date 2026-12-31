"""Private, explicitly invoked teaching tools. No HTTP endpoint or external services."""
import json

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from trainer import course, insights
from trainer.models import Piece, StudyPlan


class Command(BaseCommand):
    help = 'Report practice evidence or preview a change for one instrument. Only --apply writes.'

    def add_arguments(self, parser):
        parser.add_argument('email')
        parser.add_argument('--instrument', choices=insights.SKILLS)
        parser.add_argument('--minutes', type=int)
        parser.add_argument('--focus', choices=['auto', 'pitch', 'timing'])
        parser.add_argument('--piece', help='Active piece ID or auto')
        parser.add_argument('--note', help='Short message visible in the trainer')
        parser.add_argument('--reset', action='store_true')
        parser.add_argument('--apply', action='store_true')

    @transaction.atomic
    def handle(self, email, instrument, minutes, focus, piece, note, reset, apply, **options):
        users = get_user_model().objects.filter(is_active=True, email__iexact=email.strip())
        if not email.strip() or users.count() != 1:
            raise CommandError('Expected one active account.')
        user = users.get()
        edit = any(x is not None for x in (minutes, focus, piece, note))
        if (edit or reset or apply) and not instrument:
            raise CommandError('Specify --instrument for changes.')
        if reset and edit or apply and not (edit or reset):
            raise CommandError('Choose a change or --reset.')
        if minutes is not None and not 5 <= minutes <= 180:
            raise CommandError('Use 5 to 180 minutes.')
        if note is not None and len(note) > 300:
            raise CommandError('Use at most 300 characters.')
        report = {'mode': 'applied' if apply else 'preview' if edit or reset else 'report'}
        for role in [instrument] if instrument else insights.SKILLS:
            plans = StudyPlan.objects.filter(user=user, role=role)
            config = plans.first() or StudyPlan(user=user, role=role)
            if reset:
                config = StudyPlan(user=user, role=role)
            if piece is not None:
                config.priority = None
                if piece != 'auto':
                    target = Piece.objects.filter(pk=piece, active=True).first()
                    if not target or role not in target.parts:
                        raise CommandError('Unavailable piece for this instrument.')
                    config.priority = target
            if minutes is not None:
                config.minutes = minutes
            if focus:
                config.focus = focus
            if note is not None:
                config.note = note
            if apply:
                if reset:
                    plans.delete()
                else:
                    config.save()
            state = course.plan(user, role, config)
            report[role] = dict(settings=dict(minutes=config.minutes, note=config.note,
                                              focus=config.focus, piece=config.priority_id),
                                **insights.coaching_history(user, role),
                                **{k: state[k] for k in ('day', 'calendar', 'seconds', 'blocks', 'targets',
                                   'weak', 'trends', 'skills', 'milestones', 'tasks', 'library', 'history')})
        self.stdout.write(json.dumps(report, ensure_ascii=False))
