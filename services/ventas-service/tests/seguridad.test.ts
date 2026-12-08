import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { cargarConfig } from '../src/config';
import { CLAVE, crearEntorno, token } from './entorno';

describe('ventas-service · salud y seguridad', () => {
  it('HU-02: GET /health responde sin credenciales', async () => {
    const res = await request(crearEntorno().app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ servicio: 'ventas-service', bd: 'memoria' });
  });

  it('HU-06: una llamada directa sin la clave interna responde 401', async () => {
    const res = await request(crearEntorno().app).get('/ventas').set('Authorization', `Bearer ${token('ADMIN')}`);
    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('CLAVE_SERVICIO_INVALIDA');
  });

  it('HU-06: con la clave pero sin token responde 401', async () => {
    const res = await request(crearEntorno().app).get('/ventas').set('X-Service-Key', CLAVE);
    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('NO_AUTENTICADO');
  });

  it('cancelar una venta inexistente responde 404', async () => {
    const res = await crearEntorno().comoGateway('post', '/ventas/abc/cancelar', 'ADMIN', 'admin-1');
    expect(res.status).toBe(404);
    expect(res.body.error.codigo).toBe('VENTA_NO_ENCONTRADA');
  });

  it('un cuerpo que no es JSON responde 400 JSON_INVALIDO', async () => {
    const res = await crearEntorno()
      .comoGateway('post', '/ventas')
      .set('Content-Type', 'application/json')
      .send('{no es json');
    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('JSON_INVALIDO');
  });

  it('en producción exige MONGODB_URI y la URL pública del catálogo', () => {
    const base = { NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), SERVICE_KEY: 'y'.repeat(30) };
    expect(() => cargarConfig(base)).toThrow(/MONGODB_URI/);
    expect(() => cargarConfig({ ...base, MONGODB_URI: 'mongodb://x' })).toThrow(/CATALOGO_URL/);
    expect(cargarConfig({ ...base, MONGODB_URI: 'mongodb://x', CATALOGO_URL: 'https://catalogo.example/' }).CATALOGO_URL).toBe(
      'https://catalogo.example',
    );
  });
});
