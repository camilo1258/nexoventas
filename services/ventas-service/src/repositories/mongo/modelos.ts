import { Schema, Types, type Connection, type Model } from 'mongoose';
import { ESTADOS } from '../../domain/venta';

/*
 * Una venta es un solo documento con sus líneas, el vendedor y el cliente incrustados: conserva
 * el precio y los nombres de ese día y la escritura es atómica. Campos en snake_case.
 */

export interface ItemDoc {
  producto_id: number;
  cantidad: number;
  sku?: string;
  nombre?: string;
  precio_unitario?: number;
  subtotal?: number;
}

export interface VentaDoc {
  _id: Types.ObjectId;
  folio: string;
  clave_idempotencia: string;
  estado: (typeof ESTADOS)[number];
  vendedor: { id: string; nombre: string };
  cliente?: { nombre?: string; cp?: string; ciudad?: string; entidad?: string };
  items: ItemDoc[];
  subtotal?: number;
  iva?: number;
  total?: number;
  moneda: 'MXN';
  motivo_rechazo?: { codigo: string; mensaje: string; producto_id?: number; solicitado?: number; disponible?: number };
  creado_en: Date;
  confirmado_en?: Date;
  actualizado_en: Date;
}

const itemSchema = new Schema<ItemDoc>(
  {
    producto_id: { type: Number, required: true },
    cantidad: { type: Number, required: true, min: 1 },
    sku: String,
    nombre: String,
    precio_unitario: { type: Number, min: 0 },
    subtotal: { type: Number, min: 0 },
  },
  { _id: false },
);

const ventaSchema = new Schema<VentaDoc>(
  {
    folio: { type: String, required: true, unique: true },
    clave_idempotencia: { type: String, required: true, unique: true },
    estado: { type: String, required: true, enum: [...ESTADOS], default: 'PENDIENTE' },
    vendedor: {
      type: new Schema({ id: { type: String, required: true }, nombre: { type: String, required: true } }, { _id: false }),
      required: true,
    },
    cliente: {
      type: new Schema({ nombre: String, cp: String, ciudad: String, entidad: String }, { _id: false }),
      required: false,
    },
    items: { type: [itemSchema], required: true },
    subtotal: Number,
    iva: Number,
    total: Number,
    moneda: { type: String, required: true, enum: ['MXN'], default: 'MXN' },
    motivo_rechazo: {
      type: new Schema(
        { codigo: String, mensaje: String, producto_id: Number, solicitado: Number, disponible: Number },
        { _id: false },
      ),
      required: false,
    },
    confirmado_en: Date,
  },
  {
    collection: 'ventas',
    versionKey: false,
    autoCreate: false,
    autoIndex: false,
    timestamps: { createdAt: 'creado_en', updatedAt: 'actualizado_en' },
  },
);
// Índices del anteproyecto (sección 3): ventas propias, reconciliador y ventas cruzadas.
ventaSchema.index({ 'vendedor.id': 1, creado_en: -1 });
ventaSchema.index({ estado: 1, creado_en: 1 });
ventaSchema.index({ 'items.producto_id': 1, creado_en: -1 });

export function crearModeloVenta(conexion: Connection): Model<VentaDoc> {
  return conexion.model<VentaDoc>('Venta', ventaSchema);
}

const texto = (max: number) => ({ bsonType: 'string', maxLength: max });
const numero = { bsonType: 'number', minimum: 0 };
const entero = (minimo: number) => ({ bsonType: ['int', 'long'], minimum: minimo });

/** Validador $jsonSchema: MongoDB rechaza cualquier documento que no cumpla, venga de donde venga. */
export const validadorVentas = {
  $jsonSchema: {
    bsonType: 'object',
    required: ['folio', 'clave_idempotencia', 'estado', 'vendedor', 'items', 'moneda', 'creado_en', 'actualizado_en'],
    additionalProperties: false,
    properties: {
      _id: { bsonType: 'objectId' },
      folio: { bsonType: 'string', pattern: '^V-[0-9]{8}-[A-Z0-9]{6}$' },
      clave_idempotencia: { bsonType: 'string', minLength: 8, maxLength: 100 },
      estado: { enum: [...ESTADOS] },
      vendedor: {
        bsonType: 'object',
        required: ['id', 'nombre'],
        additionalProperties: false,
        properties: { id: texto(64), nombre: texto(120) },
      },
      cliente: {
        bsonType: 'object',
        additionalProperties: false,
        properties: {
          nombre: texto(120),
          cp: { bsonType: 'string', pattern: '^[0-9]{5}$' },
          ciudad: texto(80),
          entidad: texto(80),
        },
      },
      items: {
        bsonType: 'array',
        minItems: 1,
        maxItems: 50,
        items: {
          bsonType: 'object',
          required: ['producto_id', 'cantidad'],
          additionalProperties: false,
          properties: {
            producto_id: entero(1),
            cantidad: entero(1),
            sku: texto(30),
            nombre: texto(120),
            precio_unitario: numero,
            subtotal: numero,
          },
        },
      },
      subtotal: numero,
      iva: numero,
      total: numero,
      moneda: { enum: ['MXN'] },
      motivo_rechazo: {
        bsonType: 'object',
        required: ['codigo', 'mensaje'],
        additionalProperties: false,
        properties: {
          codigo: texto(60),
          mensaje: texto(300),
          producto_id: entero(1),
          solicitado: entero(0),
          disponible: entero(0),
        },
      },
      creado_en: { bsonType: 'date' },
      confirmado_en: { bsonType: 'date' },
      actualizado_en: { bsonType: 'date' },
    },
  },
};
