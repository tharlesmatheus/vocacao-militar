"use client";

/**
 * Painel: meta semanal de questões (segunda a domingo) e sequência de dias estudados.
 * Dados da RPC resumo_meta_semanal(); a meta e os avisos ficam em aluno_perfil.
 */

import { useCallback, useEffect, useState } from "react";
import { CalendarCheck, CheckCircle2, Flame, Pencil, X } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";

type Resumo = {
    meta: number;
    avisos: boolean;
    feitas: number;
    acertos: number;
    hoje: number;
    dias_semana: number;
    dia_semana: number; // 1 = segunda ... 7 = domingo
    sequencia: number;
};

const MIN_META = 50;
const MAX_META = 5000;

export function MetaSemanal() {
    const [r, setR] = useState<Resumo | null | undefined>(undefined);
    const [editando, setEditando] = useState(false);
    const [metaInput, setMetaInput] = useState("500");
    const [avisosInput, setAvisosInput] = useState(true);
    const [salvando, setSalvando] = useState(false);
    const [erro, setErro] = useState<string | null>(null);

    const carregar = useCallback(async () => {
        const { data, error } = await supabase.rpc("resumo_meta_semanal");
        if (error || !data) {
            setR(null); // migração ainda não aplicada ou sem login: esconde o quadro
            return;
        }
        const d = data as Resumo;
        setR(d);
        setMetaInput(String(d.meta));
        setAvisosInput(d.avisos);
    }, []);

    useEffect(() => {
        void carregar();
    }, [carregar]);

    async function salvar() {
        const meta = Math.round(Number(metaInput));
        if (!Number.isFinite(meta) || meta < MIN_META || meta > MAX_META) {
            setErro(`A meta precisa ficar entre ${MIN_META} e ${MAX_META} questões por semana.`);
            return;
        }
        setSalvando(true);
        setErro(null);
        try {
            const { data: auth } = await supabase.auth.getUser();
            if (!auth.user) throw new Error("Faça login novamente.");
            const { error } = await supabase
                .from("aluno_perfil")
                .upsert({ user_id: auth.user.id, meta_semanal: meta, avisos_meta: avisosInput }, { onConflict: "user_id" });
            if (error) throw error;
            setEditando(false);
            await carregar();
        } catch (e) {
            setErro(e instanceof Error ? e.message : "Não foi possível salvar a meta.");
        } finally {
            setSalvando(false);
        }
    }

    if (r === undefined) {
        return <div className="h-32 animate-pulse rounded-xl border border-border bg-card" />;
    }
    if (r === null) return null;

    const pct = Math.min(100, Math.round((100 * r.feitas) / Math.max(1, r.meta)));
    const cumprida = r.feitas >= r.meta;
    const diasRestantes = Math.max(1, 8 - r.dia_semana); // inclui hoje
    const faltam = Math.max(0, r.meta - r.feitas);
    const porDia = Math.ceil(faltam / diasRestantes);
    const esperadoAteHoje = Math.round((r.meta * r.dia_semana) / 7);
    const atrasado = !cumprida && r.feitas < esperadoAteHoje * 0.85;
    const acerto = r.feitas > 0 ? Math.round((100 * r.acertos) / r.feitas) : null;

    return (
        <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <CalendarCheck className="h-5 w-5 text-primary" aria-hidden />
                    <h2 className="font-titulo text-lg font-bold uppercase tracking-wide text-foreground">Meta da semana</h2>
                </div>
                <div className="flex items-center gap-2">
                    {r.sequencia > 0 && (
                        <span
                            className="inline-flex items-center gap-1 rounded-full bg-orange-500/10 px-2.5 py-1 text-xs font-bold text-orange-600 dark:text-orange-400"
                            title="Dias seguidos com pelo menos 1 questão. Um dia de folga por semana não quebra a sequência."
                        >
                            <Flame className="h-4 w-4" aria-hidden />
                            {r.sequencia} {r.sequencia === 1 ? "dia" : "dias"} seguidos
                        </span>
                    )}
                    <button
                        type="button"
                        onClick={() => {
                            setEditando((x) => !x);
                            setErro(null);
                        }}
                        className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-muted"
                        aria-label={editando ? "Fechar ajuste da meta" : "Ajustar a meta"}
                    >
                        {editando ? <X className="h-4 w-4" aria-hidden /> : <Pencil className="h-4 w-4" aria-hidden />}
                    </button>
                </div>
            </div>

            {editando ? (
                <div className="mt-4 flex flex-col gap-3">
                    <label className="flex flex-col gap-1 text-sm">
                        <span className="font-semibold text-foreground">Questões por semana</span>
                        <input
                            type="number"
                            inputMode="numeric"
                            min={MIN_META}
                            max={MAX_META}
                            step={50}
                            value={metaInput}
                            onChange={(e) => setMetaInput(e.target.value)}
                            className="w-40 rounded-lg border border-border bg-muted px-3 py-2 text-foreground outline-none focus:ring-2 focus:ring-primary"
                        />
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-foreground">
                        <input type="checkbox" checked={avisosInput} onChange={(e) => setAvisosInput(e.target.checked)} className="accent-primary" />
                        Avisos no celular à noite (se não estudei no dia, ou se estou atrasado na semana)
                    </label>
                    {erro && <p className="text-sm text-red-600 dark:text-red-400">{erro}</p>}
                    <div>
                        <button
                            type="button"
                            onClick={() => void salvar()}
                            disabled={salvando}
                            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60"
                        >
                            {salvando ? "Salvando…" : "Salvar"}
                        </button>
                    </div>
                </div>
            ) : (
                <>
                    <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <div className="text-2xl font-extrabold text-foreground">
                            {r.feitas.toLocaleString("pt-BR")}
                            <span className="text-base font-semibold text-muted-foreground"> / {r.meta.toLocaleString("pt-BR")} questões</span>
                        </div>
                        <span className="text-sm font-bold text-foreground">{pct}%</span>
                    </div>
                    <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted">
                        <div
                            className={`h-full rounded-full transition-all ${cumprida ? "bg-emerald-500" : atrasado ? "bg-amber-500" : "bg-primary"}`}
                            style={{ width: `${pct}%` }}
                        />
                    </div>

                    {cumprida ? (
                        <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-4 w-4" aria-hidden /> Meta da semana cumprida. O que vier agora é bônus.
                        </p>
                    ) : (
                        <p className={`mt-3 text-sm ${atrasado ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted-foreground"}`}>
                            Faltam {faltam.toLocaleString("pt-BR")} em {diasRestantes} {diasRestantes === 1 ? "dia" : "dias"}: cerca de {porDia} por dia.
                            {atrasado && " Você está um pouco atrás do ritmo, mas dá para recuperar."}
                        </p>
                    )}

                    <p className="mt-1 text-xs text-muted-foreground">
                        Hoje: {r.hoje} {r.hoje === 1 ? "questão" : "questões"} · {r.dias_semana} {r.dias_semana === 1 ? "dia estudado" : "dias estudados"} na semana
                        {acerto !== null && ` · acerto da semana: ${acerto}%`}
                    </p>
                </>
            )}
        </section>
    );
}
