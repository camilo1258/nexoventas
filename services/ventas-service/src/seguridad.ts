import { timingSafeEqual } from 'node:crypto';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { ZodError } from 'zod';

export const ROLES = ['ADMIN', 'VENDEDOR', 'CONSULTOR'] as const;
export type Rol = (typeof ROLES)[number];

export interface Claims {
  sub: string;
  rol: Rol;
  nombre: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      usuario?: Claims;
    }
  }
}

/** Error esperado del negocio. `extra` viaja dentro de "error" (por ejemplo disponible o venta). */
export class ErrorDeAplicacion extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensaje: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(mensaje);
  }
}

/** Sin la clave interna que agrega el gateway, cualquier llamada directa responde 401. */
export function exigirClaveDeServicio(clave: string): RequestHandler {
  const esperada = Buffer.from(clave);
  return (req, _res, next) => {
    const recibida = Buffer.from(req.get('x-service-key') ?? '');
    const valida = recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
    next(valida ? undefined : new ErrorDeAplicacion(401, 'CLAVE_SERVICIO_INVALIDA', 'Llamada directa no permitida'));
  };
}

/** Vuelve a verificar el JWT que reenvía el gateway. */
export function autenticar(secreto: string): RequestHandler {
  return (req, _res, next) => {
    const [esquema, token] = (req.get('authorization') ?? '').split(' ');
    if (esquema !== 'Bearer' || !token) return next(new ErrorDeAplicacion(401, 'NO_AUTENTICADO', 'Falta el token de acceso'));
    try {
      const p = jwt.verify(token, secreto, {
        algorithms: ['HS256'],
        issuer: 'nexoventas-identidad',
        audience: 'nexoventas',
      });
      if (typeof p === 'string' || !p.sub || !(ROLES as readonly string[]).includes(p.rol)) throw new Error('claims');
      req.usuario = { sub: p.sub, rol: p.rol as Rol, nombre: String(p.nombre ?? '') };
      next();
    } catch {
      next(new ErrorDeAplicacion(401, 'NO_AUTENTICADO', 'El token no es válido o ya expiró'));
    }
  };
}

export function requerirRol(...roles: Rol[]): RequestHandler {
  return (req, _res, next) => {
    const permitido = req.usuario && roles.includes(req.usuario.rol);
    next(permitido ? undefined : new ErrorDeAplicacion(403, 'SIN_PERMISO', 'Tu rol no tiene permiso para esta operación'));
  };
}

export const manejarErrores: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof ErrorDeAplicacion) {
    const extra = Object.fromEntries(Object.entries(error.extra).filter(([, v]) => v !== undefined));
    res.status(error.status).json({ error: { codigo: error.codigo, mensaje: error.message, ...extra } });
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
