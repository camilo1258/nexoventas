import { CatalogoNoDisponibleError, type CatalogoGateway, type ResultadoDescuento } from '../catalogo';
import {
  calcularTotales,
  consolidarLineas,
  generarFolio,
  subtotalDeLinea,
  type Cliente,
  type EstadoVenta,
  type LineaPedida,
  type Venta,
} from '../domain/venta';
import { ClaveDuplicadaError, FolioDuplicadoError, type VentaRepository } from '../repositories/contratos';
import { ErrorDeAplicacion, type Claims } from '../seguridad';

export const MAX_UNIDADES_POR_PRODUCTO = 999;

export interface DatosVenta {
  items: LineaPedida[];
  cliente?: Cliente;
}

/** 201: venta nueva confirmada. 200: la misma venta devuelta por un reintento. 202: quedó PENDIENTE. */
export interface ResultadoRegistro {
  venta: Venta;
  http: 200 | 201 | 202;
}

type Rechazo = Extract<ResultadoDescuento, { tipo: 'rechazo' }>;

function errorDeRechazo(venta: Venta, rechazo?: Rechazo): ErrorDeAplicacion {
  const motivo = rechazo ?? venta.motivoRechazo!;
  const status = rechazo?.status ?? (motivo.codigo === 'PRODUCTO_NO_ENCONTRADO' ? 404 : 409);
  return new ErrorDeAplicacion(status, motivo.codigo, motivo.mensaje, {
    producto_id: motivo.productoId,
    solicitado: motivo.solicitado,
    disponible: motivo.disponible,
    venta: { id: venta.id, folio: venta.folio, estado: 'RECHAZADA' },
  });
}

/**
 * Orquesta la saga de registro de venta (CU4, HU-12 y HU-13):
 *   1. Guarda la venta PENDIENTE con el vendedor del JWT.
 *   2. Pide a catalogo-service descontar el stock (todo o nada) y recibe el precio de cada producto.
 *   3. Si el catálogo descuenta, la venta queda CONFIRMADA con precios y totales; si responde 409 o 404,
 *      queda RECHAZADA. Si el catálogo no responde, se queda PENDIENTE y un reintento la completa.
 */
export class VentaService {
  constructor(
    private readonly ventas: VentaRepository,
    private readonly catalogo: CatalogoGateway,
  ) {}

  async registrar(usuario: Claims, datos: DatosVenta, claveIdempotencia: string): Promise<ResultadoRegistro> {
    const existente = await this.ventas.buscarPorClave(claveIdempotencia);
    if (existente) return this.reintento(existente, usuario);

    const items = consolidarLineas(datos.items);
    const excedida = items.find((i) => i.cantidad > MAX_UNIDADES_POR_PRODUCTO);
    if (excedida) {
      throw new ErrorDeAplicacion(400, 'DATOS_INVALIDOS', `No se pueden vender más de ${MAX_UNIDADES_POR_PRODUCTO} unidades de un producto en una venta`, {
        producto_id: excedida.productoId,
      });
    }

    let venta: Venta | undefined;
    for (let intento = 0; !venta; intento++) {
      try {
        venta = await this.ventas.crear({
          folio: generarFolio(),
          claveIdempotencia,
          vendedor: { id: usuario.sub, nombre: usuario.nombre || 'Vendedor' },
          cliente: datos.cliente,
          items,
        });
      } catch (error) {
        if (error instanceof FolioDuplicadoError && intento < 3) continue;
        if (error instanceof ClaveDuplicadaError) {
          // Otra petición con la misma clave ganó la carrera: se responde con su venta.
          const ganadora = await this.ventas.buscarPorClave(claveIdempotencia);
          if (ganadora) return this.reintento(ganadora, usuario);
        }
        throw error;
      }
    }
    return this.completar(venta, 201);
  }

  /** Mismo resultado para la misma clave: si quedó PENDIENTE, se vuelve a intentar el descuento. */
  private async reintento(venta: Venta, usuario: Claims): Promise<ResultadoRegistro> {
    if (venta.vendedor.id !== usuario.sub) {
      throw new ErrorDeAplicacion(409, 'CLAVE_IDEMPOTENCIA_EN_USO', 'Esa clave de idempotencia ya se usó en otra venta');
    }
    if (venta.estado === 'PENDIENTE') return this.completar(venta, 200);
    if (venta.estado === 'RECHAZADA') throw errorDeRechazo(venta);
    return { venta, http: 200 };
  }

  /**
   * Pasos 2 y 3 de la saga. Es seguro repetirlo: catalogo-service no descuenta dos veces la misma
   * venta, y cambiarEstado solo mueve la venta si sigue PENDIENTE. El reconciliador del Sprint 3
   * (HU-14) usará este mismo método.
   */
  async completar(venta: Venta, httpSiConfirma: 200 | 201): Promise<ResultadoRegistro> {
    let resultado: ResultadoDescuento;
    try {
      resultado = await this.catalogo.descontar(venta.id, venta.items, venta.vendedor.id);
    } catch (error) {
      if (!(error instanceof CatalogoNoDisponibleError)) throw error;
      console.warn(`[saga] venta ${venta.folio} queda PENDIENTE: ${error.message}`);
      return { venta, http: 202 };
    }

    if (resultado.tipo === 'rechazo') {
      const { codigo, mensaje, productoId, solicitado, disponible } = resultado;
      const rechazada = await this.ventas.cambiarEstado(venta.id, 'PENDIENTE', {
        estado: 'RECHAZADA',
        motivoRechazo: { codigo, mensaje, productoId, solicitado, disponible },
      });
      if (!rechazada) return this.resultadoActual(venta, httpSiConfirma);
      throw errorDeRechazo(rechazada, resultado);
    }

    const items = resultado.items.map((i) => ({
      productoId: i.productoId,
      cantidad: i.cantidad,
      sku: i.sku,
      nombre: i.nombre,
      precioUnitario: i.precioUnitario,
      subtotal: subtotalDeLinea(i.precioUnitario, i.cantidad),
    }));
    const confirmada = await this.ventas.cambiarEstado(venta.id, 'PENDIENTE', {
      estado: 'CONFIRMADA',
      items,
      ...calcularTotales(items),
      confirmadoEn: new Date(),
    });
    return confirmada ? { venta: confirmada, http: httpSiConfirma } : this.resultadoActual(venta, httpSiConfirma);
  }

  /** Otro proceso movió la venta mientras tanto: se responde con lo que quedó guardado. */
  private async resultadoActual(venta: Venta, httpSiConfirma: 200 | 201): Promise<ResultadoRegistro> {
    const actual = (await this.ventas.buscarPorId(venta.id)) ?? venta;
    if (actual.estado === 'RECHAZADA') throw errorDeRechazo(actual);
    return { venta: actual, http: actual.estado === 'PENDIENTE' ? 202 : httpSiConfirma };
  }

  /** El Vendedor solo ve sus ventas; el Administrador y el Consultor ven todas. */
  async cancelar(usuario: Claims, id: string) {
    const venta = await this.obtener(usuario, id);
    if (venta.estado === 'CANCELADA') return venta;
    if (venta.estado !== 'CONFIRMADA') throw new ErrorDeAplicacion(409, 'ESTADO_INVALIDO', 'Solo puedes cancelar ventas confirmadas');
    try {
      await this.catalogo.devolver(id, venta.items, usuario.sub);
    } catch {
      throw new ErrorDeAplicacion(503, 'DEVOLUCION_PENDIENTE', 'Reintenta la cancelación para verificar la devolución del stock');
    }
    return await this.ventas.cambiarEstado(id, 'CONFIRMADA', { estado: 'CANCELADA' }) ?? await this.obtener(usuario, id);
  }

  async obtener(usuario: Claims, id: string): Promise<Venta> {
    const venta = await this.ventas.buscarPorId(id);
    if (!venta || (usuario.rol === 'VENDEDOR' && venta.vendedor.id !== usuario.sub)) {
      throw new ErrorDeAplicacion(404, 'VENTA_NO_ENCONTRADA', 'La venta no existe');
    }
    return venta;
  }

  async listar(usuario: Claims, filtro: { estado?: EstadoVenta; pagina: number; porPagina: number }) {
    const vendedorId = usuario.rol === 'VENDEDOR' ? usuario.sub : undefined;
    const { datos, total } = await this.ventas.listar(
      { vendedorId, estado: filtro.estado },
      { pagina: filtro.pagina, porPagina: filtro.porPagina },
    );
    return { datos, pagina: filtro.pagina, porPagina: filtro.porPagina, total, paginas: Math.ceil(total / filtro.porPagina) };
  }
}
