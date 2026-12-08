import { crearApp } from './app';
import { cargarConfig } from './config';
import type { Repositorios } from './repositories/contratos';
import { RolRepositoryEnMemoria, UsuarioRepositoryEnMemoria } from './repositories/memoria';
import { conectarMongo } from './repositories/mongo/conexion';
import { BcryptHasher } from './seguridad/hasher';
import { asegurarUsuario, sembrarRolesBase } from './semilla';

async function main(): Promise<void> {
  try {
    process.loadEnvFile(); // .env local; en Render las variables vienen del panel
  } catch {
    /* sin archivo .env */
  }

  const config = cargarConfig();
  const hasher = new BcryptHasher(config.BCRYPT_ROUNDS);

  let repositorios: Repositorios;
  let estadoBd: () => 'up' | 'down' | 'memoria';
  let cerrarBd = async () => {};

  if (config.MONGODB_URI) {
    const mongo = await conectarMongo(config.MONGODB_URI, config.MONGODB_DB);
    repositorios = mongo.repositorios;
    estadoBd = mongo.estado;
    cerrarBd = () => mongo.conexion.close();
    console.log(`Conectado a MongoDB (${config.MONGODB_DB})`);
  } else {
    repositorios = { usuarios: new UsuarioRepositoryEnMemoria(), roles: new RolRepositoryEnMemoria() };
    estadoBd = () => 'memoria';
    console.warn('MONGODB_URI vacía: se usan repositorios en memoria. Los datos se pierden al reiniciar.');
  }

  await sembrarRolesBase(repositorios);
  if (config.ADMIN_EMAIL && config.ADMIN_PASSWORD) {
    await asegurarUsuario(repositorios, hasher, {
      nombre: config.ADMIN_NOMBRE,
      email: config.ADMIN_EMAIL,
      password: config.ADMIN_PASSWORD,
      rol: 'ADMIN',
    });
  } else {
    console.warn('ADMIN_EMAIL o ADMIN_PASSWORD vacíos: no se creó el administrador inicial.');
  }
  if (config.DEMO_PASSWORD && config.NODE_ENV !== 'production') {
    for (const [rol, nombre] of [['VENDEDOR', 'Vendedor Demo'], ['CONSULTOR', 'Consultor Demo']] as const) {
      await asegurarUsuario(repositorios, hasher, {
        nombre,
        email: `${rol.toLowerCase()}@nexoventas.test`,
        password: config.DEMO_PASSWORD,
        rol,
      });
    }
  }

  const app = crearApp({
    repositorios,
    hasher,
    jwtSecret: config.JWT_SECRET,
    jwtExpiraEnSegundos: config.JWT_EXPIRES_IN_SECONDS,
    serviceKey: config.SERVICE_KEY,
    estadoBd,
    registrar: true,
  });

  const servidor = app.listen(config.PORT, () => {
    console.log(`identidad-service escuchando en el puerto ${config.PORT}`);
  });

  const apagar = () => {
    servidor.close(() => void cerrarBd().finally(() => process.exit(0)));
  };
  process.on('SIGTERM', apagar);
  process.on('SIGINT', apagar);
}

main().catch((error) => {
  console.error('identidad-service no pudo arrancar:', error);
  process.exit(1);
});
