"use client";

/**
 * "Seu estudo dia a dia" (página de Estatísticas).
 *
 * Montanha empilhada de acertos e erros por dia, com a linha do acerto médio
 * dos últimos 7 dias (eixo da direita). O acerto de um dia isolado oscila
 * demais; a média móvel mostra a tendência. Abas: Questões, Tempo e Acerto.
 */

import { useMemo, useState } from "react";
import {
    Area,
    CartesianGrid,
    ComposedChart,
    Line,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import { SeletorSegmentado } from "@/components/app/Pagina";
import { COR_ACERTO, COR_ERRO } from "@/lib/coresGrafico";

export type DiaEstudo = {
    dia: string; // dd/mm
    minutos: number;
    questoes: number;
    acertos: number;
    erros: number;
    /** Acerto (%) somando os últimos 7 dias até este; null se não houve questões nesse intervalo. */
    acerto7: number | null;
};

type Modo = "questoes" | "tempo" | "acerto";

const COR_LINHA = "var(--primary)";

function fmtMin(min: number) {
    if (min < 60) return `${Math.round(min)} min`;
    const h = Math.floor(min / 60);
    const m = Math.round(min % 60);
    return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

function Dica({ active, payload, label, modo }: any) {
    if (!active || !payload?.length) return null;
    const d: DiaEstudo = payload[0].payload;
    return (
        <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs text-foreground shadow-md">
            <div className="mb-1 font-semibold">{label}</div>
            {modo === "tempo" ? (
                <div>Tempo de estudo: <b>{fmtMin(d.minutos)}</b></div>
            ) : (
                <>
                    <div>
                        <span style={{ color: COR_ACERTO }}>Acertos: <b>{d.acertos}</b></span>
                        {"  ·  "}
                        <span style={{ color: COR_ERRO }}>Erros: <b>{d.erros}</b></span>
                    </div>
                    {d.questoes > 0 && (
                        <div>Acerto do dia: <b>{Math.round((100 * d.acertos) / d.questoes)}%</b></div>
                    )}
                </>
            )}
            {d.acerto7 !== null && (
                <div className="text-primary">Acerto (7 dias): <b>{Math.round(d.acerto7)}%</b></div>
            )}
        </div>
    );
}

export function GraficoEstudoDiario({
    serie,
    periodo,
    filtrado,
    metaDiaria = 100,
}: {
    serie: DiaEstudo[];
    periodo: string;
    filtrado: boolean;
    metaDiaria?: number;
}) {
    const [modo, setModo] = useState<Modo>("questoes");

    const resumo = useMemo(() => {
        const dias = serie.length;
        const estudados = serie.filter((d) => d.questoes > 0 || d.minutos > 0).length;
        const totalQ = serie.reduce((s, d) => s + d.questoes, 0);
        const melhor = serie.reduce((m, d) => Math.max(m, d.questoes), 0);
        const com7 = serie.filter((d) => d.acerto7 !== null);
        const atual = com7.length ? (com7[com7.length - 1].acerto7 as number) : null;
        const inicial = com7.length > 1 ? (com7[0].acerto7 as number) : null;
        return {
            dias,
            estudados,
            media: dias ? Math.round(totalQ / dias) : 0,
            melhor,
            atual,
            variacao: atual !== null && inicial !== null ? Math.round(atual - inicial) : null,
        };
    }, [serie]);

    const semDados = serie.every((d) => d.questoes === 0 && d.minutos === 0);

    return (
        <div className="rounded-xl border border-border bg-card p-4">
            <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="font-semibold">
                        Seu estudo dia a dia{filtrado ? " (filtrado)" : ""}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                        {modo === "tempo"
                            ? `Tempo de estudo por dia • ${periodo}`
                            : `Acertos e erros por dia e acerto médio dos últimos 7 dias • ${periodo}`}
                    </p>
                </div>
                <SeletorSegmentado<Modo>
                    rotulo="O que mostrar no gráfico"
                    opcoes={[
                        { id: "questoes", nome: "Questões" },
                        { id: "tempo", nome: "Tempo" },
                        { id: "acerto", nome: "Acerto" },
                    ]}
                    valor={modo}
                    aoMudar={setModo}
                />
            </div>

            <div className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {modo === "tempo" ? (
                    <span className="inline-flex items-center gap-1.5">
                        <i className="inline-block h-3 w-3 rounded-sm" style={{ background: COR_LINHA }} /> Minutos estudados
                    </span>
                ) : (
                    <>
                        {modo === "questoes" && (
                            <>
                                <span className="inline-flex items-center gap-1.5">
                                    <i className="inline-block h-3 w-3 rounded-sm" style={{ background: COR_ACERTO }} /> Acertos
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                    <i className="inline-block h-3 w-3 rounded-sm" style={{ background: COR_ERRO }} /> Erros
                                </span>
                            </>
                        )}
                        <span className="inline-flex items-center gap-1.5">
                            <i className="inline-block h-0.5 w-4" style={{ background: COR_LINHA }} /> Acerto (média de 7 dias)
                        </span>
                        {modo === "questoes" && (
                            <span className="inline-flex items-center gap-1.5">
                                <i className="inline-block w-4 border-t-2 border-dashed border-amber-500" /> Meta: {metaDiaria}/dia
                            </span>
                        )}
                    </>
                )}
            </div>

            <div className="h-72">
                {semDados ? (
                    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                        Sem estudo registrado no período. Resolva algumas questões e o gráfico aparece aqui.
                    </div>
                ) : (
                    <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={serie} margin={{ left: 0, right: 4, top: 8 }}>
                            <defs>
                                <linearGradient id="gAcerto" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor={COR_ACERTO} stopOpacity={0.55} />
                                    <stop offset="95%" stopColor={COR_ACERTO} stopOpacity={0.08} />
                                </linearGradient>
                                <linearGradient id="gErro" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor={COR_ERRO} stopOpacity={0.4} />
                                    <stop offset="95%" stopColor={COR_ERRO} stopOpacity={0.06} />
                                </linearGradient>
                                <linearGradient id="gTempo" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.45} />
                                    <stop offset="95%" stopColor="var(--primary)" stopOpacity={0.05} />
                                </linearGradient>
                            </defs>

                            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                            <XAxis dataKey="dia" stroke="var(--muted-foreground)" minTickGap={24} tick={{ fontSize: 12 }} />

                            {modo !== "acerto" && (
                                <YAxis
                                    yAxisId="v"
                                    stroke="var(--muted-foreground)"
                                    allowDecimals={false}
                                    width={40}
                                    tick={{ fontSize: 12 }}
                                />
                            )}
                            {modo !== "tempo" && (
                                <YAxis
                                    yAxisId="p"
                                    orientation={modo === "acerto" ? "left" : "right"}
                                    domain={[0, 100]}
                                    ticks={[0, 25, 50, 75, 100]}
                                    tickFormatter={(v) => `${v}%`}
                                    stroke="var(--muted-foreground)"
                                    width={44}
                                    tick={{ fontSize: 12 }}
                                />
                            )}

                            <Tooltip content={<Dica modo={modo} />} />

                            {modo === "questoes" && (
                                <>
                                    <ReferenceLine
                                        yAxisId="v"
                                        y={metaDiaria}
                                        stroke="#f59e0b"
                                        strokeDasharray="6 5"
                                        ifOverflow="extendDomain"
                                    />
                                    <Area yAxisId="v" type="monotone" dataKey="acertos" name="Acertos" stackId="q"
                                        stroke={COR_ACERTO} fill="url(#gAcerto)" strokeWidth={2} />
                                    <Area yAxisId="v" type="monotone" dataKey="erros" name="Erros" stackId="q"
                                        stroke={COR_ERRO} fill="url(#gErro)" strokeWidth={1.5} />
                                </>
                            )}

                            {modo === "tempo" && (
                                <Area yAxisId="v" type="monotone" dataKey="minutos" name="Minutos"
                                    stroke="var(--primary)" fill="url(#gTempo)" strokeWidth={2} />
                            )}

                            {modo !== "tempo" && (
                                <Line yAxisId="p" type="monotone" dataKey="acerto7" name="Acerto (7 dias)"
                                    stroke={COR_LINHA} strokeWidth={2.5} dot={false} connectNulls />
                            )}
                        </ComposedChart>
                    </ResponsiveContainer>
                )}
            </div>

            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
                <span>Média diária: <b className="text-foreground">{resumo.media}</b></span>
                <span>Dias estudados: <b className="text-foreground">{resumo.estudados}/{resumo.dias}</b></span>
                <span>Melhor dia: <b className="text-foreground">{resumo.melhor}</b></span>
                {resumo.atual !== null && (
                    <span>
                        Acerto (7 dias): <b className="text-foreground">{Math.round(resumo.atual)}%</b>
                        {resumo.variacao !== null && resumo.variacao !== 0 && (
                            <b className={resumo.variacao > 0 ? "ml-1 text-emerald-600" : "ml-1 text-red-600"}>
                                {resumo.variacao > 0 ? "▲" : "▼"} {Math.abs(resumo.variacao)} p.p. no período
                            </b>
                        )}
                    </span>
                )}
            </div>
        </div>
    );
}
