import type { ReactNode } from 'react';
import type { Producto } from '../api/tipos';

const formatoMxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export const dinero = (valor: number | null | undefined) => (valor == null ? '—' : formatoMxn.format(valor));

/** Existencias con aviso visual cuando están por debajo del mínimo o agotadas. */
export function Existencias({ producto }: { producto: Pick<Producto, 'stock' | 'stock_bajo'> }) {
  if (producto.stock === 0) return <span className="insignia insignia-agotado">Agotado</span>;
  return (
    <span className="existencias">
      {producto.stock}
      {producto.stock_bajo && <span className="insignia insignia-bajo">Stock bajo</span>}
    </span>
  );
}

export function Paginador({
  pagina,
  paginas,
  total,
  onCambiar,
}: {
  pagina: number;
  paginas: number;
  total: number;
  onCambiar: (pagina: number) => void;
}) {
  if (total === 0) return null;
  return (
    <nav className="paginador" aria-label="Paginación">
      <button type="button" className="boton boton-secundario" disabled={pagina <= 1} onClick={() => onCambiar(pagina - 1)}>
        Anterior
      </button>
      <span className="texto-tenue">
        Página {pagina} de {Math.max(paginas, 1)} · {total} {total === 1 ? 'producto' : 'productos'}
      </span>
      <button
        type="button"
        className="boton boton-secundario"
        disabled={pagina >= paginas}
        onClick={() => onCambiar(pagina + 1)}
      >
        Siguiente
      </button>
    </nav>
  );
}

export function Alerta({ tipo, children }: { tipo: 'error' | 'exito' | 'aviso'; children: ReactNode }) {
  return (
    <div className={`alerta alerta-${tipo}`} role={tipo === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export function Encabezado({ titulo, descripcion, children }: { titulo: string; descripcion: string; children?: ReactNode }) {
  return (
    <header className="encabezado encabezado-con-acciones">
      <div>
        <h1>{titulo}</h1>
        <p className="texto-tenue">{descripcion}</p>
      </div>
      {children}
    </header>
  );
}
