import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { esAndroid } from '../api/cliente';
import { useApi, mensajeDeError } from '../api/useApi';
import { useAuth } from '../auth/AuthContext';
import type { Pagina, Venta } from '../api/tipos';
import { Alerta, dinero } from '../componentes/comunes';

function useOperacion() {
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  async function ejecutar(accion: () => Promise<void>) {
    setError('');
    setOcupado(true);
    try { await accion(); } catch (e) { setError(mensajeDeError(e)); }
    finally { setOcupado(false); }
  }
  return { ejecutar, ocupado, aviso: error && <Alerta tipo="error">{error}</Alerta> };
}
function Panel({ titulo, children }: {titulo: string; children: ReactNode}) {
  return <section className="pila"><header className="encabezado"><h1>{titulo}</h1></header>{children}</section>;
}

export function Historial() {
  const api = useApi();
  const { sesion } = useAuth();
  const { ejecutar, aviso, ocupado } = useOperacion();
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState<Pagina<Venta>>();
  const [version, refrescar] = useState(0);
  const admin = sesion?.usuario.rol.nombre === 'ADMIN';
  useEffect(() => {
    let vigente = true;
    void ejecutar(async () => {
      const res = await api.peticion<Pagina<Venta>>('/ventas?pagina=' + pagina);
      if (vigente) setResultado(res.datos);
    });
    return () => { vigente = false; };
  }, [api, pagina, version]);
  return <Panel titulo={sesion?.usuario.rol.nombre === 'VENDEDOR' ? 'Mis ventas' : 'Ventas'}>{aviso}
    {resultado?.datos.map(v => <article className="tarjeta pila" key={v.id}>
      <div><strong>{v.folio}</strong> · {v.estado}</div>
      <span>{v.vendedor.nombre} · {new Date(v.creado_en).toLocaleString('es-MX')} · {dinero(v.total)}</span>
      <details><summary>Ver productos</summary><ul>{v.items.map(i => <li key={i.producto_id}>{i.cantidad} × {i.nombre ?? i.producto_id} · {dinero(i.subtotal)}</li>)}</ul></details>
      {admin && v.estado === 'CONFIRMADA' && <button className="boton boton-secundario" disabled={ocupado} onClick={() => {
        if (window.confirm('¿Cancelar ' + v.folio + ' y devolver las unidades al inventario?')) void ejecutar(async () => {
          await api.peticion('/ventas/' + v.id + '/cancelar', { metodo:'POST' }); refrescar(x => x + 1);
        });
      }}>Cancelar venta</button>}
    </article>)}
    {resultado?.total === 0 && <p>Todavía no hay ventas registradas.</p>}
    <div className="acciones"><button disabled={pagina <= 1} onClick={() => setPagina(pagina-1)}>Anterior</button>
    <span>Página {pagina}</span><button disabled={!resultado || pagina >= resultado.paginas} onClick={() => setPagina(pagina+1)}>Siguiente</button></div>
  </Panel>;
}

export function Asistente() {
  const api = useApi();
  const { ejecutar, ocupado, aviso } = useOperacion();
  const [respuesta, setRespuesta] = useState('');
  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cuerpo = Object.fromEntries(new FormData(e.currentTarget));
    setRespuesta('');
    void ejecutar(async () => setRespuesta((await api.peticion<{respuesta:string}>('/asistente/preguntas', {metodo:'POST', cuerpo})).datos.respuesta));
  }
  return <Panel titulo="Asistente IA"><form className="tarjeta pila" onSubmit={enviar}>
    <label className="campo">Producto o SKU (opcional)<input name="producto" maxLength={80} placeholder="Ej. martillo"/></label>
    <label className="campo">Tu pregunta<textarea name="pregunta" required minLength={3} maxLength={650} rows={3} placeholder="¿Qué productos necesitan reabastecimiento y por qué?"/></label>
    <button className="boton boton-primario" disabled={ocupado}>{ocupado ? 'Consultando…' : 'Preguntar'}</button>{aviso}
    </form>{respuesta && <article className="tarjeta" aria-live="polite" style={{whiteSpace:'pre-wrap'}}>{respuesta}</article>}</Panel>;
}

interface Informe { operaciones:number; importe:number; filas:{folio:string;fecha:string;vendedor:string;entidad:string;total:number}[] }
export function Consultas() {
  const api = useApi();
  const { ejecutar, aviso, ocupado } = useOperacion();
  const [resultado, setResultado] = useState<Informe>();
  const [categorias, setCategorias] = useState<{id:number;nombre:string}[]>([]);
  useEffect(() => {void ejecutar(async () => setCategorias(await api.categorias()));}, [api]);
  return <Panel titulo="Consultas avanzadas"><form className="tarjeta pila" onSubmit={e => {
    e.preventDefault();
    const cuerpo = Object.fromEntries([...new FormData(e.currentTarget)].filter(([,v]) => v !== ''));
    void ejecutar(async () => setResultado((await api.peticion<Informe>('/consultas/ventas', {metodo:'POST', cuerpo})).datos));
  }}><div className="rejilla-formulario">{['desde','hasta','vendedor','entidad'].map(n => <label className="campo" key={n}>{n}<input name={n} type={['desde','hasta'].includes(n)?'date':'text'}/></label>)}
    <label className="campo">Categoría<select name="categoria"><option value="">Todas</option>{categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label></div>
    <button className="boton boton-primario" disabled={ocupado}>Consultar ventas confirmadas</button>{aviso}</form>
    {resultado && <article className="tarjeta pila"><h2>{dinero(resultado.importe)}</h2><p>{resultado.operaciones} {resultado.operaciones===1?'venta coincide':'ventas coinciden'}</p>
    {resultado.filas.map(f => <div key={f.folio}>{f.fecha} · {f.folio} · {f.vendedor} · {f.entidad} · {dinero(f.total)}</div>)}</article>}</Panel>;
}

export function Reportes() {
  const api = useApi();
  const { ejecutar, aviso, ocupado } = useOperacion();
  return <Panel titulo="Reportes"><article className="tarjeta pila"><h2>Ventas confirmadas</h2><p>Descarga el historial con folio, fecha, vendedor, entidad e importe en pesos.</p>
    <div className="acciones">{['pdf','xlsx'].map(formato => <button className="boton boton-primario" disabled={ocupado} key={formato} onClick={() => void ejecutar(async () => {
      const {datos} = await api.peticion<{contenido:string;nombre:string}>('/reportes/ventas?formato=' + formato);
      if (esAndroid) {
        const {Filesystem, Directory} = await import('@capacitor/filesystem');
        const {Share} = await import('@capacitor/share');
        const archivo = await Filesystem.writeFile({path: datos.nombre, data: datos.contenido, directory: Directory.Cache});
        await Share.share({title:'Reporte de ventas',files:[archivo.uri]});
        return;
      }
      const bytes = Uint8Array.from(atob(datos.contenido), c => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], {type:formato==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      const enlace = document.createElement('a'); enlace.href=url; enlace.download=datos.nombre; enlace.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    })}>Descargar {formato==='pdf'?'PDF':'Excel'}</button>)}</div>{aviso}</article></Panel>;
}

interface Usuario { id:string; nombre:string; email:string; activo:boolean; rol:{id:string;nombre:string} }
export function Usuarios() {
  const api = useApi();
  const { ejecutar, aviso, ocupado } = useOperacion();
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [roles, setRoles] = useState<{id:string;nombre:string}[]>([]);
  async function cargar() { setUsuarios((await api.peticion<Usuario[]>('/usuarios')).datos); }
  useEffect(() => {void ejecutar(async () => {await cargar(); setRoles((await api.peticion<typeof roles>('/roles')).datos);});},[api]);
  return <Panel titulo="Usuarios">{aviso}<form className="tarjeta pila" onSubmit={e => {
    e.preventDefault(); const form=e.currentTarget;
    const cuerpo=Object.fromEntries(new FormData(form));
    void ejecutar(async () => {await api.peticion('/usuarios',{metodo:'POST',cuerpo});form.reset();await cargar();});
  }}><h2>Crear cuenta</h2><div className="rejilla-formulario">
    <label className="campo">Nombre<input name="nombre" required minLength={2}/></label>
    <label className="campo">Correo<input name="email" type="email" required/></label>
    <label className="campo">Contraseña inicial<input name="password" type="password" minLength={8} required autoComplete="new-password"/></label>
    <label className="campo">Rol<select name="rolId" required defaultValue=""><option value="" disabled>Elegir rol</option>{roles.map(r => <option value={r.id} key={r.id}>{r.nombre}</option>)}</select></label></div>
    <button className="boton boton-primario" disabled={ocupado}>Crear usuario</button></form>
    {usuarios.map(u => <article className="tarjeta pila" key={u.id}><strong>{u.nombre} · {u.activo?'Activo':'Inactivo'}</strong><span>{u.email}</span>
    <div className="acciones"><select aria-label={'Rol de '+u.nombre} disabled={ocupado} value={u.rol.id} onChange={e => {
      const rolId=e.target.value;void ejecutar(async () => {await api.peticion('/usuarios/'+u.id+'/rol',{metodo:'PUT',cuerpo:{rolId}});await cargar();});
    }}>{roles.map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select>
    <button disabled={ocupado} onClick={() => void ejecutar(async () => {await api.peticion('/usuarios/'+u.id,{metodo:'PATCH',cuerpo:{activo:!u.activo}});await cargar();})}>{u.activo?'Desactivar':'Activar'}</button></div></article>)}</Panel>;
}
