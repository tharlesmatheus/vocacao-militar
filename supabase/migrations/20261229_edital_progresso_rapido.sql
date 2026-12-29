-- Edital: progresso abria em ~8 s.
--
-- Causa (medida com EXPLAIN ANALYZE em 29/12/2026): a CTE "acervo" (contagem do
-- assunto no acervo inteiro) era referenciada uma vez só, então o Postgres a
-- "inlinava" no LEFT JOIN final e refazia a contagem correlacionada para cada
-- assunto do cargo, ao quadrado (~70 x 70 execuções de ~2,4 ms). Sozinha, a
-- contagem leva ~0,17 s.
--
-- Correção: CTEs MATERIALIZED (calculadas uma vez) e a contagem do acervo feita
-- num único JOIN agrupado, em vez de uma subconsulta por assunto. Mesmo resultado.

begin;

create or replace function public.edital_progresso(p_edital uuid)
returns jsonb
language sql stable security invoker set search_path = public as $$
  with
  eu as (select auth.uid() uid),
  e as (
    select a.instituicao, a.cargo from public.editais_alvo a, eu
     where a.id = p_edital and a.user_id = eu.uid
  ),
  banco as materialized (
    select q.id,
           coalesce(nullif(btrim(q.disciplina), ''), 'Sem disciplina') disciplina,
           coalesce(nullif(btrim(q.assunto), ''), 'Geral') assunto
      from public.questoes q, e
     where q.origem = 'ACERVO' and not q.oculta
       and q.instituicao = e.instituicao and q.cargo = e.cargo
  ),
  topicos as materialized (
    select disciplina, assunto, count(*) n_cargo,
           public.vm_norm(disciplina) nd, public.vm_norm(assunto) na
      from banco group by disciplina, assunto
  ),
  -- Quantas questões do assunto existem no acervo inteiro (para a meta do assunto).
  acervo as materialized (
    select t.nd, t.na, count(q.id) n_acervo
      from topicos t
      join public.questoes q
        on q.origem = 'ACERVO' and not q.oculta
       and q.disciplina = t.disciplina
       and coalesce(nullif(btrim(q.assunto), ''), 'Geral') = t.assunto
     group by t.nd, t.na
  ),
  -- Última resposta do aluno em cada questão.
  ult as materialized (
    select distinct on (a.questao_id) a.questao_id, a.resultado, a.created_at
      from public.question_attempts a
     where a.user_id = (select uid from eu)
     order by a.questao_id, a.created_at desc
  ),
  resp as materialized (
    select public.vm_norm(coalesce(nullif(btrim(q.disciplina), ''), 'Sem disciplina')) nd,
           public.vm_norm(coalesce(nullif(btrim(q.assunto), ''), 'Geral')) na,
           count(*) feitas,
           count(*) filter (where u.resultado = 'ACERTO') acertos,
           count(*) filter (where b.id is not null) feitas_cargo,
           max(u.created_at) ultima
      from ult u
      join public.questoes q on q.id = u.questao_id
      left join banco b on b.id = q.id
     group by 1, 2
  ),
  flash as materialized (
    select public.vm_norm(d.nome) nd, public.vm_norm(s.nome) na, count(*) n
      from public.flashcards f
      join public.questao_assuntos s on s.id = f.assunto_catalogo_id
      join public.questao_disciplinas d on d.id = s.disciplina_id
     where f.user_id = (select uid from eu) and coalesce(f.active, true)
     group by 1, 2
  ),
  res as materialized (
    select public.vm_norm(d.nome) nd, public.vm_norm(s.nome) na, count(*) n
      from public.resumos r
      join public.questao_assuntos s on s.id = r.assunto_catalogo_id
      join public.questao_disciplinas d on d.id = s.disciplina_id
     where r.user_id = (select uid from eu)
     group by 1, 2
  ),
  -- Revisões de flashcard, resumo e caderno de erros, com o assunto de cada item.
  rev_itens as materialized (
    select public.vm_norm(d.nome) nd, public.vm_norm(s.nome) na, rp.review_count, rp.next_review, rp.last_reviewed_at
      from public.review_progress rp
      join public.flashcards f on f.id::text = rp.item_id::text and f.user_id = rp.user_id
      join public.questao_assuntos s on s.id = f.assunto_catalogo_id
      join public.questao_disciplinas d on d.id = s.disciplina_id
     where rp.user_id = (select uid from eu) and rp.method = 'FLASHCARD' and coalesce(f.active, true)
    union all
    select public.vm_norm(d.nome), public.vm_norm(s.nome), rp.review_count, rp.next_review, rp.last_reviewed_at
      from public.review_progress rp
      join public.resumos r on r.id::text = rp.item_id::text and r.user_id = rp.user_id
      join public.questao_assuntos s on s.id = r.assunto_catalogo_id
      join public.questao_disciplinas d on d.id = s.disciplina_id
     where rp.user_id = (select uid from eu) and rp.method = 'RESUMO'
    union all
    select public.vm_norm(coalesce(nullif(btrim(q.disciplina), ''), 'Sem disciplina')),
           public.vm_norm(coalesce(nullif(btrim(q.assunto), ''), 'Geral')),
           rp.review_count, rp.next_review, rp.last_reviewed_at
      from public.review_progress rp
      join public.caderno_itens c on c.questao_id::text = rp.item_id::text and c.user_id = rp.user_id
      join public.questoes q on q.id = c.questao_id
     where rp.user_id = (select uid from eu) and rp.method = 'CADERNO'
       and c.tipo = 'ERROS' and c.recuperada_em is null
  ),
  rev as materialized (
    select nd, na,
           coalesce(sum(review_count), 0) feitas,
           count(*) filter (where next_review is not null
                              and next_review::date <= (now() at time zone 'America/Sao_Paulo')::date) vencidas,
           max(last_reviewed_at) ultima
      from rev_itens group by 1, 2
  ),
  tempo_a as materialized (
    select public.vm_norm(d.nome) nd, public.vm_norm(s.nome) na, sum(coalesce(ss.duration_seconds, 0)) seg
      from public.study_sessions ss
      join public.questao_assuntos s on s.id = ss.assunto_catalogo_id
      join public.questao_disciplinas d on d.id = s.disciplina_id
     where ss.user_id = (select uid from eu)
     group by 1, 2
  ),
  tempo_d as materialized (
    select public.vm_norm(d.nome) nd, sum(coalesce(ss.duration_seconds, 0)) seg
      from public.study_sessions ss
      join public.questao_disciplinas d on d.id = ss.disciplina_catalogo_id
     where ss.user_id = (select uid from eu)
     group by 1
  )
  select case when not exists (select 1 from e) then null else jsonb_build_object(
    'instituicao', (select instituicao from e),
    'cargo', (select cargo from e),
    'assuntos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'disciplina', t.disciplina,
               'assunto', t.assunto,
               'n_cargo', t.n_cargo,
               'n_acervo', coalesce(ac.n_acervo, t.n_cargo),
               'feitas', coalesce(r.feitas, 0),
               'acertos', coalesce(r.acertos, 0),
               'feitas_cargo', coalesce(r.feitas_cargo, 0),
               'flashcards', coalesce(f.n, 0),
               'resumos', coalesce(rs.n, 0),
               'revisoes', coalesce(v.feitas, 0),
               'revisoes_vencidas', coalesce(v.vencidas, 0),
               'tempo_seg', coalesce(ta.seg, 0),
               'ultima_atividade', greatest(r.ultima, v.ultima)
             ) order by t.disciplina, t.assunto)
        from topicos t
        left join acervo ac on ac.nd = t.nd and ac.na = t.na
        left join resp r    on r.nd = t.nd and r.na = t.na
        left join flash f   on f.nd = t.nd and f.na = t.na
        left join res rs    on rs.nd = t.nd and rs.na = t.na
        left join rev v     on v.nd = t.nd and v.na = t.na
        left join tempo_a ta on ta.nd = t.nd and ta.na = t.na
    ), '[]'::jsonb),
    'tempo_disciplina', coalesce((
      select jsonb_object_agg(x.disciplina, x.seg)
        from (select t.disciplina, max(td.seg) seg
                from topicos t join tempo_d td on td.nd = t.nd
               group by t.disciplina) x
    ), '{}'::jsonb)
  ) end
$$;

revoke execute on function public.edital_progresso(uuid) from public, anon;
grant  execute on function public.edital_progresso(uuid) to authenticated;

commit;
