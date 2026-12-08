import { Schema, Types, type Connection, type Model } from 'mongoose';
import { ROLES } from '../../domain/roles';

/* Nombres de campos en snake_case dentro de MongoDB; el dominio usa camelCase. */

export interface RolDoc {
  _id: Types.ObjectId;
  nombre: string;
  descripcion: string;
  permisos: string[];
}

export interface UsuarioDoc {
  _id: Types.ObjectId;
  nombre: string;
  email: string;
  password_hash: string;
  rol_id: Types.ObjectId;
  activo: boolean;
  creado_en: Date;
  actualizado_en: Date;
}

const rolSchema = new Schema<RolDoc>(
  {
    nombre: { type: String, required: true, enum: [...ROLES], unique: true },
    descripcion: { type: String, required: true },
    permisos: { type: [String], default: [] },
  },
  { collection: 'roles', versionKey: false, autoCreate: false, autoIndex: false },
);

const usuarioSchema = new Schema<UsuarioDoc>(
  {
    nombre: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    password_hash: { type: String, required: true },
    rol_id: { type: Schema.Types.ObjectId, required: true, ref: 'Rol' },
    activo: { type: Boolean, required: true, default: true },
  },
  {
    collection: 'usuarios',
    versionKey: false,
    autoCreate: false,
    autoIndex: false,
    timestamps: { createdAt: 'creado_en', updatedAt: 'actualizado_en' },
  },
);
usuarioSchema.index({ rol_id: 1, activo: 1 });

export interface Modelos {
  Rol: Model<RolDoc>;
  Usuario: Model<UsuarioDoc>;
}

export function crearModelos(conexion: Connection): Modelos {
  return {
    Rol: conexion.model<RolDoc>('Rol', rolSchema),
    Usuario: conexion.model<UsuarioDoc>('Usuario', usuarioSchema),
  };
}

/** Validadores $jsonSchema: la base rechaza documentos mal formados aunque alguien escriba sin pasar por el servicio. */
export const validadores: Record<'roles' | 'usuarios', Record<string, unknown>> = {
  roles: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['nombre', 'descripcion', 'permisos'],
      additionalProperties: false,
      properties: {
        _id: { bsonType: 'objectId' },
        nombre: { enum: [...ROLES] },
        descripcion: { bsonType: 'string', minLength: 1 },
        permisos: { bsonType: 'array', items: { bsonType: 'string' } },
      },
    },
  },
  usuarios: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['nombre', 'email', 'password_hash', 'rol_id', 'activo', 'creado_en', 'actualizado_en'],
      additionalProperties: false,
      properties: {
        _id: { bsonType: 'objectId' },
        nombre: { bsonType: 'string', minLength: 1, maxLength: 120 },
        email: { bsonType: 'string', pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' },
        password_hash: { bsonType: 'string', minLength: 50 },
        rol_id: { bsonType: 'objectId' },
        activo: { bsonType: 'bool' },
        creado_en: { bsonType: 'date' },
        actualizado_en: { bsonType: 'date' },
      },
    },
  },
};
