-- Jōyō — schema, grants and row-level security.
-- Catalog tables are read-only for clients; user tables are owner-only and
-- always take the owner from auth.uid(), never from a client-supplied user id.

-- ---------------------------------------------------------------------------
-- Catalog (read-only reference data; rows are inserted by the next migration)
-- ---------------------------------------------------------------------------

create table public.kanji (
  id text primary key,
  grade smallint not null check (grade in (1, 2, 3, 4, 5, 6, 8)),
  stroke_count smallint not null check (stroke_count > 0),
  radical_number smallint not null check (radical_number between 1 and 214),
  radical_form text not null,
  radical_name_es text not null,
  onyomi text[] not null default '{}'::text[],
  kunyomi text[] not null default '{}'::text[],
  primary_reading text not null,
  primary_romaji text not null,
  secondary_romaji text[] not null default '{}'::text[],
  accepted_romaji text[] not null,
  meanings_es text[] not null,
  jlpt text check (jlpt in ('N1', 'N2', 'N3', 'N4', 'N5')),
  freq_kanjidic integer check (freq_kanjidic > 0),
  freq_aozora integer check (freq_aozora > 0),
  freq_news integer check (freq_news > 0),
  freq_wikipedia integer check (freq_wikipedia > 0),
  check (char_length(id) = 1),
  check (cardinality(accepted_romaji) > 0),
  check (cardinality(meanings_es) > 0)
);

create table public.vocabulary (
  id text primary key,
  ent_seq integer not null unique check (ent_seq > 0),
  reading_kana text not null,
  primary_romaji text not null,
  accepted_romaji text[] not null check (cardinality(accepted_romaji) > 0),
  meanings_es text[] not null check (cardinality(meanings_es) > 0),
  tags text[] not null default '{}'::text[],
  check (char_length(id) >= 2)
);

create table public.kanji_vocabulary (
  kanji_id text not null references public.kanji (id) on delete cascade,
  vocabulary_id text not null references public.vocabulary (id) on delete cascade,
  sort_order smallint not null check (sort_order between 1 and 3),
  primary key (kanji_id, vocabulary_id),
  unique (kanji_id, sort_order)
);

create table public.kanji_tags (
  kanji_id text not null references public.kanji (id) on delete cascade,
  tag text not null check (tag in ('tourism', 'final-fantasy-vi')),
  provenance text not null check (length(provenance) > 0),
  sort_order integer not null check (sort_order > 0),
  primary key (kanji_id, tag)
);
-- Order is meaningful within a tag (e.g. the order supplied by an importer),
-- so two tags of the same kanji may share the same order number.
create index kanji_tags_tag_order_idx on public.kanji_tags (tag, sort_order);

create table public.kana (
  id text primary key,
  script text not null check (script in ('hiragana', 'katakana')),
  kana text not null,
  romaji text not null,
  accepted_romaji text[] not null check (cardinality(accepted_romaji) > 0),
  kana_group text not null check (kana_group in ('seion', 'dakuten', 'handakuten', 'yoon')),
  sort_order smallint not null check (sort_order > 0),
  unique (script, kana),
  unique (script, sort_order)
);

alter table public.kanji enable row level security;
alter table public.vocabulary enable row level security;
alter table public.kanji_vocabulary enable row level security;
alter table public.kanji_tags enable row level security;
alter table public.kana enable row level security;

-- The catalog is public reference data: read-only for both signed-out and
-- signed-in callers, with no insert/update/delete grants.
create policy "kanji_select_catalog" on public.kanji
  for select to anon, authenticated using (true);
create policy "vocabulary_select_catalog" on public.vocabulary
  for select to anon, authenticated using (true);
create policy "kanji_vocabulary_select_catalog" on public.kanji_vocabulary
  for select to anon, authenticated using (true);
create policy "kanji_tags_select_catalog" on public.kanji_tags
  for select to anon, authenticated using (true);
create policy "kana_select_catalog" on public.kana
  for select to anon, authenticated using (true);

grant select on public.kanji, public.vocabulary, public.kanji_vocabulary, public.kanji_tags, public.kana
  to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Per-user data
-- ---------------------------------------------------------------------------

create table public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default auth.uid(),
  mode text not null check (mode in ('repaso', 'nuevos', 'kana', 'libre')),
  item_type text not null check (item_type in ('kanji', 'vocab', 'kana', 'mixto')),
  status text not null default 'en_curso' check (status in ('en_curso', 'completada', 'abandonada')),
  planned_seconds integer not null default 60 check (planned_seconds between 15 and 600),
  elapsed_seconds integer not null default 0 check (elapsed_seconds >= 0),
  remaining_seconds integer not null default 60 check (remaining_seconds >= 0),
  total_answers integer not null default 0 check (total_answers >= 0),
  correct_answers integer not null default 0 check (correct_answers >= 0),
  wrong_answers integer not null default 0 check (wrong_answers >= 0),
  unique_items integer not null default 0 check (unique_items >= 0),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  check (correct_answers + wrong_answers = total_answers),
  check (ended_at is null or ended_at >= started_at)
);

create table public.user_progress (
  user_id text not null default auth.uid(),
  item_type text not null check (item_type in ('kanji', 'vocab', 'kana')),
  item_id text not null,
  due timestamptz,
  stability double precision not null default 0 check (stability >= 0),
  difficulty double precision not null default 0 check (difficulty >= 0),
  elapsed_days double precision not null default 0 check (elapsed_days >= 0),
  scheduled_days double precision not null default 0 check (scheduled_days >= 0),
  learning_steps integer not null default 0 check (learning_steps >= 0),
  reps integer not null default 0 check (reps >= 0),
  lapses integer not null default 0 check (lapses >= 0),
  state smallint not null default 0 check (state between 0 and 3),
  last_review timestamptz,
  correct_count integer not null default 0 check (correct_count >= 0),
  wrong_count integer not null default 0 check (wrong_count >= 0),
  last_response_ms integer check (last_response_ms >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, item_type, item_id)
);

create table public.review_logs (
  id bigint generated always as identity primary key,
  user_id text not null default auth.uid(),
  session_id uuid not null references public.game_sessions (id) on delete cascade,
  item_type text not null check (item_type in ('kanji', 'vocab', 'kana')),
  item_id text not null,
  prompt text not null,
  expected text not null,
  submitted text not null default '',
  correct boolean not null,
  counted_for_fsrs boolean not null default false,
  rating smallint check (rating in (1, 3)),
  response_ms integer not null check (response_ms >= 0),
  created_at timestamptz not null default now(),
  check (counted_for_fsrs = (rating is not null))
);

-- At most one FSRS-counted attempt per user, session and element. Every other
-- attempt is still logged, with counted_for_fsrs = false.
create unique index review_logs_counted_once_idx
  on public.review_logs (user_id, session_id, item_type, item_id)
  where counted_for_fsrs;

create index user_progress_due_idx on public.user_progress (user_id, due);
create index game_sessions_user_started_idx on public.game_sessions (user_id, started_at desc);
create index review_logs_user_created_idx on public.review_logs (user_id, created_at desc);
create index review_logs_user_session_idx on public.review_logs (user_id, session_id);

alter table public.game_sessions enable row level security;
alter table public.user_progress enable row level security;
alter table public.review_logs enable row level security;

-- game_sessions: owner can read, start and update (finish) their sessions.
create policy "game_sessions_select_own" on public.game_sessions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "game_sessions_insert_own" on public.game_sessions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "game_sessions_update_own" on public.game_sessions
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant select, insert, update on public.game_sessions to authenticated;

-- user_progress: owner can read, create and update their own rows.
create policy "user_progress_select_own" on public.user_progress
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "user_progress_insert_own" on public.user_progress
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "user_progress_update_own" on public.user_progress
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant select, insert, update on public.user_progress to authenticated;

-- review_logs: append-only for the owner.
create policy "review_logs_select_own" on public.review_logs
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "review_logs_insert_own" on public.review_logs
  for insert to authenticated with check ((select auth.uid()) = user_id);
grant select, insert on public.review_logs to authenticated;

-- Signed-out visitors have no access to per-user tables (no grants, no policies).
revoke all on public.game_sessions, public.user_progress, public.review_logs from anon;

-- ---------------------------------------------------------------------------
-- record_attempt: log one attempt and, only for the first attempt on an
-- element in a session, update its FSRS progress row. Runs as the caller
-- (security invoker) so grants and RLS apply to every statement.
-- ---------------------------------------------------------------------------

create function public.record_attempt(
  p_session_id uuid,
  p_item_type text,
  p_item_id text,
  p_prompt text,
  p_expected text,
  p_submitted text,
  p_correct boolean,
  p_response_ms integer,
  p_due timestamptz,
  p_stability double precision,
  p_difficulty double precision,
  p_elapsed_days double precision,
  p_scheduled_days double precision,
  p_learning_steps integer,
  p_reps integer,
  p_lapses integer,
  p_state smallint,
  p_last_review timestamptz
)
returns table (log_id bigint, counted boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid text := (select auth.uid());
  v_counted boolean;
  v_log_id bigint;
  v_correct boolean := coalesce(p_correct, false);
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_item_type is null or p_item_type not in ('kanji', 'vocab', 'kana') then
    raise exception 'invalid item type' using errcode = '22023';
  end if;
  if p_response_ms is null or p_response_ms < 0 then
    raise exception 'invalid response time' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.game_sessions s
    where s.id = p_session_id and s.user_id = v_uid
  ) then
    raise exception 'game session not found' using errcode = 'P0002';
  end if;

  select not exists (
    select 1 from public.review_logs l
    where l.user_id = v_uid
      and l.session_id = p_session_id
      and l.item_type = p_item_type
      and l.item_id = p_item_id
      and l.counted_for_fsrs
  ) into v_counted;

  insert into public.review_logs (
    user_id, session_id, item_type, item_id, prompt, expected, submitted,
    correct, counted_for_fsrs, rating, response_ms
  ) values (
    v_uid, p_session_id, p_item_type, p_item_id, coalesce(p_prompt, ''),
    coalesce(p_expected, ''), coalesce(p_submitted, ''), v_correct, v_counted,
    case when v_counted then (case when v_correct then 3 else 1 end) end,
    p_response_ms
  )
  returning id into v_log_id;

  if v_counted then
    insert into public.user_progress (
      user_id, item_type, item_id, due, stability, difficulty, elapsed_days,
      scheduled_days, learning_steps, reps, lapses, state, last_review,
      correct_count, wrong_count, last_response_ms
    ) values (
      v_uid, p_item_type, p_item_id, p_due, coalesce(p_stability, 0),
      coalesce(p_difficulty, 0), coalesce(p_elapsed_days, 0),
      coalesce(p_scheduled_days, 0), coalesce(p_learning_steps, 0),
      coalesce(p_reps, 0), coalesce(p_lapses, 0), coalesce(p_state, 0),
      p_last_review,
      case when v_correct then 1 else 0 end,
      case when v_correct then 0 else 1 end,
      p_response_ms
    )
    on conflict (user_id, item_type, item_id) do update set
      due = excluded.due,
      stability = excluded.stability,
      difficulty = excluded.difficulty,
      elapsed_days = excluded.elapsed_days,
      scheduled_days = excluded.scheduled_days,
      learning_steps = excluded.learning_steps,
      reps = excluded.reps,
      lapses = excluded.lapses,
      state = excluded.state,
      last_review = excluded.last_review,
      correct_count = public.user_progress.correct_count + excluded.correct_count,
      wrong_count = public.user_progress.wrong_count + excluded.wrong_count,
      last_response_ms = excluded.last_response_ms,
      updated_at = now();
  end if;

  return query select v_log_id, v_counted;
end;
$$;

revoke all on function public.record_attempt(
  uuid, text, text, text, text, text, boolean, integer, timestamptz,
  double precision, double precision, double precision, double precision,
  integer, integer, integer, smallint, timestamptz
) from public;
grant execute on function public.record_attempt(
  uuid, text, text, text, text, text, boolean, integer, timestamptz,
  double precision, double precision, double precision, double precision,
  integer, integer, integer, smallint, timestamptz
) to authenticated;
