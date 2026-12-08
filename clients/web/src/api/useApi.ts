import { useMemo } from 'react';
import { useAuth } from '../auth/AuthContext';
import { crearApi, ErrorApi, pedirCompleto, type ApiNexo, type Pedidor } from './cliente';

/**
 * Las llamadas de las pantallas llevan el token de la sesión. Si el gateway responde 401
 * (token vencido o inválido), se cierra la sesión y la app vuelve al login.
 */
export function useApi(): ApiNexo {
  const { sesion, cerrarSesion } = useAuth();
  const token = sesion?.token ?? null;

  return useMemo(() => {
    const pedidor: Pedidor = async (ruta, opciones = {}) => {
      try {
        return await pedirCompleto(ruta, { ...opciones, token });
      } catch (error) {
        if (error instanceof ErrorApi && error.status === 401) cerrarSesion();
        throw error;
      }
    };
    return crearApi(pedidor);
  }, [token, cerrarSesion]);
}

/** Mensaje para mostrar al usuario a partir de cualquier error. */
export function mensajeDeError(error: unknown, porDefecto = 'Ocurrió un error. Intenta de nuevo.'): string {
  if (error instanceof ErrorApi) {
    if (error.status === 403) return 'Tu rol no tiene permiso para esta operación.';
    return error.message;
  }
  return porDefecto;
}

export const esAborto = (error: unknown) => (error as Error)?.name === 'AbortError';
