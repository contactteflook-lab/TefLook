begin;

create function public.teflook_confirm_cod_whatsapp(
  sender_phone text, order_ref text, inbound_id text, received_at timestamptz,
  explicit_reference boolean
)
returns jsonb language plpgsql set search_path = '' as $$
declare
  target public.orders%rowtype;
  phone_mismatch boolean;
begin
  if sender_phone is null or public.teflook_cod_mobile(sender_phone) is distinct from sender_phone then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(sender_phone, 0));

  -- A retried webhook acknowledges the original order without changing it again.
  select o.* into target from public.orders o
  where o.cod_confirmation_message_id = inbound_id;
  if found then
    return jsonb_build_object(
      'order_id', target.id,
      'phone_mismatch', public.teflook_cod_mobile(target.customer_phone) is distinct from sender_phone
    );
  end if;

  select o.* into target from public.orders o
  where (order_ref is null or o.id = order_ref)
    and ((explicit_reference and order_ref is not null)
      or public.teflook_cod_mobile(o.customer_phone) = sender_phone)
    and o.created_at < date_trunc('second', received_at) + interval '1 second'
    and ((o.status = 'pending' and o.confirmation_status in ('pending', 'needs_review'))
      or (order_ref is not null and o.status in ('confirmed', 'preparing', 'shipped', 'delivered')))
  order by o.created_at desc, o.id desc limit 1 for update;

  if not found then return null; end if;
  phone_mismatch := public.teflook_cod_mobile(target.customer_phone) is distinct from sender_phone;
  if target.status = 'pending' then
    if target.whatsapp_status in ('awaiting_modification', 'awaiting_reconfirm') then return null; end if;

    update public.orders set status = 'confirmed', confirmation_status = 'confirmed',
      whatsapp_status = 'confirmed_wa', whatsapp_responded_at = received_at,
      cod_confirmation_message_id = inbound_id,
      risk_level = case when phone_mismatch and target.risk_level = 'low' then 'medium' else target.risk_level end,
      notes = case when phone_mismatch then concat_ws(E'\n', nullif(target.notes, ''),
        format('Confirmée via WhatsApp +%s, différent du tél commande %s', sender_phone,
          coalesce(nullif(btrim(target.customer_phone), ''), 'non renseigné')))
        else target.notes end
    where id = target.id;
  end if;

  return jsonb_build_object('order_id', target.id, 'phone_mismatch', phone_mismatch);
end;
$$;

revoke all on function public.teflook_confirm_cod_whatsapp(text, text, text, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.teflook_confirm_cod_whatsapp(text, text, text, timestamptz, boolean) to service_role;

-- Keep the phone-matched contract for callers using the original signature.
create or replace function public.teflook_confirm_cod_whatsapp(
  sender_phone text, order_ref text, inbound_id text, received_at timestamptz
)
returns text language sql set search_path = '' as $$
  select public.teflook_confirm_cod_whatsapp(sender_phone, order_ref, inbound_id, received_at, false) ->> 'order_id';
$$;

commit;
