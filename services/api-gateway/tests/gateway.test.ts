import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearApp } from '../src/app';
import type { Config } from '../src/config';
import type { Rol } from '../src/reglas';

const SECRETO = 'secreto-jwt-de-pruebas-nexoventas-0123456789';
const CLAVE = 'clave-interna-de-pruebas-0123456789';

const token = (rol: Rol, opciones: jwt.SignOptions = {}, secreto = SECRETO) =>
  jwt.sign({ rol, nombre: `Usuario ${rol}` }, secreto, {
    subject: `id-${rol.toLowerCase()}`,
    expiresIn: 3600,
    issuer: 'nexoventas-identidad',
    audience: 'nexoventas',
    ...opciones,
  });

/** Servicio simulado que devuelve lo que recibió, para comprobar qué reenvía el gateway. */
function servicioEco(): Promise<Server> {
  const eco = express();
  eco.use(express.json());
  eco.get('/:servicio/health', (req, res) => res.json({ status: 'ok', servicio: req.params.servicio }));
  eco.use((req, res) => {
    res.json({
      ruta: req.originalUrl,
      metodo: req.method,
      claveServicio: req.get('x-service-key') ?? null,
      authorization: req.get('authorization') ?? null,
      requestId: req.get('x-request-id') ?? null,
      cuerpo: req.body ?? null,
    });
  });
  return new Promise((resolve) => {
    const servidor = eco.listen(0, '127.0.0.1', () => resolve(servidor));
  });
}

let eco: Server;
let app: ReturnType<typeof crearApp>;
let base: string;

const configurar = (extra: Partial<Config> = {}): Config => ({
  port: 0,
  jwtSecret: SECRETO,
  serviceKey: CLAVE,
  servicios: {
    identidad: `${base}/identidad`,
    catalogo: `${base}/catalogo`,
    ventas: `${base}/ventas-svc`,
    analitica: `${base}/analitica`,
  },
  corsOrigins: ['https://nexoventas-web.vercel.app'],
  limitePorMinuto: 1000,
  limiteLoginPorMinuto: 1000,
  proxyTimeoutMs: 5000,
  healthTimeoutMs: 2000,
  ...extra,
});

beforeAll(async () => {
  eco = await servicioEco();
  base = `http://127.0.0.1:${(eco.address() as AddressInfo).port}`;
  app = crearApp(configurar());
});

afterAll(() => new Promise<void>((resolve) => eco.close(() => resolve())));

describe('HU-06 · El gateway bloquea accesos sin permiso', () => {
  it('sin token responde 401 y no llama al servicio', async () => {
    const res = await request(app).get('/api/usuarios');
    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('NO_AUTENTICADO');
    expect(res.body.ruta).toBeUndefined();
  });

  it('un token expirado o con otra firma responde 401', async () => {
    const vencido = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token('ADMIN', { expiresIn: -10 })}`);
    const falso = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token('ADMIN', {}, 'otro-secreto-cualquiera-de-32-caracteres')}`);
    expect([vencido.status, falso.status]).toEqual([401, 401]);
  });

  it('un rol sin permiso responde 403', async () => {
    const res = await request(app).get('/api/usuarios').set('Authorization', `Bearer ${token('VENDEDOR')}`);
    expect(res.status).toBe(403);
    expect(res.body.error.codigo).toBe('SIN_PERMISO');
  });

  it('PS-05 (gateway): un Consultor no puede crear productos, pero sí consultarlos', async () => {
    const crear = await request(app)
      .post('/api/productos')
      .set('Authorization', `Bearer ${token('CONSULTOR')}`)
      .send({ nombre: 'Taladro' });
    const consultar = await request(app).get('/api/productos?q=taladro').set('Authorization', `Bearer ${token('CONSULTOR')}`);
    expect(crear.status).toBe(403);
    expect(consultar.status).toBe(200);
    expect(consultar.body.ruta).toBe('/catalogo/productos?q=taladro');
  });

  it('solo el Vendedor registra ventas y solo el Administrador las cancela', async () => {
    const venta = { partidas: [{ productoId: 1, cantidad: 2 }] };
    const vendedor = await request(app).post('/api/ventas').set('Authorization', `Bearer ${token('VENDEDOR')}`).send(venta);
    const admin = await request(app).post('/api/ventas').set('Authorization', `Bearer ${token('ADMIN')}`).send(venta);
    const cancelarVendedor = await request(app).post('/api/ventas/abc/cancelar').set('Authorization', `Bearer ${token('VENDEDOR')}`);
    const cancelarAdmin = await request(app).post('/api/ventas/abc/cancelar').set('Authorization', `Bearer ${token('ADMIN')}`);
    expect([vendedor.status, admin.status, cancelarVendedor.status, cancelarAdmin.status]).toEqual([200, 403, 403, 200]);
    expect(vendedor.body.cuerpo).toEqual(venta);
  });

  it('las rutas internas de la saga no se exponen a los clientes', async () => {
    const admin = `Bearer ${token('ADMIN')}`;
    const descuento = await request(app).post('/api/inventario/descuentos').set('Authorization', admin).send({});
    const devolucion = await request(app).post('/api/inventario/devoluciones').set('Authorization', admin).send({});
    const codificada = await request(app).post('/api/inventario/%64escuentos').set('Authorization', admin).send({});
    const dobleBarra = await request(app).post('/api/inventario//descuentos').set('Authorization', admin).send({});
    expect([descuento.status, devolucion.status]).toEqual([404, 404]);
    // Variantes de la ruta tampoco llegan al catálogo: el único POST de /inventario es /entradas.
    expect([codificada.status, dobleBarra.status]).toEqual([405, 405]);
  });

  it('Sprint 2: proveedores y movimientos solo para el Administrador; marcas para todos', async () => {
    const vendedor = `Bearer ${token('VENDEDOR')}`;
    const admin = `Bearer ${token('ADMIN')}`;
    const proveedores = await request(app).get('/api/proveedores').set('Authorization', vendedor);
    const movimientos = await request(app).get('/api/inventario/movimientos').set('Authorization', vendedor);
    const marcas = await request(app).get('/api/marcas').set('Authorization', vendedor);
    const entrada = await request(app).post('/api/inventario/entradas').set('Authorization', admin).send({ producto_id: 1, cantidad: 5 });
    const bajoVendedor = await request(app).get('/api/inventario/bajo').set('Authorization', vendedor);
    expect([proveedores.status, movimientos.status, marcas.status, entrada.status, bajoVendedor.status]).toEqual([403, 403, 200, 200, 200]);
    expect(entrada.body.ruta).toBe('/catalogo/inventario/entradas');
  });

  it('PS-05 (gateway): un Consultor tampoco edita ni da de baja productos', async () => {
    const consultor = `Bearer ${token('CONSULTOR')}`;
    const editar = await request(app).patch('/api/productos/1').set('Authorization', consultor).send({ precio_venta: 1 });
    const baja = await request(app).delete('/api/productos/1').set('Authorization', consultor);
    expect([editar.status, baja.status]).toEqual([403, 403]);
  });

  it('una ruta desconocida responde 404 y un método no permitido 405', async () => {
    const desconocida = await request(app).get('/api/no-existe').set('Authorization', `Bearer ${token('ADMIN')}`);
    const metodo = await request(app).delete('/api/auth/login');
    expect([desconocida.status, metodo.status]).toEqual([404, 405]);
  });
});

describe('Reenvío a los servicios', () => {
  it('el login es público y llega a identidad-service con la clave interna', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'a@b.mx', password: 'x' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ruta: '/identidad/auth/login',
      metodo: 'POST',
      claveServicio: CLAVE,
      cuerpo: { email: 'a@b.mx', password: 'x' },
    });
  });

  it('reenvía el JWT original y sobrescribe una clave interna falsa enviada por el cliente', async () => {
    const jwtAdmin = token('ADMIN');
    const res = await request(app)
      .get('/api/usuarios/123')
      .set('Authorization', `Bearer ${jwtAdmin}`)
      .set('X-Service-Key', 'intento-de-clave-falsa');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ruta: '/identidad/usuarios/123', authorization: `Bearer ${jwtAdmin}`, claveServicio: CLAVE });
  });

  it('agrega X-Request-Id y lo devuelve al cliente', async () => {
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token('CONSULTOR')}`);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body.requestId).toBe(res.headers['x-request-id']);
  });

  it('enruta cada prefijo a su servicio', async () => {
    const vendedor = `Bearer ${token('VENDEDOR')}`;
    const consultor = `Bearer ${token('CONSULTOR')}`;
    const inventario = await request(app).get('/api/inventario/bajo').set('Authorization', vendedor);
    const ventas = await request(app).get('/api/ventas').set('Authorization', vendedor);
    const asistente = await request(app).post('/api/asistente/preguntas').set('Authorization', vendedor).send({});
    const reportes = await request(app).get('/api/reportes/ventas').set('Authorization', consultor);
    expect([inventario.body.ruta, ventas.body.ruta, asistente.body.ruta, reportes.body.ruta]).toEqual([
      '/catalogo/inventario/bajo',
      '/ventas-svc/ventas',
      '/analitica/asistente/preguntas',
      '/analitica/reportes/ventas',
    ]);
  });

  it('el asistente es para Administrador y Vendedor; el reabastecimiento solo para Administrador', async () => {
    const consultor = await request(app).post('/api/asistente/preguntas').set('Authorization', `Bearer ${token('CONSULTOR')}`);
    const vendedor = await request(app)
      .post('/api/asistente/reabastecimiento')
      .set('Authorization', `Bearer ${token('VENDEDOR')}`);
    const admin = await request(app).post('/api/asistente/reabastecimiento').set('Authorization', `Bearer ${token('ADMIN')}`);
    expect([consultor.status, vendedor.status, admin.status]).toEqual([403, 403, 200]);
  });

  it('si un servicio no responde, devuelve 502 en JSON', async () => {
    const caido = crearApp(configurar({ servicios: { ...configurar().servicios, identidad: 'http://127.0.0.1:9' } }));
    const res = await request(caido).post('/api/auth/login').send({});
    expect(res.status).toBe(502);
    expect(res.body.error.codigo).toBe('SERVICIO_NO_DISPONIBLE');
  });
});

describe('Protecciones del gateway', () => {
  it('limita los intentos de login por minuto', async () => {
    const limitada = crearApp(configurar({ limiteLoginPorMinuto: 3 }));
    const estados: number[] = [];
    for (let i = 0; i < 4; i++) estados.push((await request(limitada).post('/api/auth/login').send({})).status);
    expect(estados).toEqual([200, 200, 200, 429]);
  });

  it('CORS solo autoriza el origen del cliente web', async () => {
    const permitido = await request(app)
      .options('/api/productos')
      .set('Origin', 'https://nexoventas-web.vercel.app')
      .set('Access-Control-Request-Method', 'GET');
    const ajeno = await request(app)
      .options('/api/productos')
      .set('Origin', 'https://sitio-ajeno.com')
      .set('Access-Control-Request-Method', 'GET');
    expect(permitido.headers['access-control-allow-origin']).toBe('https://nexoventas-web.vercel.app');
    expect(ajeno.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('HU-02 · Salud de los servicios', () => {
  it('GET /health responde sin token', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.servicio).toBe('api-gateway');
  });

  it('GET /health/all reporta el estado de cada servicio', async () => {
    const res = await request(app).get('/health/all');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.servicios).sort()).toEqual(['analitica', 'catalogo', 'identidad', 'ventas']);
    expect(res.body.servicios.identidad.estado).toBe('up');
  });

  it('GET /health/all responde 503 si un servicio está caído', async () => {
    const caido = crearApp(configurar({ servicios: { ...configurar().servicios, ventas: 'http://127.0.0.1:9' } }));
    const res = await request(caido).get('/health/all');
    expect(res.status).toBe(503);
    expect(res.body.servicios.ventas.estado).toBe('down');
  });
});
