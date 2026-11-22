insert into storage.buckets (id, name, public, file_size_limit)
values ('datasets', 'datasets', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create policy "Read own datasets" on storage.objects
for select to authenticated using (
  bucket_id = 'datasets' and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "Upload own datasets" on storage.objects
for insert to authenticated with check (
  bucket_id = 'datasets' and (storage.foldername(name))[1] = (select auth.uid()::text)
  and lower(storage.extension(name)) = 'csv'
);
