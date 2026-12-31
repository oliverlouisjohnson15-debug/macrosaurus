-- Recipe pictures move out of user_state. They were inlined as base64, so every save re-sent all of
-- them. Each now sits once in a PRIVATE bucket at <user id>/<sha256>.<ext>, and the recipe holds only
-- "img:<path>". Owners can add and read their own; nothing is updated in place, because the name is
-- the content. The delete-account function clears the folder as service_role.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipe-images', 'recipe-images', false, 3145728, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do nothing;

create policy "recipe images: owner reads" on storage.objects for select to authenticated
  using (bucket_id = 'recipe-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "recipe images: owner adds" on storage.objects for insert to authenticated
  with check (bucket_id = 'recipe-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- The shared library keeps its own copy of a cover. A submission that arrives without one, or with a
-- private "img:" reference from an app that has not updated yet, must not wipe the copy it has.
create or replace function public.submit_public_recipe(p_source_url text, p_source_platform text, p_title text, p_servings integer, p_ingredients jsonb, p_steps jsonb, p_kcal numeric, p_protein numeric, p_carbs numeric, p_fat numeric, p_fiber numeric, p_private boolean, p_source_author text default null::text, p_thumbnail text default null::text, p_meal text default null::text, p_cuisine text default null::text, p_main text default null::text, p_effort text default null::text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if p_source_url is null or length(trim(p_source_url)) = 0 then return; end if;
  if coalesce(p_kcal,0) <= 0 then return; end if;
  if p_thumbnail like 'img:%' then p_thumbnail := null; end if;
  insert into public.recipe_public(submitter, source_url, source_platform, source_author, thumbnail,
    title, servings, ingredients, steps, kcal, protein, carbs, fat, fiber,
    meal, cuisine, main, effort, is_private, updated_at)
  values (auth.uid(), trim(p_source_url), nullif(p_source_platform,''), nullif(trim(coalesce(p_source_author,'')),''), nullif(p_thumbnail,''),
    coalesce(nullif(p_title,''),'Recipe'), greatest(1, coalesce(p_servings,1)),
    coalesce(p_ingredients,'[]'::jsonb), coalesce(p_steps,'[]'::jsonb),
    p_kcal, p_protein, p_carbs, p_fat, p_fiber,
    nullif(p_meal,''), nullif(p_cuisine,''), nullif(p_main,''), nullif(p_effort,''), coalesce(p_private,false), now())
  on conflict (source_url, submitter) do update set
    title=excluded.title, source_platform=excluded.source_platform, source_author=excluded.source_author,
    thumbnail=coalesce(excluded.thumbnail, recipe_public.thumbnail), servings=excluded.servings, ingredients=excluded.ingredients, steps=excluded.steps,
    kcal=excluded.kcal, protein=excluded.protein, carbs=excluded.carbs, fat=excluded.fat, fiber=excluded.fiber,
    meal=excluded.meal, cuisine=excluded.cuisine, main=excluded.main, effort=excluded.effort,
    is_private=excluded.is_private, updated_at=now();
end; $function$;
