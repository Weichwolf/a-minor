import os

from django.core.wsgi import get_wsgi_application
from whitenoise import WhiteNoise

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'trainer.settings')
application = WhiteNoise(get_wsgi_application(), max_age=60)
from django.conf import settings

for folder in ['assets','js','css','data','locales','repertoire']:
    application.add_files(settings.ROOT / folder, prefix=folder)
