import jwt from 'jsonwebtoken';
import { ROLES, type Rol } from './reglas';

// Deben coincidir con los que usa identidad-service al firmar.
const JWT_ISSUER = 'nexoventas-identidad';
const JWT_AUDIENCE = 'nexoventas';

export interface Claims {
  sub: string;
  rol: Rol;
  nombre: string;
}

export function verificarToken(token: string, secreto: string): Claims {
  const payload = jwt.verify(token, secreto, { algorithms: ['HS256'], issuer: JWT_ISSUER, audience: JWT_AUDIENCE });
  if (
    typeof payload === 'string' ||
    !payload.sub ||
    !(ROLES as readonly string[]).includes(payload.rol) ||
    typeof payload.nombre !== 'string'
  ) {
    throw new Error('Claims inválidos');
  }
  return { sub: payload.sub, rol: payload.rol as Rol, nombre: payload.nombre };
}
