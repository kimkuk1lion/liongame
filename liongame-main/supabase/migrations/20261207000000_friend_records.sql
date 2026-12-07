-- 친구 기록 보기: 친구로 등록된 상대의 판수·승수·최고 점수만 읽을 수 있게 하는 함수.
-- 기록은 auth.users 의 user_metadata.player_records 에 저장되어 있으므로
-- security definer 함수로 친구 관계를 확인한 뒤 그 값만 돌려준다.
create or replace function public.get_friend_records(p_friend_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_records jsonb;
begin
  if v_user_id is null then raise exception '로그인이 필요합니다.'; end if;
  if not exists (
    select 1 from public.friendships
    where user_id = v_user_id and friend_id = p_friend_id
  ) then raise exception '친구로 등록된 사람의 기록만 볼 수 있습니다.'; end if;
  select coalesce(u.raw_user_meta_data->'player_records', '{}'::jsonb)
    into v_records
    from auth.users u
    where u.id = p_friend_id;
  return coalesce(v_records, '{}'::jsonb);
end;
$$;

revoke execute on function public.get_friend_records(uuid) from public, anon;
grant execute on function public.get_friend_records(uuid) to authenticated;
