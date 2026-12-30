from django.urls import path
from . import auth, views

urlpatterns = [
    path('', auth.home),
    path('login/', auth.confirm_login, name='confirm_login'),
    path('logout/', auth.signout),
    path('<str:role>/drills/', views.drills),
    path('<str:role>/plan/', views.dashboard),
    path('<str:role>/attempt/', views.submit),
    path('<str:role>/<str:pk>/<str:kind>/', views.media),
]
