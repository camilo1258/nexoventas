import mongoose, { isValidObjectId, type Connection, type Model } from 'mongoose';
import type { EstadoVenta, Venta } from '../../domain/venta';
import {
  ClaveDuplicadaError,
  FolioDuplicadoError,
  type CambiosVenta,
  type FiltroVentas,
  type NuevaVenta,
  type Paginacion,
  type VentaRepository,
} from '../contratos';
import { crearModeloVenta, validadorVentas, type VentaDoc } from './modelos';

function aDominio(doc: VentaDoc): Venta {
  const venta: Venta = {
    id: doc._id.toHexString(),
    folio: doc.folio,
    claveIdempotencia: doc.clave_idempotencia,
    estado: doc.estado,
    vendedor: { id: doc.vendedor.id, nombre: doc.vendedor.nombre },
    items: doc.items.map((i) => ({
      productoId: i.producto_id,
      cantidad: i.cantidad,
      sku: i.sku,
      nombre: i.nombre,
      precioUnitario: i.precio_unitario,
      subtotal: i.subtotal,
    })),
    moneda: doc.moneda,
    creadoEn: doc.creado_en,
    actualizadoEn: doc.actualizado_en,
  };
  if (doc.cliente) venta.cliente = { ...doc.cliente };
  if (doc.subtotal !== undefined) Object.assign(venta, { subtotal: doc.subtotal, iva: doc.iva, total: doc.total });
  if (doc.confirmado_en) venta.confirmadoEn = doc.confirmado_en;
  if (doc.motivo_rechazo) {
    const { codigo, mensaje, producto_id, solicitado, disponible } = doc.motivo_rechazo;
    venta.motivoRechazo = { codigo, mensaje, productoId: producto_id, solicitado, disponible };
  }
  return venta;
}

/** Quita las llaves con undefined: el validador $jsonSchema no acepta campos nulos. */
function limpio<T extends object>(objeto: T): T {
  return Object.fromEntries(Object.entries(objeto).filter(([, v]) => v !== undefined)) as T;
}

function aDocumento(cambios: CambiosVenta): Partial<VentaDoc> {
  const doc: Partial<VentaDoc> = { estado: cambios.estado };
  if (cambios.items) {
    doc.items = cambios.items.map((i) =>
      limpio({
        producto_id: i.productoId,
        cantidad: i.cantidad,
        sku: i.sku,
        nombre: i.nombre,
        precio_unitario: i.precioUnitario,
        subtotal: i.subtotal,
      }),
    );
  }
  if (cambios.total !== undefined) Object.assign(doc, { subtotal: cambios.subtotal, iva: cambios.iva, total: cambios.total });
  if (cambios.confirmadoEn) doc.confirmado_en = cambios.confirmadoEn;
  if (cambios.motivoRechazo) {
    const { codigo, mensaje, productoId, solicitado, disponible } = cambios.motivoRechazo;
    doc.motivo_rechazo = limpio({ codigo, mensaje, producto_id: productoId, solicitado, disponible });
  }
  return doc;
}

export class VentaRepositoryMongo implements VentaRepository {
  constructor(private readonly modelo: Model<VentaDoc>) {}

  async crear(datos: NuevaVenta): Promise<Venta> {
    try {
      const doc = await this.modelo.create(
        limpio({
          folio: datos.folio,
          clave_idempotencia: datos.claveIdempotencia,
          estado: 'PENDIENTE' as const,
          vendedor: datos.vendedor,
          cliente: datos.cliente ? limpio(datos.cliente) : undefined,
          items: datos.items.map((i) => ({ producto_id: i.productoId, cantidad: i.cantidad })),
          moneda: 'MXN' as const,
        }),
      );
      return aDominio(doc.toObject());
    } catch (error) {
      const e = error as { code?: number; keyPattern?: Record<string, unknown> };
      if (e.code === 11000 && e.keyPattern?.clave_idempotencia) throw new ClaveDuplicadaError();
      if (e.code === 11000 && e.keyPattern?.folio) throw new FolioDuplicadoError();
      throw error;
    }
  }

  async buscarPorId(id: string): Promise<Venta | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await this.modelo.findById(id).lean<VentaDoc>();
    return doc ? aDominio(doc) : null;
  }

  async buscarPorClave(claveIdempotencia: string): Promise<Venta | null> {
    const doc = await this.modelo.findOne({ clave_idempotencia: claveIdempotencia }).lean<VentaDoc>();
    return doc ? aDominio(doc) : null;
  }

  async cambiarEstado(id: string, estadoEsperado: EstadoVenta, cambios: CambiosVenta): Promise<Venta | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await this.modelo
      .findOneAndUpdate({ _id: id, estado: estadoEsperado }, { $set: aDocumento(cambios) }, { returnDocument: 'after', runValidators: true })
      .lean<VentaDoc>();
    return doc ? aDominio(doc) : null;
  }

  async listar(filtro: FiltroVentas, { pagina, porPagina }: Paginacion) {
    const consulta: Record<string, unknown> = {};
    if (filtro.vendedorId) consulta['vendedor.id'] = filtro.vendedorId;
    if (filtro.estado) consulta.estado = filtro.estado;
    const [docs, total] = await Promise.all([
      this.modelo
        .find(consulta)
        .sort({ creado_en: -1 })
        .skip((pagina - 1) * porPagina)
        .limit(porPagina)
        .lean<VentaDoc[]>(),
      this.modelo.countDocuments(consulta),
    ]);
    return { datos: docs.map(aDominio), total };
  }
}

export interface ConexionMongo {
  conexion: Connection;
  ventas: VentaRepository;
  estado: () => 'up' | 'down';
}

/** Conecta a Atlas (ventas_db), aplica el validador $jsonSchema y crea los índices únicos. */
export async function conectarMongo(uri: string, dbName: string): Promise<ConexionMongo> {
  const conexion = await mongoose.createConnection(uri, { dbName, serverSelectionTimeoutMS: 10_000 }).asPromise();
  const db = conexion.db;
  if (!db) throw new Error('No se obtuvo la base de datos de MongoDB');

  const opciones = { validator: validadorVentas, validationLevel: 'strict', validationAction: 'error' } as const;
  const existe = (await db.listCollections({ name: 'ventas' }, { nameOnly: true }).toArray()).length > 0;
  if (!existe) {
    await db.createCollection('ventas', opciones);
  } else {
    try {
      await db.command({ collMod: 'ventas', ...opciones });
    } catch (error) {
      // collMod requiere el rol dbAdmin; si el usuario de Atlas no lo tiene, se conserva el validador existente.
      console.warn(`No se pudo actualizar el validador de ventas: ${(error as Error).message}`);
    }
  }

  const modelo = crearModeloVenta(conexion);
  await modelo.createIndexes();
  return {
    conexion,
    ventas: new VentaRepositoryMongo(modelo),
    estado: () => (conexion.readyState === 1 ? 'up' : 'down'),
  };
}
