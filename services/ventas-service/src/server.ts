import { iniciarReconciliacion } from './services/reconciliar';
import { VentaService } from './services/VentaService';
import { crearApp } from './app';
import { CatalogoHttp } from './catalogo';
import { cargarConfig } from './config';
import type { VentaRepository } from './repositories/contratos';
import { VentaRepositoryEnMemoria } from './repositories/memoria';
import { conectarMongo } from './repositories/mongo/repositorio';

async function main() {
  try {
    process.loadEnvFile(); // .env local; en Render las variables vienen del panel
  } catch {
    /* sin archivo .env */
  }
  const config = cargarConfig();

  let ventas: VentaRepository;
  let estadoBd: () => 'up' | 'down' | 'memoria';
  let cerrarBd = async () => {};

  if (config.MONGODB_URI) {
    const mongo = await conectarMongo(config.MONGODB_URI, config.MONGODB_DB);
    ventas = mongo.ventas;
    estadoBd = mongo.estado;
    cerrarBd = () => mongo.conexion.close();
    console.log(`ventas-service conectado a MongoDB (${config.MONGODB_DB})`);
  } else {
    ventas = new VentaRepositoryEnMemoria();
    estadoBd = () => 'memoria';
    console.warn('ventas-service sin MONGODB_URI: usa memoria (solo para desarrollo, las ventas se pierden al reiniciar)');
  }

  const catalogo = new CatalogoHttp(config.CATALOGO_URL, config.SERVICE_KEY, config.CATALOGO_TIMEOUT_MS);
  const app = crearApp({ jwtSecret: config.JWT_SECRET, serviceKey: config.SERVICE_KEY, ventas, catalogo, estadoBd });

  const detenerReconciliacion = iniciarReconciliacion(ventas, new VentaService(ventas, catalogo));
  const servidor = app.listen(config.PORT, () => {
    console.log(`ventas-service escuchando en el puerto ${config.PORT}; catálogo en ${config.CATALOGO_URL}`);
  });
  const apagar = () => {
    detenerReconciliacion();
    servidor.close(() => void cerrarBd().finally(() => process.exit(0)));
  };
  process.on('SIGTERM', apagar);
  process.on('SIGINT', apagar);
}

main().catch((error) => {
  console.error('ventas-service no pudo arrancar:', (error as Error).message);
  process.exit(1);
});
