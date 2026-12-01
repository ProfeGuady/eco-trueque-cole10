/**
 * adminDb.js - Acceso de administradores (Supabase Auth + REST).
 * Usa la misma clave pública (anon) que la app, pero con la sesión de la persona
 * que inició sesión. Los permisos reales los hace cumplir la base de datos (RLS):
 * ocultar botones en pantalla es solo comodidad.
 * NUNCA poner acá una clave service_role.
 */
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './db.js';

const CLAVE_SESION = 'donanonimo_admin_sesion';

function leerSesion() {
  try {
    return JSON.parse(sessionStorage.getItem(CLAVE_SESION) || 'null');
  } catch (e) {
    return null;
  }
}

function guardarSesion(datos) {
  const sesion = {
    access_token: datos.access_token,
    refresh_token: datos.refresh_token,
    expira: Date.now() + (Number(datos.expires_in) || 3600) * 1000,
    user_id: datos.user && datos.user.id,
    email: datos.user && datos.user.email
  };
  try {
    sessionStorage.setItem(CLAVE_SESION, JSON.stringify(sesion));
  } catch (e) { /* sin almacenamiento: la sesión vive solo en esta pantalla */ }
  memoria = sesion;
  return sesion;
}

let memoria = leerSesion();

export function sesionActual() {
  return memoria;
}

async function pedirToken(grant, cuerpo) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo)
  });
  if (!res.ok) {
    const err = new Error('auth');
    err.status = res.status;
    throw err;
  }
  return guardarSesion(await res.json());
}

export function iniciarSesion(email, password) {
  return pedirToken('password', { email: email.trim(), password });
}

async function renovarSesion() {
  if (!memoria || !memoria.refresh_token) throw new Error('sin_sesion');
  return pedirToken('refresh_token', { refresh_token: memoria.refresh_token });
}

export function cerrarSesion() {
  memoria = null;
  try {
    sessionStorage.removeItem(CLAVE_SESION);
  } catch (e) { /* nada */ }
}

// Llamada autenticada a la API REST de Supabase. Renueva la sesión una vez si venció.
async function api(ruta, { method = 'GET', body, prefer } = {}, reintento = true) {
  if (!memoria) throw new Error('sin_sesion');
  if (Date.now() > memoria.expira - 15000) {
    try { await renovarSesion(); } catch (e) { cerrarSesion(); throw new Error('sin_sesion'); }
  }
  const headers = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${memoria.access_token}`,
    'Content-Type': 'application/json'
  };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${ruta}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  if (res.status === 401 && reintento) {
    try { await renovarSesion(); } catch (e) { cerrarSesion(); throw new Error('sin_sesion'); }
    return api(ruta, { method, body, prefer }, false);
  }
  if (!res.ok) {
    const err = new Error(`Error (${res.status})`);
    err.status = res.status;
    err.detalle = await res.text().catch(() => '');
    throw err;
  }
  const texto = await res.text();
  return texto ? JSON.parse(texto) : null;
}

export async function obtenerMiPerfil() {
  const filas = await api(`perfiles_admin?select=*&user_id=eq.${memoria.user_id}`);
  return filas && filas[0] ? filas[0] : null;
}

export const listarPuntos = () => api('puntos_recepcion?select=*&order=id.asc');
export const listarItems = () =>
  api('items_donados?select=id,categoria,nombre,talle_detalle,stock,entregados,estado,punto_recepcion_id,limite_por_persona,created_at&order=id.asc');
export const listarSolicitudes = () =>
  api('solicitudes_anonimas?select=*&order=id.desc&limit=300');
export const listarPerfiles = () => api('perfiles_admin?select=*&order=rol.asc');

export const confirmarRecepcion = (id) =>
  api('rpc/confirmar_recepcion', { method: 'POST', body: { p_item_id: Number(id) }, prefer: 'return=minimal' });
export const rechazarRecepcion = (id) =>
  api('rpc/rechazar_recepcion', { method: 'POST', body: { p_item_id: Number(id) }, prefer: 'return=minimal' });
export const marcarEntrega = (id, estado) =>
  api('rpc/marcar_entrega', { method: 'POST', body: { p_solicitud_id: Number(id), p_estado: estado }, prefer: 'return=minimal' });

export const crearPunto = ({ nombre, direccion, whatsapp }) =>
  api('puntos_recepcion', {
    method: 'POST',
    prefer: 'return=minimal',
    body: { nombre: nombre.trim(), direccion: direccion.trim(), whatsapp: (whatsapp || '').replace(/\D/g, '') || null, habilitado: true }
  });
export const actualizarPunto = (id, cambios) =>
  api(`puntos_recepcion?id=eq.${Number(id)}`, { method: 'PATCH', body: cambios, prefer: 'return=minimal' });

export const asignarAdmin = (email, rol, punto) =>
  api('rpc/asignar_admin', {
    method: 'POST',
    prefer: 'return=minimal',
    body: { p_email: email.trim(), p_rol: rol, p_punto: punto ? Number(punto) : null }
  });
export const quitarAdmin = (userId) =>
  api(`perfiles_admin?user_id=eq.${encodeURIComponent(userId)}`, { method: 'DELETE', prefer: 'return=minimal' });
