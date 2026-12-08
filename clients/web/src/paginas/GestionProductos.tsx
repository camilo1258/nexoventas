import { useEffect, useState, type FormEvent } from 'react';
import { ErrorApi } from '../api/cliente';
import type { Categoria, DatosProducto, Producto, Proveedor, Referencia } from '../api/tipos';
import { mensajeDeError, useApi } from '../api/useApi';
import { BarraBusqueda, useBusquedaProductos, useCategorias } from '../componentes/BuscadorProductos';
import { Alerta, Encabezado, Existencias, Paginador, dinero } from '../componentes/comunes';

type Formulario = Record<
  'sku' | 'nombre' | 'descripcion' | 'categoria_id' | 'marca_id' | 'proveedor_id' | 'precio_venta' | 'costo' | 'stock_minimo' | 'stock_inicial',
  string
>;

const VACIO: Formulario = {
  sku: '',
  nombre: '',
  descripcion: '',
  categoria_id: '',
  marca_id: '',
  proveedor_id: '',
  precio_venta: '',
  costo: '',
  stock_minimo: '5',
  stock_inicial: '0',
};

function desdeProducto(p: Producto): Formulario {
  return {
    sku: p.sku,
    nombre: p.nombre,
    descripcion: p.descripcion ?? '',
    categoria_id: String(p.categoria.id),
    marca_id: p.marca ? String(p.marca.id) : '',
    proveedor_id: p.proveedor ? String(p.proveedor.id) : '',
    precio_venta: String(p.precio_venta),
    costo: p.costo == null ? '' : String(p.costo),
    stock_minimo: String(p.stock_minimo),
    stock_inicial: '0',
  };
}

const numeroONulo = (texto: string) => (texto.trim() === '' ? null : Number(texto));

/** Validación en el navegador para avisar antes de enviar; el servicio valida de nuevo. */
function validar(f: Formulario, nuevo: boolean): Record<string, string> {
  const errores: Record<string, string> = {};
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{2,29}$/.test(f.sku.trim())) errores.sku = 'Usa de 3 a 30 letras, números o guiones';
  if (f.nombre.trim().length < 2) errores.nombre = 'Escribe el nombre del producto';
  if (!f.categoria_id) errores.categoria_id = 'Elige una categoría';
  const precio = Number(f.precio_venta);
  if (f.precio_venta.trim() === '' || Number.isNaN(precio)) errores.precio_venta = 'Escribe el precio de venta';
  else if (precio < 0) errores.precio_venta = 'El precio no puede ser negativo';
  if (f.costo.trim() !== '' && (Number.isNaN(Number(f.costo)) || Number(f.costo) < 0)) errores.costo = 'El costo no puede ser negativo';
  if (!Number.isInteger(Number(f.stock_minimo)) || Number(f.stock_minimo) < 0) errores.stock_minimo = 'Usa un entero de 0 o más';
  if (nuevo && (!Number.isInteger(Number(f.stock_inicial)) || Number(f.stock_inicial) < 0)) {
    errores.stock_inicial = 'Usa un entero de 0 o más';
  }
  return errores;
}

function aDatos(f: Formulario, nuevo: boolean): DatosProducto {
  const datos: DatosProducto = {
    sku: f.sku.trim().toUpperCase(),
    nombre: f.nombre.trim(),
    descripcion: f.descripcion.trim() || null,
    categoria_id: Number(f.categoria_id),
    marca_id: numeroONulo(f.marca_id),
    proveedor_id: numeroONulo(f.proveedor_id),
    precio_venta: Number(f.precio_venta),
    costo: numeroONulo(f.costo),
    stock_minimo: Number(f.stock_minimo),
  };
  if (nuevo) datos.stock_inicial = Number(f.stock_inicial);
  return datos;
}

function FormularioProducto({
  producto,
  categorias,
  marcas,
  proveedores,
  onGuardado,
  onCancelar,
}: {
  producto: Producto | null;
  categorias: Categoria[];
  marcas: Referencia[];
  proveedores: Proveedor[];
  onGuardado: (producto: Producto, nuevo: boolean) => void;
  onCancelar: () => void;
}) {
  const api = useApi();
  const nuevo = producto === null;
  const [valores, setValores] = useState<Formulario>(producto ? desdeProducto(producto) : VACIO);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cambiar = (campo: keyof Formulario) => (e: { target: { value: string } }) =>
    setValores((v) => ({ ...v, [campo]: e.target.value }));

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const encontrados = validar(valores, nuevo);
    setErrores(encontrados);
    setErrorGeneral(null);
    if (Object.keys(encontrados).length > 0) return;

    setGuardando(true);
    try {
      const datos = aDatos(valores, nuevo);
      const guardado = nuevo ? await api.productos.crear(datos) : await api.productos.editar(producto.id, datos);
      onGuardado(guardado, nuevo);
    } catch (e) {
      const porCampo = e instanceof ErrorApi ? e.porCampo() : {};
      setErrores(porCampo);
      if (Object.keys(porCampo).length === 0) setErrorGeneral(mensajeDeError(e, 'No se pudo guardar el producto.'));
      setGuardando(false);
    }
  }

  // El mensaje de error queda fuera de la etiqueta para que el nombre del campo siga siendo solo "SKU", "Nombre"…
  const campo = (nombre: keyof Formulario, etiqueta: string, propiedades: Record<string, unknown> = {}) => (
    <div className="campo">
      <label htmlFor={`producto-${nombre}`}>{etiqueta}</label>
      <input
        id={`producto-${nombre}`}
        value={valores[nombre]}
        onChange={cambiar(nombre)}
        aria-invalid={Boolean(errores[nombre])}
        aria-describedby={errores[nombre] ? `error-${nombre}` : undefined}
        disabled={guardando}
        {...propiedades}
      />
      {errores[nombre] && (
        <span id={`error-${nombre}`} className="error-campo">
          {errores[nombre]}
        </span>
      )}
    </div>
  );

  const selector = (nombre: 'categoria_id' | 'marca_id' | 'proveedor_id', etiqueta: string, opciones: { id: number; texto: string }[], vacio: string) => (
    <div className="campo">
      <label htmlFor={`producto-${nombre}`}>{etiqueta}</label>
      <select
        id={`producto-${nombre}`}
        value={valores[nombre]}
        onChange={cambiar(nombre)}
        aria-invalid={Boolean(errores[nombre])}
        aria-describedby={errores[nombre] ? `error-${nombre}` : undefined}
        disabled={guardando}
      >
        <option value="">{vacio}</option>
        {opciones.map((o) => (
          <option key={o.id} value={o.id}>
            {o.texto}
          </option>
        ))}
      </select>
      {errores[nombre] && (
        <span id={`error-${nombre}`} className="error-campo">
          {errores[nombre]}
        </span>
      )}
    </div>
  );

  return (
    <form className="tarjeta formulario" onSubmit={guardar} noValidate aria-label={nuevo ? 'Nuevo producto' : `Editar ${producto.sku}`}>
      <h2>{nuevo ? 'Nuevo producto' : `Editar ${producto.sku}`}</h2>
      {errorGeneral && <Alerta tipo="error">{errorGeneral}</Alerta>}
      <div className="rejilla-formulario">
        {campo('sku', 'SKU', { maxLength: 30, autoCapitalize: 'characters' })}
        {campo('nombre', 'Nombre', { maxLength: 120 })}
        {selector('categoria_id', 'Categoría', categorias.map((c) => ({ id: c.id, texto: c.nombre })), 'Elige una categoría')}
        {selector('marca_id', 'Marca', marcas.map((m) => ({ id: m.id, texto: m.nombre })), 'Sin marca')}
        {selector('proveedor_id', 'Proveedor', proveedores.map((p) => ({ id: p.id, texto: p.razon_social })), 'Sin proveedor')}
        {campo('precio_venta', 'Precio de venta (MXN, con IVA)', { type: 'number', min: 0, step: '0.01', inputMode: 'decimal' })}
        {campo('costo', 'Costo (MXN)', { type: 'number', min: 0, step: '0.01', inputMode: 'decimal' })}
        {campo('stock_minimo', 'Stock mínimo', { type: 'number', min: 0, step: 1, inputMode: 'numeric' })}
        {nuevo && campo('stock_inicial', 'Existencias iniciales', { type: 'number', min: 0, step: 1, inputMode: 'numeric' })}
      </div>
      <label className="campo">
        <span>Descripción</span>
        <textarea value={valores.descripcion} onChange={cambiar('descripcion')} maxLength={500} rows={2} disabled={guardando} />
      </label>
      <div className="acciones">
        <button type="submit" className="boton boton-primario" disabled={guardando}>
          {guardando ? 'Guardando…' : nuevo ? 'Dar de alta' : 'Guardar cambios'}
        </button>
        <button type="button" className="boton boton-secundario" onClick={onCancelar} disabled={guardando}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

/** HU-08: alta, consulta, edición y baja lógica de productos. Solo Administrador. */
export function GestionProductos() {
  const api = useApi();
  const categorias = useCategorias();
  const [marcas, setMarcas] = useState<Referencia[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const busqueda = useBusquedaProductos({ incluir_inactivos: true });
  const { resultado, cargando, error, buscar, irA, recargar } = busqueda;
  const [editando, setEditando] = useState<Producto | 'nuevo' | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);

  useEffect(() => {
    api.marcas().then(setMarcas).catch(() => setMarcas([]));
    api.proveedores().then(setProveedores).catch(() => setProveedores([]));
  }, [api]);

  async function cambiarEstado(producto: Producto) {
    setAviso(null);
    try {
      if (producto.activo) {
        if (!window.confirm(`¿Dar de baja ${producto.sku} · ${producto.nombre}? Dejará de aparecer en el catálogo.`)) return;
        await api.productos.darDeBaja(producto.id);
        setAviso({ tipo: 'exito', texto: `${producto.sku} quedó dado de baja. Las ventas anteriores lo conservan.` });
      } else {
        await api.productos.editar(producto.id, { activo: true });
        setAviso({ tipo: 'exito', texto: `${producto.sku} está activo de nuevo.` });
      }
      recargar();
    } catch (e) {
      setAviso({ tipo: 'error', texto: mensajeDeError(e) });
    }
  }

  return (
    <section>
      <Encabezado titulo="Gestionar productos" descripcion="Altas, cambios y bajas del catálogo.">
        {editando === null && (
          <button type="button" className="boton boton-primario" onClick={() => setEditando('nuevo')}>
            Nuevo producto
          </button>
        )}
      </Encabezado>

      {aviso && <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta>}

      {editando !== null && (
        <FormularioProducto
          key={editando === 'nuevo' ? 'nuevo' : editando.id}
          producto={editando === 'nuevo' ? null : editando}
          categorias={categorias}
          marcas={marcas}
          proveedores={proveedores}
          onCancelar={() => setEditando(null)}
          onGuardado={(p, nuevo) => {
            setEditando(null);
            setAviso({ tipo: 'exito', texto: nuevo ? `Se dio de alta ${p.sku} · ${p.nombre}.` : `Se guardaron los cambios de ${p.sku}.` });
            recargar();
          }}
        />
      )}

      <BarraBusqueda onBuscar={buscar} categorias={categorias} />
      {error && <Alerta tipo="error">{error}</Alerta>}

      <div className="tarjeta tarjeta-tabla" aria-busy={cargando}>
        {resultado && resultado.total === 0 ? (
          <p className="vacio-tabla">No hay productos con esa búsqueda.</p>
        ) : (
          <div className="tabla-contenedor">
            <table className="tabla">
              <thead>
                <tr>
                  <th scope="col">SKU</th>
                  <th scope="col">Producto</th>
                  <th scope="col" className="numero">
                    Precio
                  </th>
                  <th scope="col" className="numero">
                    Costo
                  </th>
                  <th scope="col" className="numero">
                    Existencias
                  </th>
                  <th scope="col">
                    <span className="solo-lectores">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {resultado?.datos.map((p) => (
                  <tr key={p.id} className={p.activo ? undefined : 'fila-inactiva'}>
                    <td className="sku">{p.sku}</td>
                    <td>
                      <span className="celda-principal">{p.nombre}</span>
                      <span className="texto-tenue celda-secundaria">
                        {p.categoria.nombre}
                        {!p.activo && ' · Dado de baja'}
                      </span>
                    </td>
                    <td className="numero">{dinero(p.precio_venta)}</td>
                    <td className="numero">{dinero(p.costo)}</td>
                    <td className="numero">
                      <Existencias producto={p} />
                    </td>
                    <td className="acciones-fila">
                      <button
                        type="button"
                        className="boton boton-secundario boton-chico"
                        onClick={() => setEditando(p)}
                        aria-label={`Editar ${p.sku}`}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className={`boton boton-chico ${p.activo ? 'boton-peligro' : 'boton-secundario'}`}
                        onClick={() => cambiarEstado(p)}
                        aria-label={`${p.activo ? 'Dar de baja' : 'Reactivar'} ${p.sku}`}
                      >
                        {p.activo ? 'Dar de baja' : 'Reactivar'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {resultado && <Paginador pagina={resultado.pagina} paginas={resultado.paginas} total={resultado.total} onCambiar={irA} />}
    </section>
  );
}
