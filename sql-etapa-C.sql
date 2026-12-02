-- DonAnónimo — Eco-Trueque Escolar
-- ETAPA C: roles (superadmin / admin_punto) y panel de administración.
-- Correr DESPUÉS de sql-etapa-B.sql. Pegar TODO en SQL Editor y apretar Run.
-- Se puede correr más de una vez sin problema.

-- 1) Perfiles de administración
create table if not exists perfiles_admin (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  nombre text,
  rol text not null check (rol in ('superadmin', 'admin_punto')),
  punto_asignado_id bigint references puntos_recepcion(id)
);
alter table perfiles_admin enable row level security;

-- 2) Ayudas para saber quién es quién (security definer: evitan bucles de reglas)
create or replace function es_superadmin() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from perfiles_admin
                  where user_id = auth.uid() and rol = 'superadmin');
$$;

create or replace function punto_del_admin() returns bigint
language sql security definer stable set search_path = public as $$
  select punto_asignado_id from perfiles_admin
   where user_id = auth.uid() and rol = 'admin_punto';
$$;

-- 3) Qué puede ver y hacer cada rol (solo usuarios con sesión iniciada)
drop policy if exists "perfil propio o super" on perfiles_admin;
drop policy if exists "super gestiona perfiles" on perfiles_admin;
create policy "perfil propio o super" on perfiles_admin
  for select to authenticated
  using (user_id = auth.uid() or es_superadmin());
create policy "super gestiona perfiles" on perfiles_admin
  for all to authenticated
  using (es_superadmin()) with check (es_superadmin());

drop policy if exists "ver puntos admin" on puntos_recepcion;
drop policy if exists "super gestiona puntos" on puntos_recepcion;
create policy "ver puntos admin" on puntos_recepcion
  for select to authenticated
  using (es_superadmin() or id = punto_del_admin());
create policy "super gestiona puntos" on puntos_recepcion
  for all to authenticated
  using (es_superadmin()) with check (es_superadmin());

drop policy if exists "ver items admin" on items_donados;
create policy "ver items admin" on items_donados
  for select to authenticated
  using (es_superadmin() or punto_recepcion_id = punto_del_admin());

drop policy if exists "ver solicitudes admin" on solicitudes_anonimas;
create policy "ver solicitudes admin" on solicitudes_anonimas
  for select to authenticated
  using (
    es_superadmin() or exists (
      select 1 from items_donados i
       where i.id = solicitudes_anonimas.item_id
         and i.punto_recepcion_id = punto_del_admin()
    )
  );

-- 4) Acciones con permiso comprobado dentro de la base
create or replace function confirmar_recepcion(p_item_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (es_superadmin() or exists (
      select 1 from items_donados
       where id = p_item_id and punto_recepcion_id = punto_del_admin())) then
    raise exception 'SIN_PERMISO';
  end if;
  update items_donados set estado = 'disponible'
   where id = p_item_id and estado = 'pendiente_recepcion';
end;
$$;

create or replace function rechazar_recepcion(p_item_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (es_superadmin() or exists (
      select 1 from items_donados
       where id = p_item_id and punto_recepcion_id = punto_del_admin())) then
    raise exception 'SIN_PERMISO';
  end if;
  update items_donados set estado = 'rechazado'
   where id = p_item_id and estado = 'pendiente_recepcion';
end;
$$;

create or replace function marcar_entrega(p_solicitud_id bigint, p_estado text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_estado not in ('pendiente', 'entregado') then
    raise exception 'ESTADO_INVALIDO';
  end if;
  if not (es_superadmin() or exists (
      select 1 from solicitudes_anonimas s
        join items_donados i on i.id = s.item_id
       where s.id = p_solicitud_id and i.punto_recepcion_id = punto_del_admin())) then
    raise exception 'SIN_PERMISO';
  end if;
  update solicitudes_anonimas set estado = p_estado where id = p_solicitud_id;
end;
$$;

create or replace function asignar_admin(p_email text, p_rol text, p_punto bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid;
begin
  if not es_superadmin() then raise exception 'SIN_PERMISO'; end if;
  if p_rol not in ('superadmin', 'admin_punto') then raise exception 'ROL_INVALIDO'; end if;
  if p_rol = 'admin_punto' and p_punto is null then raise exception 'FALTA_PUNTO'; end if;
  select id into v_uid from auth.users where lower(email) = lower(p_email);
  if v_uid is null then raise exception 'USUARIO_NO_EXISTE'; end if;
  insert into perfiles_admin (user_id, email, rol, punto_asignado_id)
  values (v_uid, lower(p_email), p_rol, case when p_rol = 'admin_punto' then p_punto end)
  on conflict (user_id) do update
    set email = excluded.email, rol = excluded.rol,
        punto_asignado_id = excluded.punto_asignado_id;
end;
$$;

revoke execute on function confirmar_recepcion(bigint) from public, anon;
revoke execute on function rechazar_recepcion(bigint) from public, anon;
revoke execute on function marcar_entrega(bigint, text) from public, anon;
revoke execute on function asignar_admin(text, text, bigint) from public, anon;
grant execute on function confirmar_recepcion(bigint) to authenticated;
grant execute on function rechazar_recepcion(bigint) to authenticated;
grant execute on function marcar_entrega(bigint, text) to authenticated;
grant execute on function asignar_admin(text, text, bigint) to authenticated;

-- 5) TU USUARIO SUPERADMIN
-- Primero creá tu usuario en Supabase > Authentication > Users > Add user
-- (con tu correo y una contraseña, tildando "Auto Confirm User").
-- Después reemplazá el correo de abajo por el tuyo y corré SOLO esta parte:
--
-- insert into perfiles_admin (user_id, email, nombre, rol)
-- select id, lower(email), 'Guady Villafañe', 'superadmin'
--   from auth.users where lower(email) = lower('TU_CORREO@EJEMPLO.COM')
-- on conflict (user_id) do update set rol = 'superadmin', punto_asignado_id = null;
