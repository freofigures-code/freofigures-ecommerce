-- Somente leitura. Todos os valores devem ser true após a migração do cartão.
select jsonb_build_object(
  'rls_ativo',(select relrowsecurity from pg_class where oid='public.order_dedication_cards'::regclass),
  'cliente_nao_escreve',not has_table_privilege('authenticated','public.order_dedication_cards','INSERT')
    and not has_table_privilege('authenticated','public.order_dedication_cards','UPDATE')
    and not has_table_privilege('authenticated','public.order_dedication_cards','DELETE'),
  'visitante_nao_le',not has_table_privilege('anon','public.order_dedication_cards','SELECT'),
  'inclusao_so_no_servidor',has_function_privilege('service_role','public.attach_order_dedication(bigint,uuid,text,text,text)','EXECUTE')
    and not has_function_privilege('authenticated','public.attach_order_dedication(bigint,uuid,text,text,text)','EXECUTE')
    and not has_function_privilege('anon','public.attach_order_dedication(bigint,uuid,text,text,text)','EXECUTE'),
  'preparo_exige_login',not has_function_privilege('anon','public.mark_dedication_card(bigint,text)','EXECUTE')
) as verificacao_cartao_dedicatoria;
