from sqlalchemy import func, select

from app.modelos import Inventario, Producto
from scripts.seed import sembrar


def test_hu09_la_carga_deja_200_productos_o_mas_con_stock(sesiones):
    with sesiones() as s:
        resumen = sembrar(s)
        sin_inventario = s.scalar(
            select(func.count()).select_from(Producto).outerjoin(Inventario).where(Inventario.producto_id.is_(None))
        )
        con_existencias = s.scalar(select(func.count()).select_from(Inventario).where(Inventario.stock > 0))

    assert resumen.total_productos >= 200
    assert resumen.creados["productos"] == resumen.total_productos
    assert sin_inventario == 0
    assert con_existencias >= 180


def test_hu09_repetir_la_carga_no_duplica_nada(sesiones):
    with sesiones() as s:
        primera = sembrar(s)
    with sesiones() as s:
        segunda = sembrar(s)

    assert segunda.creados == {"categorias": 0, "marcas": 0, "proveedores": 0, "productos": 0}
    assert segunda.total_productos == primera.total_productos


def test_hu09_repetir_la_carga_no_pisa_el_stock_que_ya_cambio(sesiones):
    with sesiones() as s:
        sembrar(s)
        martillo = s.scalar(select(Producto).where(Producto.sku == "HMA-001"))
        martillo.inventario.stock = 1
        s.commit()
    with sesiones() as s:
        sembrar(s)
        assert s.scalar(select(Producto).where(Producto.sku == "HMA-001")).inventario.stock == 1


def test_el_ejemplo_del_asistente_existe_en_el_catalogo(sesiones):
    with sesiones() as s:
        sembrar(s)
        audifonos = s.scalar(select(Producto).where(Producto.sku == "AUD-015"))
    assert (audifonos.nombre, float(audifonos.precio_venta), audifonos.inventario.stock) == ("Audífonos BT-200", 749.0, 12)
