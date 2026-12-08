import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it } from 'vitest';
import { JWT_AUDIENCE, JWT_ISSUER } from '../src/seguridad/jwt';
import { SECRETO, crearEntorno } from './entorno';

describe('HU-03 · Inicio de sesión', () => {
  let e: Awaited<ReturnType<typeof crearEntorno>>;
  beforeEach(async () => {
    e = await crearEntorno();
  });

  it('con credenciales correctas devuelve un JWT de 1 h con sub, rol y nombre', async () => {
    const res = await e.login('admin@nexoventas.test');

    expect(res.status).toBe(200);
    expect(res.body.tipo).toBe('Bearer');
    expect(res.body.expiraEn).toBe(3600);
    expect(res.body.usuario).toMatchObject({ email: 'admin@nexoventas.test', rol: { nombre: 'ADMIN' }, activo: true });
    expect(res.body.usuario).not.toHaveProperty('passwordHash');

    const claims = jwt.verify(res.body.token, SECRETO, { issuer: JWT_ISSUER, audience: JWT_AUDIENCE }) as jwt.JwtPayload;
    expect(claims).toMatchObject({ sub: e.admin.id, rol: 'ADMIN', nombre: 'Ana Admin' });
    expect(claims.exp! - claims.iat!).toBe(3600);
  });

  it('acepta el correo con mayúsculas y espacios', async () => {
    const res = await e.login('  ADMIN@NexoVentas.test ');
    expect(res.status).toBe(200);
  });

  it('con contraseña incorrecta responde 401 sin token', async () => {
    const res = await e.login('admin@nexoventas.test', 'otra-clave');
    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('CREDENCIALES_INVALIDAS');
    expect(res.body.token).toBeUndefined();
  });

  it('con un correo que no existe responde el mismo 401', async () => {
    const res = await e.login('nadie@nexoventas.test');
    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('CREDENCIALES_INVALIDAS');
  });

  it('sin correo o contraseña responde 400', async () => {
    const res = await e.login('', '');
    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('DATOS_INVALIDOS');
  });

  it('las contraseñas se guardan con bcrypt, nunca en texto plano', async () => {
    const guardado = await e.repositorios.usuarios.buscarPorEmail('admin@nexoventas.test');
    expect(guardado!.passwordHash).toMatch(/^\$2[aby]\$/);
  });

  it('GET /auth/me devuelve el perfil del usuario del token', async () => {
    const token = await e.tokenDe('vendedor@nexoventas.test');
    const res = await e.comoGateway(token).get('/auth/me');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: e.vendedor.id, rol: { nombre: 'VENDEDOR' } });
  });
});
