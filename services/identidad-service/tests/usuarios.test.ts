import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it } from 'vitest';
import { PASSWORD, crearEntorno } from './entorno';

type Entorno = Awaited<ReturnType<typeof crearEntorno>>;

describe('HU-04 · Administración de usuarios', () => {
  let e: Entorno;
  let admin: ReturnType<Entorno['comoGateway']>;
  beforeEach(async () => {
    e = await crearEntorno();
    admin = e.comoGateway(await e.tokenDe('admin@nexoventas.test'));
  });

  it('el Administrador crea un usuario y la respuesta no expone la contraseña', async () => {
    const res = await admin.post('/usuarios').send({
      nombre: 'Nuevo Vendedor',
      email: 'Nuevo@NexoVentas.test',
      password: 'Clave12345',
      rolId: await e.rolId('VENDEDOR'),
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: 'nuevo@nexoventas.test', rol: { nombre: 'VENDEDOR' }, activo: true });
    expect(JSON.stringify(res.body)).not.toMatch(/Clave12345|passwordHash/);
    expect((await e.login('nuevo@nexoventas.test', 'Clave12345')).status).toBe(200);
  });

  it('rechaza un correo repetido con 409, sin importar mayúsculas', async () => {
    const res = await admin.post('/usuarios').send({
      nombre: 'Copia',
      email: 'VENDEDOR@nexoventas.test',
      password: 'Clave12345',
      rolId: await e.rolId('VENDEDOR'),
    });
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('EMAIL_DUPLICADO');
  });

  it('rechaza editar un correo para que choque con otro usuario', async () => {
    const res = await admin.patch(`/usuarios/${e.consultor.id}`).send({ email: 'vendedor@nexoventas.test' });
    expect(res.status).toBe(409);
  });

  it('valida los datos: correo mal formado, contraseña corta y campos desconocidos', async () => {
    const rolId = await e.rolId('VENDEDOR');
    const malCorreo = await admin.post('/usuarios').send({ nombre: 'X Y', email: 'no-es-correo', password: 'Clave12345', rolId });
    const corta = await admin.post('/usuarios').send({ nombre: 'X Y', email: 'x@nexoventas.test', password: '123', rolId });
    const extra = await admin.post('/usuarios').send({ nombre: 'X Y', email: 'x@nexoventas.test', password: 'Clave12345', rolId, rol: 'ADMIN' });
    expect([malCorreo.status, corta.status, extra.status]).toEqual([400, 400, 400]);
  });

  it('edita el nombre y la contraseña', async () => {
    const res = await admin.patch(`/usuarios/${e.vendedor.id}`).send({ nombre: 'Víctor V.', password: 'NuevaClave99' });
    expect(res.status).toBe(200);
    expect(res.body.nombre).toBe('Víctor V.');
    expect((await e.login('vendedor@nexoventas.test', 'NuevaClave99')).status).toBe(200);
    expect((await e.login('vendedor@nexoventas.test', PASSWORD)).status).toBe(401);
  });

  it('desactiva con baja lógica y el usuario ya no puede iniciar sesión', async () => {
    const res = await admin.delete(`/usuarios/${e.vendedor.id}`);
    expect(res.status).toBe(200);
    expect(res.body.activo).toBe(false);
    expect(await e.repositorios.usuarios.buscarPorId(e.vendedor.id)).not.toBeNull();

    const login = await e.login('vendedor@nexoventas.test');
    expect(login.status).toBe(401);
  });

  it('un usuario desactivado se puede reactivar', async () => {
    await admin.delete(`/usuarios/${e.vendedor.id}`);
    const res = await admin.patch(`/usuarios/${e.vendedor.id}`).send({ activo: true });
    expect(res.body.activo).toBe(true);
    expect((await e.login('vendedor@nexoventas.test')).status).toBe(200);
  });

  it('el Administrador no puede desactivarse a sí mismo', async () => {
    const res = await admin.delete(`/usuarios/${e.admin.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.codigo).toBe('OPERACION_NO_PERMITIDA');
  });

  it('lista usuarios y filtra por activos', async () => {
    await admin.delete(`/usuarios/${e.consultor.id}`);
    const todos = await admin.get('/usuarios');
    const activos = await admin.get('/usuarios?activo=true');
    expect(todos.body).toHaveLength(3);
    expect(activos.body.map((u: { email: string }) => u.email)).not.toContain('consultor@nexoventas.test');
  });

  it('responde 404 para un usuario que no existe', async () => {
    const res = await admin.get('/usuarios/no-existe');
    expect(res.status).toBe(404);
    expect(res.body.error.codigo).toBe('USUARIO_NO_ENCONTRADO');
  });
});

describe('HU-05 · Asignación de roles', () => {
  let e: Entorno;
  let admin: ReturnType<Entorno['comoGateway']>;
  beforeEach(async () => {
    e = await crearEntorno();
    admin = e.comoGateway(await e.tokenDe('admin@nexoventas.test'));
  });

  it('lista los tres roles fijos', async () => {
    const res = await admin.get('/roles');
    expect(res.body.map((r: { nombre: string }) => r.nombre).sort()).toEqual(['ADMIN', 'CONSULTOR', 'VENDEDOR']);
  });

  it('solo acepta roles que existen', async () => {
    const res = await admin.put(`/usuarios/${e.vendedor.id}/rol`).send({ rolId: 'rol-inventado' });
    expect(res.status).toBe(400);
    expect(res.body.error.codigo).toBe('ROL_INEXISTENTE');

    const alta = await admin.post('/usuarios').send({ nombre: 'Sin Rol', email: 'sinrol@nexoventas.test', password: 'Clave12345', rolId: 'rol-inventado' });
    expect(alta.status).toBe(400);
  });

  it('el rol nuevo se aplica en el siguiente inicio de sesión', async () => {
    const tokenAnterior = await e.tokenDe('vendedor@nexoventas.test');

    const res = await admin.put(`/usuarios/${e.vendedor.id}/rol`).send({ rolId: await e.rolId('CONSULTOR') });
    expect(res.status).toBe(200);
    expect(res.body.rol.nombre).toBe('CONSULTOR');

    // El token ya emitido conserva el rol anterior hasta que expire; el siguiente login trae el nuevo.
    expect((jwt.decode(tokenAnterior) as jwt.JwtPayload).rol).toBe('VENDEDOR');
    const login = await e.login('vendedor@nexoventas.test');
    expect(login.body.usuario.rol.nombre).toBe('CONSULTOR');
    expect((jwt.decode(login.body.token) as jwt.JwtPayload).rol).toBe('CONSULTOR');
  });

  it('el Administrador no puede cambiar su propio rol', async () => {
    const res = await admin.put(`/usuarios/${e.admin.id}/rol`).send({ rolId: await e.rolId('VENDEDOR') });
    expect(res.status).toBe(409);
  });
});
