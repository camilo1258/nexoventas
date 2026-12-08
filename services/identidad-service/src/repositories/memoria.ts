import { randomUUID } from 'node:crypto';
import { EmailDuplicadoError } from '../domain/errores';
import type { Rol, RolNombre } from '../domain/roles';
import type { CambiosUsuario, NuevoUsuario, Usuario } from '../domain/usuario';
import type { RolRepository, UsuarioRepository } from './contratos';

/** Implementaciones en memoria para pruebas y desarrollo local sin MongoDB. */

export class RolRepositoryEnMemoria implements RolRepository {
  private readonly roles = new Map<string, Rol>();

  async listar(): Promise<Rol[]> {
    return [...this.roles.values()].map((r) => structuredClone(r));
  }

  async buscarPorId(id: string): Promise<Rol | null> {
    const rol = this.roles.get(id);
    return rol ? structuredClone(rol) : null;
  }

  async buscarPorNombre(nombre: RolNombre): Promise<Rol | null> {
    const rol = [...this.roles.values()].find((r) => r.nombre === nombre);
    return rol ? structuredClone(rol) : null;
  }

  async asegurar(datos: Omit<Rol, 'id'>): Promise<Rol> {
    const existente = [...this.roles.values()].find((r) => r.nombre === datos.nombre);
    const rol: Rol = { id: existente?.id ?? randomUUID(), ...structuredClone(datos) };
    this.roles.set(rol.id, rol);
    return structuredClone(rol);
  }
}

export class UsuarioRepositoryEnMemoria implements UsuarioRepository {
  private readonly usuarios = new Map<string, Usuario>();

  async listar(filtro: { activo?: boolean } = {}): Promise<Usuario[]> {
    return [...this.usuarios.values()]
      .filter((u) => filtro.activo === undefined || u.activo === filtro.activo)
      .sort((a, b) => a.creadoEn.getTime() - b.creadoEn.getTime())
      .map((u) => structuredClone(u));
  }

  async buscarPorId(id: string): Promise<Usuario | null> {
    const usuario = this.usuarios.get(id);
    return usuario ? structuredClone(usuario) : null;
  }

  async buscarPorEmail(email: string): Promise<Usuario | null> {
    const usuario = [...this.usuarios.values()].find((u) => u.email === email);
    return usuario ? structuredClone(usuario) : null;
  }

  async crear(datos: NuevoUsuario): Promise<Usuario> {
    this.validarEmailUnico(datos.email);
    const ahora = new Date();
    const usuario: Usuario = { id: randomUUID(), ...datos, activo: true, creadoEn: ahora, actualizadoEn: ahora };
    this.usuarios.set(usuario.id, usuario);
    return structuredClone(usuario);
  }

  async actualizar(id: string, cambios: CambiosUsuario): Promise<Usuario | null> {
    const actual = this.usuarios.get(id);
    if (!actual) return null;
    if (cambios.email !== undefined) this.validarEmailUnico(cambios.email, id);
    const definidos = Object.fromEntries(Object.entries(cambios).filter(([, v]) => v !== undefined));
    const actualizado: Usuario = { ...actual, ...definidos, actualizadoEn: new Date() };
    this.usuarios.set(id, actualizado);
    return structuredClone(actualizado);
  }

  /** Equivale al índice único de MongoDB sobre `email`. */
  private validarEmailUnico(email: string, excepto?: string): void {
    const duplicado = [...this.usuarios.values()].some((u) => u.email === email && u.id !== excepto);
    if (duplicado) throw new EmailDuplicadoError();
  }
}
