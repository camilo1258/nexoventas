import { randomUUID } from 'node:crypto';
import type { Venta } from '../domain/venta';
import {
  ClaveDuplicadaError,
  FolioDuplicadoError,
  type CambiosVenta,
  type FiltroVentas,
  type NuevaVenta,
  type Paginacion,
  type VentaRepository,
} from './contratos';

/** Repositorio en memoria para pruebas y desarrollo sin MongoDB. Respeta los mismos índices únicos. */
export class VentaRepositoryEnMemoria implements VentaRepository {
  private readonly ventas = new Map<string, Venta>();

  async crear(datos: NuevaVenta): Promise<Venta> {
    const existentes = [...this.ventas.values()];
    if (existentes.some((v) => v.claveIdempotencia === datos.claveIdempotencia)) throw new ClaveDuplicadaError();
    if (existentes.some((v) => v.folio === datos.folio)) throw new FolioDuplicadoError();
    const ahora = new Date();
    const venta: Venta = {
      id: randomUUID().replaceAll('-', '').slice(0, 24),
      ...structuredClone(datos),
      estado: 'PENDIENTE',
      moneda: 'MXN',
      creadoEn: ahora,
      actualizadoEn: ahora,
    };
    this.ventas.set(venta.id, venta);
    return structuredClone(venta);
  }

  async buscarPorId(id: string): Promise<Venta | null> {
    const venta = this.ventas.get(id);
    return venta ? structuredClone(venta) : null;
  }

  async buscarPorClave(claveIdempotencia: string): Promise<Venta | null> {
    const venta = [...this.ventas.values()].find((v) => v.claveIdempotencia === claveIdempotencia);
    return venta ? structuredClone(venta) : null;
  }

  async cambiarEstado(id: string, estadoEsperado: Venta['estado'], cambios: CambiosVenta): Promise<Venta | null> {
    const venta = this.ventas.get(id);
    if (!venta || venta.estado !== estadoEsperado) return null;
    Object.assign(venta, structuredClone(cambios), { actualizadoEn: new Date() });
    return structuredClone(venta);
  }

  async listar(filtro: FiltroVentas, { pagina, porPagina }: Paginacion) {
    const filtradas = [...this.ventas.values()]
      .filter((v) => (!filtro.vendedorId || v.vendedor.id === filtro.vendedorId) && (!filtro.estado || v.estado === filtro.estado))
      .sort((a, b) => b.creadoEn.getTime() - a.creadoEn.getTime());
    const datos = filtradas.slice((pagina - 1) * porPagina, pagina * porPagina).map((v) => structuredClone(v));
    return { datos, total: filtradas.length };
  }
}
