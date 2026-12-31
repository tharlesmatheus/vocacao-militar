import { NextResponse } from "next/server";
import webpush from "web-push";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

/*
 * GET /api/cron/meta — chamado 1x por dia à noite pela Vercel (vercel.json → crons).
 *
 * Avisos da meta semanal (RPC avisos_meta_do_dia), no máximo 1 por pessoa:
 *   - sem_estudo: não fez nenhuma questão hoje;
 *   - atrasado: de quarta a sábado, abaixo do ritmo da semana.
 * Só para quem deixou "Avisos no celular" ligado (aluno_perfil.avisos_meta).
 * Mesma proteção da rota de lembretes: exige "Authorization: Bearer <CRON_SECRET>".
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Aviso = { user_id: string; tipo: "sem_estudo" | "atrasado"; feitas: number; meta: number; dias_restantes: number };
type Inscricao = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };

function json(corpo: unknown, status = 200) {
    return NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });
}

function mensagem(a: Aviso) {
    const feitas = Number(a.feitas);
    const meta = Number(a.meta);
    if (a.tipo === "sem_estudo") {
        return {
            title: "Ainda dá tempo hoje",
            body:
                feitas >= meta
                    ? "Sua meta da semana já está batida. 20 questões hoje mantêm sua sequência."
                    : `20 questões mantêm sua sequência. Semana: ${feitas} de ${meta}.`,
        };
    }
    const dias = Math.max(1, Number(a.dias_restantes));
    const porDia = Math.ceil(Math.max(0, meta - feitas) / dias);
    return {
        title: "Meta da semana",
        body: `Você está com ${feitas} de ${meta}. Para fechar a semana, faltam cerca de ${porDia} por dia.`,
    };
}

export async function GET(req: Request) {
    const segredo = process.env.CRON_SECRET;
    if (!segredo || req.headers.get("authorization") !== `Bearer ${segredo}`) {
        return json({ error: "Não autorizado." }, 401);
    }

    const publica = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const privada = process.env.VAPID_PRIVATE_KEY;
    if (!publica || !privada) return json({ error: "Chaves VAPID não configuradas." }, 500);
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:contato@vocacaomilitar.com.br", publica, privada);

    const { data: avisos, error } = await supabaseAdmin.rpc("avisos_meta_do_dia");
    if (error) return json({ error: error.message }, 500);

    const porUsuario = new Map<string, Aviso>();
    for (const a of (avisos ?? []) as Aviso[]) porUsuario.set(a.user_id, a);
    if (!porUsuario.size) return json({ enviados: 0, removidos: 0, falhas: 0 });

    const { data: inscricoes, error: erroIns } = await supabaseAdmin
        .from("push_inscricoes")
        .select("id,user_id,endpoint,p256dh,auth")
        .in("user_id", [...porUsuario.keys()]);
    if (erroIns) return json({ error: erroIns.message }, 500);

    let enviados = 0;
    let falhas = 0;
    const remover: string[] = [];
    const lista = (inscricoes ?? []) as Inscricao[];

    for (let i = 0; i < lista.length; i += 20) {
        await Promise.all(
            lista.slice(i, i + 20).map(async (s) => {
                const aviso = porUsuario.get(s.user_id);
                if (!aviso) return;
                const payload = JSON.stringify({ ...mensagem(aviso), url: "/questoes", tag: "meta-semanal" });
                try {
                    await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
                        TTL: 4 * 3600,
                        urgency: "normal",
                    });
                    enviados++;
                } catch (e: any) {
                    // 404/410: o aparelho cancelou a inscrição; apaga para não tentar de novo.
                    if (e?.statusCode === 404 || e?.statusCode === 410) remover.push(s.id);
                    else {
                        falhas++;
                        console.error("Push da meta falhou:", e?.statusCode, e?.body ?? e?.message);
                    }
                }
            })
        );
    }

    if (remover.length) await supabaseAdmin.from("push_inscricoes").delete().in("id", remover);
    return json({ enviados, removidos: remover.length, falhas });
}
