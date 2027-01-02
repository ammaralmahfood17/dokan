-- Demo store for performance measurement. Kept on purpose (owner asked).
do $$
declare
  v_new uuid := gen_random_uuid();
  v_src projects;
  v_cat uuid;
  cats text[] := array['مشروبات ساخنة','مشروبات باردة','شاي','حلويات','سندويشات','وجبات خفيفة','قهوة مختصة','إضافات'];
  items text[][] := array[
    ['شاي كرك','قهوة عربية','إسبريسو مزدوج','كابتشينو','لاتيه'],
    ['آيس لاتيه','موهيتو نعناع','عصير برتقال طازج','ليمون بالنعناع','آيس كرك'],
    ['شاي أحمر','شاي أخضر','شاي بالنعناع','شاي زعفران','شاي بالحليب'],
    ['كيك شوكولاتة','تشيز كيك','كنافة بالجبن','مهلبية الفستق','بقلاوة'],
    ['سندويش دجاج','سندويش حلوم','سندويش تونة','سندويش بيض','سندويش جبن'],
    ['بطاطا مقلية','ناجتس دجاج','سمبوسة','فطائر جبن','معجنات مشكلة'],
    ['V60','كولد برو','فلات وايت','موكا','ماكياتو'],
    ['حليب إضافي','شوت إسبريسو','كريمة مخفوقة','صوص كراميل','نعناع إضافي']
  ];
  i int; j int;
begin
  select * into v_src from projects where slug = 'estikana';
  v_src.id := v_new;
  v_src.slug := 'demo';
  v_src.name := 'دكان تجريبي';
  v_src.created_at := now();
  insert into projects select (v_src).*;

  for i in 1..8 loop
    insert into categories (project_id, name, sort_order) values (v_new, cats[i], i) returning id into v_cat;
    for j in 1..5 loop
      insert into products (project_id, category_id, name, price, description, image_url, is_available, sort_order)
      values (
        v_new, v_cat, items[i][j],
        (100 + i * 55 + j * 35)::numeric / 100,
        'صنف تجريبي لقياس الأداء — يبقى هذا المتجر للتجربة.',
        null, true, j
      );
    end loop;
  end loop;

  -- Photos are per dish. The old loop rotated 8 files across 40 items, so «إسبريسو مزدوج» got
  -- a water bottle and «قهوة عربية» a bag of nuts (critique 2027-01-02, F22). Only items with a
  -- photo that actually shows the dish get one; the rest fall back to the card's icon tile.
  update products set image_url = null where project_id = v_new;
  update products p set image_url = m.url
  from (values
    ('شاي كرك', 'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1795882679545-gqdha9.webp'),
    ('قهوة عربية', 'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1796134753466-mgeocq.webp'),
    ('آيس كرك', 'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1795972783240-pr36vl.webp'),
    ('شاي أحمر', 'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1795882126694-z9e2bp.webp'),
    ('كيك شوكولاتة', 'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1796312580144-axzc53.webp'),
    ('مهلبية الفستق', 'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1795971544346-cjmcgl.webp'),
    ('سمبوسة', 'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1796315512672-e3e5gj.webp'),
    ('V60', 'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1795972410743-epzngh.webp')
  ) as m(name, url)
  where p.project_id = v_new and p.name = m.name;

  insert into tables (project_id, number, slug, is_active) values (v_new, 1, 'table-1', true);
  insert into tables (project_id, number, slug, is_active) values (v_new, 2, 'table-2', true);

  raise notice 'demo project id: %', v_new;
end $$;
