import type { Rol, RolNombre } from './roles';

export interface Usuario {
  id: string;
  nombre: string;
  email: string;
  passwordHash: string;
  rolId: string;
  activo: boolean;
  creadoEn: Date;
  actualizadoEn: Date;
}

export type NuevoUsuario = Pick<Usuario, 'nombre' | 'email' | 'passwordHash' | 'rolId'>;

export type CambiosUsuario = Partial<Pick<Usuario, 'nombre' | 'email' | 'passwordHash' | 'rolId' | 'activo'>>;

/** Lo que sale por la API: nunca incluye el hash de la contraseña. */
export interface UsuarioPublico {
  id: string;
  nombre: string;
  email: string;
  rol: { id: string; nombre: RolNombre };
  activo: boolean;
  creadoEn: string;
  actualizadoEn: string;
}

export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function aUsuarioPublico(usuario: Usuario, rol: Rol): UsuarioPublico {
  return {
    id: usuario.id,
    nombre: usuario.nombre,
    email: usuario.email,
    rol: { id: rol.id, nombre: rol.nombre },
    activo: usuario.activo,
    creadoEn: usuario.creadoEn.toISOString(),
    actualizadoEn: usuario.actualizadoEn.toISOString(),
  };
}
