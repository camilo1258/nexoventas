import type { Cliente, EstadoVenta, ItemVenta, LineaPedida, MotivoRechazo, Vendedor, Venta } from '../domain/venta';

export interface NuevaVenta {
  folio: string;
  claveIdempotencia: string;
  vendedor: Vendedor;
  cliente?: Cliente;
  items: LineaPedida[];
}

export interface CambiosVenta {
  estado: EstadoVenta;
  items?: ItemVenta[];
  subtotal?: number;
  iva?: number;
  total?: number;
  motivoRechazo?: MotivoRechazo;
  confirmadoEn?: Date;
}

export interface FiltroVentas {
  vendedorId?: string;
  estado?: EstadoVenta;
}

export interface Paginacion {
  pagina: number;
  porPagina: number;
}

/** Otra petición ya creó una venta con esa clave de idempotencia. */
export class ClaveDuplicadaError extends Error {}
/** Choque de folio (muy improbable): se genera otro y se reintenta. */
export class FolioDuplicadoError extends Error {}

/**
 * Contrato del almacenamiento de ventas. El servicio depende de esta interfaz y no de MongoDB
 * (inversión de dependencias): en pruebas se usa la versión en memoria.
 */
export interface VentaRepository {
  crear(datos: NuevaVenta): Promise<Venta>;
  buscarPorId(id: string): Promise<Venta | null>;
  buscarPorClave(claveIdempotencia: string): Promise<Venta | null>;
  /**
   * Cambia el estado solo si la venta sigue en `estadoEsperado` (operación atómica).
   * Devuelve null si otro proceso ya la movió, para que la saga no pise ese resultado.
   */
  cambiarEstado(id: string, estadoEsperado: EstadoVenta, cambios: CambiosVenta): Promise<Venta | null>;
  listar(filtro: FiltroVentas, paginacion: Paginacion): Promise<{ datos: Venta[]; total: number }>;
}
