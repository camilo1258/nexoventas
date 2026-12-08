import type { ComponentType } from 'react';
import { Route, Routes } from 'react-router';
import { RutaProtegida } from './auth/RutaProtegida';
import { Layout } from './componentes/Layout';
import { MENU } from './config/menu';
import { Catalogo } from './paginas/Catalogo';
import { GestionProductos } from './paginas/GestionProductos';
import { Inicio } from './paginas/Inicio';
import { Inventario } from './paginas/Inventario';
import { Login } from './paginas/Login';
import { Asistente, Consultas, Historial, Reportes, Usuarios } from './paginas/Operacion';
import { RegistrarVenta } from './paginas/RegistrarVenta';
import { NoEncontrada } from './paginas/SinPermiso';

/** Pantallas del menú por rol. */
const PANTALLAS: Record<string, ComponentType> = {
  '/ventas': Historial, '/mis-ventas': Historial, '/asistente': Asistente,
  '/reportes': Reportes, '/consultas': Consultas, '/usuarios': Usuarios,
  '/catalogo': Catalogo,
  '/productos': GestionProductos,
  '/inventario': Inventario,
  '/ventas/nueva': RegistrarVenta,
};

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <RutaProtegida>
            <Layout />
          </RutaProtegida>
        }
      >
        <Route index element={<Inicio />} />
        {MENU.filter((opcion) => opcion.ruta !== '/').map((opcion) => {
          const Pantalla = PANTALLAS[opcion.ruta];
          return (
            <Route
              key={opcion.ruta}
              path={opcion.ruta}
              element={
                <RutaProtegida roles={opcion.roles}><Pantalla /></RutaProtegida>
              }
            />
          );
        })}
        <Route path="*" element={<NoEncontrada />} />
      </Route>
    </Routes>
  );
}
