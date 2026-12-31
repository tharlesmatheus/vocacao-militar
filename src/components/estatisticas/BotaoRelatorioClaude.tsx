"use client";

/**
 * Copia o "Relatório para o Claude" (texto) para a área de transferência.
 * Se o navegador não deixar copiar, mostra o texto numa caixa para copiar à mão.
 */

import { useState } from "react";
import { ClipboardCopy, Check } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { carregarPainelMeta } from "@/lib/perfilAluno";
import { montarRelatorio, type DadosRelatorio } from "@/lib/relatorioEstudo";
import { carregarMotivos } from "@/components/estatisticas/PontosPerdidos";

function hojeLocal() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function contarRevisoesVencidas(): Promise<number | null> {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return null;
    const { count, error } = await supabase
        .from("review_progress")
        .select("item_id", { count: "exact", head: true })
        .eq("user_id", auth.user.id)
        .lte("next_review", hojeLocal());
    return error ? null : count ?? 0;
}

export function BotaoRelatorioClaude({
    dados,
    desativado,
    limites,
}: {
    dados: Omit<DadosRelatorio, "revisoesVencidas" | "meta" | "motivos">;
    desativado?: boolean;
    /** Período em ISO (início inclusive, fim exclusivo) para o motivo dos erros. */
    limites?: { inicio: string | null; fim: string | null };
}) {
    const [estado, setEstado] = useState<"ocioso" | "gerando" | "copiado">("ocioso");
    const [textoManual, setTextoManual] = useState<string | null>(null);

    async function gerar() {
        setEstado("gerando");
        const [vencidas, meta, motivos] = await Promise.all([
            contarRevisoesVencidas().catch(() => null),
            carregarPainelMeta().catch(() => null),
            carregarMotivos(limites?.inicio ?? null, limites?.fim ?? null).catch(() => null),
        ]);
        const texto = montarRelatorio({ ...dados, revisoesVencidas: vencidas, meta, motivos });
        try {
            await navigator.clipboard.writeText(texto);
            setEstado("copiado");
            setTimeout(() => setEstado("ocioso"), 2500);
        } catch {
            setTextoManual(texto);
            setEstado("ocioso");
        }
    }

    return (
        <>
            <button
                type="button"
                onClick={gerar}
                disabled={desativado || estado === "gerando"}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
                title="Copia um resumo das suas estatísticas para colar numa conversa com o Claude"
            >
                {estado === "copiado" ? <Check className="h-4 w-4 text-emerald-500" /> : <ClipboardCopy className="h-4 w-4" />}
                {estado === "copiado" ? "Relatório copiado" : estado === "gerando" ? "Gerando..." : "Relatório para o Claude"}
            </button>

            {textoManual && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setTextoManual(null)}>
                    <div className="w-full max-w-2xl rounded-xl border border-border bg-card p-4" onClick={(e) => e.stopPropagation()}>
                        <p className="mb-2 text-sm text-muted-foreground">
                            O navegador não deixou copiar automaticamente. Selecione o texto abaixo e copie.
                        </p>
                        <textarea
                            readOnly
                            value={textoManual}
                            onFocus={(e) => e.currentTarget.select()}
                            className="h-80 w-full rounded-lg border border-border bg-muted p-3 font-mono text-xs"
                        />
                        <div className="mt-3 text-right">
                            <button type="button" onClick={() => setTextoManual(null)} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
                                Fechar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
