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
        parser.add_argument('--instrument', choices=insights.ROLES)
        parser.add_argument('--sections', type=int)
        parser.add_argument('--focus', choices=['auto', 'pitch', 'timing'])
        parser.add_argument('--piece', help='Active piece ID or auto')
        parser.add_argument('--note', help='Short message visible in the trainer')
        parser.add_argument('--reset', action='store_true')
        parser.add_argument('--apply', action='store_true')

    @transaction.atomic
    def handle(self, email, instrument, sections, focus, piece, note, reset, apply, **options):
        users = get_user_model().objects.filter(is_active=True, email__iexact=email.strip())
        if not email.strip() or users.count() != 1:
            raise CommandError('Expected one active account.')
        user = users.get()
        edit = any(x is not None for x in (sections, focus, piece, note))
        if (edit or reset or apply) and not instrument:
            raise CommandError('Specify --instrument for changes.')
        if reset and edit or apply and not (edit or reset):
            raise CommandError('Choose a change or --reset.')
        if sections is not None and not 1 <= sections <= 8:
            raise CommandError('Use 1 to 8 sections.')
        if note is not None and len(note) > 300:
            raise CommandError('Use at most 300 characters.')
        report = {'mode': 'applied' if apply else 'preview' if edit or reset else 'report'}
        for role in [instrument] if instrument else insights.ROLES:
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
            if sections is not None:
                config.sections = sections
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
            report[role] = dict(settings=dict(sections=config.sections, note=config.note,
                                              focus=config.focus, piece=config.priority_id),
                                **insights.coaching_history(user, role),
                                **{k: state[k] for k in ('day', 'levels', 'calendar', 'seconds', 'blocks', 'goal',
                                   'weak', 'trends', 'skills', 'milestones', 'tasks', 'library', 'history')})
        self.stdout.write(json.dumps(report, ensure_ascii=False))
