import jwt from 'jsonwebtoken';
import { esRol, type RolNombre } from '../domain/roles';

export const JWT_ISSUER = 'nexoventas-identidad';
export const JWT_AUDIENCE = 'nexoventas';

/** Claims del token: el gateway y cada servicio solo necesitan saber quién es y qué rol tiene. */
export interface ClaimsToken {
  sub: string;
  rol: RolNombre;
  nombre: string;
}

export function firmarToken(claims: ClaimsToken, secreto: string, expiraEnSegundos: number): string {
  return jwt.sign({ rol: claims.rol, nombre: claims.nombre }, secreto, {
    algorithm: 'HS256',
    subject: claims.sub,
    expiresIn: expiraEnSegundos,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
}

/** Lanza un error si la firma, la expiración, el emisor, la audiencia o los claims no son válidos. */
export function verificarToken(token: string, secreto: string): ClaimsToken {
  const payload = jwt.verify(token, secreto, {
    algorithms: ['HS256'],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
  if (typeof payload === 'string' || !payload.sub || !esRol(payload.rol) || typeof payload.nombre !== 'string') {
    throw new Error('El token no trae los claims esperados');
  }
  return { sub: payload.sub, rol: payload.rol, nombre: payload.nombre };
}
