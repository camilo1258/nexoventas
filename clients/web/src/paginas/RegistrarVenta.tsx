import { useState, type FormEvent } from 'react';
import { ErrorApi } from '../api/cliente';
import type { NuevaVenta, Producto, Venta } from '../api/tipos';
import { mensajeDeError, useApi } from '../api/useApi';
import { BarraBusqueda, useBusquedaProductos, useCategorias } from '../componentes/BuscadorProductos';
import { Alerta, Encabezado, Existencias, Paginador, dinero } from '../componentes/comunes';

interface Linea {
  producto: Pick<Producto, 'id' | 'sku' | 'nombre' | 'precio_venta' | 'stock'>;
  cantidad: number;
  aviso?: string;
}

type Cliente = { nombre: string; cp: string; ciudad: string; entidad: string };

const nuevaClave = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

function Ticket({ venta, onNueva }: { venta: Venta; onNueva: () => void }) {
  return (
    <div className="tarjeta pila ticket" aria-label="Venta confirmada">
      <Alerta tipo="exito">
        Venta <strong>{venta.folio}</strong> confirmada. El inventario ya se descontó.
      </Alerta>
      <div className="tabla-contenedor">
        <table className="tabla">
          <thead>
            <tr>
              <th scope="col">Producto</th>
              <th scope="col" className="numero">
                Cantidad
              </th>
              <th scope="col" className="numero">
                Precio
              </th>
              <th scope="col" className="numero">
                Importe
              </th>
            </tr>
          </thead>
          <tbody>
            {venta.items.map((i) => (
              <tr key={i.producto_id}>
                <td>
                  <span className="sku">{i.sku}</span> {i.nombre}
                </td>
                <td className="numero">{i.cantidad}</td>
                <td className="numero">{dinero(i.precio_unitario)}</td>
                <td className="numero">{dinero(i.subtotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="totales">
        <dt>Subtotal</dt>
        <dd>{dinero(venta.subtotal)}</dd>
        <dt>IVA (16 %)</dt>
        <dd>{dinero(venta.iva)}</dd>
        <dt>Total</dt>
        <dd className="total">{dinero(venta.total)}</dd>
      </dl>
      <div className="acciones">
        <button type="button" className="boton boton-primario" onClick={onNueva}>
          Nueva venta
        </button>
      </div>
    </div>
  );
}

/** HU-12 y HU-13: el Vendedor arma la venta; el precio y las existencias los decide el catálogo. */
export function RegistrarVenta() {
  const api = useApi();
  const categorias = useCategorias();
  const busqueda = useBusquedaProductos({ por_pagina: 8 });
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [cliente, setCliente] = useState<Cliente>({ nombre: '', cp: '', ciudad: '', entidad: '' });
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmada, setConfirmada] = useState<Venta | null>(null);
  /** Se conserva mientras la venta pueda estar a medias (sin respuesta o PENDIENTE), para reintentar sin duplicar. */
  const [claveEnCurso, setClaveEnCurso] = useState<string | null>(null);
  const [pendiente, setPendiente] = useState(false);

  const bloqueada = enviando || claveEnCurso !== null;
  const totalEstimado = lineas.reduce((suma, l) => suma + l.producto.precio_venta * l.cantidad, 0);
  const cpInvalido = cliente.cp !== '' && !/^\d{5}$/.test(cliente.cp);

  function agregar(producto: Producto) {
    setError(null);
    setLineas((actuales) => {
      const existente = actuales.find((l) => l.producto.id === producto.id);
      if (existente) {
        return actuales.map((l) =>
          l.producto.id === producto.id ? { ...l, cantidad: Math.min(l.cantidad + 1, producto.stock), aviso: undefined } : l,
        );
      }
      return [...actuales, { producto, cantidad: 1 }];
    });
  }

  const cambiarCantidad = (id: number, cantidad: number) =>
    setLineas((actuales) => actuales.map((l) => (l.producto.id === id ? { ...l, cantidad, aviso: undefined } : l)));

  const quitar = (id: number) => setLineas((actuales) => actuales.filter((l) => l.producto.id !== id));

  function reiniciar() {
    setLineas([]);
    setCliente({ nombre: '', cp: '', ciudad: '', entidad: '' });
    setConfirmada(null);
    setClaveEnCurso(null);
    setPendiente(false);
    setError(null);
  }

  async function registrar(evento?: FormEvent<HTMLFormElement>) {
    evento?.preventDefault();
    if (lineas.length === 0 || cpInvalido) return;
    if (lineas.some((l) => !Number.isInteger(l.cantidad) || l.cantidad < 1)) {
      setError('Revisa las cantidades: deben ser enteros de 1 o más.');
      return;
    }

    const clave = claveEnCurso ?? nuevaClave();
    const datosCliente = Object.fromEntries(Object.entries(cliente).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v !== ''));
    const venta: NuevaVenta = {
      items: lineas.map((l) => ({ producto_id: l.producto.id, cantidad: l.cantidad })),
      ...(Object.keys(datosCliente).length > 0 ? { cliente: datosCliente } : {}),
    };

    setEnviando(true);
    setError(null);
    try {
      const { status, datos } = await api.ventas.registrar(venta, clave);
      if (status === 202 || datos.estado === 'PENDIENTE') {
        setClaveEnCurso(clave);
        setPendiente(true);
      } else {
        setConfirmada(datos);
        setClaveEnCurso(null);
        setPendiente(false);
        busqueda.recargar();
      }
    } catch (e) {
      if (e instanceof ErrorApi && e.status === 0) {
        // Sin respuesta: no sabemos si llegó. Se reintenta con la misma clave para no duplicarla.
        setClaveEnCurso(clave);
        setError('No se pudo conectar con el servidor. Pulsa Reintentar: se usa la misma venta, así no se registra dos veces.');
      } else if (e instanceof ErrorApi && (e.codigo === 'STOCK_INSUFICIENTE' || e.codigo === 'PRODUCTO_NO_ENCONTRADO')) {
        // PC-03: la venta quedó rechazada sin tocar el stock; se actualizan las existencias en pantalla.
        const productoId = Number(e.datos.producto_id);
        const disponible = Number(e.datos.disponible ?? 0);
        setLineas((actuales) =>
          actuales.map((l) =>
            l.producto.id !== productoId
              ? l
              : {
                  ...l,
                  producto: { ...l.producto, stock: e.codigo === 'STOCK_INSUFICIENTE' ? disponible : 0 },
                  aviso: e.codigo === 'STOCK_INSUFICIENTE' ? `Solo quedan ${disponible}` : 'Ya no está disponible',
                },
          ),
        );
        const linea = lineas.find((l) => l.producto.id === productoId);
        setError(
          e.codigo === 'STOCK_INSUFICIENTE'
            ? `No hay stock suficiente de ${linea?.producto.nombre ?? 'un producto'}: quedan ${disponible}. Ajusta la cantidad y vuelve a registrar.`
            : `${linea?.producto.nombre ?? 'Un producto'} ya no está disponible. Quítalo de la venta.`,
        );
        setClaveEnCurso(null);
        busqueda.recargar();
      } else {
        setClaveEnCurso(null);
        setError(mensajeDeError(e, 'No se pudo registrar la venta.'));
      }
    } finally {
      setEnviando(false);
    }
  }

  if (confirmada) {
    return (
      <section>
        <Encabezado titulo="Registrar venta" descripcion="Venta registrada." />
        <Ticket venta={confirmada} onNueva={reiniciar} />
      </section>
    );
  }

  return (
    <section>
      <Encabezado titulo="Registrar venta" descripcion="Agrega productos, revisa cantidades y registra la venta." />

      <div className="dos-columnas venta">
        <div className="tarjeta pila">
          <h2>Productos</h2>
          <BarraBusqueda onBuscar={busqueda.buscar} categorias={categorias} />
          {busqueda.error && <Alerta tipo="error">{busqueda.error}</Alerta>}
          {busqueda.resultado?.total === 0 && <p className="texto-tenue">No encontramos productos con esa búsqueda.</p>}
          <ul className="lista-productos" aria-label="Resultados de la búsqueda">
            {busqueda.resultado?.datos.map((p) => (
              <li key={p.id}>
                <span>
                  <span className="sku">{p.sku}</span> {p.nombre}
                  <span className="celda-secundaria">
                    {dinero(p.precio_venta)} · <Existencias producto={p} />
                  </span>
                </span>
                <button
                  type="button"
                  className="boton boton-secundario boton-chico"
                  onClick={() => agregar(p)}
                  disabled={bloqueada || p.stock === 0}
                  aria-label={`Agregar ${p.sku}`}
                >
                  Agregar
                </button>
              </li>
            ))}
          </ul>
          {busqueda.resultado && (
            <Paginador
              pagina={busqueda.resultado.pagina}
              paginas={busqueda.resultado.paginas}
              total={busqueda.resultado.total}
              onCambiar={busqueda.irA}
            />
          )}
        </div>

        <form className="tarjeta pila" onSubmit={registrar} aria-label="Venta" noValidate>
          <h2>Venta</h2>
          {error && <Alerta tipo="error">{error}</Alerta>}
          {pendiente && (
            <Alerta tipo="aviso">
              La venta quedó pendiente porque el catálogo no respondió a tiempo. Pulsa Reintentar para confirmarla: se usa la
              misma venta, así no se descuenta dos veces.
            </Alerta>
          )}

          {lineas.length === 0 ? (
            <p className="texto-tenue">Todavía no agregas productos.</p>
          ) : (
            <ul className="carrito">
              {lineas.map((l) => (
                <li key={l.producto.id}>
                  <div>
                    <span className="celda-principal">{l.producto.nombre}</span>
                    <span className="texto-tenue celda-secundaria">
                      {l.producto.sku} · {dinero(l.producto.precio_venta)} c/u · existencias {l.producto.stock}
                    </span>
                    {l.aviso && <span className="error-campo">{l.aviso}</span>}
                  </div>
                  <label className="campo campo-cantidad">
                    <span className="solo-lectores">Cantidad de {l.producto.nombre}</span>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(l.producto.stock, 1)}
                      step={1}
                      inputMode="numeric"
                      value={l.cantidad}
                      onChange={(e) => cambiarCantidad(l.producto.id, Number(e.target.value))}
                      disabled={bloqueada}
                      aria-invalid={Boolean(l.aviso)}
                    />
                  </label>
                  <button
                    type="button"
                    className="boton boton-secundario boton-chico"
                    onClick={() => quitar(l.producto.id)}
                    disabled={bloqueada}
                    aria-label={`Quitar ${l.producto.nombre}`}
                  >
                    Quitar
                  </button>
                </li>
              ))}
            </ul>
          )}

          <details className="cliente">
            <summary>Datos del cliente (opcional)</summary>
            <div className="rejilla-formulario">
              {(
                [
                  ['nombre', 'Nombre', 120],
                  ['cp', 'Código postal', 5],
                  ['ciudad', 'Ciudad', 80],
                  ['entidad', 'Entidad', 80],
                ] as const
              ).map(([campo, etiqueta, max]) => (
                <div key={campo} className="campo">
                  <label htmlFor={`cliente-${campo}`}>{etiqueta}</label>
                  <input
                    id={`cliente-${campo}`}
                    value={cliente[campo]}
                    maxLength={max}
                    inputMode={campo === 'cp' ? 'numeric' : undefined}
                    onChange={(e) => setCliente((c) => ({ ...c, [campo]: e.target.value }))}
                    disabled={bloqueada}
                    aria-invalid={campo === 'cp' && cpInvalido}
                    aria-describedby={campo === 'cp' && cpInvalido ? 'error-cp' : undefined}
                  />
                  {campo === 'cp' && cpInvalido && (
                    <span id="error-cp" className="error-campo">
                      El código postal tiene 5 dígitos
                    </span>
                  )}
                </div>
              ))}
            </div>
            <button type="button" className="boton boton-secundario" disabled={bloqueada || !/^\d{5}$/.test(cliente.cp)} onClick={async () => {
              const cp = cliente.cp;
              try {
                const {datos} = await api.peticion<{localidad:string;entidad:string}>('/codigos-postales/'+cp);
                setCliente(c => c.cp === cp ? {...c, ciudad:datos.localidad, entidad:datos.entidad} : c);
              } catch(e) {setError(mensajeDeError(e));}
            }}>Consultar código postal</button>
          </details>

          <dl className="totales">
            <dt>Total estimado</dt>
            <dd className="total">{dinero(totalEstimado)}</dd>
          </dl>
          <p className="texto-tenue nota">Los precios incluyen IVA. El catálogo confirma el precio final al registrar.</p>

          <div className="acciones">
            <button type="submit" className="boton boton-primario" disabled={enviando || lineas.length === 0 || cpInvalido}>
              {enviando ? 'Registrando…' : claveEnCurso ? 'Reintentar' : 'Registrar venta'}
            </button>
            {claveEnCurso && !enviando && (
              <button type="button" className="boton boton-secundario" onClick={reiniciar}>
                Empezar otra venta
              </button>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}
