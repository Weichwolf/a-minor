from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.db import transaction


class Command(BaseCommand):
    help = 'E-Mail-Adresse für den Trainer freigeben oder einem bestehenden Konto zuordnen.'

    def add_arguments(self, parser):
        parser.add_argument('email')
        parser.add_argument('--username', help='Bisheriges Konto ohne E-Mail-Adresse übernehmen')

    @transaction.atomic
    def handle(self, email, username, **options):
        email = email.strip().lower()
        try:
            validate_email(email)
        except ValidationError as exc:
            raise CommandError('Ungültige E-Mail-Adresse.') from exc
        users = get_user_model().objects
        if users.filter(email__iexact=email).exists():
            raise CommandError('Diese Adresse ist bereits einem Konto zugeordnet.')
        if username:
            user = users.filter(username=username, email='', is_active=True).first()
            if not user:
                raise CommandError('Kein aktives Konto ohne Adresse mit diesem Benutzernamen.')
            user.email = email
            user.set_unusable_password()
            user.save(update_fields=['email', 'password'])
        else:
            users.create_user(username=uuid4().hex, email=email)
        self.stdout.write('E-Mail-Adresse freigegeben.')
