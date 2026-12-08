/** Tipos de las respuestas del API Gateway (siguen el OpenAPI de cada servicio). */

export interface Pagina<T> {
  datos: T[];
  pagina: number;
  por_pagina: number;
  total: number;
  paginas: number;
}

export interface Referencia {
  id: number;
  nombre: string;
}

export interface Categoria extends Referencia {
  descripcion: string | null;
}

export interface Proveedor {
  id: number;
  razon_social: string;
  rfc: string;
}

export interface Producto {
  id: number;
  sku: string;
  nombre: string;
  descripcion: string | null;
  categoria: Referencia;
  marca: Referencia | null;
  /** Solo lo recibe el Administrador. */
  proveedor: { id: number; razon_social: string } | null;
  precio_venta: number;
  /** Solo lo recibe el Administrador. */
  costo: number | null;
  stock: number;
  stock_minimo: number;
  stock_bajo: boolean;
  activo: boolean;
}

export interface DatosProducto {
  sku: string;
  nombre: string;
  descripcion: string | null;
  categoria_id: number;
  marca_id: number | null;
  proveedor_id: number | null;
  precio_venta: number;
  costo: number | null;
  stock_minimo: number;
  stock_inicial?: number;
}

export interface Existencias {
  producto_id: number;
  sku: string;
  nombre: string;
  stock: number;
  stock_minimo: number;
  stock_bajo: boolean;
}

export type EstadoVenta = 'PENDIENTE' | 'CONFIRMADA' | 'RECHAZADA' | 'CANCELADA';

export interface ItemVenta {
  producto_id: number;
  sku: string | null;
  nombre: string | null;
  cantidad: number;
  precio_unitario: number | null;
  subtotal: number | null;
}

export interface Venta {
  id: string;
  folio: string;
  estado: EstadoVenta;
  vendedor: { id: string; nombre: string };
  cliente: { nombre?: string; cp?: string; ciudad?: string; entidad?: string } | null;
  items: ItemVenta[];
  subtotal: number | null;
  iva: number | null;
  total: number | null;
  moneda: 'MXN';
  creado_en: string;
  confirmado_en: string | null;
}

export interface NuevaVenta {
  items: { producto_id: number; cantidad: number }[];
  cliente?: { nombre?: string; cp?: string; ciudad?: string; entidad?: string };
}
