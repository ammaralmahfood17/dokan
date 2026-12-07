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
  imgs text[] := array[
    'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1796134765492-4jsue9.webp',
    'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1795972783240-pr36vl.webp',
    'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1796311124727-519uss.webp',
    'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1795972410743-epzngh.webp',
    'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1796145902643-cxbvlr.webp',
    'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1796143731151-0k0jfk.webp',
    'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1796134753466-mgeocq.webp',
    'https://ehbsdfnyetvszjcftaxh.supabase.co/storage/v1/object/public/product-images/9520304f-6489-4301-bd97-a5fa708246b2/products/1796315512672-e3e5gj.webp'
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
        imgs[((i * 5 + j) % 8) + 1], true, j
      );
    end loop;
  end loop;

  insert into tables (project_id, number, slug, is_active) values (v_new, 1, 'table-1', true);
  insert into tables (project_id, number, slug, is_active) values (v_new, 2, 'table-2', true);

  raise notice 'demo project id: %', v_new;
end $$;
