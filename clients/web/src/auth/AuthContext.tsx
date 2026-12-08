import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api/cliente';
import type { Sesion } from './tipos';

export const CLAVE_SESION = 'nexoventas.sesion';

interface ValorAuth {
  sesion: Sesion | null;
  iniciarSesion: (email: string, password: string) => Promise<Sesion>;
  cerrarSesion: () => void;
}

const AuthContext = createContext<ValorAuth | null>(null);

/** La sesión vive en sessionStorage: sobrevive a recargar la página, pero no a cerrar la pestaña. */
function leerSesion(): Sesion | null {
  try {
    const sesion = JSON.parse(sessionStorage.getItem(CLAVE_SESION) ?? 'null') as Sesion | null;
    if (sesion && sesion.expiraEn > Date.now()) return sesion;
    sessionStorage.removeItem(CLAVE_SESION);
  } catch {
    /* almacenamiento no disponible o dato corrupto */
  }
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Sesion | null>(leerSesion);

  const cerrarSesion = useCallback(() => {
    try {
      sessionStorage.removeItem(CLAVE_SESION);
    } catch {
      /* sin almacenamiento */
    }
    setSesion(null);
  }, []);

  const iniciarSesion = useCallback(async (email: string, password: string) => {
    const respuesta = await api.login(email, password);
    const nueva: Sesion = {
      token: respuesta.token,
      usuario: respuesta.usuario,
      expiraEn: Date.now() + respuesta.expiraEn * 1000,
    };
    try {
      sessionStorage.setItem(CLAVE_SESION, JSON.stringify(nueva));
    } catch {
      /* la sesión sigue en memoria aunque no se pueda guardar */
    }
    setSesion(nueva);
    return nueva;
  }, []);

  // Cierra la sesión cuando vence el JWT (1 h), para no seguir llamando con un token inválido.
  useEffect(() => {
    if (!sesion) return;
    const temporizador = setTimeout(cerrarSesion, Math.max(0, sesion.expiraEn - Date.now()));
    return () => clearTimeout(temporizador);
  }, [sesion, cerrarSesion]);

  const valor = useMemo(() => ({ sesion, iniciarSesion, cerrarSesion }), [sesion, iniciarSesion, cerrarSesion]);
  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}

export function useAuth(): ValorAuth {
  const contexto = useContext(AuthContext);
  if (!contexto) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return contexto;
}
