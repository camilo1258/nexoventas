import { Link } from 'react-router';

export function SinPermiso() {
  return (
    <section className="tarjeta vacio">
      <h1>Sin permiso</h1>
      <p className="texto-tenue">Tu rol no tiene acceso a esta sección.</p>
      <Link to="/" className="boton boton-secundario">
        Volver al inicio
      </Link>
    </section>
  );
}

export function NoEncontrada() {
  return (
    <section className="tarjeta vacio">
      <h1>Página no encontrada</h1>
      <p className="texto-tenue">La dirección no existe.</p>
      <Link to="/" className="boton boton-secundario">
        Volver al inicio
      </Link>
    </section>
  );
}
