"""Rutas HTTP del catálogo. La lógica vive en app/servicios; aquí solo se valida, autoriza y responde."""

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from .db import obtener_sesion
from .esquemas import (
    CategoriaSalida,
    Disponibilidad,
    EntradaInventario,
    InventarioSalida,
    MovimientoSalida,
    Pagina,
    ProductoCrear,
    ProductoEditar,
    ProductoSalida,
    ProveedorSalida,
    Referencia,
    ResultadoDescuento,
    SolicitudDescuento,
)
from .seguridad import Usuario, pendiente, requerir_roles, usuario_actual
from .servicios import inventario, productos

solo_admin = requerir_roles("ADMIN")

PaginaQ = Query(1, ge=1, description="Número de página, desde 1")
PorPaginaQ = Query(20, ge=1, le=100, description="Resultados por página (máximo 100)")

# ---------- Productos (HU-08 y HU-10) ----------

rutas_productos = APIRouter(prefix="/productos", tags=["productos"])


@rutas_productos.get("", response_model=Pagina[ProductoSalida], summary="Buscar productos (paginado)")
def buscar_productos(
    q: str | None = Query(None, max_length=80, description="Texto a buscar en el nombre o el SKU"),
    categoria_id: int | None = Query(None, gt=0),
    pagina: int = PaginaQ,
    por_pagina: int = PorPaginaQ,
    incluir_inactivos: bool = Query(False, description="Solo para el Administrador"),
    usuario: Usuario = Depends(usuario_actual),
    sesion: Session = Depends(obtener_sesion),
):
    return productos.buscar_productos(
        sesion,
        texto=q,
        categoria_id=categoria_id,
        pagina=pagina,
        por_pagina=por_pagina,
        incluir_inactivos=incluir_inactivos,
        admin=usuario.rol == "ADMIN",
    )


@rutas_productos.get("/{producto_id}", response_model=ProductoSalida, summary="Consultar un producto")
def obtener_producto(producto_id: int, usuario: Usuario = Depends(usuario_actual), sesion: Session = Depends(obtener_sesion)):
    admin = usuario.rol == "ADMIN"
    return productos.a_salida(productos.obtener_producto(sesion, producto_id, incluir_inactivos=admin), admin=admin)


@rutas_productos.get(
    "/{producto_id}/disponibilidad", response_model=Disponibilidad, summary="Precio y existencias de un producto"
)
def disponibilidad(producto_id: int, _usuario: Usuario = Depends(usuario_actual), sesion: Session = Depends(obtener_sesion)):
    return productos.disponibilidad(sesion, producto_id)


@rutas_productos.post("", response_model=ProductoSalida, status_code=status.HTTP_201_CREATED, summary="Dar de alta un producto")
def crear_producto(datos: ProductoCrear, usuario: Usuario = Depends(solo_admin), sesion: Session = Depends(obtener_sesion)):
    return productos.crear_producto(sesion, datos, usuario.id)


@rutas_productos.patch("/{producto_id}", response_model=ProductoSalida, summary="Editar un producto")
def editar_producto(
    producto_id: int, cambios: ProductoEditar, _usuario: Usuario = Depends(solo_admin), sesion: Session = Depends(obtener_sesion)
):
    return productos.editar_producto(sesion, producto_id, cambios)


@rutas_productos.delete("/{producto_id}", response_model=ProductoSalida, summary="Dar de baja un producto (baja lógica)")
def dar_de_baja(producto_id: int, _usuario: Usuario = Depends(solo_admin), sesion: Session = Depends(obtener_sesion)):
    return productos.dar_de_baja(sesion, producto_id)


# ---------- Catálogos de apoyo para filtros y formularios ----------

rutas_referencias = APIRouter(tags=["catálogos de apoyo"])


@rutas_referencias.get("/categorias", response_model=list[CategoriaSalida])
def listar_categorias(_usuario: Usuario = Depends(usuario_actual), sesion: Session = Depends(obtener_sesion)):
    return productos.listar_categorias(sesion)


@rutas_referencias.get("/marcas", response_model=list[Referencia])
def listar_marcas(_usuario: Usuario = Depends(usuario_actual), sesion: Session = Depends(obtener_sesion)):
    return productos.listar_marcas(sesion)


@rutas_referencias.get("/proveedores", response_model=list[ProveedorSalida])
def listar_proveedores(_usuario: Usuario = Depends(solo_admin), sesion: Session = Depends(obtener_sesion)):
    return productos.listar_proveedores(sesion)


# ---------- Inventario (HU-11) ----------

rutas_inventario = APIRouter(prefix="/inventario", tags=["inventario"])


@rutas_inventario.get("/bajo", response_model=Pagina[ProductoSalida], summary="Productos por debajo de su stock mínimo")
def stock_bajo(
    pagina: int = PaginaQ,
    por_pagina: int = PorPaginaQ,
    usuario: Usuario = Depends(usuario_actual),
    sesion: Session = Depends(obtener_sesion),
):
    return inventario.stock_bajo(sesion, pagina=pagina, por_pagina=por_pagina, admin=usuario.rol == "ADMIN")


@rutas_inventario.post(
    "/entradas", response_model=InventarioSalida, status_code=status.HTTP_201_CREATED, summary="Registrar una entrada"
)
def registrar_entrada(datos: EntradaInventario, usuario: Usuario = Depends(solo_admin), sesion: Session = Depends(obtener_sesion)):
    return inventario.registrar_entrada(sesion, datos, usuario.id)


@rutas_inventario.get("/movimientos", response_model=Pagina[MovimientoSalida], summary="Historial de movimientos")
def movimientos(
    producto_id: int | None = Query(None, gt=0),
    pagina: int = PaginaQ,
    por_pagina: int = PorPaginaQ,
    _usuario: Usuario = Depends(solo_admin),
    sesion: Session = Depends(obtener_sesion),
):
    return inventario.movimientos(sesion, producto_id=producto_id, pagina=pagina, por_pagina=por_pagina)


# ---------- Rutas internas de la saga: solo ventas-service, con X-Service-Key ----------
# El gateway nunca las expone a los clientes y no llevan JWT, porque el reconciliador de
# ventas-service las llama sin un usuario conectado.

rutas_internas = APIRouter(prefix="/inventario", tags=["interno · saga de ventas"])


@rutas_internas.post("/descuentos", response_model=ResultadoDescuento, summary="Descontar el stock de una venta")
def descontar(solicitud: SolicitudDescuento, sesion: Session = Depends(obtener_sesion)):
    return inventario.descontar(sesion, solicitud.venta_ref, solicitud.items, solicitud.usuario_ref)


@rutas_internas.post("/devoluciones", summary="Devolver el stock de una venta cancelada")
def devolver(datos: SolicitudDescuento, sesion: Session = Depends(obtener_sesion)):
    return inventario.devolver(sesion, datos.venta_ref, datos.usuario_ref)
