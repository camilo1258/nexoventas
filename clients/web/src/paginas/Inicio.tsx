import { Link } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { NOMBRE_ROL } from '../auth/tipos';
import { menuPara } from '../config/menu';

export function Inicio() {
  const { sesion } = useAuth();
  if (!sesion) return null;
  const { nombre, rol } = sesion.usuario;
  const opciones = menuPara(rol.nombre).filter((o) => o.ruta !== '/');

  return (
    <section>
      <header className="encabezado">
        <h1>Hola, {nombre.split(' ')[0]}</h1>
        <p className="texto-tenue">
          Entraste como <strong>{NOMBRE_ROL[rol.nombre]}</strong>. Estas son las secciones de tu rol.
        </p>
      </header>
      <ul className="rejilla">
        {opciones.map((opcion) => (
          <li key={opcion.ruta}>
            <Link to={opcion.ruta} className="tarjeta tarjeta-enlace">
              <span className="tarjeta-titulo">{opcion.etiqueta}</span>
              <span className="texto-tenue">{opcion.descripcion}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
