from django.urls import path
from . import views

urlpatterns = [
    path('', views.generator),
    path('training/', views.home),
    path('training/login/', views.confirm_login, name='confirm_login'),
    path('training/logout/', views.signout),
    path('training/<str:role>/drills/', views.drills),
    path('training/<str:role>/plan/', views.dashboard),
    path('training/<str:role>/attempt/', views.submit),
    path('training/<str:role>/<str:pk>/<str:kind>/', views.media),
]
