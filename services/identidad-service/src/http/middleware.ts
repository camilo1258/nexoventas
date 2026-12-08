import { timingSafeEqual } from 'node:crypto';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { ErrorDeAplicacion, errores } from '../domain/errores';
import type { RolNombre } from '../domain/roles';
import { verificarToken, type ClaimsToken } from '../seguridad/jwt';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      usuario?: ClaimsToken;
    }
  }
}

/**
 * Las URLs de Render y Vercel son públicas, así que cada servicio exige la clave interna que
 * solo conoce el gateway. Sin ella, una llamada directa responde 401 aunque traiga un JWT válido.
 */
export function exigirClaveDeServicio(clave: string): RequestHandler {
  const esperada = Buffer.from(clave);
  return (req, _res, next) => {
    const recibida = Buffer.from(req.get('x-service-key') ?? '');
    const valida = recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
    next(valida ? undefined : errores.claveDeServicioInvalida());
  };
}

/** Vuelve a verificar el JWT que reenvía el gateway (defensa en profundidad). */
export function autenticar(secreto: string): RequestHandler {
  return (req, _res, next) => {
    const [esquema, token] = (req.get('authorization') ?? '').split(' ');
    if (esquema !== 'Bearer' || !token) return next(errores.noAutenticado());
    try {
      req.usuario = verificarToken(token, secreto);
      next();
    } catch {
      next(errores.noAutenticado('El token no es válido o ya expiró'));
    }
  };
}

export function requerirRol(...roles: RolNombre[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.usuario) return next(errores.noAutenticado());
    next(roles.includes(req.usuario.rol) ? undefined : errores.sinPermiso());
  };
}

export function registrarPeticiones(servicio: string): RequestHandler {
  return (req, res, next) => {
    const inicio = performance.now();
    res.on('finish', () => {
      if (req.path === '/health') return;
      const ms = (performance.now() - inicio).toFixed(0);
      const id = req.get('x-request-id') ?? '-';
      console.log(`[${servicio}] ${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms id=${id}`);
    });
    next();
  };
}

/** Todas las respuestas de error tienen la forma { error: { codigo, mensaje } }. */
export const manejarErrores: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof ErrorDeAplicacion) {
    res.status(error.status).json({ error: { codigo: error.codigo, mensaje: error.message } });
    return;
  }
  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        codigo: 'DATOS_INVALIDOS',
        mensaje: 'Revisa los datos enviados',
        detalles: error.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message })),
      },
    });
    return;
  }
  if ((error as { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json({ error: { codigo: 'JSON_INVALIDO', mensaje: 'El cuerpo de la petición no es JSON válido' } });
    return;
  }
  console.error(`Error no controlado en ${req.method} ${req.originalUrl}`, error);
  res.status(500).json({ error: { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error inesperado' } });
};
