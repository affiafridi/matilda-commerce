-- TEST DATA, local development only. Never run against a real shop.
-- Gives Matilda Flower made-up delivery times, fees, opening hours, stock and cash on delivery so
-- checkout can be tried. The owner replaces all of it with real values in the admin.
-- Run once:
--   docker exec -i matilda-postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < apps/api/scripts/dev-test-delivery.sql
-- To remove: delete this market's rows from payment_config, zone_charge, delivery_slot,
-- delivery_method(+translation), the zone coded test-other, branch_hours and stock_level.
begin;
create temp table f on commit drop as
  select m.id as market, m.brand_id as brand, m.country_id as country,
    (select id from branch where code = 'al-quoz') as branch,
    (select id from delivery_zone z where z.market_id = m.id and z.code = 'dubai') as dubai
  from market m join brand b on b.id = m.brand_id
  where b.slug = 'matilda-flower' and m.code = 'ae';

insert into delivery_zone (id, brand_id, market_id, code, sort_order)
  select gen_random_uuid(), brand, market, 'test-other', 1 from f;
insert into delivery_zone_translation (zone_id, brand_id, language, name)
  select z.id, f.brand, l.language, l.name from f
  join delivery_zone z on z.market_id = f.market and z.code = 'test-other',
  (values ('en', 'Other emirates (test)'), ('ar', 'إمارات أخرى (تجريبي)')) l(language, name);
insert into delivery_zone_area (zone_id, brand_id, market_id, area_id)
  select z.id, f.brand, f.market, a.id from f
  join delivery_zone z on z.market_id = f.market and z.code = 'test-other'
  join delivery_area a on a.country_id = f.country and a.code in ('abu-dhabi', 'sharjah', 'ajman');
insert into branch_zone (brand_id, branch_id, zone_id, priority)
  select f.brand, f.branch, z.id, 0 from f
  join delivery_zone z on z.market_id = f.market and z.code = 'test-other';

insert into delivery_method (id, brand_id, market_id, kind, code, sort_order)
  select gen_random_uuid(), brand, market, k.kind::"DeliveryMethodKind", k.code, k.n from f,
  (values ('SAME_DAY', 'test-same-day', 0), ('NEXT_DAY', 'test-next-day', 1), ('SCHEDULED', 'test-scheduled', 2)) k(kind, code, n);
insert into delivery_method_translation (method_id, brand_id, language, name)
  select d.id, f.brand, l.language, l.name from f
  join delivery_method d on d.market_id = f.market,
  (values ('en', 'Delivery (test)'), ('ar', 'توصيل (تجريبي)')) l(language, name);
insert into zone_charge (id, brand_id, market_id, zone_id, method_id, currency_code, fee_minor)
  select gen_random_uuid(), f.brand, f.market, z.id, d.id, 'AED', case z.code when 'dubai' then 2500 else 4500 end
  from f join delivery_zone z on z.market_id = f.market join delivery_method d on d.market_id = f.market;

insert into branch_hours (id, brand_id, branch_id, weekday, start_time, end_time)
  select gen_random_uuid(), brand, branch, day, '07:00', '23:30' from f, generate_series(0, 6) day;
insert into delivery_slot (id, brand_id, market_id, branch_id, weekday, start_time, end_time, capacity, cutoff_time, methods)
  select gen_random_uuid(), brand, market, branch, day, s.a::time, s.b::time, 50, s.a::time - interval '2 hours',
    '{SAME_DAY,NEXT_DAY,SCHEDULED}'::"DeliveryMethodKind"[]
  from f, generate_series(0, 6) day,
  (values ('09:00', '11:00'), ('11:00', '13:00'), ('13:00', '15:00'), ('15:00', '17:00'),
          ('17:00', '19:00'), ('19:00', '21:00'), ('21:00', '23:30')) s(a, b);

insert into stock_level (id, brand_id, branch_id, product_id, variation_id, on_hand, updated_at)
  select gen_random_uuid(), f.brand, f.branch, p.id, v.id, 100, now() from f
  join product p on p.brand_id = f.brand and p.status = 'PUBLISHED' and p.deleted_at is null
  left join variation v on v.product_id = p.id and v.deleted_at is null
  where p.type <> 'BUNDLE' and (p.type <> 'VARIABLE' or v.id is not null);

insert into payment_config (id, brand_id, market_id, provider, version, display_name, enabled_methods, test_mode, cod_zone_ids)
  select gen_random_uuid(), f.brand, f.market, 'COD', 1,
    '{"en": "Cash on delivery", "ar": "الدفع عند الاستلام"}'::jsonb, '{}', true,
    (select array_agg(id) from delivery_zone where market_id = f.market)
  from f;
commit;
