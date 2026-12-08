import { useEffect, useState, type FormEvent } from 'react';
import type { Pagina, Producto } from '../api/tipos';
import { esAborto, mensajeDeError, useApi } from '../api/useApi';
import { BarraBusqueda, useBusquedaProductos, useCategorias } from '../componentes/BuscadorProductos';
import { Alerta, Encabezado, Paginador } from '../componentes/comunes';

/** HU-11: entradas de inventario y lista de productos por debajo de su stock mínimo. Solo Administrador. */
export function Inventario() {
  const api = useApi();
  const categorias = useCategorias();
  const busqueda = useBusquedaProductos({ por_pagina: 5 });
  const [bajo, setBajo] = useState<Pagina<Producto> | null>(null);
  const [paginaBajo, setPaginaBajo] = useState(1);
  const [version, setVersion] = useState(0);
  const [errorBajo, setErrorBajo] = useState<string | null>(null);

  const [seleccionado, setSeleccionado] = useState<Producto | null>(null);
  const [cantidad, setCantidad] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);

  useEffect(() => {
    const control = new AbortController();
    setErrorBajo(null);
    api.inventario
      .bajo(paginaBajo, control.signal)
      .then(setBajo)
      .catch((e) => {
        if (!esAborto(e)) setErrorBajo(mensajeDeError(e, 'No se pudo cargar el stock bajo.'));
      });
    return () => control.abort();
  }, [api, paginaBajo, version]);

  function elegir(producto: Producto) {
    setSeleccionado(producto);
    setAviso(null);
    const faltan = producto.stock_minimo - producto.stock;
    setCantidad(faltan > 0 ? String(faltan) : '');
  }

  async function registrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!seleccionado) return;
    const unidades = Number(cantidad);
    if (!Number.isInteger(unidades) || unidades <= 0) {
      setAviso({ tipo: 'error', texto: 'La cantidad debe ser un entero mayor que cero.' });
      return;
    }
    setGuardando(true);
    setAviso(null);
    try {
      const existencias = await api.inventario.registrarEntrada(seleccionado.id, unidades);
      setAviso({
        tipo: 'exito',
        texto: `Entrada registrada: ${unidades} ${unidades === 1 ? 'unidad' : 'unidades'} de ${existencias.nombre}. Existencias: ${existencias.stock}.`,
      });
      setSeleccionado(null);
      setCantidad('');
      setVersion((v) => v + 1);
      busqueda.recargar();
    } catch (e) {
      setAviso({ tipo: 'error', texto: mensajeDeError(e, 'No se pudo registrar la entrada.') });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section>
      <Encabezado titulo="Inventario" descripcion="Registra entradas de mercancía y revisa qué hay que reabastecer." />
      {aviso && <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta>}

      <div className="dos-columnas">
        <div className="tarjeta pila">
          <h2>Registrar entrada</h2>
          {seleccionado ? (
            // key: al elegir otro producto el formulario se vuelve a montar y el foco regresa a la cantidad.
            <form key={seleccionado.id} className="pila" onSubmit={registrar} aria-label="Registrar entrada">
              <p className="producto-elegido">
                <span className="sku">{seleccionado.sku}</span> {seleccionado.nombre}
                <span className="texto-tenue">
                  {' '}
                  · existencias {seleccionado.stock}, mínimo {seleccionado.stock_minimo}
                </span>
              </p>
              <label className="campo">
                <span>Unidades que entran</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={cantidad}
                  onChange={(e) => setCantidad(e.target.value)}
                  disabled={guardando}
                  // El botón "Reabastecer" puede estar muy abajo en la página: el foco lleva al formulario.
                  autoFocus
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <div className="acciones">
                <button type="submit" className="boton boton-primario" disabled={guardando || !cantidad}>
                  {guardando ? 'Registrando…' : 'Registrar entrada'}
                </button>
                <button type="button" className="boton boton-secundario" onClick={() => setSeleccionado(null)} disabled={guardando}>
                  Cambiar producto
                </button>
              </div>
            </form>
          ) : (
            <>
              <BarraBusqueda onBuscar={busqueda.buscar} categorias={categorias} etiqueta="Producto que entra" />
              {busqueda.error && <Alerta tipo="error">{busqueda.error}</Alerta>}
              {busqueda.resultado?.total === 0 && <p className="texto-tenue">No encontramos productos con esa búsqueda.</p>}
              <ul className="lista-productos" aria-label="Resultados de la búsqueda">
                {busqueda.resultado?.datos.map((p) => (
                  <li key={p.id}>
                    <span>
                      <span className="sku">{p.sku}</span> {p.nombre}
                      <span className="texto-tenue"> · {p.stock} en existencia</span>
                    </span>
                    <button
                      type="button"
                      className="boton boton-secundario boton-chico"
                      onClick={() => elegir(p)}
                      aria-label={`Elegir ${p.sku}`}
                    >
                      Elegir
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
            </>
          )}
        </div>

        <div className="tarjeta pila">
          <h2>Stock bajo</h2>
          <p className="texto-tenue">Productos con menos unidades que su stock mínimo.</p>
          {errorBajo && <Alerta tipo="error">{errorBajo}</Alerta>}
          {bajo && bajo.total === 0 && <p>Todo el catálogo está por encima de su mínimo.</p>}
          {bajo && bajo.total > 0 && (
            <div className="tabla-contenedor">
              <table className="tabla" aria-label="Productos con stock bajo">
                <thead>
                  <tr>
                    <th scope="col">Producto</th>
                    <th scope="col" className="numero">
                      Hay
                    </th>
                    <th scope="col" className="numero">
                      Mínimo
                    </th>
                    <th scope="col">
                      <span className="solo-lectores">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bajo.datos.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <span className="sku">{p.sku}</span> {p.nombre}
                      </td>
                      <td className="numero">{p.stock}</td>
                      <td className="numero">{p.stock_minimo}</td>
                      <td className="acciones-fila">
                        <button
                          type="button"
                          className="boton boton-secundario boton-chico"
                          onClick={() => elegir(p)}
                          aria-label={`Reabastecer ${p.sku}`}
                        >
                          Reabastecer
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {bajo && <Paginador pagina={bajo.pagina} paginas={bajo.paginas} total={bajo.total} onCambiar={setPaginaBajo} />}
        </div>
      </div>
    </section>
  );
}
