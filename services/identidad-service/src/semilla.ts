import { ROLES_BASE, type RolNombre } from './domain/roles';
import { normalizarEmail, type Usuario } from './domain/usuario';
import type { Repositorios } from './repositories/contratos';
import type { Hasher } from './seguridad/hasher';

/** Crea o actualiza los tres roles fijos. Se ejecuta en cada arranque y es idempotente. */
export async function sembrarRolesBase(repos: Repositorios): Promise<void> {
  for (const rol of ROLES_BASE) await repos.roles.asegurar(rol);
}

export interface UsuarioSemilla {
  nombre: string;
  email: string;
  password: string;
  rol: RolNombre;
}

/** Crea el usuario solo si su correo no existe; nunca sobrescribe uno existente. */
export async function asegurarUsuario(repos: Repositorios, hasher: Hasher, datos: UsuarioSemilla): Promise<Usuario> {
  const email = normalizarEmail(datos.email);
  const existente = await repos.usuarios.buscarPorEmail(email);
  if (existente) return existente;
  const rol = await repos.roles.buscarPorNombre(datos.rol);
  if (!rol) throw new Error(`El rol ${datos.rol} no existe; corre primero sembrarRolesBase`);
  return repos.usuarios.crear({
    nombre: datos.nombre,
    email,
    passwordHash: await hasher.hash(datos.password),
    rolId: rol.id,
  });
}
