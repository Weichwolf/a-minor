import os

from django.core.wsgi import get_wsgi_application
from whitenoise import WhiteNoise

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
application = WhiteNoise(get_wsgi_application(), max_age=60)
from django.conf import settings

application.add_files(settings.FRONTEND)
