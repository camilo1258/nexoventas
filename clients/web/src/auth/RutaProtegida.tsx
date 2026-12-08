import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { SinPermiso } from '../paginas/SinPermiso';
import { useAuth } from './AuthContext';
import type { Rol } from './tipos';

/**
 * Sin sesión manda al login. Con un rol no permitido muestra "Sin permiso".
 * Es solo para la experiencia de uso: quien protege los datos es el gateway, que responde 401 o 403.
 */
export function RutaProtegida({ roles, children }: { roles?: readonly Rol[]; children: ReactNode }) {
  const { sesion } = useAuth();
  const ubicacion = useLocation();

  if (!sesion) return <Navigate to="/login" replace state={{ desde: ubicacion.pathname }} />;
  if (roles && !roles.includes(sesion.usuario.rol.nombre)) return <SinPermiso />;
  return <>{children}</>;
}
