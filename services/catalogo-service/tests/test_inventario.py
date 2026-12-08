from sqlalchemy import select

from app.modelos import MovimientoInventario
from conftest import cabeceras, stock_de


def test_hu11_una_entrada_suma_al_stock_y_crea_un_movimiento(cliente, base, sesiones):
    res = cliente.post(
        "/inventario/entradas",
        headers=cabeceras("ADMIN", sub="admin-1"),
        json={"producto_id": base["llave"], "cantidad": 20},
    )

    assert res.status_code == 201
    assert res.json() == {
        "producto_id": base["llave"],
        "sku": "PLO-005",
        "nombre": "Llave de paso 1/2 pulgada",
        "stock": 21,
        "stock_minimo": 4,
        "stock_bajo": False,
    }
    assert stock_de(sesiones, base["llave"]) == 21
    with sesiones() as s:
        movimiento = s.scalars(select(MovimientoInventario).where(MovimientoInventario.producto_id == base["llave"])).one()
        assert (movimiento.tipo, movimiento.cantidad, movimiento.usuario_ref) == ("ENTRADA", 20, "admin-1")


def test_hu11_la_entrada_valida_cantidad_producto_y_rol(cliente, base):
    cero = cliente.post("/inventario/entradas", headers=cabeceras("ADMIN"), json={"producto_id": base["llave"], "cantidad": 0})
    inexistente = cliente.post("/inventario/entradas", headers=cabeceras("ADMIN"), json={"producto_id": 999, "cantidad": 5})
    de_baja = cliente.post("/inventario/entradas", headers=cabeceras("ADMIN"), json={"producto_id": base["viejo"], "cantidad": 5})
    vendedor = cliente.post("/inventario/entradas", headers=cabeceras("VENDEDOR"), json={"producto_id": base["llave"], "cantidad": 5})

    assert cero.status_code == 400
    assert (inexistente.status_code, de_baja.status_code) == (404, 404)
    assert vendedor.status_code == 403


def test_hu11_stock_bajo_lista_solo_productos_activos_bajo_su_minimo(cliente, base):
    res = cliente.get("/inventario/bajo", headers=cabeceras("ADMIN"))

    assert res.status_code == 200
    cuerpo = res.json()
    # La llave tiene 1 y su mínimo es 4. El martillo (10 de 3) y el descontinuado no aparecen.
    assert [p["sku"] for p in cuerpo["datos"]] == ["PLO-005"]
    assert cuerpo["datos"][0]["stock_bajo"] is True


def test_hu11_al_reabastecer_el_producto_sale_de_la_lista(cliente, base):
    cliente.post("/inventario/entradas", headers=cabeceras("ADMIN"), json={"producto_id": base["llave"], "cantidad": 10})
    assert cliente.get("/inventario/bajo", headers=cabeceras("ADMIN")).json()["total"] == 0


def test_hu11_el_historial_de_movimientos_es_solo_para_el_admin(cliente, base):
    cliente.post("/inventario/entradas", headers=cabeceras("ADMIN"), json={"producto_id": base["martillo"], "cantidad": 3})

    admin = cliente.get("/inventario/movimientos", params={"producto_id": base["martillo"]}, headers=cabeceras("ADMIN"))
    consultor = cliente.get("/inventario/movimientos", headers=cabeceras("CONSULTOR"))

    assert [(m["tipo"], m["cantidad"]) for m in admin.json()["datos"]] == [("ENTRADA", 3)]
    assert consultor.status_code == 403
