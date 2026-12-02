-- DonAnónimo — Eco-Trueque Escolar
-- ETAPA B: puntos de recepción, estado pendiente/disponible y límite por persona.
-- Pegar TODO en Supabase > SQL Editor > New query y apretar Run.
-- Se puede correr más de una vez sin problema.

-- 1) Puntos de recepción (adulto responsable)
create table if not exists puntos_recepcion (
  id bigint generated always as identity primary key,
  nombre text not null,
  direccion text not null,
  whatsapp text,              -- solo dígitos, ej: 5493804123456
  habilitado boolean not null default true
);
alter table puntos_recepcion enable row level security;

drop policy if exists "ver puntos habilitados" on puntos_recepcion;
create policy "ver puntos habilitados" on puntos_recepcion
  for select to anon using (habilitado);

insert into puntos_recepcion (nombre, direccion)
select 'Colegio Provincial N° 10', 'San Judas Tadeo y Santo Tomás y San Pedro'
where not exists (select 1 from puntos_recepcion);

-- 2) Columnas nuevas en los artículos (lo que ya estaba cargado queda "disponible")
alter table items_donados
  add column if not exists estado text not null default 'disponible',
  add column if not exists punto_recepcion_id bigint references puntos_recepcion(id),
  add column if not exists limite_por_persona int not null default 1;

update items_donados
   set punto_recepcion_id = (select id from puntos_recepcion order by id limit 1)
 where punto_recepcion_id is null;

alter table items_donados drop constraint if exists items_estado_valido;
alter table items_donados add constraint items_estado_valido
  check (estado in ('pendiente_recepcion', 'disponible', 'rechazado'));

-- 3) Reglas: el público solo ve lo confirmado; toda donación nueva entra pendiente
drop policy if exists "ver catalogo" on items_donados;
drop policy if exists "donar" on items_donados;

create policy "ver catalogo" on items_donados
  for select to anon using (estado = 'disponible');

create policy "donar" on items_donados
  for insert to anon
  with check (
    categoria in ('uniforme', 'utiles', 'alimentos')
    and stock between 1 and 1000
    and entregados = 0
    and length(nombre) between 1 and 200
    and estado = 'pendiente_recepcion'
    and limite_por_persona between 1 and 50
    and punto_recepcion_id is not null
  );

-- 4) El pedido controla estado, stock y límite por persona
create or replace function registrar_solicitud(
  p_item_id bigint,
  p_item_nombre text,
  p_tipo text,
  p_usuario_interno text,
  p_curso text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limite int;
  v_ya int;
begin
  if p_item_id is not null then
    select limite_por_persona into v_limite
      from items_donados
     where id = p_item_id and estado = 'disponible' and stock > 0;
    if not found then
      raise exception 'ARTICULO_NO_DISPONIBLE';
    end if;

    select count(*) into v_ya from solicitudes_anonimas
     where item_id = p_item_id
       and usuario_interno = left(p_usuario_interno, 100);
    if v_ya >= v_limite then
      raise exception 'LIMITE_POR_PERSONA';
    end if;

    update items_donados
       set stock = stock - 1,
           entregados = entregados + 1
     where id = p_item_id and stock > 0;
  end if;

  insert into solicitudes_anonimas (item_id, item_nombre, tipo, usuario_interno, curso)
  values (
    p_item_id,
    left(p_item_nombre, 200),
    coalesce(p_tipo, 'catalogo'),
    left(p_usuario_interno, 100),
    left(p_curso, 50)
  );
end;
$$;

grant execute on function registrar_solicitud(bigint, text, text, text, text) to anon;

-- 5) TU WHATSAPP: reemplazá los X por el número real (solo dígitos: 54 9 380 + número sin el 15)
-- Si no querés cargarlo todavía, no corras esta línea: el botón de WhatsApp queda oculto.
-- update puntos_recepcion set whatsapp = '5493804XXXXXX' where id = (select min(id) from puntos_recepcion);
