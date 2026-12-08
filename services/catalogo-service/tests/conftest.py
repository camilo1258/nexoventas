"""Fixtures compartidas.

Por omisión las pruebas usan SQLite en memoria. Si existe TEST_DATABASE_URL (en el CI es un
PostgreSQL real), se usan contra esa base y además corren las pruebas de concurrencia.
"""

import os
import time
from decimal import Decimal

import jwt
import pytest
from fastapi.testclient import TestClient

from app.config import Config, normalizar_url_bd
from app.main import crear_app
from app.modelos import Base, Categoria, Inventario, Marca, Producto, Proveedor

SECRETO = "secreto-jwt-de-pruebas-nexoventas-0123456789"
CLAVE = "clave-interna-de-pruebas-0123456789"
URL_POSTGRES = os.environ.get("TEST_DATABASE_URL", "").strip()

solo_postgres = pytest.mark.skipif(not URL_POSTGRES, reason="necesita PostgreSQL real (TEST_DATABASE_URL)")


def token(rol: str, segundos: int = 3600, secreto: str = SECRETO, sub: str = "u1") -> str:
    ahora = int(time.time())
    return jwt.encode(
        {"sub": sub, "rol": rol, "nombre": rol, "iat": ahora, "exp": ahora + segundos,
         "iss": "nexoventas-identidad", "aud": "nexoventas"},
        secreto,
        algorithm="HS256",
    )


def cabeceras(rol: str | None = None, **kwargs) -> dict[str, str]:
    """Como llega una petición desde el gateway: clave interna y, opcionalmente, el JWT del usuario."""
    h = {"X-Service-Key": CLAVE}
    if rol:
        h["Authorization"] = f"Bearer {token(rol, **kwargs)}"
    return h


INTERNAS = {"X-Service-Key": CLAVE}  # como llama ventas-service, sin JWT


@pytest.fixture
def app():
    url = normalizar_url_bd(URL_POSTGRES) if URL_POSTGRES else "sqlite+pysqlite://"
    aplicacion = crear_app(Config(jwt_secret=SECRETO, service_key=CLAVE, database_url=url))
    Base.metadata.drop_all(aplicacion.state.motor)
    Base.metadata.create_all(aplicacion.state.motor)
    yield aplicacion
    aplicacion.state.motor.dispose()


@pytest.fixture
def cliente(app) -> TestClient:
    return TestClient(app)


@pytest.fixture
def sesiones(app):
    return app.state.sesiones


@pytest.fixture
def base(sesiones):
    """Catálogo mínimo: 2 categorías, 1 marca, 1 proveedor y 3 productos (uno dado de baja)."""
    with sesiones() as s:
        herramientas = Categoria(nombre="Herramientas manuales")
        plomeria = Categoria(nombre="Plomería")
        marca = Marca(nombre="Forja")
        proveedor = Proveedor(razon_social="Proveedor de Prueba SA de CV", rfc="PPR010101AA1")
        s.add_all([herramientas, plomeria, marca, proveedor])
        s.flush()

        def producto(sku, nombre, categoria, precio, stock, minimo, activo=True):
            p = Producto(sku=sku, nombre=nombre, categoria=categoria, marca=marca, proveedor=proveedor,
                         precio_venta=Decimal(precio), costo=Decimal(precio) * Decimal("0.6"), activo=activo)
            p.inventario = Inventario(stock=stock, stock_minimo=minimo)
            s.add(p)
            return p

        martillo = producto("HMA-001", "Martillo de uña 16 oz", herramientas, "189.00", 10, 3)
        llave = producto("PLO-005", "Llave de paso 1/2 pulgada", plomeria, "129.50", 1, 4)
        viejo = producto("HMA-099", "Martillo descontinuado", herramientas, "99.00", 7, 2, activo=False)
        s.commit()
        return {
            "herramientas": herramientas.id,
            "plomeria": plomeria.id,
            "marca": marca.id,
            "proveedor": proveedor.id,
            "martillo": martillo.id,
            "llave": llave.id,
            "viejo": viejo.id,
        }


def stock_de(sesiones, producto_id: int) -> int:
    with sesiones() as s:
        return s.get(Inventario, producto_id).stock
