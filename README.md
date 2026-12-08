# NexoVentas

**Entrega final.** Guía paso a paso, exposición y preguntas en [entrega/DEFENSA.md](entrega/DEFENSA.md). En Windows, desde esta carpeta, ejecuta `py -3.12 iniciar.py preparar`, configura los archivos .env y ejecuta `py -3.12 iniciar.py`.


Sistema de ventas e inventario para tiendas de ferretería con arquitectura orientada a servicios (SOA) y un asistente de IA. Proyecto final de Arquitectura Orientada a Servicios.

## Arquitectura

Los clientes solo hablan con el **API Gateway**. Cada servicio es dueño de sus datos y ningún otro servicio entra a su base.

| Servicio | Tecnología | Nube | Responsabilidad | Datos |
| --- | --- | --- | --- | --- |
| `api-gateway` | Node.js + Express + TypeScript | Render | Única entrada: valida JWT y rol, limita peticiones, enruta y agrega la clave interna | — |
| `identidad-service` | Node.js + Express + Mongoose | Render | Login, JWT, usuarios y roles (CU1, CU3) | MongoDB Atlas `identidad_db` |
| `ventas-service` | Node.js + Express + Mongoose | Render | Ventas y saga con catálogo (CU4) | MongoDB Atlas `ventas_db` |
| `catalogo-service` | Python + FastAPI | Vercel | Productos, categorías e inventario (CU2) | PostgreSQL en Supabase |
| `analitica-service` | Python + FastAPI | Vercel | Reportes, consultas avanzadas y asistente con OpenAI (CU5) | Lee de los otros servicios |
| `clients/web` | React + Vite + TypeScript | Vercel | Cliente web para los tres roles | — |
| `clients/web/android` | Capacitor + Android | APK | Cliente Android con acceso por rol | — |

### Seguridad en tres capas

1. **Gateway:** sin token responde `401`; con un rol sin permiso responde `403` (tabla en [`reglas.ts`](services/api-gateway/src/reglas.ts)).
2. **Clave interna:** las URLs de Render y Vercel son públicas, así que cada servicio exige el encabezado `X-Service-Key` que solo agrega el gateway. Una llamada directa responde `401` aunque traiga un JWT válido.
3. **Cada servicio vuelve a verificar el JWT** (HS256, 1 h, claims `sub`, `rol` y `nombre`) y el rol antes de operar.

Todas las respuestas de error tienen la forma `{ "error": { "codigo": "...", "mensaje": "..." } }`.

### Matriz de permisos

| Operación | Admin | Vendedor | Consultor |
| --- | --- | --- | --- |
| Iniciar sesión | Sí | Sí | Sí |
| Consultar catálogo y existencias | Sí | Sí | Sí |
| Altas, bajas y cambios de productos; entradas de inventario | Sí | No | No |
| Administrar usuarios y asignar roles | Sí | No | No |
| Registrar ventas | No | Sí | No |
| Consultar ventas | Todas | Solo las propias | Todas |
| Cancelar una venta | Sí | No | No |
| Reportes y consultas avanzadas | Sí | No | Sí |
| Asistente de IA | Sí | Sí | No |

## Estructura

```
nexoventas/
├── .github/workflows/ci.yml   # HU-01: build y pruebas en cada pull request
├── render.yaml                # Blueprint de Render (gateway, identidad, ventas)
├── services/
│   ├── api-gateway/
│   ├── identidad-service/     # repositorios Mongo y en memoria (inversión de dependencias)
│   ├── ventas-service/        # ventas y saga con el catálogo; repositorios Mongo y en memoria
│   ├── catalogo-service/      # productos e inventario con SQLAlchemy; datos/ y scripts/seed.py
│   └── analitica-service/     # FastAPI, reportes PDF y XLSX, consultas y asistente OpenAI
└── clients/web/
```

Cada servicio es independiente: tiene su propio `package.json` o `requirements.txt`, sus pruebas y su despliegue. Por eso el código de verificación del JWT se repite en cada uno en lugar de compartirse en un paquete común.

## Desarrollo local

Requisitos: Node.js 22 o más reciente y Python 3.12 o más reciente. No hace falta instalar ninguna base de datos:

- Si `MONGODB_URI` está vacía, identidad-service y ventas-service guardan los datos en memoria (se pierden al reiniciar).
- Si `DATABASE_URL` está vacía, catalogo-service usa el archivo SQLite `catalogo-local.db`. Para probar con PostgreSQL pon ahí la cadena de Supabase o de un PostgreSQL local.

1. Copia cada `.env.example` a `.env` y pon el **mismo** `JWT_SECRET` y `SERVICE_KEY` en todos. Para generarlos:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

2. Instala y arranca cada servicio en su propia terminal:

   ```bash
   cd services/identidad-service && npm install && npm run dev      # puerto 4001
   cd services/ventas-service && npm install && npm run dev         # puerto 4002
   cd services/api-gateway && npm install && npm run dev            # puerto 4000
   cd clients/web && npm install && npm run dev                     # puerto 5173
   ```

   Para los servicios de Python (en Windows el activador es `.venv\Scripts\activate`):

   ```bash
   cd services/catalogo-service
   python -m venv .venv && source .venv/bin/activate
   pip install -r requirements-dev.txt
   uvicorn api.index:app --env-file .env --port 8001 --reload
   ```

   analitica-service es igual, en el puerto 8002.

   La primera vez, carga el catálogo de prueba (11 categorías, 18 marcas, 6 proveedores ficticios y 224 productos). Usa `DATABASE_URL` del `.env`, crea las tablas si no existen y se puede correr varias veces: solo agrega lo que falta y nunca cambia precios ni existencias.

   ```bash
   cd services/catalogo-service && python -m scripts.seed
   ```

3. Abre http://localhost:5173 y entra con `ADMIN_EMAIL` y `ADMIN_PASSWORD` del `.env` de identidad. Si pones `DEMO_PASSWORD`, también se crean `vendedor@nexoventas.test` y `consultor@nexoventas.test` para probar el menú de cada rol.

## Pruebas

```bash
cd services/identidad-service && npm test     # Vitest + Supertest
cd services/api-gateway && npm test
cd services/ventas-service && npm test
cd clients/web && npm test                    # Vitest + React Testing Library
cd services/catalogo-service && pytest        # pytest + TestClient
cd services/analitica-service && pytest
```

Las pruebas del catálogo usan SQLite en memoria. Las de concurrencia (PS-03 y HU-14: dos ventas a la vez por la última unidad) solo se ejecutan contra PostgreSQL, porque SQLite no tiene bloqueo por fila. En CI corren contra un PostgreSQL 17; en local:

```bash
TEST_DATABASE_URL=postgresql://usuario:clave@localhost:5432/catalogo_test pytest
```

Los nombres de las pruebas citan la historia de usuario (HU-03, HU-06…) o el caso del plan de pruebas (PC-01, PC-02, PS-05) que verifican.

## Despliegue

Orden recomendado: bases de datos → Render → Vercel → actualizar las URLs en el gateway.

### 1. MongoDB Atlas (M0 gratuito)

1. Crea un clúster M0 en la región `us-east-1` (cerca de Render Virginia).
2. Crea un usuario de base de datos y en **Network Access** permite `0.0.0.0/0`, porque Render Free no tiene IP fija.
3. Copia la cadena de conexión `mongodb+srv://...`. identidad-service crea solo las colecciones, los validadores `$jsonSchema` y el índice único de `email` al arrancar.

### 2. Supabase (PostgreSQL gratuito)

1. Crea un proyecto en la región `us-east-1`.
2. En **Project Settings → Database → Connection string** copia la del **Transaction pooler** (puerto `6543`). Es la adecuada para Vercel, porque cada invocación abre y cierra su conexión; el servicio ya desactiva los prepared statements que ese modo no admite.
3. Desde tu computadora, carga el catálogo una vez con esa cadena:

   ```bash
   cd services/catalogo-service
   DATABASE_URL="postgresql://postgres.xxxx:CLAVE@aws-0-us-east-1.pooler.supabase.com:6543/postgres" python -m scripts.seed
   ```

### 3. Render (gateway, identidad y ventas)

1. En Render: **New → Blueprint** y elige este repositorio. Render lee `render.yaml`.
2. Llena los valores que pide: `MONGODB_URI` (en identidad y en ventas), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, en ventas `CATALOGO_URL` y, en el gateway, las URLs de los servicios y `CORS_ORIGINS`. Si aún no tienes las URLs de Vercel, pon un valor temporal y corrígelo al final.
3. `JWT_SECRET` y `SERVICE_KEY` se generan en el grupo de variables `nexoventas-secretos`. Si Render rechaza el grupo al validar el Blueprint, créalos a mano con el comando de arriba y pon el mismo valor en los tres servicios.
4. Cada servicio queda en `https://<nombre>.onrender.com`. Con `autoDeployTrigger: checksPass`, Render solo despliega cuando el CI de GitHub pasa.

### 4. Vercel (catálogo, analítica y cliente web)

Crea tres proyectos importando el mismo repositorio y cambiando **Root Directory**:

| Proyecto | Root Directory | Variables de entorno |
| --- | --- | --- |
| `nexoventas-catalogo` | `services/catalogo-service` | `JWT_SECRET`, `SERVICE_KEY` (los mismos de Render), `DATABASE_URL` (Supabase, puerto 6543) |
| `nexoventas-analitica` | `services/analitica-service` | `JWT_SECRET`, `SERVICE_KEY` |
| `nexoventas-web` | `clients/web` (preset Vite) | `VITE_API_URL=https://nexoventas-gateway.onrender.com/api` |

Luego actualiza en el gateway `CATALOGO_URL`, `ANALITICA_URL` y `CORS_ORIGINS`, y en ventas `CATALOGO_URL`, con las URLs de Vercel.

### 5. Verificación (HU-02)

```bash
curl https://nexoventas-gateway.onrender.com/health/all
```

Debe responder `200` con los cuatro servicios en `"estado": "up"` y, en identidad, catálogo y ventas, `"bd": "up"`. La primera llamada puede tardar cerca de un minuto porque Render Free duerme los servicios tras 15 minutos sin uso.

## Historias del Sprint 1

| HU | Qué cubre | Dónde |
| --- | --- | --- |
| HU-01 | Repositorio por servicios con CI en cada PR | `.github/workflows/ci.yml` |
| HU-02 | Cinco servicios desplegables con `GET /health` | `render.yaml`, `vercel.json`, `/health/all` del gateway |
| HU-03 | Login con correo y contraseña, JWT de 1 h, bcrypt, 401 con datos inválidos | `identidad-service/src/services/AuthService.ts` |
| HU-04 | Crear, editar y desactivar usuarios; correo único; los desactivados no entran | `identidad-service/src/services/UsuarioService.ts` |
| HU-05 | Asignar un rol existente; se aplica en el siguiente login | `PUT /usuarios/:id/rol` |
| HU-06 | 401 sin token, 403 sin permiso, 401 sin clave interna | gateway `reglas.ts` y el middleware de cada servicio |
| HU-07 | Login web y menú por rol | `clients/web/src/config/menu.ts` |

## Historias del Sprint 2

| HU | Qué cubre | Dónde |
| --- | --- | --- |
| HU-08 | Alta, edición y baja lógica de productos; SKU único; precio no negativo; solo Administrador | `catalogo-service/app/servicios/productos.py`, pantalla **Gestionar productos** |
| HU-09 | Carga inicial de 224 productos repetible sin duplicar | `catalogo-service/datos/*.csv`, `scripts/seed.py` |
| HU-10 | Búsqueda por nombre o SKU (sin distinguir mayúsculas ni acentos) y por categoría, paginada, con precio y existencias | `GET /productos`, pantalla **Catálogo** |
| HU-11 | Entradas de inventario con su movimiento y lista de productos bajo su stock mínimo | `catalogo-service/app/servicios/inventario.py`, pantalla **Inventario** |
| HU-12 | Registrar una venta: el precio sale del catálogo y el vendedor del JWT; folio, subtotal, IVA y total | `ventas-service/src/services/VentaService.ts`, pantalla **Registrar venta** |
| HU-13 | Sin stock suficiente la venta se rechaza con `409`, el inventario no cambia y la venta queda como `RECHAZADA` | saga en `VentaService.ts`, descuento en `inventario.py` |

### Cómo se registra una venta (saga)

1. ventas-service guarda la venta como `PENDIENTE` con la `Idempotency-Key` que manda el cliente.
2. Llama a `POST /inventario/descuentos` del catálogo. Esa ruta es interna: el gateway responde `404` si alguien la pide desde fuera.
3. El catálogo descuenta todo o nada en una transacción, con `UPDATE ... SET stock = stock - n WHERE stock >= n`, así dos ventas simultáneas no pueden vender la misma unidad. Devuelve los precios vigentes.
4. Con la respuesta, la venta pasa a `CONFIRMADA` (`201`) o `RECHAZADA` (`409` sin stock, `404` si el producto no existe).
5. Si el catálogo no responde, la venta se queda `PENDIENTE` y se responde `202`. El cliente reintenta con la misma clave y la venta se confirma sin descontar dos veces: el catálogo guarda cada descuento con la referencia de la venta y una restricción única.

| Caso del plan de pruebas | Resultado esperado | Prueba |
| --- | --- | --- |
| PS-01 | Venta con stock suficiente → `CONFIRMADA` y el stock baja | `ventas-service/tests/ventas.test.ts`, `catalogo-service/tests/test_descuentos.py` |
| PS-02 | Sin stock → `409`, el stock no cambia | ídem |
| PS-03 | Dos ventas simultáneas por la última unidad → solo una se confirma | `test_descuentos.py` (PostgreSQL) |
| PS-04 | Reenvío con la misma `Idempotency-Key` → misma venta, un solo descuento | ídem |
| PS-05 | El Consultor no puede crear productos → `403` y no se crea nada | `test_productos.py`, `api-gateway/tests/gateway.test.ts` |

### Reglas de datos

- Los precios del catálogo **incluyen IVA** (16 %). El total es la suma de las líneas; el subtotal es `total / 1.16` redondeado a centavos y el IVA es la diferencia. Así el ticket siempre cuadra con el precio que ve el cliente en el anaquel.
- El folio tiene la forma `V-AAAAMMDD-XXXXXX`, sin letras que se confundan (0/O, 1/I).
- Además de lo que pide el diagrama ER, `movimientos_inventario` guarda `precio_unitario`, para que un reintento de la saga devuelva exactamente el mismo precio aunque el producto haya cambiado de precio en medio.
- La colección `ventas` tiene validador `$jsonSchema`, índice único en `folio` y en `clave_idempotencia`, e índices por vendedor, estado y producto, cada uno con la fecha.
