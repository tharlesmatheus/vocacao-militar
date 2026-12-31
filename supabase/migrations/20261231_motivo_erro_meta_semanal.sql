-- =============================================================================
-- Motivo do erro + meta semanal de questões (31/12/2026)
-- 1. question_attempts.motivo: por que o aluno errou (ou acertou no chute)
-- 2. aluno_perfil.meta_semanal / avisos_meta
-- 3. resumo_meta_semanal(): barra da semana e sequência de dias (Painel)
-- 4. avisos_meta_do_dia(): quem recebe aviso no celular à noite (cron)
-- Pode rodar mais de uma vez.
-- =============================================================================

-- 1. Motivo do erro ------------------------------------------------------------
alter table public.question_attempts add column if not exists motivo text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'question_attempts_motivo_ok') then
    alter table public.question_attempts add constraint question_attempts_motivo_ok
      check (motivo is null or motivo in ('nao_sabia', 'confundi', 'desatencao', 'chute'));
  end if;
end $$;

-- Marca o motivo na tentativa mais recente (últimas 24 h) do aluno nessa questão.
-- security definer: não depende de política de UPDATE em question_attempts; só
-- mexe em linhas do próprio auth.uid().
create or replace function public.marcar_motivo(p_questao uuid, p_motivo text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_n integer;
begin
  if v_uid is null then
    raise exception 'Faça login novamente.';
  end if;
  if p_motivo is not null and p_motivo not in ('nao_sabia', 'confundi', 'desatencao', 'chute') then
    raise exception 'Motivo inválido.';
  end if;

  update public.question_attempts a
     set motivo = p_motivo
   where a.ctid = (
          select b.ctid
            from public.question_attempts b
           where b.user_id = v_uid
             and b.questao_id = p_questao
             and b.created_at > now() - interval '1 day'
           order by b.created_at desc
           limit 1);
  get diagnostics v_n = row_count;
  return case when v_n > 0 then p_motivo end;
end $$;

-- Pontos perdidos por disciplina e motivo (erros + acertos no chute) no período.
create or replace function public.motivos_resumo(p_inicio timestamptz default null, p_fim timestamptz default null)
returns table (disciplina text, motivo text, total bigint)
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(q.disciplina), ''), 'Sem disciplina') as disciplina,
         coalesce(a.motivo, 'sem_motivo') as motivo,
         count(*) as total
    from public.question_attempts a
    left join public.questoes q on q.id = a.questao_id
   where a.user_id = auth.uid()
     and (a.resultado = 'ERRO' or a.motivo = 'chute')
     and (p_inicio is null or a.created_at >= p_inicio)
     and (p_fim is null or a.created_at < p_fim)
   group by 1, 2;
$$;

-- 2. Meta semanal ----------------------------------------------------------------
alter table public.aluno_perfil add column if not exists meta_semanal integer not null default 500;
alter table public.aluno_perfil add column if not exists avisos_meta boolean not null default true;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'aluno_perfil_meta_semanal_ok') then
    alter table public.aluno_perfil add constraint aluno_perfil_meta_semanal_ok
      check (meta_semanal between 50 and 5000);
  end if;
end $$;

-- 3. Resumo da semana (segunda a domingo, horário de Brasília) e sequência ---------
-- Sequência: dias seguidos com pelo menos 1 questão. Um dia sem estudo por semana
-- é "folga" e não quebra a sequência. Hoje sem estudo ainda não quebra (o dia não acabou).
create or replace function public.resumo_meta_semanal()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid    uuid := auth.uid();
  tz       constant text := 'America/Sao_Paulo';
  v_hoje   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_inicio date := date_trunc('week', (now() at time zone 'America/Sao_Paulo'))::date;
  v_meta   integer;
  v_avisos boolean;
  v_feitas integer;
  v_acertos integer;
  v_dias   integer;
  v_qhoje  integer;
  v_dias_estudo date[];
  d        date;
  v_seq    integer := 0;
  v_folga  date := null;
begin
  if v_uid is null then
    return null;
  end if;

  select p.meta_semanal, p.avisos_meta into v_meta, v_avisos
    from public.aluno_perfil p where p.user_id = v_uid;
  v_meta := coalesce(v_meta, 500);
  v_avisos := coalesce(v_avisos, true);

  select count(*),
         count(*) filter (where a.resultado = 'ACERTO'),
         count(distinct (a.created_at at time zone tz)::date)
    into v_feitas, v_acertos, v_dias
    from public.question_attempts a
   where a.user_id = v_uid
     and a.created_at >= (v_inicio::timestamp at time zone tz);

  select count(*) into v_qhoje
    from public.question_attempts a
   where a.user_id = v_uid
     and a.created_at >= (v_hoje::timestamp at time zone tz);

  select coalesce(array_agg(distinct (a.created_at at time zone tz)::date), '{}')
    into v_dias_estudo
    from public.question_attempts a
   where a.user_id = v_uid
     and a.created_at >= ((v_hoje - 400)::timestamp at time zone tz);

  d := case when v_qhoje > 0 then v_hoje else v_hoje - 1 end;
  while d > v_hoje - 400 loop
    if d = any (v_dias_estudo) then
      v_seq := v_seq + 1;
    elsif v_folga is distinct from date_trunc('week', d)::date then
      v_folga := date_trunc('week', d)::date;  -- folga da semana: não conta, não quebra
    else
      exit;
    end if;
    d := d - 1;
  end loop;

  return jsonb_build_object(
    'meta', v_meta,
    'avisos', v_avisos,
    'feitas', v_feitas,
    'acertos', v_acertos,
    'hoje', v_qhoje,
    'dias_semana', v_dias,
    'dia_semana', extract(isodow from v_hoje)::int,  -- 1 = segunda ... 7 = domingo
    'sequencia', v_seq
  );
end $$;

-- 4. Avisos da noite (só para a rota de cron, com service_role) ---------------------
-- sem_estudo: não fez nenhuma questão hoje.
-- atrasado: quarta a sábado, abaixo de 85% do ritmo esperado da semana.
create or replace function public.avisos_meta_do_dia()
returns table (user_id uuid, tipo text, feitas bigint, meta integer, dias_restantes integer)
language sql stable security definer set search_path = public as $$
  with base as (
    select p.user_id,
           coalesce(p.meta_semanal, 500) as meta,
           (now() at time zone 'America/Sao_Paulo')::date as hoje
      from public.aluno_perfil p
     where coalesce(p.avisos_meta, true)
       and exists (select 1 from public.push_inscricoes s where s.user_id = p.user_id)
  ), calc as (
    select b.user_id, b.meta,
           extract(isodow from b.hoje)::int as dow,
           (select count(*) from public.question_attempts a
             where a.user_id = b.user_id
               and a.created_at >= (date_trunc('week', b.hoje)::timestamp at time zone 'America/Sao_Paulo')) as feitas,
           (select count(*) from public.question_attempts a
             where a.user_id = b.user_id
               and a.created_at >= (b.hoje::timestamp at time zone 'America/Sao_Paulo')) as qhoje
      from base b
  )
  select c.user_id,
         case when c.qhoje = 0 then 'sem_estudo' else 'atrasado' end,
         c.feitas, c.meta, 7 - c.dow
    from calc c
   where c.qhoje = 0
      or (c.dow between 3 and 6 and c.feitas < c.meta and c.feitas < c.meta * c.dow / 7.0 * 0.85);
$$;

revoke execute on function public.marcar_motivo(uuid, text) from public, anon;
revoke execute on function public.motivos_resumo(timestamptz, timestamptz) from public, anon;
revoke execute on function public.resumo_meta_semanal() from public, anon;
revoke execute on function public.avisos_meta_do_dia() from public, anon, authenticated;
grant execute on function public.marcar_motivo(uuid, text) to authenticated;
grant execute on function public.motivos_resumo(timestamptz, timestamptz) to authenticated;
grant execute on function public.resumo_meta_semanal() to authenticated;
grant execute on function public.avisos_meta_do_dia() to service_role;
