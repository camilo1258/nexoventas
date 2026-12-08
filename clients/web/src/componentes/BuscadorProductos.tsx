import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { FiltroProductos } from '../api/cliente';
import type { Categoria, Pagina, Producto } from '../api/tipos';
import { esAborto, mensajeDeError, useApi } from '../api/useApi';

/**
 * Estado de una búsqueda paginada de productos (HU-10). Vuelve a consultar cuando cambia el filtro
 * y expone `recargar` para refrescar existencias después de una venta o una entrada.
 */
export function useBusquedaProductos(inicial: FiltroProductos = {}) {
  const api = useApi();
  const [filtro, setFiltro] = useState<FiltroProductos>({ pagina: 1, por_pagina: 10, ...inicial });
  const [resultado, setResultado] = useState<Pagina<Producto> | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const control = new AbortController();
    setCargando(true);
    setError(null);
    api.productos
      .buscar(filtro, control.signal)
      .then(setResultado)
      .catch((e) => {
        if (!esAborto(e)) setError(mensajeDeError(e, 'No se pudo cargar el catálogo.'));
      })
      .finally(() => {
        if (!control.signal.aborted) setCargando(false);
      });
    return () => control.abort();
  }, [api, filtro, version]);

  const buscar = useCallback((cambios: FiltroProductos) => setFiltro((f) => ({ ...f, pagina: 1, ...cambios })), []);
  const irA = useCallback((pagina: number) => setFiltro((f) => ({ ...f, pagina })), []);
  const recargar = useCallback(() => setVersion((v) => v + 1), []);

  return { filtro, resultado, cargando, error, buscar, irA, recargar };
}

export function useCategorias() {
  const api = useApi();
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  useEffect(() => {
    const control = new AbortController();
    api.categorias(control.signal).then(setCategorias).catch(() => setCategorias([]));
    return () => control.abort();
  }, [api]);
  return categorias;
}

/** Barra de búsqueda por nombre o SKU y por categoría. */
export function BarraBusqueda({
  onBuscar,
  categorias,
  etiqueta = 'Buscar producto',
}: {
  onBuscar: (cambios: FiltroProductos) => void;
  categorias: Categoria[];
  etiqueta?: string;
}) {
  const [texto, setTexto] = useState('');
  const [categoria, setCategoria] = useState('');

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    onBuscar({ q: texto.trim() || undefined, categoria_id: categoria ? Number(categoria) : undefined });
  }

  return (
    <form className="barra-busqueda" role="search" onSubmit={enviar}>
      <label className="campo campo-crece">
        <span>{etiqueta}</span>
        <input
          type="search"
          placeholder="Nombre o SKU, por ejemplo martillo o HMA-001"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          maxLength={80}
        />
      </label>
      <label className="campo">
        <span>Categoría</span>
        <select
          value={categoria}
          onChange={(e) => {
            setCategoria(e.target.value);
            onBuscar({ q: texto.trim() || undefined, categoria_id: e.target.value ? Number(e.target.value) : undefined });
          }}
        >
          <option value="">Todas</option>
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="boton boton-primario">
        Buscar
      </button>
    </form>
  );
}
