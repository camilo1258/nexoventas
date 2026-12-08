import type { LineaPedida } from './domain/venta';

export interface LineaDescontada {
  productoId: number;
  sku: string;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  stockRestante: number;
}

/** Respuestas de negocio del catálogo. Cualquier otra cosa es CatalogoNoDisponibleError. */
export type ResultadoDescuento =
  | { tipo: 'ok'; repetido: boolean; items: LineaDescontada[] }
  | {
      tipo: 'rechazo';
      status: 404 | 409;
      codigo: string;
      mensaje: string;
      productoId?: number;
      solicitado?: number;
      disponible?: number;
    };

/** El catálogo no respondió o respondió algo inesperado: la venta se queda PENDIENTE. */
export class CatalogoNoDisponibleError extends Error {}

/** Puerto hacia catalogo-service. VentaService depende de esta interfaz, no de HTTP. */
export interface CatalogoGateway {
  devolver(ventaRef: string, items: LineaPedida[], usuarioRef: string): Promise<void>;
  descontar(ventaRef: string, items: LineaPedida[], usuarioRef: string): Promise<ResultadoDescuento>;
}

const RECHAZOS: Record<number, string> = { 404: 'PRODUCTO_NO_ENCONTRADO', 409: 'STOCK_INSUFICIENTE' };

/** Llama a POST /inventario/descuentos de catalogo-service con la clave interna. */
export class CatalogoHttp implements CatalogoGateway {
  constructor(
    private readonly baseUrl: string,
    private readonly serviceKey: string,
    private readonly timeoutMs: number,
  ) {}

  async devolver(ventaRef: string, items: LineaPedida[], usuarioRef: string): Promise<void> {
    const respuesta = await fetch(`${this.baseUrl}/inventario/devoluciones`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Service-Key': this.serviceKey },
      body: JSON.stringify({ venta_ref: ventaRef, usuario_ref: usuarioRef.slice(0, 40),
        items: items.map(i => ({ producto_id: i.productoId, cantidad: i.cantidad })) }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!respuesta.ok || (await respuesta.json() as {devuelta?: boolean}).devuelta !== true) throw new CatalogoNoDisponibleError();
  }

  async descontar(ventaRef: string, items: LineaPedida[], usuarioRef: string): Promise<ResultadoDescuento> {
    let respuesta: Response;
    try {
      respuesta = await fetch(`${this.baseUrl}/inventario/descuentos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Service-Key': this.serviceKey },
        body: JSON.stringify({
          venta_ref: ventaRef,
          usuario_ref: usuarioRef.slice(0, 40),
          items: items.map((i) => ({ producto_id: i.productoId, cantidad: i.cantidad })),
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new CatalogoNoDisponibleError(`catalogo-service no respondió: ${(error as Error).message}`);
    }

    const cuerpo = (await respuesta.json().catch(() => null)) as Record<string, any> | null;

    if (respuesta.ok && Array.isArray(cuerpo?.items)) {
      return {
        tipo: 'ok',
        repetido: Boolean(cuerpo.repetido),
        items: cuerpo.items.map((i: Record<string, any>) => ({
          productoId: i.producto_id,
          sku: i.sku,
          nombre: i.nombre,
          cantidad: i.cantidad,
          precioUnitario: i.precio_unitario,
          stockRestante: i.stock_restante,
        })),
      };
    }

    // Solo 404 y 409 con su código de negocio son rechazos. Un 404 sin ese código suele ser una
    // CATALOGO_URL mal configurada, y eso no debe rechazar la venta.
    const error = cuerpo?.error;
    if ((respuesta.status === 404 || respuesta.status === 409) && error?.codigo === RECHAZOS[respuesta.status]) {
      return {
        tipo: 'rechazo',
        status: respuesta.status,
        codigo: error.codigo,
        mensaje: String(error.mensaje ?? ''),
        productoId: error.producto_id,
        solicitado: error.solicitado,
        disponible: error.disponible,
      };
    }

    throw new CatalogoNoDisponibleError(
      `catalogo-service respondió ${respuesta.status} ${error?.codigo ?? ''}`.trim(),
    );
  }
}
