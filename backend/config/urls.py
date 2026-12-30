from django.urls import include, path
from trainer.views import generator

urlpatterns = [
    path('', generator),
    path('training/', include('trainer.urls')),
]
