export const ROLES = ['ADMIN', 'VENDEDOR', 'CONSULTOR'] as const;
export type Rol = (typeof ROLES)[number];

export const NOMBRE_ROL: Record<Rol, string> = {
  ADMIN: 'Administrador',
  VENDEDOR: 'Vendedor',
  CONSULTOR: 'Consultor',
};

export interface UsuarioSesion {
  id: string;
  nombre: string;
  email: string;
  rol: { id: string; nombre: Rol };
}

export interface RespuestaLogin {
  token: string;
  tipo: 'Bearer';
  expiraEn: number;
  usuario: UsuarioSesion;
}

export interface Sesion {
  token: string;
  usuario: UsuarioSesion;
  /** Momento de expiración en milisegundos desde epoch. */
  expiraEn: number;
}
