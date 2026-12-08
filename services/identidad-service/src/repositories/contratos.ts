import type { Rol, RolNombre } from '../domain/roles';
import type { CambiosUsuario, NuevoUsuario, Usuario } from '../domain/usuario';

/*
 * Inversión de dependencias (la D de SOLID): los servicios de negocio dependen de estas
 * interfaces y no de MongoDB. En producción se inyectan los repositorios de Mongo y en las
 * pruebas los de memoria, sin cambiar una línea de la lógica.
 */

export interface RolRepository {
  listar(): Promise<Rol[]>;
  buscarPorId(id: string): Promise<Rol | null>;
  buscarPorNombre(nombre: RolNombre): Promise<Rol | null>;
  /** Crea el rol si no existe o actualiza su descripción y permisos. Es idempotente. */
  asegurar(rol: Omit<Rol, 'id'>): Promise<Rol>;
}

export interface UsuarioRepository {
  listar(filtro?: { activo?: boolean }): Promise<Usuario[]>;
  buscarPorId(id: string): Promise<Usuario | null>;
  buscarPorEmail(email: string): Promise<Usuario | null>;
  /** Lanza EmailDuplicadoError si el correo ya existe. */
  crear(datos: NuevoUsuario): Promise<Usuario>;
  /** Devuelve null si el usuario no existe. Lanza EmailDuplicadoError si el correo ya existe. */
  actualizar(id: string, cambios: CambiosUsuario): Promise<Usuario | null>;
}

export interface Repositorios {
  usuarios: UsuarioRepository;
  roles: RolRepository;
}
