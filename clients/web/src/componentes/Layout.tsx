import { NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { NOMBRE_ROL } from '../auth/tipos';
import { menuPara } from '../config/menu';
import { Marca } from './Marca';

export function Layout() {
  const { sesion, cerrarSesion } = useAuth();
  const navigate = useNavigate();
  if (!sesion) return null;

  const { nombre, rol } = sesion.usuario;
  const salir = () => {
    cerrarSesion();
    navigate('/login', { replace: true });
  };

  return (
    <div className="shell">
      <aside className="barra">
        <Marca />
        <nav aria-label="Menú principal">
          <ul className="menu">
            {menuPara(rol.nombre).map((opcion) => (
              <li key={opcion.ruta}>
                <NavLink to={opcion.ruta} end>
                  {opcion.etiqueta}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="cuenta">
          <div className="cuenta-datos">
            <span className="cuenta-nombre">{nombre}</span>
            <span className={`insignia insignia-${rol.nombre.toLowerCase()}`}>{NOMBRE_ROL[rol.nombre]}</span>
          </div>
          <button type="button" className="boton boton-secundario" onClick={salir}>
            Cerrar sesión
          </button>
        </div>
      </aside>
      <main className="contenido">
        <Outlet />
      </main>
    </div>
  );
}
