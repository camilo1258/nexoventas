import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { ErrorApi, esAndroid } from '../api/cliente';
import { useAuth } from '../auth/AuthContext';
import { Marca } from '../componentes/Marca';
import { menuPara } from '../config/menu';

export function Login() {
  const { sesion, iniciarSesion } = useAuth();
  const ubicacion = useLocation();
  const [gateway, setGateway] = useState(() => esAndroid ? (localStorage.getItem("nexoventas.gateway") || import.meta.env.VITE_API_URL || "") : "");
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [lento, setLento] = useState(false);

  // Render Free duerme los servicios tras 15 min sin uso; el primer login puede tardar cerca de un minuto.
  useEffect(() => {
    if (!enviando) return;
    const temporizador = setTimeout(() => setLento(true), 4000);
    return () => {
      clearTimeout(temporizador);
      setLento(false);
    };
  }, [enviando]);

  if (sesion) {
    // Tras cerrar sesión puede entrar otra persona: solo se regresa a la pantalla anterior si su rol puede usarla.
    const desde = (ubicacion.state as { desde?: string } | null)?.desde;
    const permitida = menuPara(sesion.usuario.rol.nombre).some((opcion) => opcion.ruta === desde);
    return <Navigate to={permitida && desde ? desde : '/'} replace />;
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      if (esAndroid) {
        const url = new URL(gateway);
        if (url.protocol !== 'https:' || url.pathname.replace(/\/$/, '') !== '/api' || url.username || url.password || url.search || url.hash)
          throw new ErrorApi(0, 'URL_INVALIDA', 'Escribe la URL HTTPS de tu gateway terminada en /api.');
        localStorage.setItem('nexoventas.gateway', url.origin + '/api');
      }
      await iniciarSesion(email.trim(), password);
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo iniciar sesión. Intenta de nuevo.');
      setPassword('');
      setEnviando(false);
    }
  }

  return (
    <div className="login">
      <form className="tarjeta login-tarjeta" onSubmit={enviar} noValidate>
        <Marca />
        <h1>Iniciar sesión</h1>
        <p className="texto-tenue">Entra con el correo y la contraseña que te dio el administrador.</p>

        {esAndroid && <label className="campo">Gateway de tu tienda (HTTPS)
          <input type="url" value={gateway} onChange={e => setGateway(e.target.value)} placeholder="https://tu-gateway.onrender.com/api"/>
        </label>}
        {error && (
          <div className="alerta alerta-error" role="alert">
            {error}
          </div>
        )}

        <label className="campo">
          <span>Correo</span>
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={enviando}
          />
        </label>
        <label className="campo">
          <span>Contraseña</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            disabled={enviando}
          />
        </label>

        <button type="submit" className="boton boton-primario" disabled={enviando || !email.trim() || !password}>
          {enviando ? 'Entrando…' : 'Entrar'}
        </button>
        {lento && (
          <p className="texto-tenue" role="status">
            El servidor estaba en reposo y está despertando. Puede tardar hasta un minuto.
          </p>
        )}
      </form>
    </div>
  );
}
