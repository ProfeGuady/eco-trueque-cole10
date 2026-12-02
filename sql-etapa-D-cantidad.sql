-- DonAnónimo — Eco-Trueque Escolar
-- ETAPA D: poder pedir varias unidades de un mismo artículo (hasta el máximo por persona).
-- Correr DESPUÉS de las etapas B y C. Pegar TODO en SQL Editor y apretar Run.
-- Se puede correr más de una vez sin problema.

alter table solicitudes_anonimas
  add column if not exists cantidad int not null default 1;

-- Se reemplaza la función anterior (5 datos) por una que también recibe la cantidad.
drop function if exists registrar_solicitud(bigint, text, text, text, text);

create or replace function registrar_solicitud(
  p_item_id bigint,
  p_item_nombre text,
  p_tipo text,
  p_usuario_interno text,
  p_curso text,
  p_cantidad int default 1
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cant int := greatest(1, least(coalesce(p_cantidad, 1), 50));
  v_limite int;
  v_stock int;
  v_ya int;
begin
  if p_item_id is not null then
    select limite_por_persona, stock into v_limite, v_stock
      from items_donados
     where id = p_item_id and estado = 'disponible' and stock > 0;
    if not found then
      raise exception 'ARTICULO_NO_DISPONIBLE';
    end if;

    select coalesce(sum(cantidad), 0) into v_ya from solicitudes_anonimas
     where item_id = p_item_id
       and usuario_interno = left(p_usuario_interno, 100);
    if v_ya + v_cant > v_limite then
      raise exception 'LIMITE_POR_PERSONA';
    end if;

    if v_stock < v_cant then
      raise exception 'STOCK_INSUFICIENTE';
    end if;

    update items_donados
       set stock = stock - v_cant,
           entregados = entregados + v_cant
     where id = p_item_id and stock >= v_cant;
  else
    v_cant := 1;
  end if;

  insert into solicitudes_anonimas (item_id, item_nombre, tipo, usuario_interno, curso, cantidad)
  values (
    p_item_id,
    left(p_item_nombre, 200),
    coalesce(p_tipo, 'catalogo'),
    left(p_usuario_interno, 100),
    left(p_curso, 50),
    v_cant
  );
end;
$$;

grant execute on function registrar_solicitud(bigint, text, text, text, text, int) to anon;
