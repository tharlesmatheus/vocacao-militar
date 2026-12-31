/*
 * "Relatório para o Claude" (página de Estatísticas): resume em texto simples
 * os números que a página já calculou, para o aluno colar numa conversa e
 * pedir uma análise. Função pura: não busca nada no banco.
 */

import type { PainelMeta } from "@/lib/perfilAluno";

export type LinhaRelatorio = {
    id: string;
    nome: string;
    seg: number;
    total: number;
    corretas: number;
    assuntos: LinhaRelatorio[];
};

export type DiaRelatorio = {
    dia: string; // dd/mm
    minutos: number;
    questoes: number;
    acertos: number;
    acerto7: number | null;
};

export type DadosRelatorio = {
    periodo: string;
    filtro: string | null;
    serie: DiaRelatorio[];
    disciplinas: LinhaRelatorio[];
    tempoTotalSeg: number;
    questoes: number;
    acertos: number;
    revisoes: { total: number; caderno: number; flashcards: number; resumos: number };
    revisoesVencidas: number | null;
    meta: PainelMeta | null;
    /** Erros e chutes do período por motivo (RPC motivos_resumo); null = indisponível. */
    motivos?: { disciplina: string; motivo: string; total: number }[] | null;
    geradoEm?: Date;
};

const ROTULO_MOTIVO: Record<string, string> = {
    nao_sabia: "Não sabia",
    confundi: "Confundi",
    desatencao: "Desatenção",
    chute: "Acertei no chute",
    sem_motivo: "Sem motivo marcado",
};

const pct = (c: number, t: number) => (t > 0 ? `${Math.round((100 * c) / t)}%` : "-");

function tempo(seg: number) {
    const min = Math.round(seg / 60);
    if (min < 60) return `${min}min`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

/** Colunas alinhadas com espaços: lê bem colado num chat, sem depender de markdown. */
function tabela(cab: string[], linhas: (string | number)[][]) {
    const todas = [cab, ...linhas.map((l) => l.map(String))];
    const larg = cab.map((_, i) => Math.max(...todas.map((l) => l[i].length)));
    const fmt = (l: string[]) => l.map((c, i) => (i === 0 ? c.padEnd(larg[i]) : c.padStart(larg[i]))).join(" | ").trimEnd();
    return [fmt(todas[0]), ...todas.slice(1).map(fmt)].join("\n");
}

const MIN_QUESTOES_ASSUNTO = 3;
const MAX_ASSUNTOS = 15;

export function montarRelatorio(d: DadosRelatorio): string {
    const agora = d.geradoEm ?? new Date();
    const out: string[] = [];
    const erros = d.questoes - d.acertos;
    const diasEstudados = d.serie.filter((x) => x.questoes > 0 || x.minutos > 0).length;
    const diasComQuestao = d.serie.filter((x) => x.questoes > 0).length;
    const intervalo = d.serie.length ? `${d.serie[0].dia} a ${d.serie[d.serie.length - 1].dia}` : "";

    out.push("RELATÓRIO DE ESTUDO · Vocação Militar");
    if (d.meta?.instituicao) out.push(`Meta: ${d.meta.instituicao}${d.meta.cargo ? ` • ${d.meta.cargo}` : ""}`);
    out.push(`Período: ${d.periodo}${intervalo ? ` (${intervalo})` : ""}`);
    if (d.filtro) out.push(`Filtro: ${d.filtro}`);
    out.push(`Gerado em: ${agora.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`);

    out.push("", "RESUMO");
    out.push(`Questões: ${d.questoes} · Acertos: ${d.acertos} · Erros: ${erros} · Acerto: ${pct(d.acertos, d.questoes)}`);
    out.push(
        `Tempo de estudo: ${tempo(d.tempoTotalSeg)} · Dias estudados: ${diasEstudados} de ${d.serie.length}` +
        (diasComQuestao ? ` · Média por dia com questões: ${Math.round(d.questoes / diasComQuestao)}` : ""),
    );
    out.push(
        `Revisões feitas: ${d.revisoes.total} (caderno ${d.revisoes.caderno}, flashcards ${d.revisoes.flashcards}, resumos ${d.revisoes.resumos})` +
        (d.revisoesVencidas !== null ? ` · Revisões vencidas hoje: ${d.revisoesVencidas}` : ""),
    );

    const ativos = d.serie.filter((x) => x.questoes > 0 || x.minutos > 0);
    if (ativos.length) {
        out.push("", `POR DIA (só dias com estudo; ${d.serie.length - ativos.length} dia(s) sem estudo no período)`);
        out.push(
            tabela(
                ["dia", "questões", "acertos", "acerto", "acerto 7 dias", "tempo"],
                ativos.map((x) => [
                    x.dia, x.questoes, x.acertos, pct(x.acertos, x.questoes),
                    x.acerto7 === null ? "-" : `${Math.round(x.acerto7)}%`, tempo(x.minutos * 60),
                ]),
            ),
        );
    }

    const discs = d.disciplinas.filter((l) => l.total > 0 || l.seg > 0).sort((a, b) => b.total - a.total || b.seg - a.seg);
    if (discs.length) {
        out.push("", "POR DISCIPLINA (ordenado por número de questões)");
        out.push(tabela(["disciplina", "questões", "acerto", "tempo"], discs.map((l) => [l.nome, l.total, pct(l.corretas, l.total), tempo(l.seg)])));
    }

    const assuntos = d.disciplinas
        .flatMap((disc) => disc.assuntos.map((a) => ({ disc: disc.nome, ...a })))
        .filter((a) => a.total >= MIN_QUESTOES_ASSUNTO)
        .sort((a, b) => a.corretas / a.total - b.corretas / b.total || b.total - a.total)
        .slice(0, MAX_ASSUNTOS);
    if (assuntos.length) {
        out.push("", `ASSUNTOS COM MENOR ACERTO (mínimo ${MIN_QUESTOES_ASSUNTO} questões)`);
        out.push(
            tabela(
                ["disciplina › assunto", "erros", "questões", "acerto"],
                assuntos.map((a) => [`${a.disc} › ${a.nome}`, a.total - a.corretas, a.total, pct(a.corretas, a.total)]),
            ),
        );
    }

    if (d.motivos && d.motivos.length) {
        const por = new Map<string, { total: number; disc: Map<string, number> }>();
        let soma = 0;
        for (const m of d.motivos) {
            const x = por.get(m.motivo) ?? { total: 0, disc: new Map<string, number>() };
            x.total += m.total;
            x.disc.set(m.disciplina, (x.disc.get(m.disciplina) ?? 0) + m.total);
            por.set(m.motivo, x);
            soma += m.total;
        }
        out.push("", "MOTIVO DOS ERROS (erros e acertos no chute do período)");
        out.push(
            tabela(
                ["motivo", "total", "%", "mais em"],
                [...por.entries()]
                    .sort((a, b) => b[1].total - a[1].total)
                    .map(([k, v]) => [
                        ROTULO_MOTIVO[k] ?? k,
                        v.total,
                        pct(v.total, soma),
                        [...v.disc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, q]) => `${n} (${q})`).join(", "),
                    ]),
            ),
        );
    }

    if (d.meta && d.meta.total > 0) {
        out.push("", "COBERTURA DA META (todo o histórico, última tentativa de cada questão)");
        out.push(`Respondidas: ${d.meta.respondidas} de ${d.meta.total} · Acerto: ${pct(d.meta.acertos, d.meta.respondidas)}`);
        out.push(
            tabela(
                ["disciplina", "respondidas", "no acervo", "acerto"],
                [...d.meta.disciplinas]
                    .sort((a, b) => b.total - a.total)
                    .map((x) => [x.disciplina, x.respondidas, x.total, pct(x.acertos, x.respondidas)]),
            ),
        );
    }

    out.push("", "Analise meu estudo: onde estou perdendo mais pontos, o que priorizar na próxima semana e como ajustar meu ciclo.");
    return out.join("\n");
}
