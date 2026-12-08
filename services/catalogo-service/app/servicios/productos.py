"""Casos de uso del catálogo (CU2): alta, consulta, búsqueda, edición y baja lógica de productos."""

from math import ceil

from sqlalchemy import Select, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..esquemas import (
    CategoriaSalida,
    Disponibilidad,
    Pagina,
    ProductoCrear,
    ProductoEditar,
    ProductoSalida,
    ProveedorSalida,
    Referencia,
    ReferenciaProveedor,
)
from ..modelos import Categoria, Inventario, Marca, MovimientoInventario, Producto, Proveedor
from ..seguridad import ErrorDeAplicacion


def a_salida(producto: Producto, *, admin: bool) -> ProductoSalida:
    """El costo y el proveedor son datos internos: solo los ve el Administrador."""
    inventario = producto.inventario
    stock = inventario.stock if inventario else 0
    minimo = inventario.stock_minimo if inventario else 0
    return ProductoSalida(
        id=producto.id,
        sku=producto.sku,
        nombre=producto.nombre,
        descripcion=producto.descripcion,
        categoria=Referencia(id=producto.categoria.id, nombre=producto.categoria.nombre),
        marca=Referencia(id=producto.marca.id, nombre=producto.marca.nombre) if producto.marca else None,
        proveedor=(
            ReferenciaProveedor(id=producto.proveedor.id, razon_social=producto.proveedor.razon_social)
            if admin and producto.proveedor
            else None
        ),
        precio_venta=float(producto.precio_venta),
        costo=float(producto.costo) if admin and producto.costo is not None else None,
        stock=stock,
        stock_minimo=minimo,
        stock_bajo=stock < minimo,
        activo=producto.activo,
        creado_en=producto.creado_en,
        actualizado_en=producto.actualizado_en,
    )


def escapar_like(texto: str) -> str:
    """Evita que % y _ escritos por el usuario funcionen como comodines."""
    return texto.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


CON_ACENTO = "ÁÉÍÓÚÜÑáéíóúüñ"
SIN_ACENTO = "AEIOUUNaeiouun"
_TABLA_ACENTOS = str.maketrans(CON_ACENTO, SIN_ACENTO)


def sin_acentos(texto: str) -> str:
    """'Audífonos' -> 'Audifonos': en mostrador casi nadie escribe los acentos."""
    return texto.translate(_TABLA_ACENTOS)


def _coincide(columna, patron: str):
    # translate() existe en PostgreSQL; en SQLite lo registra db.crear_motor.
    return func.translate(columna, CON_ACENTO, SIN_ACENTO).ilike(patron, escape="\\")


def paginar(sesion: Session, consulta: Select, pagina: int, por_pagina: int) -> tuple[list, int]:
    total = sesion.scalar(select(func.count()).select_from(consulta.order_by(None).subquery())) or 0
    filas = sesion.scalars(consulta.limit(por_pagina).offset((pagina - 1) * por_pagina)).unique().all()
    return list(filas), total


def armar_pagina(datos: list, pagina: int, por_pagina: int, total: int) -> Pagina:
    return Pagina(datos=datos, pagina=pagina, por_pagina=por_pagina, total=total, paginas=ceil(total / por_pagina))


def buscar_productos(
    sesion: Session,
    *,
    texto: str | None,
    categoria_id: int | None,
    pagina: int,
    por_pagina: int,
    incluir_inactivos: bool,
    admin: bool,
) -> Pagina[ProductoSalida]:
    """HU-10: búsqueda paginada por nombre o SKU (sin distinguir mayúsculas) y por categoría."""
    consulta = select(Producto)
    if not (admin and incluir_inactivos):
        consulta = consulta.where(Producto.activo.is_(True))
    if texto:
        patron = f"%{escapar_like(sin_acentos(texto.strip()))}%"
        consulta = consulta.where(or_(_coincide(Producto.nombre, patron), Producto.sku.ilike(patron, escape="\\")))
    if categoria_id:
        consulta = consulta.where(Producto.categoria_id == categoria_id)
    consulta = consulta.order_by(Producto.nombre, Producto.id)

    productos, total = paginar(sesion, consulta, pagina, por_pagina)
    return armar_pagina([a_salida(p, admin=admin) for p in productos], pagina, por_pagina, total)


def obtener_producto(sesion: Session, producto_id: int, *, incluir_inactivos: bool = False) -> Producto:
    producto = sesion.get(Producto, producto_id)
    if producto is None or (not producto.activo and not incluir_inactivos):
        raise ErrorDeAplicacion(404, "PRODUCTO_NO_ENCONTRADO", "El producto no existe o está dado de baja", producto_id=producto_id)
    return producto


def disponibilidad(sesion: Session, producto_id: int) -> Disponibilidad:
    producto = obtener_producto(sesion, producto_id)
    return Disponibilidad(
        producto_id=producto.id,
        sku=producto.sku,
        nombre=producto.nombre,
        precio_venta=float(producto.precio_venta),
        stock=producto.inventario.stock if producto.inventario else 0,
        activo=producto.activo,
    )


def _validar_referencias(sesion: Session, categoria_id: int | None, marca_id: int | None, proveedor_id: int | None) -> None:
    for modelo, valor, campo in (
        (Categoria, categoria_id, "categoria_id"),
        (Marca, marca_id, "marca_id"),
        (Proveedor, proveedor_id, "proveedor_id"),
    ):
        if valor is not None and sesion.get(modelo, valor) is None:
            raise ErrorDeAplicacion(400, "REFERENCIA_INVALIDA", f"No existe el registro indicado en {campo}", campo=campo)


def _sku_en_uso(sesion: Session, sku: str, excepto_id: int | None = None) -> bool:
    consulta = select(Producto.id).where(func.upper(Producto.sku) == sku.upper())
    if excepto_id is not None:
        consulta = consulta.where(Producto.id != excepto_id)
    return sesion.scalar(consulta) is not None


def _error_sku(sku: str) -> ErrorDeAplicacion:
    return ErrorDeAplicacion(409, "SKU_DUPLICADO", f"Ya existe un producto con el SKU {sku}", campo="sku")


def crear_producto(sesion: Session, datos: ProductoCrear, usuario_id: str) -> ProductoSalida:
    _validar_referencias(sesion, datos.categoria_id, datos.marca_id, datos.proveedor_id)
    if _sku_en_uso(sesion, datos.sku):
        raise _error_sku(datos.sku)

    producto = Producto(
        sku=datos.sku,
        nombre=datos.nombre,
        descripcion=datos.descripcion,
        categoria_id=datos.categoria_id,
        marca_id=datos.marca_id,
        proveedor_id=datos.proveedor_id,
        precio_venta=datos.precio_venta,
        costo=datos.costo,
        activo=True,
    )
    producto.inventario = Inventario(stock=datos.stock_inicial, stock_minimo=datos.stock_minimo)
    sesion.add(producto)
    try:
        sesion.flush()
        if datos.stock_inicial > 0:
            sesion.add(
                MovimientoInventario(
                    producto_id=producto.id, tipo="ENTRADA", cantidad=datos.stock_inicial, usuario_ref=usuario_id
                )
            )
        sesion.commit()
    except IntegrityError:
        # Dos altas simultáneas con el mismo SKU: la restricción única de la base decide.
        sesion.rollback()
        raise _error_sku(datos.sku) from None
    sesion.refresh(producto)
    return a_salida(producto, admin=True)


def editar_producto(sesion: Session, producto_id: int, cambios: ProductoEditar) -> ProductoSalida:
    producto = obtener_producto(sesion, producto_id, incluir_inactivos=True)
    datos = cambios.model_dump(exclude_unset=True)

    _validar_referencias(sesion, datos.get("categoria_id"), datos.get("marca_id"), datos.get("proveedor_id"))
    if "sku" in datos and _sku_en_uso(sesion, datos["sku"], excepto_id=producto.id):
        raise _error_sku(datos["sku"])

    stock_minimo = datos.pop("stock_minimo", None)
    for campo, valor in datos.items():
        setattr(producto, campo, valor)
    if stock_minimo is not None:
        producto.inventario.stock_minimo = stock_minimo
        producto.inventario.actualizado_en = func.now()
    producto.actualizado_en = func.now()
    try:
        sesion.commit()
    except IntegrityError:
        sesion.rollback()
        raise _error_sku(datos.get("sku", producto.sku)) from None
    sesion.refresh(producto)
    return a_salida(producto, admin=True)


def dar_de_baja(sesion: Session, producto_id: int) -> ProductoSalida:
    """Baja lógica: las ventas históricas siguen citando al producto, así que nunca se borra."""
    producto = obtener_producto(sesion, producto_id, incluir_inactivos=True)
    if producto.activo:
        producto.activo = False
        producto.actualizado_en = func.now()
        sesion.commit()
        sesion.refresh(producto)
    return a_salida(producto, admin=True)


def listar_categorias(sesion: Session) -> list[CategoriaSalida]:
    categorias = sesion.scalars(select(Categoria).order_by(Categoria.nombre)).all()
    return [CategoriaSalida(id=c.id, nombre=c.nombre, descripcion=c.descripcion) for c in categorias]


def listar_marcas(sesion: Session) -> list[Referencia]:
    return [Referencia(id=m.id, nombre=m.nombre) for m in sesion.scalars(select(Marca).order_by(Marca.nombre)).all()]


def listar_proveedores(sesion: Session) -> list[ProveedorSalida]:
    proveedores = sesion.scalars(select(Proveedor).order_by(Proveedor.razon_social)).all()
    return [
        ProveedorSalida(id=p.id, razon_social=p.razon_social, rfc=p.rfc, telefono=p.telefono, email=p.email)
        for p in proveedores
    ]
