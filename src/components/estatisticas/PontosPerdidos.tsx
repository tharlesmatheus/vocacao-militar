"use client";

/**
 * "De onde vêm seus pontos perdidos": erros (e acertos no chute) do período,
 * agrupados pelo motivo que o aluno marcou na questão (RPC motivos_resumo).
 */

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

type Linha = { disciplina: string; motivo: string; total: number };

export const MOTIVOS_INFO: Record<string, { rotulo: string; acao: string; cor: string }> = {
    nao_sabia: { rotulo: "Não sabia", acao: "falta base: leia a teoria desses assuntos", cor: "bg-red-500" },
    confundi: { rotulo: "Confundi", acao: "faça flashcards comparando os pares parecidos", cor: "bg-amber-500" },
    desatencao: { rotulo: "Desatenção", acao: "leia o comando com calma e treine em simulado", cor: "bg-sky-500" },
    chute: { rotulo: "Acertei no chute", acao: "revise mesmo tendo acertado", cor: "bg-violet-500" },
    sem_motivo: { rotulo: "Sem motivo marcado", acao: "marque o motivo ao errar para a análise ficar completa", cor: "bg-muted-foreground/40" },
};
const ORDEM = ["nao_sabia", "confundi", "desatencao", "chute", "sem_motivo"];

export async function carregarMotivos(inicio: string | null, fim: string | null): Promise<Linha[] | null> {
    const { data, error } = await supabase.rpc("motivos_resumo", { p_inicio: inicio, p_fim: fim });
    if (error) return null; // migração ainda não aplicada
    return ((data ?? []) as Linha[]).map((l) => ({ ...l, total: Number(l.total) }));
}

export function PontosPerdidos({ inicio, fim, recarregar }: { inicio: string | null; fim: string | null; recarregar?: unknown }) {
    const [linhas, setLinhas] = useState<Linha[] | null | undefined>(undefined);
    const [aberto, setAberto] = useState<string | null>(null);

    useEffect(() => {
        let ativo = true;
        setLinhas(undefined);
        carregarMotivos(inicio, fim).then((l) => ativo && setLinhas(l));
        return () => {
            ativo = false;
        };
    }, [inicio, fim, recarregar]);

    const resumo = useMemo(() => {
        const porMotivo: Record<string, { total: number; disc: Record<string, number> }> = {};
        let total = 0;
        for (const l of linhas ?? []) {
            const m = (porMotivo[l.motivo] ??= { total: 0, disc: {} });
            m.total += l.total;
            m.disc[l.disciplina] = (m.disc[l.disciplina] ?? 0) + l.total;
            total += l.total;
        }
        return { porMotivo, total };
    }, [linhas]);

    if (linhas === null) return null; // RPC indisponível: não mostra o quadro

    return (
        <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <h2 className="text-base font-bold text-foreground">De onde vêm seus pontos perdidos</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Erros e acertos no chute do período, pelo motivo que você marcou na questão.</p>

            {linhas === undefined && <div className="animate-pulse py-6 text-center text-sm text-muted-foreground">Carregando…</div>}

            {linhas !== undefined && resumo.total === 0 && (
                <p className="py-6 text-center text-sm text-muted-foreground">Nenhum erro no período. Ao errar, toque em "Não sabia", "Confundi" ou "Desatenção".</p>
            )}

            {resumo.total > 0 && (
                <ul className="mt-4 space-y-3">
                    {ORDEM.filter((m) => resumo.porMotivo[m]).map((m) => {
                        const info = MOTIVOS_INFO[m];
                        const dado = resumo.porMotivo[m];
                        const pct = Math.round((100 * dado.total) / resumo.total);
                        const disciplinas = Object.entries(dado.disc).sort((a, b) => b[1] - a[1]);
                        const exp = aberto === m;
                        return (
                            <li key={m}>
                                <button type="button" onClick={() => setAberto(exp ? null : m)} className="w-full text-left" aria-expanded={exp}>
                                    <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                                        <span className="font-semibold text-foreground">{info.rotulo}</span>
                                        <span className="shrink-0 text-muted-foreground">
                                            {dado.total} · {pct}%
                                        </span>
                                    </div>
                                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                                        <div className={`h-full rounded-full ${info.cor}`} style={{ width: `${pct}%` }} />
                                    </div>
                                    <div className="mt-1 text-xs text-muted-foreground">
                                        Mais em: {disciplinas.slice(0, 2).map(([d]) => d).join(", ")} · {info.acao}
                                    </div>
                                </button>
                                {exp && (
                                    <ul className="mt-2 space-y-1 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                                        {disciplinas.map(([d, n]) => (
                                            <li key={d} className="flex justify-between gap-3">
                                                <span className="text-foreground">{d}</span>
                                                <span className="text-muted-foreground">{n}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
