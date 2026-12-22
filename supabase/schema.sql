-- ที่เก็บสมุดสารบรรณแบบไม่ต้องล็อกอิน: ใครมีรหัสสมุดจึงเปิดได้
-- เบราว์เซอร์เข้ารหัสเนื้อหาก่อนส่งมา ที่นี่เห็นแต่ข้อความที่อ่านไม่ออก และเก็บเฉพาะค่าแฮชของกุญแจสมุด
create schema if not exists saraban;
revoke all on schema saraban from public, anon, authenticated;

create table saraban.books (
  id text primary key,
  created_at timestamptz not null default now()
);
create sequence saraban.seq;
create table saraban.items (
  book text not null references saraban.books (id) on delete cascade,
  path text not null,
  body text,                      -- null = ลบแล้ว
  seq bigint not null,
  primary key (book, path)
);
create index items_book_seq on saraban.items (book, seq);
alter table saraban.books enable row level security;
alter table saraban.items enable row level security;
revoke all on all tables in schema saraban from public, anon, authenticated;
revoke all on all sequences in schema saraban from public, anon, authenticated;

create function saraban.book_id(token text) returns text
language sql immutable set search_path = '' as $$
  select case when token ~ '^[0-9a-f]{64}$' then encode(sha256(convert_to(token, 'UTF8')), 'hex') end
$$;

-- สร้างสมุดใหม่ มีได้เล่มเดียว คนอื่นที่เจอหน้าเว็บจะได้มาใช้พื้นที่ไม่ได้
create function public.saraban_create(p_token text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v text := saraban.book_id(p_token);
begin
  if v is null then return false; end if;
  perform pg_advisory_xact_lock(8201);
  if exists (select 1 from saraban.books where id = v) then return true; end if;
  if (select count(*) from saraban.books) >= 1 then return false; end if;
  insert into saraban.books (id) values (v);
  return true;
end $$;

-- ของที่เปลี่ยนหลังลำดับ p_since คืน null ถ้าไม่มีสมุดนี้
create function public.saraban_pull(p_token text, p_since bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v text := saraban.book_id(p_token);
begin
  if v is null or not exists (select 1 from saraban.books where id = v) then return null; end if;
  return (
    select jsonb_build_object(
      'seq', coalesce(max(t.seq), p_since),
      'rows', coalesce(jsonb_agg(jsonb_build_array(t.path, t.body) order by t.seq), '[]'::jsonb))
    from (select i.path, i.body, i.seq from saraban.items i
          where i.book = v and i.seq > p_since order by i.seq limit 1000) t);
end $$;

-- p_rows = [[path, body หรือ null], ...] ล็อกทีละสมุด ลำดับจึงไม่สลับกันเมื่อสองเครื่องบันทึกพร้อมกัน
create function public.saraban_push(p_token text, p_rows jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v text := saraban.book_id(p_token); r jsonb;
begin
  if v is null or not exists (select 1 from saraban.books where id = v) then return false; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 or pg_column_size(p_rows) > 4000000 then
    raise exception 'too large';
  end if;
  perform pg_advisory_xact_lock(8202, hashtext(v));
  if (select count(*) from saraban.items where book = v) > 50000 then raise exception 'book full'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if r->>0 is null or r->>0 !~ '^[a-z]+(/[\w-]+){1,2}$' or length(r->>0) > 200 then raise exception 'bad path'; end if;
    insert into saraban.items (book, path, body, seq) values (v, r->>0, r->>1, nextval('saraban.seq'))
    on conflict (book, path) do update set body = excluded.body, seq = excluded.seq;
  end loop;
  return true;
end $$;

revoke all on function saraban.book_id(text) from public, anon, authenticated;
revoke all on function public.saraban_create(text), public.saraban_pull(text, bigint), public.saraban_push(text, jsonb) from public, authenticated;
grant execute on function public.saraban_create(text), public.saraban_pull(text, bigint), public.saraban_push(text, jsonb) to anon;
