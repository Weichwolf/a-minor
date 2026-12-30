import os
from pathlib import Path
from django.core.management.utils import get_random_secret_key

ROOT = Path(__file__).resolve().parent.parent.parent
FRONTEND = ROOT / "frontend"
STATE = Path(os.environ.get('AM_STATE', Path.home() / ".local" / "share" / "a-minor"))
STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
LIBRARY = Path(os.environ.get('AM_LIBRARY', Path('/media') / Path.home().name / 'Data/Music/Gigajam'))
EXTRA = Path(os.environ.get('AM_EXTRA', ROOT / 'local' / 'midi'))
HOST = os.environ.get('AM_HOST')
LOCAL_MAIL = not HOST and os.environ.get('AM_LOCAL_MAIL') == '1'
if LOCAL_MAIL:
    EMAIL_BACKEND = 'django.core.mail.backends.filebased.EmailBackend'
    EMAIL_FILE_PATH = STATE / 'outbox'
else:
    EMAIL_HOST = os.environ.get('AM_SMTP_HOST', 'localhost')
    EMAIL_PORT = int(os.environ.get('AM_SMTP_PORT', '587'))
    EMAIL_HOST_USER = os.environ.get('AM_SMTP_USER', '')
    EMAIL_HOST_PASSWORD = os.environ.get('AM_SMTP_PASSWORD', '')
    EMAIL_USE_TLS = True
    EMAIL_TIMEOUT = 10
DEFAULT_FROM_EMAIL = os.environ.get('AM_FROM_EMAIL', 'a-minor <login@localhost>')
ALLOWED_HOSTS = [HOST] if HOST else ['localhost', '127.0.0.1', '[::1]']
key = STATE / 'secret'
if not key.exists():
    with key.open('x') as f:
        key.chmod(0o600)
        f.write(get_random_secret_key())
SECRET_KEY = key.read_text()
if HOST:
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
    SECURE_SSL_REDIRECT = True
    SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True
SESSION_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_AGE = 14 * 86400
DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': STATE / 'practice.sqlite3',
                          'OPTIONS': {'timeout': 10, 'transaction_mode': 'IMMEDIATE'}}}
CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}}
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
USE_TZ = True
TIME_ZONE = 'Europe/Zurich'
LANGUAGE_CODE = 'de'
ROOT_URLCONF = 'config.urls'
INSTALLED_APPS = ['django.contrib.auth', 'django.contrib.contenttypes', 'django.contrib.sessions', 'trainer']
MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]
TEMPLATES = [{'BACKEND': 'django.template.backends.django.DjangoTemplates', 'APP_DIRS': True,
              'OPTIONS': {'context_processors': ['django.contrib.auth.context_processors.auth']}}]
LOGIN_URL = '/training/'
DATA_UPLOAD_MAX_MEMORY_SIZE = 512 * 1024
