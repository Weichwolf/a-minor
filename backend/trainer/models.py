from django.conf import settings
from django.db import models


class Piece(models.Model):
    # Library identity survives rescans. A different MIDI receives its own progress.
    id = models.CharField(primary_key=True, max_length=64)
    collection = models.CharField(max_length=16)
    title = models.CharField(max_length=200)
    grade = models.PositiveSmallIntegerField()
    path = models.TextField()
    parts = models.JSONField()
    active = models.BooleanField(default=True)


class Progress(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    piece = models.ForeignKey(Piece, on_delete=models.CASCADE)
    role = models.CharField(max_length=8)
    section = models.PositiveIntegerField(default=0)
    tempo = models.PositiveSmallIntegerField(default=70)
    passes = models.PositiveSmallIntegerField(default=0)
    review_day = models.PositiveIntegerField(null=True)
    peak = models.PositiveSmallIntegerField(default=0)
    bridge = models.BooleanField(default=False)
    repair_bar = models.PositiveIntegerField(null=True)
    updated = models.DateTimeField(auto_now=True)
    best_score = models.PositiveSmallIntegerField(null=True)
    best_file = models.BinaryField(null=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user','piece','role'], name='one_progress_per_part')]


class Attempt(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    piece = models.ForeignKey(Piece, null=True, on_delete=models.PROTECT)
    role = models.CharField(max_length=8)
    created = models.DateTimeField(auto_now_add=True)
    task = models.JSONField()
    result = models.JSONField()
    score = models.PositiveSmallIntegerField()
    take = models.JSONField(null=True)

    class Meta:
        ordering = ['-id']
        indexes = [models.Index(fields=['user','role','-id'])]


class LoginCode(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, primary_key=True)
    email = models.EmailField()
    challenge = models.CharField(max_length=43, unique=True)
    digest = models.CharField(max_length=64)
    issued = models.DateTimeField()


class StudyPlan(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    role = models.CharField(max_length=8)
    minutes = models.PositiveSmallIntegerField(default=30)
    focus = models.CharField(max_length=32, default='auto')
    priority = models.ForeignKey(Piece, null=True, on_delete=models.SET_NULL)
    note = models.CharField(max_length=300, blank=True)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'role'], name='one_plan_per_role')]
