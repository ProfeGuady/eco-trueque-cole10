import * as A from './adminDb.js';

const $ = (id) => document.getElementById(id);
let perfil = null;
let puntos = [];
let pestana = 'pendientes';

function esc(str = '') {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3400);
}

function mensajeError(e) {
  const d = String((e && e.detalle) || '');
  if (d.includes('SIN_PERMISO')) return 'No tenés permiso para esa acción.';
  if (d.includes('USUARIO_NO_EXISTE')) return 'Ese correo no existe en Authentication. Crealo primero en Supabase.';
  if (d.includes('FALTA_PUNTO')) return 'Elegí un punto de recepción para el administrador de punto.';
  if (e && e.message === 'sin_sesion') return 'Tu sesión venció. Ingresá de nuevo.';
  return 'No se pudo completar la acción. Probá de nuevo.';
}

const esSuper = () => perfil && perfil.rol === 'superadmin';
const nombrePunto = (id) => (puntos.find((p) => Number(p.id) === Number(id)) || {}).nombre || '—';

/* ---------- Sesión ---------- */
$('formLogin').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('loginError').textContent = '';
  try {
    await A.iniciarSesion($('loginEmail').value, $('loginPass').value);
    $('loginPass').value = '';
    await entrar();
  } catch (err) {
    $('loginError').textContent = 'Correo o contraseña incorrectos.';
  }
});

$('btnSalir').addEventListener('click', salir);

function salir() {
  A.cerrarSesion();
  perfil = null;
  $('vistaPanel').style.display = 'none';
  $('btnSalir').style.display = 'none';
  $('vistaLogin').style.display = 'block';
}

async function entrar() {
  try {
    perfil = await A.obtenerMiPerfil();
  } catch (e) {
    return salir();
  }
  if (!perfil) {
    salir();
    $('loginError').textContent = 'Tu cuenta no tiene permisos de administración.';
    return;
  }
  puntos = await A.listarPuntos().catch(() => []);
  $('vistaLogin').style.display = 'none';
  $('vistaPanel').style.display = 'block';
  $('btnSalir').style.display = 'inline-flex';
  $('panelQuien').textContent = perfil.nombre || perfil.email || A.sesionActual().email;
  $('panelRol').textContent = esSuper()
    ? 'Superadministrador: toda la plataforma'
    : `Administrador de punto: ${nombrePunto(perfil.punto_asignado_id)}`;
  pestana = 'pendientes';
  await pintar();
}

/* ---------- Pestañas ---------- */
function pestanasDisponibles() {
  const base = [
    ['pendientes', '📥 Pendientes de recepción'],
    ['pedidos', '🤝 Pedidos y entregas']
  ];
  if (esSuper()) {
    base.push(['puntos', '📍 Puntos'], ['admins', '👥 Administradores'], ['stats', '📊 Estadísticas']);
  }
  return base;
}

async function pintar() {
  $('adminTabs').innerHTML = pestanasDisponibles()
    .map(([id, texto]) => `<button class="btn btn-outline btn-sm ${id === pestana ? 'active' : ''}" data-tab="${id}">${texto}</button>`)
    .join('');
  $('adminTabs').querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', async () => {
      pestana = b.dataset.tab;
      await pintar();
    })
  );
  $('adminContenido').innerHTML = '<p style="font-size:0.9rem;">Cargando…</p>';
  try {
    if (pestana === 'pendientes') await vistaPendientes();
    else if (pestana === 'pedidos') await vistaPedidos();
    else if (pestana === 'puntos' && esSuper()) await vistaPuntos();
    else if (pestana === 'admins' && esSuper()) await vistaAdmins();
    else if (pestana === 'stats' && esSuper()) await vistaStats();
  } catch (e) {
    if (e && e.message === 'sin_sesion') return salir();
    $('adminContenido').innerHTML = `<div class="card"><p>${esc(mensajeError(e))}</p></div>`;
  }
}

/* ---------- Pendientes ---------- */
async function vistaPendientes() {
  const items = (await A.listarItems()).filter((i) => i.estado === 'pendiente_recepcion');
  if (!items.length) {
    $('adminContenido').innerHTML = '<div class="card"><p>No hay donaciones pendientes de recepción.</p></div>';
    return;
  }
  $('adminContenido').innerHTML = `
    <p style="font-size:0.86rem;color:var(--texto-sec);margin-bottom:0.6rem;">
      Confirmá solo cuando tengas el artículo en la mano. Al confirmar se publica en el catálogo.
    </p>
    <div class="admin-lista">${items
      .map(
        (i) => `
      <article class="card admin-fila">
        <div>
          <strong>${esc(i.nombre)}</strong>
          <p style="font-size:0.82rem;color:var(--texto-sec);">
            ${esc(i.talle_detalle || '')} · ${esc(i.categoria)} · Cantidad: ${i.stock} · Máx. por persona: ${i.limite_por_persona}
            ${esSuper() ? ` · Punto: ${esc(nombrePunto(i.punto_recepcion_id))}` : ''}
          </p>
        </div>
        <div class="acciones">
          <button class="btn btn-primary btn-sm" data-accion="confirmar" data-id="${i.id}">✅ Confirmar recepción</button>
          <button class="btn btn-outline btn-sm" data-accion="rechazar" data-id="${i.id}">Rechazar</button>
        </div>
      </article>`
      )
      .join('')}</div>`;
  $('adminContenido').querySelectorAll('button[data-accion]').forEach((b) =>
    b.addEventListener('click', async () => {
      const confirmar = b.dataset.accion === 'confirmar';
      if (!window.confirm(confirmar ? '¿Confirmás que recibiste este artículo?' : '¿Rechazar esta donación?')) return;
      b.disabled = true;
      try {
        await (confirmar ? A.confirmarRecepcion(b.dataset.id) : A.rechazarRecepcion(b.dataset.id));
        toast(confirmar ? 'Recepción confirmada: ya está en el catálogo.' : 'Donación rechazada.');
        await pintar();
      } catch (e) {
        b.disabled = false;
        toast(mensajeError(e));
      }
    })
  );
}

/* ---------- Pedidos y entregas ---------- */
async function vistaPedidos() {
  const lista = await A.listarSolicitudes();
  if (!lista.length) {
    $('adminContenido').innerHTML = '<div class="card"><p>Todavía no hay pedidos.</p></div>';
    return;
  }
  $('adminContenido').innerHTML = `
    <p style="font-size:0.86rem;color:var(--texto-sec);margin-bottom:0.6rem;">
      Datos de uso interno: el código y el curso no se muestran en la app pública.
    </p>
    <div class="card" style="overflow-x:auto;">
      <table class="admin-tabla">
        <thead><tr><th>Artículo</th><th>Cant.</th><th>Código</th><th>Curso</th><th>Estado</th><th></th></tr></thead>
        <tbody>${lista
          .map(
            (s) => `
          <tr>
            <td>${esc(s.item_nombre)}</td>
            <td>${esc(s.cantidad || 1)}</td>
            <td>${esc(s.usuario_interno)}</td>
            <td>${esc(s.curso)}</td>
            <td><span class="estado-pill ${s.estado === 'entregado' ? '' : 'pend'}">${esc(s.estado)}</span></td>
            <td>${
              s.estado === 'entregado'
                ? ''
                : `<button class="btn btn-primary btn-sm" data-entrega="${s.id}">Marcar entregado</button>`
            }</td>
          </tr>`
          )
          .join('')}</tbody>
      </table>
    </div>`;
  $('adminContenido').querySelectorAll('button[data-entrega]').forEach((b) =>
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await A.marcarEntrega(b.dataset.entrega, 'entregado');
        toast('Entrega registrada.');
        await pintar();
      } catch (e) {
        b.disabled = false;
        toast(mensajeError(e));
      }
    })
  );
}

/* ---------- Puntos (superadmin) ---------- */
async function vistaPuntos() {
  puntos = await A.listarPuntos();
  $('adminContenido').innerHTML = `
    <div class="admin-lista">${puntos
      .map(
        (p) => `
      <article class="card">
        <div class="admin-fila">
          <div>
            <strong>${esc(p.nombre)}</strong>
            <span class="estado-pill ${p.habilitado ? '' : 'pend'}">${p.habilitado ? 'Habilitado' : 'Deshabilitado'}</span>
            <p style="font-size:0.82rem;color:var(--texto-sec);">${esc(p.direccion)}</p>
          </div>
          <div class="acciones">
            <button class="btn btn-outline btn-sm" data-toggle="${p.id}" data-valor="${p.habilitado ? 0 : 1}">
              ${p.habilitado ? 'Deshabilitar' : 'Habilitar'}
            </button>
          </div>
        </div>
        <form class="form-wa" data-id="${p.id}" style="margin-top:0.6rem;display:flex;gap:0.5rem;flex-wrap:wrap;align-items:flex-end;">
          <div class="form-group" style="margin:0;flex:1;min-width:200px;">
            <label>WhatsApp (solo números, ej. 5493804123456):</label>
            <input type="text" class="form-control" name="wa" value="${esc(p.whatsapp || '')}" inputmode="numeric" />
          </div>
          <button class="btn btn-primary btn-sm" type="submit">Guardar número</button>
        </form>
      </article>`
      )
      .join('')}</div>

    <article class="card" style="margin-top:1rem;">
      <h3 style="font-size:1rem;color:var(--verde-oscuro);">➕ Nuevo punto de recepción</h3>
      <form id="formNuevoPunto" style="margin-top:0.6rem;">
        <div class="form-group"><label>Nombre:</label><input class="form-control" name="nombre" required /></div>
        <div class="form-group"><label>Dirección:</label><input class="form-control" name="direccion" required /></div>
        <div class="form-group"><label>WhatsApp (opcional, solo números):</label><input class="form-control" name="whatsapp" inputmode="numeric" /></div>
        <button class="btn btn-primary btn-block" type="submit">Crear punto</button>
      </form>
    </article>`;

  $('adminContenido').querySelectorAll('button[data-toggle]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await A.actualizarPunto(b.dataset.toggle, { habilitado: b.dataset.valor === '1' });
        toast('Punto actualizado.');
        await pintar();
      } catch (e) {
        toast(mensajeError(e));
      }
    })
  );
  $('adminContenido').querySelectorAll('form.form-wa').forEach((f) =>
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const numero = f.elements.wa.value.replace(/\D/g, '');
      try {
        await A.actualizarPunto(f.dataset.id, { whatsapp: numero || null });
        toast('Número guardado.');
        await pintar();
      } catch (e) {
        toast(mensajeError(e));
      }
    })
  );
  $('formNuevoPunto').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements;
    try {
      await A.crearPunto({ nombre: f.nombre.value, direccion: f.direccion.value, whatsapp: f.whatsapp.value });
      toast('Punto creado.');
      await pintar();
    } catch (e) {
      toast(mensajeError(e));
    }
  });
}

/* ---------- Administradores (superadmin) ---------- */
async function vistaAdmins() {
  puntos = await A.listarPuntos();
  const perfiles = await A.listarPerfiles();
  const yo = A.sesionActual().user_id;
  $('adminContenido').innerHTML = `
    <article class="card">
      <h3 style="font-size:1rem;color:var(--verde-oscuro);">Asignar un administrador</h3>
      <p style="font-size:0.82rem;color:var(--texto-sec);margin:0.3rem 0 0.6rem;">
        Primero creá la cuenta en Supabase → Authentication → Users. Después asignala acá por correo.
      </p>
      <form id="formAsignar">
        <div class="form-group"><label>Correo:</label><input type="email" class="form-control" name="email" required /></div>
        <div class="form-group">
          <label>Rol:</label>
          <select class="form-control" name="rol">
            <option value="admin_punto">Administrador de punto</option>
            <option value="superadmin">Superadministrador</option>
          </select>
        </div>
        <div class="form-group">
          <label>Punto asignado (solo administrador de punto):</label>
          <select class="form-control" name="punto">
            ${puntos.map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-primary btn-block" type="submit">Asignar</button>
      </form>
    </article>
    <div class="admin-lista" style="margin-top:1rem;">${perfiles
      .map(
        (p) => `
      <article class="card admin-fila">
        <div>
          <strong>${esc(p.nombre || p.email || p.user_id)}</strong>
          <p style="font-size:0.82rem;color:var(--texto-sec);">
            ${p.rol === 'superadmin' ? 'Superadministrador' : `Administrador de punto: ${esc(nombrePunto(p.punto_asignado_id))}`}
          </p>
        </div>
        ${
          p.user_id === yo
            ? ''
            : `<button class="btn btn-outline btn-sm" data-quitar="${esc(p.user_id)}">Quitar</button>`
        }
      </article>`
      )
      .join('')}</div>`;

  $('formAsignar').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements;
    try {
      await A.asignarAdmin(f.email.value, f.rol.value, f.punto.value);
      toast('Administrador asignado.');
      await pintar();
    } catch (e) {
      toast(mensajeError(e));
    }
  });
  $('adminContenido').querySelectorAll('button[data-quitar]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!window.confirm('¿Quitar los permisos de esta persona?')) return;
      try {
        await A.quitarAdmin(b.dataset.quitar);
        toast('Permisos quitados.');
        await pintar();
      } catch (e) {
        toast(mensajeError(e));
      }
    })
  );
}

/* ---------- Estadísticas globales (superadmin) ---------- */
async function vistaStats() {
  puntos = await A.listarPuntos();
  const [items, solicitudes] = await Promise.all([A.listarItems(), A.listarSolicitudes()]);
  const cuenta = (est) => items.filter((i) => i.estado === est).length;
  const itemPorId = new Map(items.map((i) => [Number(i.id), i]));
  const entregadas = solicitudes.filter((s) => s.estado === 'entregado').length;

  const filas = puntos
    .map((p) => {
      const delPunto = items.filter((i) => Number(i.punto_recepcion_id) === Number(p.id));
      const pedidos = solicitudes.filter((s) => {
        const it = itemPorId.get(Number(s.item_id));
        return it && Number(it.punto_recepcion_id) === Number(p.id);
      });
      return `<tr>
        <td>${esc(p.nombre)}</td>
        <td>${delPunto.filter((i) => i.estado === 'pendiente_recepcion').length}</td>
        <td>${delPunto.filter((i) => i.estado === 'disponible').length}</td>
        <td>${pedidos.length}</td>
      </tr>`;
    })
    .join('');

  $('adminContenido').innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-value">${cuenta('disponible')}</div><div class="kpi-label">Artículos en catálogo</div></div>
      <div class="kpi-card"><div class="kpi-value accent">${cuenta('pendiente_recepcion')}</div><div class="kpi-label">Pendientes de recepción</div></div>
      <div class="kpi-card"><div class="kpi-value">${solicitudes.length}</div><div class="kpi-label">Pedidos registrados</div></div>
      <div class="kpi-card"><div class="kpi-value accent">${entregadas}</div><div class="kpi-label">Entregas realizadas</div></div>
    </div>
    <div class="card" style="overflow-x:auto;">
      <table class="admin-tabla">
        <thead><tr><th>Punto</th><th>Pendientes</th><th>En catálogo</th><th>Pedidos</th></tr></thead>
        <tbody>${filas}</tbody>
      </table>
    </div>`;
}

/* ---------- Inicio ---------- */
if (A.sesionActual()) entrar();
