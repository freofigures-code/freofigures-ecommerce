-- Cartão impresso com dedicatória da linha Freo Figures Religioso.
-- Um cartão opcional por pedido, com preço fixo de R$ 7,00 definido aqui.
-- Aplicar depois de 20261104120000_store_campaigns.sql e ANTES de publicar a
-- função freo-checkout e o site. Não executar duas vezes.
begin;

do $$ begin
  if to_regclass('public.orders') is null
     or to_regclass('public.community_order_lines') is null
     or to_regprocedure('public.is_publication_admin()') is null
     or to_regprocedure('public.freo_confirm_paid_order(bigint,text,numeric)') is null
     or to_regprocedure('private.reward_community_sale()') is null then
    raise exception 'Aplique antes as migrações de Créditos Freo e de criadores';
  end if;
  if to_regclass('public.order_dedication_cards') is not null then
    raise exception 'A tabela de cartões já existe; confira o diagnóstico antes de executar novamente';
  end if;
end $$;

create table public.order_dedication_cards (
  id uuid primary key default gen_random_uuid(),
  order_id bigint not null unique references public.orders(id) on delete cascade,
  unit_price_cents integer not null check (unit_price_cents > 0),
  quantity integer not null default 1 check (quantity = 1),
  recipient text not null default '' check (char_length(recipient) <= 28),
  message text not null check (char_length(message) between 1 and 140 and btrim(message) <> ''),
  signature text not null default '' check (char_length(signature) <= 36),
  template_version text not null default 'manto-10x15-v1',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  printed_at timestamptz,
  print_count integer not null default 0 check (print_count >= 0),
  packed_at timestamptz,
  check (packed_at is null or printed_at is not null)
);
comment on table public.order_dedication_cards is
  'Conteúdo privado: somente quem comprou e a administração podem ler. Escrita apenas pelas funções do servidor.';
alter table public.order_dedication_cards enable row level security;
revoke all on public.order_dedication_cards from public, anon, authenticated, service_role;
grant select on public.order_dedication_cards to authenticated, service_role;
create policy order_dedication_cards_read on public.order_dedication_cards for select to authenticated
  using (public.is_publication_admin() or exists (
    select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())
  ));

-- Confirma o cartão em um pedido pendente. O acréscimo entra no total uma única
-- vez; uma nova chamada apenas substitui o texto. O preço nunca vem do navegador.
create function public.attach_order_dedication(
  p_order_id bigint, p_user_id uuid, p_recipient text, p_message text, p_signature text
) returns numeric language plpgsql security definer set search_path = '' as $$
declare
  v_price constant integer := 700;
  v_order public.orders%rowtype;
  v_recipient text := normalize(btrim(coalesce(p_recipient,'')), NFC);
  v_message text := normalize(btrim(replace(coalesce(p_message,''), E'\r\n', E'\n'), E' \n\t'), NFC);
  v_signature text := normalize(btrim(coalesce(p_signature,'')), NFC);
begin
  if current_setting('role',true) <> 'service_role' then
    raise exception 'Cartão disponível somente ao servidor' using errcode='42501';
  end if;
  if v_message = '' then raise exception 'Escreva a dedicatória para incluir o cartão'; end if;
  if char_length(v_message) > 140 then raise exception 'A dedicatória aceita até 140 caracteres'; end if;
  if char_length(v_recipient) > 28 then raise exception 'O nome de quem recebe aceita até 28 caracteres'; end if;
  if char_length(v_signature) > 36 then raise exception 'A assinatura aceita até 36 caracteres'; end if;

  select * into v_order from public.orders where id=p_order_id for update;
  if not found or v_order.user_id is distinct from p_user_id
     or lower(btrim(v_order.status)) <> 'pendente' or v_order.freo_verified_paid_amount is not null
     or nullif(btrim(v_order.payment_id),'') is not null then
    raise exception 'Pedido indisponível para receber o cartão' using errcode='42501';
  end if;
  if v_order.is_b2b or v_order.is_digital or jsonb_typeof(v_order.items) <> 'array'
     or not exists (
       select 1 from jsonb_array_elements(v_order.items) i
       join public.products p on p.id = case when i->>'product_id' ~ '^[0-9]{1,18}$' then (i->>'product_id')::bigint end
       where p.category = 'religioso' and p.is_active is true
         and coalesce(i->>'custom_product','false') <> 'true'
     ) then
    raise exception 'O cartão acompanha apenas peças da linha religiosa';
  end if;

  if exists (select 1 from public.order_dedication_cards where order_id=p_order_id) then
    update public.order_dedication_cards
      set recipient=v_recipient, message=v_message, signature=v_signature, updated_at=now()
      where order_id=p_order_id;
    return v_order.total;
  end if;
  if v_order.freo_credits_used <> 0 then
    raise exception 'Inclua o cartão antes de usar Créditos Freo';
  end if;
  insert into public.order_dedication_cards(order_id,unit_price_cents,recipient,message,signature)
    values(p_order_id,v_price,v_recipient,v_message,v_signature);
  update public.orders set total = total + v_price::numeric/100 where id=p_order_id
    returning total into v_order.total;
  return v_order.total;
end $$;
revoke all on function public.attach_order_dedication(bigint,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.attach_order_dedication(bigint,uuid,text,text,text) to service_role;

-- Preparação: somente pedidos com pagamento verificado. Reimprimir não cobra.
create function public.mark_dedication_card(p_order_id bigint, p_step text)
returns public.order_dedication_cards language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_card public.order_dedication_cards%rowtype;
begin
  if not public.is_publication_admin() then
    raise exception 'Acesso restrito à administração' using errcode='42501';
  end if;
  if p_step is null or p_step not in ('printed','packed') then raise exception 'Etapa inválida'; end if;
  select * into v_order from public.orders where id=p_order_id;
  if not found or v_order.freo_verified_paid_amount is null
     or lower(btrim(v_order.status)) in ('pendente','cancelado') then
    raise exception 'O pagamento deste pedido ainda não foi confirmado';
  end if;
  select * into v_card from public.order_dedication_cards where order_id=p_order_id for update;
  if not found then raise exception 'Este pedido não inclui cartão'; end if;
  if p_step = 'packed' and v_card.printed_at is null then
    raise exception 'Imprima o cartão antes de marcar como embalado';
  end if;
  update public.order_dedication_cards set
    printed_at = case when p_step='printed' then coalesce(printed_at,now()) else printed_at end,
    print_count = print_count + case when p_step='printed' then 1 else 0 end,
    packed_at = case when p_step='packed' then coalesce(packed_at,now()) else packed_at end
    where order_id=p_order_id returning * into v_card;
  return v_card;
end $$;
revoke all on function public.mark_dedication_card(bigint,text) from public, anon, authenticated;
grant execute on function public.mark_dedication_card(bigint,text) to authenticated;

-- A recompensa de criadores divide o valor pago entre itens e frete. O cartão
-- passa a fazer parte dessa base; sem isso, um pedido com cartão e uma peça da
-- comunidade seria recusado na confirmação do pagamento.
create or replace function private.reward_community_sale() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_line public.community_order_lines; v_paid_cents bigint; v_base_cents bigint;
  v_line_cents bigint; v_award integer; v_paid numeric(12,2);
begin
  if new.community_prepared and new.freo_rewards_eligible
     and new.freo_verified_paid_amount is not null and old.freo_verified_paid_amount is null
     and lower(btrim(new.status)) in ('pago','producao','enviado','entregue') then
    v_paid_cents := round(new.freo_verified_paid_amount*100)::bigint;
    v_base_cents := round((new.community_subtotal+coalesce(new.frete_valor,0))*100)::bigint
      + coalesce((select c.unit_price_cents*c.quantity from public.order_dedication_cards c where c.order_id=new.id),0);
    if v_base_cents<=0 or v_paid_cents<0 or v_paid_cents>v_base_cents then
      raise exception 'Base da recompensa do criador inválida';
    end if;
    for v_line in select * from public.community_order_lines where order_id=new.id order by product_id loop
      v_line_cents := floor(v_paid_cents*round(v_line.gross_amount*100)::bigint::numeric/v_base_cents)::bigint;
      v_paid := v_line_cents::numeric/100;
      v_award := case when v_line.creator_id=new.user_id then 0 else (floor(v_paid)*3)::integer end;
      insert into public.community_sales(order_id,product_id,creator_id,quantity,paid_product_amount,credits_awarded)
        values(new.id,v_line.product_id,v_line.creator_id,v_line.quantity,v_paid,v_award)
        on conflict do nothing;
      if found and v_award>0 then
        perform private.freo_change(v_line.creator_id,'creator_reward',new.id::text || ':' || v_line.product_id::text,v_award);
      end if;
    end loop;
  end if;
  return new;
end $$;
revoke all on function private.reward_community_sale() from public,anon,authenticated;

commit;
