-- Resumos e flashcards: colunas do edital antigo deixam de ser obrigatórias.
--
-- A migração 20261027 removeu as tabelas editais/materias/assuntos e as FKs,
-- mas edital_id, materia_id e assunto_id continuaram NOT NULL. Desde então
-- todo resumo/flashcard novo (que usa disciplina_catalogo_id/assunto_catalogo_id
-- e grava essas colunas como null) falha com "null value violates not-null".
-- As colunas ficam (dados antigos), só aceitam null.

do $$
declare
  t text;
  c text;
begin
  foreach t in array array['resumos', 'flashcards'] loop
    foreach c in array array['edital_id', 'materia_id', 'assunto_id'] loop
      if exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = t and column_name = c and is_nullable = 'NO'
      ) then
        execute format('alter table public.%I alter column %I drop not null', t, c);
        raise notice '%.%: agora aceita null', t, c;
      end if;
    end loop;
  end loop;
end $$;
