"""HU-09: crea las tablas y carga el catálogo desde los CSV versionados de datos/.

Uso (desde services/catalogo-service, con DATABASE_URL en el entorno o en .env):
    python -m scripts.seed

Se puede repetir sin duplicar: categorías, marcas y proveedores se buscan por nombre o RFC,
y los productos por SKU. Un producto que ya existe no se modifica, así que repetir la carga
no pisa precios editados ni el stock que ya cambió con las ventas.
"""

import csv
import sys
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))

from app.config import url_bd_desde_entorno  # noqa: E402
from app.db import crear_fabrica_sesiones, crear_motor  # noqa: E402
from app.modelos import Base, Categoria, Inventario, Marca, MovimientoInventario, Producto, Proveedor  # noqa: E402

DATOS = RAIZ / "datos"


@dataclass
class Resumen:
    creados: dict[str, int] = field(default_factory=lambda: {"categorias": 0, "marcas": 0, "proveedores": 0, "productos": 0})
    total_productos: int = 0


def _leer(carpeta: Path, nombre: str) -> list[dict[str, str]]:
    with open(carpeta / nombre, newline="", encoding="utf-8") as archivo:
        return list(csv.DictReader(archivo))


def sembrar(sesion: Session, carpeta: Path = DATOS) -> Resumen:
    resumen = Resumen()

    categorias = {c.nombre: c for c in sesion.scalars(select(Categoria))}
    for fila in _leer(carpeta, "categorias.csv"):
        if fila["nombre"] not in categorias:
            categorias[fila["nombre"]] = Categoria(nombre=fila["nombre"], descripcion=fila["descripcion"] or None)
            sesion.add(categorias[fila["nombre"]])
            resumen.creados["categorias"] += 1

    proveedores = {p.rfc: p for p in sesion.scalars(select(Proveedor))}
    for fila in _leer(carpeta, "proveedores.csv"):
        if fila["rfc"] not in proveedores:
            proveedores[fila["rfc"]] = Proveedor(
                razon_social=fila["razon_social"], rfc=fila["rfc"], telefono=fila["telefono"] or None, email=fila["email"] or None
            )
            sesion.add(proveedores[fila["rfc"]])
            resumen.creados["proveedores"] += 1

    productos_csv = _leer(carpeta, "productos.csv")
    marcas = {m.nombre: m for m in sesion.scalars(select(Marca))}
    for nombre in sorted({f["marca"] for f in productos_csv if f["marca"]}):
        if nombre not in marcas:
            marcas[nombre] = Marca(nombre=nombre)
            sesion.add(marcas[nombre])
            resumen.creados["marcas"] += 1
    sesion.flush()

    existentes = {sku.upper() for sku in sesion.scalars(select(Producto.sku))}
    for fila in productos_csv:
        sku = fila["sku"].upper()
        if sku in existentes:
            continue
        stock = int(fila["stock"])
        producto = Producto(
            sku=sku,
            nombre=fila["nombre"],
            descripcion=fila["descripcion"] or None,
            categoria=categorias[fila["categoria"]],
            marca=marcas.get(fila["marca"]),
            proveedor=proveedores.get(fila["proveedor_rfc"]),
            precio_venta=Decimal(fila["precio_venta"]),
            costo=Decimal(fila["costo"]) if fila["costo"] else None,
            activo=True,
        )
        producto.inventario = Inventario(stock=stock, stock_minimo=int(fila["stock_minimo"]))
        sesion.add(producto)
        sesion.flush()
        if stock > 0:
            sesion.add(MovimientoInventario(producto_id=producto.id, tipo="ENTRADA", cantidad=stock, usuario_ref="seed"))
        existentes.add(sku)
        resumen.creados["productos"] += 1

    sesion.commit()
    resumen.total_productos = sesion.scalar(select(func.count()).select_from(Producto)) or 0
    return resumen


def main() -> None:
    try:
        from dotenv import load_dotenv

        load_dotenv(RAIZ / ".env")
    except ImportError:
        pass
    url = url_bd_desde_entorno()
    motor = crear_motor(url)
    print(f"Base: {motor.url.render_as_string(hide_password=True)}")
    Base.metadata.create_all(motor)
    with crear_fabrica_sesiones(motor)() as sesion:
        resumen = sembrar(sesion)
    print(f"Creados: {resumen.creados}")
    print(f"Productos en el catálogo: {resumen.total_productos}")
    if resumen.total_productos < 200:
        raise SystemExit("HU-09 pide al menos 200 productos: revisa datos/productos.csv")


if __name__ == "__main__":
    main()
