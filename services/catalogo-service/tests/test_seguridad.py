import pytest

from app.main import crear_app
from conftest import cabeceras, token


def test_hu02_health_es_publico_y_reporta_la_base(cliente):
    res = cliente.get("/health")
    assert res.status_code == 200
    assert res.json()["servicio"] == "catalogo-service"
    assert res.json()["bd"] == "up"


def test_hu06_sin_clave_interna_responde_401_aunque_traiga_jwt(cliente):
    res = cliente.get("/productos", headers={"Authorization": f"Bearer {token('ADMIN')}"})
    assert res.status_code == 401
    assert res.json()["error"]["codigo"] == "CLAVE_SERVICIO_INVALIDA"


def test_hu06_con_clave_pero_sin_token_responde_401(cliente):
    res = cliente.get("/productos", headers=cabeceras())
    assert res.status_code == 401
    assert res.json()["error"]["codigo"] == "NO_AUTENTICADO"


def test_hu06_token_expirado_o_con_otra_firma_responde_401(cliente):
    vencido = cliente.get("/productos", headers=cabeceras("ADMIN", segundos=-10))
    falso = cliente.get("/productos", headers=cabeceras("ADMIN", secreto="otro-secreto-cualquiera-de-32-caracteres"))
    assert (vencido.status_code, falso.status_code) == (401, 401)


def test_hu06_las_rutas_internas_de_la_saga_tambien_exigen_la_clave(cliente):
    res = cliente.post("/inventario/descuentos", json={"venta_ref": "v1", "items": [{"producto_id": 1, "cantidad": 1}]})
    assert res.status_code == 401
    assert res.json()["error"]["codigo"] == "CLAVE_SERVICIO_INVALIDA"


def test_la_devolucion_requiere_referencia(cliente):
    res = cliente.post("/inventario/devoluciones", headers=cabeceras(), json={})
    assert res.status_code == 400
    assert res.json()["error"]["codigo"] == "DATOS_INVALIDOS"


def test_ruta_desconocida_responde_404_con_el_formato_comun(cliente):
    res = cliente.get("/no-existe", headers=cabeceras("ADMIN"))
    assert res.status_code == 404
    assert res.json()["error"]["codigo"] == "RUTA_NO_ENCONTRADA"


def test_falta_un_secreto_y_el_servicio_no_arranca(monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    monkeypatch.delenv("SERVICE_KEY", raising=False)
    with pytest.raises(RuntimeError):
        crear_app()


def test_en_vercel_sin_database_url_el_servicio_no_arranca(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "x" * 40)
    monkeypatch.setenv("SERVICE_KEY", "y" * 30)
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(RuntimeError, match="DATABASE_URL"):
        crear_app()


def test_la_url_de_supabase_se_adapta_al_driver_psycopg():
    from app.config import normalizar_url_bd

    assert normalizar_url_bd("postgresql://u:p@host:6543/postgres") == "postgresql+psycopg://u:p@host:6543/postgres"
    assert normalizar_url_bd("postgres://u:p@host:6543/postgres") == "postgresql+psycopg://u:p@host:6543/postgres"
