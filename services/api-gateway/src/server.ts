import { crearApp } from './app';
import { cargarConfig } from './config';

try {
  process.loadEnvFile(); // .env local; en Render las variables vienen del panel
} catch {
  /* sin archivo .env */
}

try {
  const config = cargarConfig();
  const servidor = crearApp(config).listen(config.port, () => {
    console.log(`api-gateway escuchando en el puerto ${config.port}`);
    for (const [nombre, url] of Object.entries(config.servicios)) console.log(`  ${nombre} -> ${url}`);
  });
  const apagar = () => servidor.close(() => process.exit(0));
  process.on('SIGTERM', apagar);
  process.on('SIGINT', apagar);
} catch (error) {
  console.error('api-gateway no pudo arrancar:', (error as Error).message);
  process.exit(1);
}
