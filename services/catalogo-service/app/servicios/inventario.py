"""Inventario (HU-11) y el paso de la saga que descuenta el stock de una venta (HU-12 y HU-13)."""

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..esquemas import (
    EntradaInventario,
    InventarioSalida,
    LineaDescontada,
    LineaDescuento,
    MovimientoSalida,
    Pagina,
    ProductoSalida,
    ResultadoDescuento,
)
from ..modelos import Inventario, MovimientoInventario, Producto
from ..seguridad import ErrorDeAplicacion
from .productos import a_salida, armar_pagina, obtener_producto, paginar


def _inventario_salida(producto: Producto) -> InventarioSalida:
    inventario = producto.inventario
    return InventarioSalida(
        producto_id=producto.id,
        sku=producto.sku,
        nombre=producto.nombre,
        stock=inventario.stock,
        stock_minimo=inventario.stock_minimo,
        stock_bajo=inventario.stock < inventario.stock_minimo,
    )


def registrar_entrada(sesion: Session, datos: EntradaInventario, usuario_id: str) -> InventarioSalida:
    """Cada entrada suma al stock y deja un movimiento ENTRADA con quién la registró."""
    producto = obtener_producto(sesion, datos.producto_id)
    sesion.execute(
        update(Inventario)
        .where(Inventario.producto_id == producto.id)
        .values(stock=Inventario.stock + datos.cantidad, actualizado_en=func.now())
    )
    sesion.add(
        MovimientoInventario(producto_id=producto.id, tipo="ENTRADA", cantidad=datos.cantidad, usuario_ref=usuario_id)
    )
    sesion.commit()
    sesion.refresh(producto.inventario)
    return _inventario_salida(producto)


def stock_bajo(sesion: Session, *, pagina: int, por_pagina: int, admin: bool) -> Pagina[ProductoSalida]:
    """Productos activos con menos unidades que su stock_minimo; primero los que más faltan."""
    consulta = (
        select(Producto)
        .join(Producto.inventario)
        .where(Producto.activo.is_(True), Inventario.stock < Inventario.stock_minimo)
        .order_by((Inventario.stock - Inventario.stock_minimo), Producto.nombre)
    )
    productos, total = paginar(sesion, consulta, pagina, por_pagina)
    return armar_pagina([a_salida(p, admin=admin) for p in productos], pagina, por_pagina, total)


def movimientos(sesion: Session, *, producto_id: int | None, pagina: int, por_pagina: int) -> Pagina[MovimientoSalida]:
    consulta = select(MovimientoInventario).order_by(MovimientoInventario.id.desc())
    if producto_id:
        consulta = consulta.where(MovimientoInventario.producto_id == producto_id)
    filas, total = paginar(sesion, consulta, pagina, por_pagina)
    datos = [
        MovimientoSalida(
            id=m.id,
            producto_id=m.producto_id,
            sku=m.producto.sku,
            nombre=m.producto.nombre,
            tipo=m.tipo,
            cantidad=m.cantidad,
            venta_ref=m.venta_ref,
            usuario_ref=m.usuario_ref,
            creado_en=m.creado_en,
        )
        for m in filas
    ]
    return armar_pagina(datos, pagina, por_pagina, total)


def _descuento_previo(sesion: Session, venta_ref: str) -> ResultadoDescuento | None:
    """Si la venta ya se descontó, devuelve el mismo resultado sin tocar el stock."""
    previos = sesion.scalars(
        select(MovimientoInventario)
        .where(MovimientoInventario.venta_ref == venta_ref, MovimientoInventario.tipo == "VENTA")
        .order_by(MovimientoInventario.producto_id)
    ).all()
    if not previos:
        return None
    return ResultadoDescuento(
        venta_ref=venta_ref,
        repetido=True,
        items=[
            LineaDescontada(
                producto_id=m.producto_id,
                sku=m.producto.sku,
                nombre=m.producto.nombre,
                cantidad=m.cantidad,
                precio_unitario=float(m.precio_unitario or 0),
                stock_restante=m.producto.inventario.stock,
            )
            for m in previos
        ],
    )


def consolidar(items: list[LineaDescuento]) -> dict[int, int]:
    """Suma las líneas repetidas de un mismo producto y las ordena por producto_id."""
    cantidades: dict[int, int] = {}
    for item in items:
        cantidades[item.producto_id] = cantidades.get(item.producto_id, 0) + item.cantidad
    return dict(sorted(cantidades.items()))


def descontar(sesion: Session, venta_ref: str, items: list[LineaDescuento], usuario_ref: str | None) -> ResultadoDescuento:
    """Descuenta todas las líneas de una venta en una sola transacción, o ninguna.

    - No se vende de más: el UPDATE solo descuenta si alcanza (stock >= cantidad) y PostgreSQL
      bloquea la fila hasta el COMMIT. Si dos ventas piden la última unidad, la segunda ya no cumple.
    - Las líneas se procesan ordenadas por producto_id para evitar interbloqueos.
    - No se descuenta dos veces: la restricción única (venta_ref, producto_id, tipo) de
      movimientos_inventario hace que un reintento devuelva el resultado anterior.
    """
    previo = _descuento_previo(sesion, venta_ref)
    if previo:
        return previo

    lineas: list[LineaDescontada] = []
    try:
        for producto_id, cantidad in consolidar(items).items():
            producto = sesion.get(Producto, producto_id)
            if producto is None or not producto.activo:
                raise ErrorDeAplicacion(
                    404,
                    "PRODUCTO_NO_ENCONTRADO",
                    f"El producto {producto_id} no existe o está dado de baja",
                    producto_id=producto_id,
                )

            restante = sesion.execute(
                update(Inventario)
                .where(Inventario.producto_id == producto_id, Inventario.stock >= cantidad)
                .values(stock=Inventario.stock - cantidad, actualizado_en=func.now())
                .returning(Inventario.stock)
            ).scalar_one_or_none()

            if restante is None:
                disponible = sesion.scalar(select(Inventario.stock).where(Inventario.producto_id == producto_id)) or 0
                raise ErrorDeAplicacion(
                    409,
                    "STOCK_INSUFICIENTE",
                    f"No hay existencias suficientes de {producto.nombre}: pediste {cantidad} y quedan {disponible}",
                    producto_id=producto_id,
                    sku=producto.sku,
                    solicitado=cantidad,
                    disponible=disponible,
                )

            sesion.add(
                MovimientoInventario(
                    producto_id=producto_id,
                    tipo="VENTA",
                    cantidad=cantidad,
                    venta_ref=venta_ref,
                    usuario_ref=usuario_ref,
                    precio_unitario=producto.precio_venta,
                )
            )
            lineas.append(
                LineaDescontada(
                    producto_id=producto_id,
                    sku=producto.sku,
                    nombre=producto.nombre,
                    cantidad=cantidad,
                    precio_unitario=float(producto.precio_venta),
                    stock_restante=restante,
                )
            )
        sesion.commit()
    except IntegrityError:
        # Otro intento con la misma venta_ref ganó la carrera: se deshace este y se devuelve el suyo.
        sesion.rollback()
        previo = _descuento_previo(sesion, venta_ref)
        if previo:
            return previo
        raise
    except ErrorDeAplicacion:
        sesion.rollback()
        previo = _descuento_previo(sesion, venta_ref)
        if previo:
            return previo
        raise
    except BaseException:
        sesion.rollback()
        raise

    # El inventario cargado en la sesión quedó viejo después del UPDATE directo.
    sesion.expire_all()
    return ResultadoDescuento(venta_ref=venta_ref, repetido=False, items=lineas)


def devolver(sesion: Session, venta_ref: str, usuario_ref: str | None):
    filtro = MovimientoInventario.venta_ref == venta_ref
    def ya_devuelta():
        return sesion.scalar(select(MovimientoInventario.id).where(
            filtro, MovimientoInventario.tipo == "DEVOLUCION").limit(1)) is not None

    ventas = sesion.scalars(select(MovimientoInventario).where(
        filtro, MovimientoInventario.tipo == "VENTA").order_by(MovimientoInventario.producto_id)).all()
    if not ventas:
        raise ErrorDeAplicacion(404, "DESCUENTO_NO_ENCONTRADO", "No existe el descuento de esta venta")
    if ya_devuelta():
        return {"devuelta": True}
    try:
        for linea in ventas:
            sesion.execute(update(Inventario).where(Inventario.producto_id == linea.producto_id)
                           .values(stock=Inventario.stock + linea.cantidad, actualizado_en=func.now()))
            sesion.add(MovimientoInventario(producto_id=linea.producto_id, tipo="DEVOLUCION",
                cantidad=linea.cantidad, venta_ref=venta_ref, usuario_ref=usuario_ref))
        sesion.commit()
    except IntegrityError:
        sesion.rollback()
        if not ya_devuelta():
            raise
    return {"devuelta": True}
