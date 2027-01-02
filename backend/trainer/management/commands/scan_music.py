from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from trainer.library import checked, identity, metadata, root
from trainer.models import Piece


class Command(BaseCommand):
    help = 'Index local MIDI files without publishing or copying them.'

    def handle(self, **kwargs):
        Piece.objects.filter(collection='Generator', active=True).update(active=False)
        for collection in ('Gigajam', 'MIDI'):
            folder = root(collection)
            if not folder.is_dir():
                self.stdout.write(f'{collection}: not mounted')
                continue
            found = {}
            for file in sorted(folder.rglob('*')):
                if file.suffix.lower() not in ('.mid', '.midi'):
                    continue
                try:
                    path = checked(folder, file)
                    found[identity(path, collection)] = metadata(path, collection)
                except Exception as error:
                    raise CommandError(f'{file.name}: {error}') from error
            self.update(collection, found)

    @transaction.atomic
    def update(self, collection, found):
        Piece.objects.filter(collection=collection).exclude(pk__in=found).update(active=False)
        for key, fields in found.items():
            Piece.objects.update_or_create(pk=key, defaults=fields)
        self.stdout.write(f'{collection}: {len(found)}')
