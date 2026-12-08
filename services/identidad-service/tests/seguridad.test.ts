import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { JWT_AUDIENCE, JWT_ISSUER, firmarToken } from '../src/seguridad/jwt';
import { CLAVE, SECRETO, crearEntorno } from './entorno';

describe('HU-06 · Bloqueo de accesos sin permiso en identidad-service', () => {
  let e: Awaited<ReturnType<typeof crearEntorno>>;
  beforeEach(async () => {
    e = await crearEntorno();
  });

  it('GET /health es público para el health check de Render', async () => {
    const res = await request(e.app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', servicio: 'identidad-service' });
  });

  it('una llamada directa sin la clave interna responde 401 aunque traiga un JWT válido', async () => {
    const token = await e.tokenDe('admin@nexoventas.test');
    const res = await request(e.app).get('/usuarios').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('CLAVE_SERVICIO_INVALIDA');
  });

  it('una clave interna incorrecta también responde 401', async () => {
    const res = await request(e.app)
      .post('/auth/login')
      .set('X-Service-Key', 'clave-equivocada')
      .send({ email: 'admin@nexoventas.test', password: 'Secreta123' });
    expect(res.status).toBe(401);
  });

  it('sin token responde 401', async () => {
    const res = await request(e.app).get('/usuarios').set('X-Service-Key', CLAVE);
    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('NO_AUTENTICADO');
  });

  it('un Vendedor o un Consultor reciben 403 al administrar usuarios', async () => {
    const vendedor = e.comoGateway(await e.tokenDe('vendedor@nexoventas.test'));
    const consultor = e.comoGateway(await e.tokenDe('consultor@nexoventas.test'));

    expect((await vendedor.get('/usuarios')).status).toBe(403);
    expect((await consultor.post('/usuarios').send({})).status).toBe(403);
    expect((await vendedor.put(`/usuarios/${e.vendedor.id}/rol`).send({ rolId: 'x' })).status).toBe(403);
  });

  it('rechaza un token expirado', async () => {
    const vencido = firmarToken({ sub: e.admin.id, rol: 'ADMIN', nombre: 'Ana' }, SECRETO, -10);
    const res = await e.comoGateway(vencido).get('/usuarios');
    expect(res.status).toBe(401);
  });

  it('rechaza un token firmado con otro secreto o con el rol alterado', async () => {
    const falso = jwt.sign({ rol: 'ADMIN', nombre: 'Intruso' }, 'otro-secreto-que-no-es-el-del-sistema', {
      subject: e.vendedor.id,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    const res = await e.comoGateway(falso).get('/usuarios');
    expect(res.status).toBe(401);
  });

  it('rechaza un token con algoritmo none', async () => {
    const sinFirma = jwt.sign({ rol: 'ADMIN', nombre: 'Intruso' }, '', {
      algorithm: 'none',
      subject: e.vendedor.id,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    const res = await e.comoGateway(sinFirma).get('/usuarios');
    expect(res.status).toBe(401);
  });

  it('responde 400 si el cuerpo no es JSON válido', async () => {
    const res = await request(e.app)
      .post('/auth/login')
      .set('X-Service-Key', CLAVE)
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('JSON_INVALIDO');
  });
});
