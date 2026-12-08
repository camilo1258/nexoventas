from sqlalchemy import select

from app.modelos import MovimientoInventario, Producto
from conftest import cabeceras


def nuevo(base, **cambios):
    datos = {
        "sku": "hma-050",
        "nombre": "Pinza de presión 10 pulgadas",
        "categoria_id": base["herramientas"],
        "marca_id": base["marca"],
        "proveedor_id": base["proveedor"],
        "precio_venta": 229.9,
        "costo": 140,
        "stock_inicial": 12,
        "stock_minimo": 4,
    }
    datos.update(cambios)
    return datos


# ---------- HU-08 · Alta, consulta, edición y baja ----------


def test_hu08_el_admin_da_de_alta_un_producto_con_stock_inicial(cliente, base, sesiones):
    res = cliente.post("/productos", headers=cabeceras("ADMIN"), json=nuevo(base))

    assert res.status_code == 201
    producto = res.json()
    assert producto["sku"] == "HMA-050"  # se normaliza en mayúsculas
    assert (producto["precio_venta"], producto["stock"], producto["stock_minimo"]) == (229.9, 12, 4)
    assert producto["categoria"]["nombre"] == "Herramientas manuales"
    with sesiones() as s:
        entrada = s.scalars(select(MovimientoInventario).where(MovimientoInventario.producto_id == producto["id"])).one()
        assert (entrada.tipo, entrada.cantidad, entrada.usuario_ref) == ("ENTRADA", 12, "u1")


def test_hu08_el_sku_es_unico_sin_importar_mayusculas(cliente, base):
    res = cliente.post("/productos", headers=cabeceras("ADMIN"), json=nuevo(base, sku="hma-001"))
    assert res.status_code == 409
    assert res.json()["error"]["codigo"] == "SKU_DUPLICADO"


def test_hu08_el_precio_no_puede_ser_negativo(cliente, base):
    res = cliente.post("/productos", headers=cabeceras("ADMIN"), json=nuevo(base, precio_venta=-1))
    assert res.status_code == 400
    error = res.json()["error"]
    assert error["codigo"] == "DATOS_INVALIDOS"
    assert any(d["campo"] == "precio_venta" for d in error["detalles"])


def test_hu08_una_categoria_inexistente_responde_400(cliente, base):
    res = cliente.post("/productos", headers=cabeceras("ADMIN"), json=nuevo(base, categoria_id=999))
    assert res.status_code == 400
    assert res.json()["error"] == {
        "codigo": "REFERENCIA_INVALIDA",
        "mensaje": "No existe el registro indicado en categoria_id",
        "campo": "categoria_id",
    }


def test_hu08_editar_cambia_precio_nombre_y_stock_minimo(cliente, base):
    res = cliente.patch(
        f"/productos/{base['martillo']}",
        headers=cabeceras("ADMIN"),
        json={"precio_venta": 199.5, "nombre": "Martillo de uña 16 oz profesional", "stock_minimo": 6},
    )
    assert res.status_code == 200
    assert (res.json()["precio_venta"], res.json()["nombre"], res.json()["stock_minimo"]) == (
        199.5,
        "Martillo de uña 16 oz profesional",
        6,
    )


def test_hu08_editar_no_permite_un_sku_repetido_ni_tocar_el_stock(cliente, base):
    repetido = cliente.patch(f"/productos/{base['martillo']}", headers=cabeceras("ADMIN"), json={"sku": "plo-005"})
    stock = cliente.patch(f"/productos/{base['martillo']}", headers=cabeceras("ADMIN"), json={"stock": 999})
    vacio = cliente.patch(f"/productos/{base['martillo']}", headers=cabeceras("ADMIN"), json={})

    assert repetido.status_code == 409
    assert (stock.status_code, vacio.status_code) == (400, 400)


def test_hu08_la_baja_es_logica(cliente, base, sesiones):
    res = cliente.delete(f"/productos/{base['martillo']}", headers=cabeceras("ADMIN"))
    assert res.status_code == 200
    assert res.json()["activo"] is False

    # Sigue en la base para las ventas históricas, pero el Vendedor ya no lo ve.
    with sesiones() as s:
        assert s.get(Producto, base["martillo"]) is not None
    assert cliente.get(f"/productos/{base['martillo']}", headers=cabeceras("VENDEDOR")).status_code == 404
    busqueda = cliente.get("/productos", params={"q": "martillo"}, headers=cabeceras("VENDEDOR")).json()
    assert busqueda["total"] == 0

    # El Administrador puede verlo y reactivarlo.
    assert cliente.get(f"/productos/{base['martillo']}", headers=cabeceras("ADMIN")).status_code == 200
    reactivado = cliente.patch(f"/productos/{base['martillo']}", headers=cabeceras("ADMIN"), json={"activo": True})
    assert reactivado.json()["activo"] is True


def test_ps05_un_consultor_no_puede_crear_productos_y_no_se_crea_nada(cliente, base, sesiones):
    res = cliente.post("/productos", headers=cabeceras("CONSULTOR"), json=nuevo(base))
    assert res.status_code == 403
    assert res.json()["error"]["codigo"] == "SIN_PERMISO"
    with sesiones() as s:
        assert s.scalar(select(Producto).where(Producto.sku == "HMA-050")) is None


def test_hu08_el_vendedor_no_edita_ni_da_de_baja(cliente, base):
    editar = cliente.patch(f"/productos/{base['martillo']}", headers=cabeceras("VENDEDOR"), json={"precio_venta": 1})
    baja = cliente.delete(f"/productos/{base['martillo']}", headers=cabeceras("VENDEDOR"))
    assert (editar.status_code, baja.status_code) == (403, 403)


def test_hu08_un_producto_que_no_existe_responde_404(cliente, base):
    res = cliente.get("/productos/9999", headers=cabeceras("ADMIN"))
    assert res.status_code == 404
    assert res.json()["error"]["codigo"] == "PRODUCTO_NO_ENCONTRADO"


# ---------- HU-10 · Búsqueda paginada con precio y existencias ----------


def test_hu10_busca_por_nombre_sin_distinguir_mayusculas_y_muestra_precio_y_existencias(cliente, base):
    res = cliente.get("/productos", params={"q": "MARTILLO"}, headers=cabeceras("VENDEDOR"))
    assert res.status_code == 200
    cuerpo = res.json()
    assert cuerpo["total"] == 1  # el descontinuado no aparece
    producto = cuerpo["datos"][0]
    assert (producto["sku"], producto["precio_venta"], producto["stock"]) == ("HMA-001", 189.0, 10)


def test_hu10_busca_por_sku_y_por_categoria(cliente, base):
    por_sku = cliente.get("/productos", params={"q": "plo-005"}, headers=cabeceras("VENDEDOR")).json()
    por_categoria = cliente.get(
        "/productos", params={"categoria_id": base["plomeria"]}, headers=cabeceras("VENDEDOR")
    ).json()
    assert [p["sku"] for p in por_sku["datos"]] == ["PLO-005"]
    assert [p["sku"] for p in por_categoria["datos"]] == ["PLO-005"]


def test_hu10_la_busqueda_no_distingue_acentos(cliente, base):
    alta = cliente.post(
        "/productos", headers=cabeceras("ADMIN"), json=nuevo(base, sku="AUD-015", nombre="Audífonos BT-200 con micrófono")
    )
    assert alta.status_code == 201
    for texto in ("audifonos", "AUDÍFONOS", "microfono", "Micrófono"):
        datos = cliente.get("/productos", params={"q": texto}, headers=cabeceras("VENDEDOR")).json()["datos"]
        assert [p["sku"] for p in datos] == ["AUD-015"], texto


def test_hu10_la_busqueda_es_paginada(cliente, base):
    primera = cliente.get("/productos", params={"por_pagina": 1}, headers=cabeceras("VENDEDOR")).json()
    segunda = cliente.get("/productos", params={"por_pagina": 1, "pagina": 2}, headers=cabeceras("VENDEDOR")).json()

    assert (primera["total"], primera["paginas"], primera["pagina"]) == (2, 2, 1)
    assert len(primera["datos"]) == len(segunda["datos"]) == 1
    assert primera["datos"][0]["id"] != segunda["datos"][0]["id"]
    assert cliente.get("/productos", params={"por_pagina": 500}, headers=cabeceras("VENDEDOR")).status_code == 400


def test_hu10_los_comodines_del_usuario_no_traen_todo_el_catalogo(cliente, base):
    res = cliente.get("/productos", params={"q": "%"}, headers=cabeceras("VENDEDOR")).json()
    assert res["total"] == 0


def test_el_costo_y_el_proveedor_solo_los_ve_el_admin(cliente, base):
    vendedor = cliente.get(f"/productos/{base['martillo']}", headers=cabeceras("VENDEDOR")).json()
    admin = cliente.get(f"/productos/{base['martillo']}", headers=cabeceras("ADMIN")).json()
    assert (vendedor["costo"], vendedor["proveedor"]) == (None, None)
    assert admin["costo"] is not None and admin["proveedor"]["razon_social"] == "Proveedor de Prueba SA de CV"


def test_disponibilidad_devuelve_precio_y_stock(cliente, base):
    res = cliente.get(f"/productos/{base['llave']}/disponibilidad", headers=cabeceras("VENDEDOR"))
    assert res.json() == {
        "producto_id": base["llave"],
        "sku": "PLO-005",
        "nombre": "Llave de paso 1/2 pulgada",
        "precio_venta": 129.5,
        "stock": 1,
        "activo": True,
    }


def test_categorias_y_marcas_para_todos_proveedores_solo_admin(cliente, base):
    categorias = cliente.get("/categorias", headers=cabeceras("CONSULTOR"))
    marcas = cliente.get("/marcas", headers=cabeceras("VENDEDOR"))
    proveedores = cliente.get("/proveedores", headers=cabeceras("VENDEDOR"))
    assert [c["nombre"] for c in categorias.json()] == ["Herramientas manuales", "Plomería"]
    assert marcas.json() == [{"id": base["marca"], "nombre": "Forja"}]
    assert proveedores.status_code == 403
    assert cliente.get("/proveedores", headers=cabeceras("ADMIN")).json()[0]["rfc"] == "PPR010101AA1"
