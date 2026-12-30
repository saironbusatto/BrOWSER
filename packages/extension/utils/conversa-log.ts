// A conversa do painel mora aqui, no background, e não no DOM do painel.
//
// O painel recolhe quando a pessoa sai do grupo de abas da IA, e fechar o painel destrói o
// documento dele: com o chat só no DOM, recolher apagava a conversa (até um pedido em andamento).
// Agora o background anota cada fato, e o painel, ao abrir, repassa os fatos pelas mesmas funções
// que desenham o chat ao vivo. O conversaId mora junto: a memória da IA (sessão do CLI) também
// sobrevive ao painel fechar.

import type { Evento, Ia } from '@browser/shared';

export type EventoDoPedido = Extract<Evento, { tipo: 'status' | 'pergunta' | 'parado' | 'resultado' }>;

export type Registro =
  | { tipo: 'eu'; texto: string; anexos?: { nome: string; tamanho: number }[] }
  | { tipo: 'inicio'; pedidoId: string }
  | { tipo: 'resposta'; perguntaId: string; texto: string }
  | EventoDoPedido;

export type ConversaGuardada = { conversaId: string; registros: Registro[] };

// Painel -> background (não vão para a ponte).
export type MensagemPainel = { tipo: 'historico' } | { tipo: 'limpar_conversa' } | { tipo: 'guardar_sessao'; ligado: boolean };

export const SENHA_OCULTA = '••••••';

// chrome.storage.session tem 10 MB. Uma conversa longa com muito status passa disso; os mais
// velhos saem primeiro (o painel mostra o fim da conversa, que é o que importa).
export const MAX_REGISTROS = 400;
const CHAVE = 'conversa';
// Preferência da pessoa, desligada por padrão: com ela a conversa também vai para o
// chrome.storage.local e sobrevive ao navegador fechado (Termos §6.6).
export const CHAVE_GUARDAR = 'guardarSessao';

export function novaConversa(): ConversaGuardada {
  return { conversaId: crypto.randomUUID(), registros: [] };
}

/** Devolve a conversa com o registro novo, sem mexer na anterior. */
export function anotar(c: ConversaGuardada, r: Registro): ConversaGuardada {
  const registros = [...c.registros, r];
  return { ...c, registros: registros.length > MAX_REGISTROS ? registros.slice(-MAX_REGISTROS) : registros };
}

/** Pedido que começou e ainda não terminou: o painel reabre ocupado, com o Parar. */
export function pedidoEmAndamento(registros: readonly Registro[]): string | undefined {
  let emCurso: string | undefined;
  for (const r of registros) {
    if (r.tipo === 'inicio') emCurso = r.pedidoId;
    else if ((r.tipo === 'resultado' || r.tipo === 'parado') && r.pedidoId === emCurso) emCurso = undefined;
  }
  return emCurso;
}

/** A última sessão de cada IA que terminou bem: é por ela que o CLI retoma a conversa. */
export function sessoesDe(registros: readonly Registro[]): Partial<Record<Ia, string>> {
  return Object.fromEntries(registros.flatMap((r) => (r.tipo === 'resultado' && r.ok && r.ia && r.sessao ? [[r.ia, r.sessao]] : [])));
}

/** O navegador fechou no meio de um pedido: sem o fim dele, o painel reabriria ocupado para sempre. */
export function encerrarPendente(c: ConversaGuardada): ConversaGuardada {
  const pedidoId = pedidoEmAndamento(c.registros);
  if (!pedidoId) return c;
  return anotar(c, { tipo: 'parado', pedidoId, texto: 'O navegador fechou no meio deste pedido. Confira a página e tente de novo.' });
}

export function ehEventoDoPedido(e: { tipo?: string }): e is EventoDoPedido {
  return e.tipo === 'status' || e.tipo === 'pergunta' || e.tipo === 'parado' || e.tipo === 'resultado';
}

// ---- Guarda (background) ----
// Espelho em memória + fila de escrita: dois eventos seguidos (status, status) faziam
// ler-alterar-gravar ao mesmo tempo e um apagava o outro.

let espelho: ConversaGuardada | undefined;
let fila: Promise<unknown> = Promise.resolve();

const ehConversa = (c: unknown): c is ConversaGuardada =>
  !!(c as ConversaGuardada | undefined)?.conversaId && Array.isArray((c as ConversaGuardada).registros);
const lerLocal = () => chrome.storage.local.get([CHAVE, CHAVE_GUARDAR]).catch(() => ({}) as Record<string, unknown>);

async function carregar(): Promise<ConversaGuardada> {
  const r = await chrome.storage.session.get(CHAVE).catch(() => ({}) as Record<string, unknown>);
  if (ehConversa(r[CHAVE])) return r[CHAVE];
  const l = await lerLocal();
  if (l[CHAVE_GUARDAR] !== true || !ehConversa(l[CHAVE])) return novaConversa();
  const c = encerrarPendente(l[CHAVE]);
  await chrome.storage.session.set({ [CHAVE]: c }).catch(() => {}); // desligar a opção apaga só o disco
  return c;
}

// Uma carga só: a segunda leitura, mais lenta, apagaria o que foi anotado depois da primeira.
let carga: Promise<ConversaGuardada> | undefined;

export async function lerConversa(): Promise<ConversaGuardada> {
  carga ??= carregar();
  const lida = await carga;
  espelho ??= lida;
  return espelho;
}

function gravar(muda: (c: ConversaGuardada) => ConversaGuardada): Promise<ConversaGuardada> {
  const vez = fila.then(async () => {
    espelho = muda(await lerConversa());
    await chrome.storage.session.set({ [CHAVE]: espelho }).catch(() => {});
    if ((await lerLocal())[CHAVE_GUARDAR] === true) await chrome.storage.local.set({ [CHAVE]: espelho }).catch(() => {});
    return espelho;
  });
  fila = vez.catch(() => {});
  return vez;
}

// Pedido que ainda rodava quando a pessoa limpou a conversa: o fim dele traria de volta o texto e a
// sessão que ela mandou esquecer.
let descartado: string | undefined;

export const anotarNaConversa = (r: Registro) =>
  gravar((c) => (descartado && 'pedidoId' in r && r.pedidoId === descartado ? c : anotar(c, r)));
export const recomecarConversa = () =>
  gravar((c) => {
    descartado = pedidoEmAndamento(c.registros) ?? descartado;
    return novaConversa();
  });

/** Liga (copia a conversa atual para o disco) ou desliga (apaga a cópia na hora). Na mesma fila das escritas. */
export function definirGuardarSessao(ligado: boolean): Promise<{ ok: boolean }> {
  const vez = fila.then(async () => {
    if (ligado) await chrome.storage.local.set({ [CHAVE_GUARDAR]: true, [CHAVE]: await lerConversa() });
    else await chrome.storage.local.remove([CHAVE_GUARDAR, CHAVE]);
  });
  fila = vez.catch(() => {});
  return vez.then(
    () => ({ ok: true }),
    () => ({ ok: false }),
  );
}

/** O que o painel pede sobre a conversa; undefined quando a mensagem é de outro assunto. */
export function atenderPainel(msg: { tipo?: string; ligado?: boolean }): Promise<unknown> | undefined {
  if (msg?.tipo === 'historico') return lerConversa();
  if (msg?.tipo === 'limpar_conversa') return recomecarConversa();
  if (msg?.tipo === 'guardar_sessao') return definirGuardarSessao(msg.ligado === true);
  return undefined;
}
