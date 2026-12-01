insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'marble-appearances',
  'marble-appearances',
  false,
  204800,
  array['image/webp', 'image/jpeg', 'image/png']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users read their own marble appearance" on storage.objects;
create policy "Users read their own marble appearance"
on storage.objects for select to authenticated
using (
  bucket_id = 'marble-appearances'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "Users upload their own marble appearance" on storage.objects;
create policy "Users upload their own marble appearance"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'marble-appearances'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "Users update their own marble appearance" on storage.objects;
create policy "Users update their own marble appearance"
on storage.objects for update to authenticated
using (
  bucket_id = 'marble-appearances'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'marble-appearances'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "Users delete their own marble appearance" on storage.objects;
create policy "Users delete their own marble appearance"
on storage.objects for delete to authenticated
using (
  bucket_id = 'marble-appearances'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
