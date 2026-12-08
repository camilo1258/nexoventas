# Punto de entrada de la función de Vercel. vercel.json redirige todas las rutas aquí.
from app.main import crear_app

app = crear_app()
