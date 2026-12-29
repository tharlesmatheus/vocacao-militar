"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, ChevronDown, ExternalLink, Maximize2, Minus, Plus, RotateCcw, Scale, X } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { CabecalhoPagina, Numero, Pagina, Vazio } from "@/components/app/Pagina";
import { linkQuestoes } from "@/lib/editalProgresso";

/* ============================================================================
 * Teoria · Lei seca
 * Artigos que já caíram na PM BA Soldado (tabela lei_artigos) e o contador
 * de leituras do usuário (lei_leituras). Não toca em nada do sistema de questões:
 * o botão "Questões deste assunto" só abre /questoes com o filtro.
 * ========================================================================== */

type Artigo = {
    id: string;
    materia: string;
    lei: string;
    ref: string;
    titulo: string;
    texto: string | null;
    marcas: string[];
    pegadinhas: string[];
    link: string | null;
    cobrado: string | null;
    obs: string | null;
    caiu: number;
    provas: string[];
    disciplina: string | null;
    assunto: string | null;
    ordem: number;
};

type Leitura = { artigo_id: string; vezes: number; ultima: string | null };

const EDITAL = { instituicao: "PM BA", cargo: "Soldado" };
const TAMANHOS = ["text-sm", "text-base", "text-lg", "text-xl"] as const;
const LIMITE_RECOLHIDO = 900; // caracteres: acima disso o texto abre recolhido

function mensagemErro(e: unknown) {
    if (e instanceof Error) return e.message;
    if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
    return "Erro inesperado.";
}

function escaparRegex(s: string) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Destaca as expressões de `marcas` dentro do texto (as mais longas primeiro). */
function TextoMarcado({ texto, marcas }: { texto: string; marcas: string[] }) {
    const partes = useMemo(() => {
        const lista = [...marcas].filter(Boolean).sort((a, b) => b.length - a.length);
        if (lista.length === 0) return [texto];
        const re = new RegExp(`(${lista.map(escaparRegex).join("|")})`, "g");
        return texto.split(re);
    }, [texto, marcas]);
    const conjunto = useMemo(() => new Set(marcas), [marcas]);
    return (
        <>
            {partes.map((p, i) =>
                conjunto.has(p) ? (
                    <mark key={i} className="rounded bg-amber-300/30 px-0.5 text-inherit dark:bg-amber-400/25">
                        {p}
                    </mark>
                ) : (
                    <span key={i}>{p}</span>
                ),
            )}
        </>
    );
}

function dataCurta(iso: string | null) {
    if (!iso) return "";
    return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function Barra({ valor }: { valor: number }) {
    return (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.max(0, Math.min(100, valor))}%` }} />
        </div>
    );
}

export default function TeoriaPage() {
    const [artigos, setArtigos] = useState<Artigo[] | null>(null);
    const [leituras, setLeituras] = useState<Record<string, Leitura>>({});
    const [erro, setErro] = useState<string | null>(null);
    const [materia, setMateria] = useState<string>("");
    const [aberto, setAberto] = useState<string | null>(null);
    const [soNaoLidos, setSoNaoLidos] = useState(false);
    const [tamanho, setTamanho] = useState(1);
    const [salvando, setSalvando] = useState<string | null>(null);
    const [telaCheia, setTelaCheia] = useState<Artigo | null>(null);

    useEffect(() => {
        let ativo = true;
        (async () => {
            try {
                const [a, l] = await Promise.all([
                    supabase.from("lei_artigos").select("*").order("ordem"),
                    supabase.from("lei_leituras").select("artigo_id, vezes, ultima"),
                ]);
                if (a.error) throw a.error;
                if (l.error) throw l.error;
                if (!ativo) return;
                const lista = (a.data ?? []) as Artigo[];
                setArtigos(lista);
                setLeituras(Object.fromEntries(((l.data ?? []) as Leitura[]).map((x) => [x.artigo_id, x])));
                setMateria((m) => m || lista[0]?.materia || "");
            } catch (e) {
                if (ativo) setErro(mensagemErro(e));
            }
        })();
        return () => {
            ativo = false;
        };
    }, []);

    // matérias na ordem em que aparecem no conteúdo, com progresso
    const materias = useMemo(() => {
        const mapa = new Map<string, { nome: string; total: number; lidos: number }>();
        for (const a of artigos ?? []) {
            const m = mapa.get(a.materia) ?? { nome: a.materia, total: 0, lidos: 0 };
            m.total += 1;
            if ((leituras[a.id]?.vezes ?? 0) > 0) m.lidos += 1;
            mapa.set(a.materia, m);
        }
        return [...mapa.values()];
    }, [artigos, leituras]);

    const lista = useMemo(
        () =>
            (artigos ?? [])
                .filter((a) => a.materia === materia)
                .filter((a) => !soNaoLidos || (leituras[a.id]?.vezes ?? 0) === 0)
                .sort((a, b) => b.caiu - a.caiu || a.ordem - b.ordem),
        [artigos, materia, soNaoLidos, leituras],
    );

    const totais = useMemo(() => {
        const total = artigos?.length ?? 0;
        let lidos = 0;
        let vezes = 0;
        for (const a of artigos ?? []) {
            const v = leituras[a.id]?.vezes ?? 0;
            if (v > 0) lidos += 1;
            vezes += v;
        }
        return { total, lidos, vezes };
    }, [artigos, leituras]);

    const alterarLeitura = useCallback(async (id: string, acao: "registrar" | "desfazer") => {
        setSalvando(id);
        setErro(null);
        try {
            const { data, error } = await supabase.rpc(acao === "registrar" ? "registrar_leitura" : "desfazer_leitura", { p_artigo: id });
            if (error) throw error;
            const linha = (Array.isArray(data) ? data[0] : data) as Leitura | null;
            if (linha) setLeituras((ant) => ({ ...ant, [id]: { artigo_id: id, vezes: linha.vezes, ultima: linha.ultima } }));
        } catch (e) {
            setErro(`Não foi possível salvar a leitura: ${mensagemErro(e)}`);
        } finally {
            setSalvando(null);
        }
    }, []);

    const classeTexto = TAMANHOS[tamanho];

    return (
        <Pagina>
            <CabecalhoPagina
                rotulo="Teoria"
                icone={<Scale className="h-4 w-4" aria-hidden />}
                titulo="Lei seca"
                descricao="Os artigos que já caíram nas provas de Soldado da PM BA, com as palavras que a banca troca destacadas. Marque cada leitura para acompanhar quantas vezes você já leu."
            />

            {erro && (
                <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                    {erro}
                </div>
            )}

            {artigos === null && !erro && <div className="animate-pulse py-10 text-center text-muted-foreground">Carregando a lei seca…</div>}

            {artigos !== null && artigos.length === 0 && (
                <Vazio titulo="Nenhum artigo cadastrado" texto="Rode a migração 20261229_teoria_lei_seca.sql no Supabase para carregar o conteúdo." />
            )}

            {artigos !== null && artigos.length > 0 && (
                <>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                        <Numero rotulo="Artigos lidos" valor={`${totais.lidos}/${totais.total}`} detalhe="pelo menos uma leitura" />
                        <Numero rotulo="Leituras no total" valor={totais.vezes} detalhe="somando as releituras" />
                        <Numero
                            className="col-span-2 lg:col-span-1"
                            rotulo="Matéria atual"
                            valor={`${materias.find((m) => m.nome === materia)?.lidos ?? 0}/${materias.find((m) => m.nome === materia)?.total ?? 0}`}
                            detalhe={materia}
                        />
                    </div>

                    {/* Celular: matéria num seletor */}
                    <label className="block lg:hidden">
                        <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">Matéria</span>
                        <select
                            value={materia}
                            onChange={(e) => {
                                setMateria(e.target.value);
                                setAberto(null);
                            }}
                            className="w-full rounded-lg border border-border bg-card px-3 py-2.5 text-sm font-semibold text-foreground outline-none focus:ring-2 focus:ring-primary"
                        >
                            {materias.map((m) => (
                                <option key={m.nome} value={m.nome}>
                                    {m.nome} · {m.lidos}/{m.total}
                                </option>
                            ))}
                        </select>
                    </label>

                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                        {/* PC: matérias em lista vertical */}
                        <nav aria-label="Matérias" className="hidden w-64 shrink-0 rounded-xl border border-border bg-card p-2 shadow-sm lg:block">
                            <div className="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Matérias</div>
                            {materias.map((m) => {
                                const ativa = m.nome === materia;
                                return (
                                    <button
                                        key={m.nome}
                                        type="button"
                                        onClick={() => {
                                            setMateria(m.nome);
                                            setAberto(null);
                                        }}
                                        aria-current={ativa ? "true" : undefined}
                                        className={`mt-1 w-full rounded-lg px-3 py-2.5 text-left transition ${
                                            ativa ? "border-l-4 border-primary bg-primary/10" : "hover:bg-muted"
                                        }`}
                                    >
                                        <div className="flex items-baseline justify-between gap-2">
                                            <span className={`text-sm font-semibold ${ativa ? "text-primary" : "text-foreground"}`}>{m.nome}</span>
                                            <span className="shrink-0 text-xs text-muted-foreground">
                                                {m.lidos}/{m.total}
                                            </span>
                                        </div>
                                        <div className="mt-1.5">
                                            <Barra valor={m.total ? (m.lidos / m.total) * 100 : 0} />
                                        </div>
                                    </button>
                                );
                            })}
                        </nav>

                        <section className="min-w-0 flex-1 rounded-xl border border-border bg-card shadow-sm">
                            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                                <div>
                                    <div className="text-xs font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">Já caiu na PM BA · prioridade</div>
                                    <h2 className="text-base font-bold text-foreground">{materia}</h2>
                                </div>
                                <div className="flex items-center gap-2">
                                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm text-foreground">
                                        <input type="checkbox" checked={soNaoLidos} onChange={(e) => setSoNaoLidos(e.target.checked)} className="accent-primary" />
                                        Só não lidos
                                    </label>
                                    <div className="inline-flex items-center rounded-lg border border-border" aria-label="Tamanho do texto">
                                        <button
                                            type="button"
                                            onClick={() => setTamanho((t) => Math.max(0, t - 1))}
                                            disabled={tamanho === 0}
                                            className="px-2.5 py-1.5 text-foreground hover:bg-muted disabled:opacity-40"
                                            aria-label="Diminuir texto"
                                        >
                                            <Minus className="h-4 w-4" aria-hidden />
                                        </button>
                                        <span className="px-1 text-xs font-semibold text-muted-foreground">A</span>
                                        <button
                                            type="button"
                                            onClick={() => setTamanho((t) => Math.min(TAMANHOS.length - 1, t + 1))}
                                            disabled={tamanho === TAMANHOS.length - 1}
                                            className="px-2.5 py-1.5 text-foreground hover:bg-muted disabled:opacity-40"
                                            aria-label="Aumentar texto"
                                        >
                                            <Plus className="h-4 w-4" aria-hidden />
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {lista.length === 0 && (
                                <p className="px-4 py-8 text-center text-sm text-muted-foreground">Você já leu todos os artigos desta matéria. Desmarque "Só não lidos" para reler.</p>
                            )}

                            <ul className="divide-y divide-border">
                                {lista.map((a) => (
                                    <LinhaArtigo
                                        key={a.id}
                                        artigo={a}
                                        leitura={leituras[a.id]}
                                        aberto={aberto === a.id}
                                        alternar={() => setAberto((x) => (x === a.id ? null : a.id))}
                                        classeTexto={classeTexto}
                                        salvando={salvando === a.id}
                                        registrar={() => void alterarLeitura(a.id, "registrar")}
                                        desfazer={() => void alterarLeitura(a.id, "desfazer")}
                                        abrirTelaCheia={() => setTelaCheia(a)}
                                    />
                                ))}
                            </ul>
                        </section>
                    </div>
                </>
            )}

            {telaCheia && (
                <TelaCheia artigo={telaCheia} classeTexto={TAMANHOS[Math.min(TAMANHOS.length - 1, tamanho + 1)]} fechar={() => setTelaCheia(null)} />
            )}
        </Pagina>
    );
}

function LinhaArtigo({
    artigo: a,
    leitura,
    aberto,
    alternar,
    classeTexto,
    salvando,
    registrar,
    desfazer,
    abrirTelaCheia,
}: {
    artigo: Artigo;
    leitura?: Leitura;
    aberto: boolean;
    alternar: () => void;
    classeTexto: string;
    salvando: boolean;
    registrar: () => void;
    desfazer: () => void;
    abrirTelaCheia: () => void;
}) {
    const vezes = leitura?.vezes ?? 0;
    const longo = (a.texto?.length ?? 0) > LIMITE_RECOLHIDO;
    const [expandido, setExpandido] = useState(false);
    const questoes = a.disciplina ? linkQuestoes({ disciplina: a.disciplina, assunto: a.assunto || "Geral" }, EDITAL) : null;

    return (
        <li>
            <button type="button" onClick={alternar} aria-expanded={aberto} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50">
                <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                        vezes > 0 ? "border-emerald-500 bg-emerald-500 text-white" : "border-border"
                    }`}
                    aria-label={vezes > 0 ? "Lido" : "Não lido"}
                >
                    {vezes > 0 && <Check className="h-4 w-4" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-foreground">{a.titulo}</span>
                    <span className="block text-xs text-muted-foreground">
                        {a.lei} · {a.ref}
                        <span className="sm:hidden">
                            {" "}
                            · caiu {a.caiu}× · {vezes > 0 ? `lido ${vezes}×` : "não lido"}
                        </span>
                    </span>
                </span>
                <span className="hidden shrink-0 items-center gap-2 sm:flex">
                    <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-semibold text-red-600 dark:text-red-400" title={a.provas.join(", ")}>
                        caiu {a.caiu}×
                    </span>
                    <span className="w-28 text-right text-xs text-muted-foreground">
                        {vezes > 0 ? `lido ${vezes}× · ${dataCurta(leitura?.ultima ?? null)}` : "não lido"}
                    </span>
                </span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition ${aberto ? "rotate-180" : ""}`} aria-hidden />
            </button>

            {aberto && (
                <div className="space-y-3 px-4 pb-4 sm:pl-[3.25rem]">
                    <div className="text-xs text-muted-foreground">Caiu em: {a.provas.join(" · ")}</div>

                    {a.texto ? (
                        <div className="relative">
                            <div
                                className={`whitespace-pre-line rounded-lg border-l-4 border-primary bg-muted/40 px-4 py-3 leading-relaxed text-foreground ${classeTexto} ${
                                    longo && !expandido ? "max-h-64 overflow-hidden" : ""
                                }`}
                            >
                                <TextoMarcado texto={a.texto} marcas={a.marcas} />
                            </div>
                            {longo && !expandido && (
                                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 rounded-b-lg bg-gradient-to-t from-card to-transparent" />
                            )}
                            {longo && (
                                <button type="button" onClick={() => setExpandido((x) => !x)} className="mt-1 text-sm font-semibold text-primary hover:underline">
                                    {expandido ? "Recolher" : "Mostrar o trecho inteiro"}
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="rounded-lg border border-dashed border-border px-4 py-3 text-sm">
                            <div className="font-semibold text-foreground">O que já caiu</div>
                            <p className="mt-1 text-muted-foreground">{a.cobrado}</p>
                            <p className="mt-2 text-xs text-muted-foreground">O texto deste artigo ainda não foi incluído aqui. Leia no site oficial.</p>
                        </div>
                    )}

                    {a.pegadinhas.length > 0 && (
                        <div className="rounded-lg bg-amber-500/10 px-4 py-3">
                            <div className="text-sm font-semibold text-amber-700 dark:text-amber-300">Pegadinhas</div>
                            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-foreground">
                                {a.pegadinhas.map((p) => (
                                    <li key={p}>{p}</li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {a.obs && <p className="text-xs text-muted-foreground">{a.obs}</p>}

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={registrar}
                            disabled={salvando}
                            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                            <Check className="h-4 w-4" aria-hidden />
                            {vezes > 0 ? `Li de novo (${vezes + 1}ª leitura)` : "Marcar como lido"}
                        </button>
                        {questoes && (
                            <Link href={questoes} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">
                                Questões deste assunto
                            </Link>
                        )}
                        {a.texto && (
                            <button
                                type="button"
                                onClick={abrirTelaCheia}
                                className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted"
                            >
                                <Maximize2 className="h-4 w-4" aria-hidden /> Modo leitura
                            </button>
                        )}
                        {a.link && (
                            <a
                                href={a.link}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted"
                            >
                                Texto oficial <ExternalLink className="h-4 w-4" aria-hidden />
                            </a>
                        )}
                        {vezes > 0 && (
                            <button
                                type="button"
                                onClick={desfazer}
                                disabled={salvando}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted disabled:opacity-60"
                                title="Desfaz a última marcação de leitura"
                            >
                                <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Desfazer
                            </button>
                        )}
                    </div>
                </div>
            )}
        </li>
    );
}

function TelaCheia({ artigo, classeTexto, fechar }: { artigo: Artigo; classeTexto: string; fechar: () => void }): ReactNode {
    useEffect(() => {
        const tecla = (e: KeyboardEvent) => e.key === "Escape" && fechar();
        window.addEventListener("keydown", tecla);
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            window.removeEventListener("keydown", tecla);
            document.body.style.overflow = overflow;
        };
    }, [fechar]);

    return (
        <div role="dialog" aria-modal="true" aria-label={artigo.titulo} className="fixed inset-0 z-50 overflow-y-auto bg-background">
            <div className="mx-auto max-w-3xl px-5 py-6">
                <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            {artigo.lei} · {artigo.ref}
                        </div>
                        <h2 className="text-xl font-bold text-foreground">{artigo.titulo}</h2>
                    </div>
                    <button type="button" onClick={fechar} className="rounded-lg border border-border p-2 text-foreground hover:bg-muted" aria-label="Fechar modo leitura">
                        <X className="h-5 w-5" aria-hidden />
                    </button>
                </div>
                <div className={`whitespace-pre-line leading-relaxed text-foreground ${classeTexto}`}>
                    <TextoMarcado texto={artigo.texto ?? ""} marcas={artigo.marcas} />
                </div>
            </div>
        </div>
    );
}
