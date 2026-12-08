import { BarraBusqueda, useBusquedaProductos, useCategorias } from '../componentes/BuscadorProductos';
import { Alerta, Encabezado, Existencias, Paginador, dinero } from '../componentes/comunes';

/** HU-10: búsqueda paginada por nombre o categoría, con precio y existencias. Para los tres roles. */
export function Catalogo() {
  const categorias = useCategorias();
  const { resultado, cargando, error, buscar, irA } = useBusquedaProductos();

  return (
    <section>
      <Encabezado titulo="Catálogo" descripcion="Busca productos y consulta precio y existencias." />
      <BarraBusqueda onBuscar={buscar} categorias={categorias} />

      {error && <Alerta tipo="error">{error}</Alerta>}

      <div className="tarjeta tarjeta-tabla" aria-busy={cargando}>
        {resultado && resultado.total === 0 && !cargando ? (
          <p className="vacio-tabla">No encontramos productos con esa búsqueda.</p>
        ) : (
          <div className="tabla-contenedor">
            <table className="tabla">
              <thead>
                <tr>
                  <th scope="col">SKU</th>
                  <th scope="col">Producto</th>
                  <th scope="col">Categoría</th>
                  <th scope="col" className="numero">
                    Precio
                  </th>
                  <th scope="col" className="numero">
                    Existencias
                  </th>
                </tr>
              </thead>
              <tbody>
                {resultado?.datos.map((p) => (
                  <tr key={p.id}>
                    <td className="sku">{p.sku}</td>
                    <td>
                      <span className="celda-principal">{p.nombre}</span>
                      {p.marca && <span className="texto-tenue celda-secundaria">{p.marca.nombre}</span>}
                    </td>
                    <td>{p.categoria.nombre}</td>
                    <td className="numero">{dinero(p.precio_venta)}</td>
                    <td className="numero">
                      <Existencias producto={p} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {cargando && !resultado && <p className="vacio-tabla texto-tenue">Cargando catálogo…</p>}
      </div>

      {resultado && <Paginador pagina={resultado.pagina} paginas={resultado.paginas} total={resultado.total} onCambiar={irA} />}
    </section>
  );
}
