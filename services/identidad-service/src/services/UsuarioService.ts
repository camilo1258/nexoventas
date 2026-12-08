import { errores } from '../domain/errores';
import type { Rol } from '../domain/roles';
import { aUsuarioPublico, normalizarEmail, type CambiosUsuario, type UsuarioPublico } from '../domain/usuario';
import type { RolRepository, UsuarioRepository } from '../repositories/contratos';
import type { Hasher } from '../seguridad/hasher';

export interface DatosNuevoUsuario {
  nombre: string;
  email: string;
  password: string;
  rolId: string;
}

export interface DatosEdicionUsuario {
  nombre?: string;
  email?: string;
  password?: string;
  activo?: boolean;
}

/** CU3 y CU3.1: administración de usuarios y asignación de roles. */
export class UsuarioService {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly roles: RolRepository,
    private readonly hasher: Hasher,
  ) {}

  async listar(filtro: { activo?: boolean } = {}): Promise<UsuarioPublico[]> {
    const [usuarios, roles] = await Promise.all([this.usuarios.listar(filtro), this.roles.listar()]);
    const rolesPorId = new Map(roles.map((r) => [r.id, r]));
    return usuarios.flatMap((u) => {
      const rol = rolesPorId.get(u.rolId);
      return rol ? [aUsuarioPublico(u, rol)] : [];
    });
  }

  async obtener(id: string): Promise<UsuarioPublico> {
    const usuario = await this.usuarios.buscarPorId(id);
    if (!usuario) throw errores.usuarioNoEncontrado();
    return aUsuarioPublico(usuario, await this.rolExistente(usuario.rolId));
  }

  async crear(datos: DatosNuevoUsuario): Promise<UsuarioPublico> {
    const rol = await this.rolExistente(datos.rolId);
    const usuario = await this.usuarios.crear({
      nombre: datos.nombre.trim(),
      email: normalizarEmail(datos.email),
      passwordHash: await this.hasher.hash(datos.password),
      rolId: rol.id,
    });
    return aUsuarioPublico(usuario, rol);
  }

  async editar(id: string, datos: DatosEdicionUsuario, actorId: string): Promise<UsuarioPublico> {
    if (datos.activo === false && id === actorId) {
      throw errores.operacionNoPermitida('No puedes desactivar tu propia cuenta');
    }
    const cambios: CambiosUsuario = {
      nombre: datos.nombre?.trim(),
      email: datos.email === undefined ? undefined : normalizarEmail(datos.email),
      passwordHash: datos.password === undefined ? undefined : await this.hasher.hash(datos.password),
      activo: datos.activo,
    };
    const usuario = await this.usuarios.actualizar(id, cambios);
    if (!usuario) throw errores.usuarioNoEncontrado();
    return aUsuarioPublico(usuario, await this.rolExistente(usuario.rolId));
  }

  /** Baja lógica: el usuario se conserva con activo = false para no romper el historial de ventas. */
  desactivar(id: string, actorId: string): Promise<UsuarioPublico> {
    return this.editar(id, { activo: false }, actorId);
  }

  /** El rol nuevo se aplica en el siguiente inicio de sesión, porque viaja dentro del JWT. */
  async asignarRol(id: string, rolId: string, actorId: string): Promise<UsuarioPublico> {
    if (id === actorId) throw errores.operacionNoPermitida('No puedes cambiar tu propio rol');
    const rol = await this.rolExistente(rolId);
    const usuario = await this.usuarios.actualizar(id, { rolId: rol.id });
    if (!usuario) throw errores.usuarioNoEncontrado();
    return aUsuarioPublico(usuario, rol);
  }

  listarRoles(): Promise<Rol[]> {
    return this.roles.listar();
  }

  /** Regla de integridad: solo se aceptan roles que existen en la colección `roles`. */
  private async rolExistente(rolId: string): Promise<Rol> {
    const rol = await this.roles.buscarPorId(rolId);
    if (!rol) throw errores.rolInexistente();
    return rol;
  }
}
