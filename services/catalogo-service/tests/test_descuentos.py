"""El paso de la saga que descuenta stock (HU-12 y HU-13). Lo llama solo ventas-service."""

import threading

from sqlalchemy import func, select

from app.modelos import MovimientoInventario
from conftest import INTERNAS, solo_postgres, stock_de


def descontar(cliente, venta_ref, *items):
    return cliente.post(
        "/inventario/descuentos",
        headers=INTERNAS,
        json={"venta_ref": venta_ref, "usuario_ref": "vendedor-1", "items": [{"producto_id": p, "cantidad": c} for p, c in items]},
    )


def movimientos_de_venta(sesiones, venta_ref):
    with sesiones() as s:
        return s.scalar(
            select(func.count()).select_from(MovimientoInventario).where(MovimientoInventario.venta_ref == venta_ref)
        )


def test_ps01_con_stock_suficiente_descuenta_y_devuelve_el_precio_del_catalogo(cliente, base, sesiones):
    res = descontar(cliente, "venta-1", (base["martillo"], 3))

    assert res.status_code == 200
    assert res.json() == {
        "venta_ref": "venta-1",
        "repetido": False,
        "items": [
            {
                "producto_id": base["martillo"],
                "sku": "HMA-001",
                "nombre": "Martillo de uña 16 oz",
                "cantidad": 3,
                "precio_unitario": 189.0,
                "stock_restante": 7,
            }
        ],
    }
    assert stock_de(sesiones, base["martillo"]) == 7


def test_ps02_hu13_sin_stock_suficiente_responde_409_y_no_cambia_ninguna_linea(cliente, base, sesiones):
    # La primera línea alcanzaría, pero la segunda no: la venta se descuenta completa o nada.
    res = descontar(cliente, "venta-2", (base["martillo"], 2), (base["llave"], 5))

    assert res.status_code == 409
    error = res.json()["error"]
    assert (error["codigo"], error["producto_id"], error["solicitado"], error["disponible"]) == (
        "STOCK_INSUFICIENTE",
        base["llave"],
        5,
        1,
    )
    assert (stock_de(sesiones, base["martillo"]), stock_de(sesiones, base["llave"])) == (10, 1)
    assert movimientos_de_venta(sesiones, "venta-2") == 0


def test_hu13_un_producto_inexistente_o_dado_de_baja_responde_404(cliente, base, sesiones):
    inexistente = descontar(cliente, "venta-3", (999, 1))
    de_baja = descontar(cliente, "venta-4", (base["viejo"], 1))

    assert (inexistente.status_code, de_baja.status_code) == (404, 404)
    assert inexistente.json()["error"]["codigo"] == "PRODUCTO_NO_ENCONTRADO"
    assert stock_de(sesiones, base["viejo"]) == 7


def test_ps04_un_reintento_con_la_misma_venta_no_descuenta_dos_veces(cliente, base, sesiones):
    primero = descontar(cliente, "venta-5", (base["martillo"], 4))
    reintento = descontar(cliente, "venta-5", (base["martillo"], 4))

    assert (primero.status_code, reintento.status_code) == (200, 200)
    assert reintento.json()["repetido"] is True
    assert reintento.json()["items"][0]["precio_unitario"] == 189.0
    assert stock_de(sesiones, base["martillo"]) == 6
    assert movimientos_de_venta(sesiones, "venta-5") == 1


def test_las_lineas_repetidas_del_mismo_producto_se_suman(cliente, base, sesiones):
    res = descontar(cliente, "venta-6", (base["martillo"], 2), (base["martillo"], 3))
    assert res.status_code == 200
    assert [(i["producto_id"], i["cantidad"]) for i in res.json()["items"]] == [(base["martillo"], 5)]
    assert stock_de(sesiones, base["martillo"]) == 5


def test_la_solicitud_se_valida(cliente, base):
    sin_items = cliente.post("/inventario/descuentos", headers=INTERNAS, json={"venta_ref": "v", "items": []})
    negativa = descontar(cliente, "v", (base["martillo"], -1))
    con_precio = cliente.post(
        "/inventario/descuentos",
        headers=INTERNAS,
        json={"venta_ref": "v", "items": [{"producto_id": base["martillo"], "cantidad": 1, "precio_unitario": 1}]},
    )
    assert (sin_items.status_code, negativa.status_code, con_precio.status_code) == (400, 400, 400)


def _en_paralelo(funciones):
    barrera = threading.Barrier(len(funciones))
    resultados = [None] * len(funciones)

    def correr(i, funcion):
        barrera.wait()
        resultados[i] = funcion()

    hilos = [threading.Thread(target=correr, args=(i, f)) for i, f in enumerate(funciones)]
    for hilo in hilos:
        hilo.start()
    for hilo in hilos:
        hilo.join(timeout=30)
    return resultados


@solo_postgres
def test_ps03_hu13_dos_ventas_simultaneas_de_la_ultima_unidad(app, base, sesiones):
    from fastapi.testclient import TestClient

    clientes = [TestClient(app), TestClient(app)]
    resultados = _en_paralelo(
        [lambda c=c, i=i: descontar(c, f"simultanea-{i}", (base["llave"], 1)) for i, c in enumerate(clientes)]
    )

    assert sorted(r.status_code for r in resultados) == [200, 409]
    assert stock_de(sesiones, base["llave"]) == 0


@solo_postgres
def test_hu14_dos_reintentos_simultaneos_de_la_misma_venta_descuentan_una_sola_vez(app, base, sesiones):
    from fastapi.testclient import TestClient

    clientes = [TestClient(app) for _ in range(3)]
    resultados = _en_paralelo([lambda c=c: descontar(c, "misma-venta", (base["martillo"], 2)) for c in clientes])

    assert [r.status_code for r in resultados] == [200, 200, 200]
    assert sorted(r.json()["repetido"] for r in resultados) == [False, True, True]
    assert stock_de(sesiones, base["martillo"]) == 8
    assert movimientos_de_venta(sesiones, "misma-venta") == 1


def test_cancelar_dos_veces_devuelve_el_stock_una_vez(cliente, base, sesiones):
    producto = base["martillo"]
    assert descontar(cliente, "venta-cancelar", (producto, 3)).status_code == 200
    datos = {"venta_ref": "venta-cancelar", "items": [{"producto_id": producto, "cantidad": 3}]}
    for _ in range(2):
        assert cliente.post("/inventario/devoluciones", headers=INTERNAS, json=datos).status_code == 200
    assert stock_de(sesiones, producto) == 10
