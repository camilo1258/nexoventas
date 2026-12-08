import time

import jwt
import pytest
from fastapi.testclient import TestClient

from app.config import Config
from app.main import crear_app

SECRETO = "secreto-jwt-de-pruebas-nexoventas-0123456789"
CLAVE = "clave-interna-de-pruebas-0123456789"


def token(rol: str, segundos: int = 3600, secreto: str = SECRETO) -> str:
    ahora = int(time.time())
    return jwt.encode(
        {"sub": "u1", "rol": rol, "nombre": rol, "iat": ahora, "exp": ahora + segundos,
         "iss": "nexoventas-identidad", "aud": "nexoventas"},
        secreto,
        algorithm="HS256",
    )


def cabeceras(rol: str | None = None, **kwargs) -> dict[str, str]:
    h = {"X-Service-Key": CLAVE}
    if rol:
        h["Authorization"] = f"Bearer {token(rol, **kwargs)}"
    return h


@pytest.fixture
def cliente() -> TestClient:
    return TestClient(crear_app(Config(jwt_secret=SECRETO, service_key=CLAVE)))


def test_hu02_health_es_publico(cliente):
    res = cliente.get("/health")
    assert res.status_code == 200
    assert res.json()["servicio"] == "analitica-service"


def test_hu06_sin_clave_interna_responde_401_aunque_traiga_jwt(cliente):
    res = cliente.get("/reportes/ventas", headers={"Authorization": f"Bearer {token('ADMIN')}"})
    assert res.status_code == 401
    assert res.json()["error"]["codigo"] == "CLAVE_SERVICIO_INVALIDA"


def test_hu06_con_clave_pero_sin_token_responde_401(cliente):
    res = cliente.post("/asistente/preguntas", headers=cabeceras())
    assert res.status_code == 401
    assert res.json()["error"]["codigo"] == "NO_AUTENTICADO"


def test_hu06_token_expirado_o_con_otra_firma_responde_401(cliente):
    vencido = cliente.get("/reportes/ventas", headers=cabeceras("ADMIN", segundos=-10))
    falso = cliente.get("/reportes/ventas", headers=cabeceras("ADMIN", secreto="otro-secreto-cualquiera-de-32-caracteres"))
    assert (vencido.status_code, falso.status_code) == (401, 401)


def test_reportes_solo_para_administrador_y_consultor(cliente, monkeypatch):
    monkeypatch.setattr("app.main.paginas", lambda *args, **kwargs: [])
    vendedor = cliente.get("/reportes/ventas", headers=cabeceras("VENDEDOR"))
    consultor = cliente.get("/reportes/ventas", headers=cabeceras("CONSULTOR"))
    assert vendedor.status_code == 403
    assert consultor.status_code == 200


def test_asistente_solo_para_administrador_y_vendedor(cliente, monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    consultor = cliente.post("/asistente/preguntas", headers=cabeceras("CONSULTOR"))
    vendedor = cliente.post("/asistente/preguntas", headers=cabeceras("VENDEDOR"), json={"pregunta":"¿Stock bajo?"})
    assert consultor.status_code == 403
    assert vendedor.status_code == 503
    assert vendedor.json()["error"]["codigo"] == "IA_SIN_CLAVE"


def test_ruta_desconocida_responde_404_con_el_formato_comun(cliente):
    res = cliente.get("/no-existe", headers=cabeceras("ADMIN"))
    assert res.status_code == 404
    assert res.json()["error"]["codigo"] == "RUTA_NO_ENCONTRADA"


def test_falta_un_secreto_y_el_servicio_no_arranca(monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    monkeypatch.delenv("SERVICE_KEY", raising=False)
    with pytest.raises(RuntimeError):
        crear_app()


def test_asistente_usa_datos_del_rol_y_respuesta_del_proveedor(cliente, monkeypatch):
    import httpx
    monkeypatch.setenv("OPENAI_API_KEY", "clave-de-prueba")
    monkeypatch.setattr("app.main.paginas", lambda *args, **kwargs: [])
    def proveedor(url, **args):
        contexto = args["json"]["messages"][1]["content"]
        assert "ventas propias" in contexto
        assert "clave-de-prueba" not in contexto
        return httpx.Response(200, request=httpx.Request("POST", url),
            json={"choices": [{"message": {"content": "No hay ventas confirmadas."}}]})
    monkeypatch.setattr("app.main.httpx.post", proveedor)
    r = cliente.post("/asistente/preguntas", headers=cabeceras("VENDEDOR"), json={"pregunta":"¿Qué vendí?"})
    assert r.status_code == 200
    assert r.json() == {"respuesta":"No hay ventas confirmadas.", "alcance":"ventas propias"}


def test_filtro_categoria_suma_solo_sus_renglones():
    from app.informes import Filtros, resumir
    venta = dict(creado_en="2026-12-05T18:00:00Z", cliente={"entidad":"Hidalgo"},
                 vendedor={"nombre":"Ana"}, folio="V-1", items=[
                     dict(producto_id=1,nombre="Martillo",cantidad=2,subtotal=378),
                     dict(producto_id=2,nombre="Llave",cantidad=1,subtotal=50)])
    filtro = Filtros(desde="2026-12-05", hasta="2026-12-05", vendedor="ana", entidad="hidalgo")
    res = resumir([venta], filtro, {1})
    assert (res["importe"], res["operaciones"], res["productos"]) == (378.0, 1, [("Martillo",2)])
