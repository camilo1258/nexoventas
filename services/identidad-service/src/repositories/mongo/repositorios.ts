import { Types, type Model } from 'mongoose';
import { EmailDuplicadoError } from '../../domain/errores';
import type { Rol, RolNombre } from '../../domain/roles';
import type { CambiosUsuario, NuevoUsuario, Usuario } from '../../domain/usuario';
import type { RolRepository, UsuarioRepository } from '../contratos';
import type { RolDoc, UsuarioDoc } from './modelos';

const esDuplicado = (error: unknown) => (error as { code?: number })?.code === 11000;

function aRol(doc: RolDoc): Rol {
  return {
    id: doc._id.toString(),
    nombre: doc.nombre as RolNombre,
    descripcion: doc.descripcion,
    permisos: [...doc.permisos],
  };
}

function aUsuario(doc: UsuarioDoc): Usuario {
  return {
    id: doc._id.toString(),
    nombre: doc.nombre,
    email: doc.email,
    passwordHash: doc.password_hash,
    rolId: doc.rol_id.toString(),
    activo: doc.activo,
    creadoEn: doc.creado_en,
    actualizadoEn: doc.actualizado_en,
  };
}

export class RolRepositoryMongo implements RolRepository {
  constructor(private readonly Rol: Model<RolDoc>) {}

  async listar(): Promise<Rol[]> {
    const docs = await this.Rol.find().sort({ nombre: 1 }).lean<RolDoc[]>();
    return docs.map(aRol);
  }

  async buscarPorId(id: string): Promise<Rol | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await this.Rol.findById(id).lean<RolDoc>();
    return doc ? aRol(doc) : null;
  }

  async buscarPorNombre(nombre: RolNombre): Promise<Rol | null> {
    const doc = await this.Rol.findOne({ nombre }).lean<RolDoc>();
    return doc ? aRol(doc) : null;
  }

  async asegurar(datos: Omit<Rol, 'id'>): Promise<Rol> {
    await this.Rol.updateOne(
      { nombre: datos.nombre },
      { $set: { descripcion: datos.descripcion, permisos: datos.permisos } },
      { upsert: true },
    );
    const rol = await this.buscarPorNombre(datos.nombre);
    if (!rol) throw new Error(`No se pudo asegurar el rol ${datos.nombre}`);
    return rol;
  }
}

export class UsuarioRepositoryMongo implements UsuarioRepository {
  constructor(private readonly Usuario: Model<UsuarioDoc>) {}

  async listar(filtro: { activo?: boolean } = {}): Promise<Usuario[]> {
    const consulta = filtro.activo === undefined ? {} : { activo: filtro.activo };
    const docs = await this.Usuario.find(consulta).sort({ creado_en: 1 }).lean<UsuarioDoc[]>();
    return docs.map(aUsuario);
  }

  async buscarPorId(id: string): Promise<Usuario | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await this.Usuario.findById(id).lean<UsuarioDoc>();
    return doc ? aUsuario(doc) : null;
  }

  async buscarPorEmail(email: string): Promise<Usuario | null> {
    const doc = await this.Usuario.findOne({ email }).lean<UsuarioDoc>();
    return doc ? aUsuario(doc) : null;
  }

  async crear(datos: NuevoUsuario): Promise<Usuario> {
    try {
      const doc = await this.Usuario.create({
        nombre: datos.nombre,
        email: datos.email,
        password_hash: datos.passwordHash,
        rol_id: new Types.ObjectId(datos.rolId),
        activo: true,
      });
      return aUsuario(doc.toObject());
    } catch (error) {
      if (esDuplicado(error)) throw new EmailDuplicadoError();
      throw error;
    }
  }

  async actualizar(id: string, cambios: CambiosUsuario): Promise<Usuario | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await this.Usuario.findById(id);
    if (!doc) return null;
    if (cambios.nombre !== undefined) doc.nombre = cambios.nombre;
    if (cambios.email !== undefined) doc.email = cambios.email;
    if (cambios.passwordHash !== undefined) doc.password_hash = cambios.passwordHash;
    if (cambios.rolId !== undefined) doc.rol_id = new Types.ObjectId(cambios.rolId);
    if (cambios.activo !== undefined) doc.activo = cambios.activo;
    try {
      await doc.save();
    } catch (error) {
      if (esDuplicado(error)) throw new EmailDuplicadoError();
      throw error;
    }
    return aUsuario(doc.toObject());
  }
}
