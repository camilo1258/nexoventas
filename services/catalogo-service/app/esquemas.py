"""Contratos de entrada y salida de la API (aparecen en /docs como OpenAPI)."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Generic, TypeVar

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Dinero = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)]
Cantidad = Annotated[int, Field(gt=0, le=100_000)]
Id = Annotated[int, Field(gt=0)]
SKU_PATRON = r"^[A-Za-z0-9][A-Za-z0-9-]*$"


class Entrada(BaseModel):
    """Rechaza campos desconocidos: el cliente no puede colar stock, precios ni ids por otra vía."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


# ---------- Productos (HU-08) ----------


class ProductoCrear(Entrada):
    sku: str = Field(min_length=3, max_length=30, pattern=SKU_PATRON)
    nombre: str = Field(min_length=2, max_length=120)
    descripcion: str | None = Field(default=None, max_length=500)
    categoria_id: Id
    marca_id: Id | None = None
    proveedor_id: Id | None = None
    precio_venta: Dinero
    costo: Dinero | None = None
    stock_inicial: int = Field(default=0, ge=0, le=100_000)
    stock_minimo: int = Field(default=5, ge=0, le=100_000)

    @field_validator("sku")
    @classmethod
    def sku_en_mayusculas(cls, valor: str) -> str:
        return valor.upper()


class ProductoEditar(Entrada):
    """El stock no se edita aquí: solo cambia con entradas, ventas y devoluciones."""

    sku: str | None = Field(default=None, min_length=3, max_length=30, pattern=SKU_PATRON)
    nombre: str | None = Field(default=None, min_length=2, max_length=120)
    descripcion: str | None = Field(default=None, max_length=500)
    categoria_id: Id | None = None
    marca_id: Id | None = None
    proveedor_id: Id | None = None
    precio_venta: Dinero | None = None
    costo: Dinero | None = None
    stock_minimo: int | None = Field(default=None, ge=0, le=100_000)
    activo: bool | None = None

    @field_validator("sku")
    @classmethod
    def sku_en_mayusculas(cls, valor: str | None) -> str | None:
        return valor.upper() if valor else valor

    @model_validator(mode="after")
    def al_menos_un_campo(self):
        if not self.model_fields_set:
            raise ValueError("Envía al menos un campo para modificar")
        for campo in ("sku", "nombre", "categoria_id", "precio_venta", "activo", "stock_minimo"):
            if campo in self.model_fields_set and getattr(self, campo) is None:
                raise ValueError(f"{campo} no puede ser nulo")
        return self


class Referencia(BaseModel):
    id: int
    nombre: str


class ReferenciaProveedor(BaseModel):
    id: int
    razon_social: str


class ProductoSalida(BaseModel):
    id: int
    sku: str
    nombre: str
    descripcion: str | None
    categoria: Referencia
    marca: Referencia | None
    proveedor: ReferenciaProveedor | None = Field(description="Solo para el Administrador")
    precio_venta: float
    costo: float | None = Field(description="Solo para el Administrador")
    stock: int
    stock_minimo: int
    stock_bajo: bool
    activo: bool
    creado_en: datetime | None
    actualizado_en: datetime | None


T = TypeVar("T")


class Pagina(BaseModel, Generic[T]):
    datos: list[T]
    pagina: int
    por_pagina: int
    total: int
    paginas: int


class Disponibilidad(BaseModel):
    producto_id: int
    sku: str
    nombre: str
    precio_venta: float
    stock: int
    activo: bool


# ---------- Catálogos de apoyo ----------


class CategoriaSalida(BaseModel):
    id: int
    nombre: str
    descripcion: str | None


class ProveedorSalida(BaseModel):
    id: int
    razon_social: str
    rfc: str
    telefono: str | None
    email: str | None


# ---------- Inventario (HU-11) ----------


class EntradaInventario(Entrada):
    producto_id: Id
    cantidad: Cantidad


class InventarioSalida(BaseModel):
    producto_id: int
    sku: str
    nombre: str
    stock: int
    stock_minimo: int
    stock_bajo: bool


class MovimientoSalida(BaseModel):
    id: int
    producto_id: int
    sku: str
    nombre: str
    tipo: str
    cantidad: int
    venta_ref: str | None
    usuario_ref: str | None
    creado_en: datetime | None


# ---------- Saga de ventas (HU-12 y HU-13), solo para ventas-service ----------


class LineaDescuento(Entrada):
    producto_id: Id
    cantidad: Annotated[int, Field(gt=0, le=9_999)]


class SolicitudDescuento(Entrada):
    venta_ref: str = Field(min_length=1, max_length=40, description="Id de la venta en ventas-service")
    usuario_ref: str | None = Field(default=None, max_length=40, description="Vendedor que registra la venta")
    items: list[LineaDescuento] = Field(min_length=1, max_length=50)


class LineaDescontada(BaseModel):
    producto_id: int
    sku: str
    nombre: str
    cantidad: int
    precio_unitario: float
    stock_restante: int


class ResultadoDescuento(BaseModel):
    venta_ref: str
    repetido: bool = Field(description="true si la venta ya se había descontado y no se tocó el stock")
    items: list[LineaDescontada]
