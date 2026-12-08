"""Modelo relacional del catálogo: 6 tablas en tercera forma normal (sección 3 del anteproyecto)."""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    func,
    true,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

TIPOS_MOVIMIENTO = ("ENTRADA", "VENTA", "DEVOLUCION", "AJUSTE")


class Base(DeclarativeBase):
    pass


class Categoria(Base):
    __tablename__ = "categorias"

    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(80), unique=True)
    descripcion: Mapped[str | None] = mapped_column(String(300))


class Marca(Base):
    __tablename__ = "marcas"

    id: Mapped[int] = mapped_column(primary_key=True)
    nombre: Mapped[str] = mapped_column(String(80), unique=True)


class Proveedor(Base):
    __tablename__ = "proveedores"

    id: Mapped[int] = mapped_column(primary_key=True)
    razon_social: Mapped[str] = mapped_column(String(150))
    rfc: Mapped[str] = mapped_column(String(13), unique=True)
    telefono: Mapped[str | None] = mapped_column(String(20))
    email: Mapped[str | None] = mapped_column(String(120))


class Producto(Base):
    __tablename__ = "productos"
    __table_args__ = (
        CheckConstraint("precio_venta >= 0", name="ck_productos_precio_venta"),
        CheckConstraint("costo IS NULL OR costo >= 0", name="ck_productos_costo"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    sku: Mapped[str] = mapped_column(String(30), unique=True)
    nombre: Mapped[str] = mapped_column(String(120), index=True)
    descripcion: Mapped[str | None] = mapped_column(String(500))
    # ON DELETE RESTRICT: un producto nunca se borra, se da de baja con activo = false.
    categoria_id: Mapped[int] = mapped_column(ForeignKey("categorias.id", ondelete="RESTRICT"), index=True)
    marca_id: Mapped[int | None] = mapped_column(ForeignKey("marcas.id", ondelete="RESTRICT"))
    proveedor_id: Mapped[int | None] = mapped_column(ForeignKey("proveedores.id", ondelete="RESTRICT"))
    precio_venta: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    costo: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    activo: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    creado_en: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    actualizado_en: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    categoria: Mapped[Categoria] = relationship(lazy="joined")
    marca: Mapped[Marca | None] = relationship(lazy="joined")
    proveedor: Mapped[Proveedor | None] = relationship(lazy="joined")
    inventario: Mapped["Inventario"] = relationship(back_populates="producto", lazy="joined", uselist=False)


class Inventario(Base):
    """Separado de productos (1:1) porque cambia con cada venta y el producto casi no cambia."""

    __tablename__ = "inventario"
    __table_args__ = (
        CheckConstraint("stock >= 0", name="ck_inventario_stock"),
        CheckConstraint("stock_minimo >= 0", name="ck_inventario_stock_minimo"),
    )

    producto_id: Mapped[int] = mapped_column(ForeignKey("productos.id", ondelete="RESTRICT"), primary_key=True)
    stock: Mapped[int] = mapped_column(Integer, default=0)
    stock_minimo: Mapped[int] = mapped_column(Integer, default=0)
    actualizado_en: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    producto: Mapped[Producto] = relationship(back_populates="inventario")


class MovimientoInventario(Base):
    """Registro de cada entrada, venta, devolución y ajuste.

    La restricción única (venta_ref, producto_id, tipo) impide descontar dos veces la misma venta.
    precio_unitario guarda el precio cobrado, para que un reintento devuelva exactamente el resultado anterior.
    """

    __tablename__ = "movimientos_inventario"
    __table_args__ = (
        UniqueConstraint("venta_ref", "producto_id", "tipo", name="uq_movimientos_venta_producto_tipo"),
        CheckConstraint("cantidad > 0", name="ck_movimientos_cantidad"),
        CheckConstraint(f"tipo IN {TIPOS_MOVIMIENTO}", name="ck_movimientos_tipo"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    producto_id: Mapped[int] = mapped_column(ForeignKey("productos.id", ondelete="RESTRICT"), index=True)
    tipo: Mapped[str] = mapped_column(String(12))
    cantidad: Mapped[int] = mapped_column(Integer)
    venta_ref: Mapped[str | None] = mapped_column(String(40), index=True)
    usuario_ref: Mapped[str | None] = mapped_column(String(40))
    precio_unitario: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    creado_en: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    producto: Mapped[Producto] = relationship(lazy="joined")
