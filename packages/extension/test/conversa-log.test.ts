import { describe, expect, it } from 'bun:test';
import {
  anotar,
  anotarNaConversa,
  atenderPainel,
  ehEventoDoPedido,
  encerrarPendente,
  lerConversa,
  MAX_REGISTROS,
  novaConversa,
  pedidoEmAndamento,
  type Registro,
  recomecarConversa,
  sessoesDe,
} from '../utils/conversa-log';

describe('Conversa no background', () => {
  it('anotar não mexe na conversa anterior', () => {
    const c = novaConversa();
    const d = anotar(c, { tipo: 'eu', texto: 'oi' });
    expect(c.registros).toHaveLength(0);
    expect(d.registros).toHaveLength(1);
    expect(d.conversaId).toBe(c.conversaId);
  });

  it('acima do teto, saem os registros mais velhos', () => {
    let c = novaConversa();
    for (let i = 0; i < MAX_REGISTROS + 5; i++) c = anotar(c, { tipo: 'eu', texto: String(i) });
    expect(c.registros).toHaveLength(MAX_REGISTROS);
    expect(c.registros[0]).toEqual({ tipo: 'eu', texto: '5' });
  });

  it('o painel reabre ocupado só se o último pedido ainda não terminou', () => {
    const inicio = (id: string): Registro => ({ tipo: 'inicio', pedidoId: id });
    const fim = (id: string): Registro => ({ tipo: 'resultado', pedidoId: id, ok: true, texto: 'ok' });
    expect(pedidoEmAndamento([inicio('a'), fim('a')])).toBeUndefined();
    expect(pedidoEmAndamento([inicio('a'), fim('a'), inicio('b')])).toBe('b');
    expect(pedidoEmAndamento([inicio('a'), { tipo: 'parado', pedidoId: 'a', texto: 'x' }])).toBeUndefined();
    // Resultado atrasado de um pedido velho não encerra o pedido novo.
    expect(pedidoEmAndamento([inicio('a'), inicio('b'), fim('a')])).toBe('b');
  });

  it('sessoesDe pega a última sessão de cada IA que terminou bem', () => {
    const fim = (ia: 'codex' | 'claude', sessao: string, ok = true): Registro => ({
      tipo: 'resultado',
      pedidoId: 'p',
      ok,
      ia,
      sessao,
      texto: '',
    });
    expect(sessoesDe([fim('codex', 'c1'), fim('claude', 'k1'), fim('codex', 'c2'), fim('claude', 'k2', false)])).toEqual({
      codex: 'c2',
      claude: 'k1',
    });
    expect(sessoesDe([])).toEqual({});
  });

  it('encerrarPendente fecha só o pedido que ficou no meio', () => {
    const c = anotar(novaConversa(), { tipo: 'inicio', pedidoId: 'a' });
    const d = encerrarPendente(c);
    expect(pedidoEmAndamento(d.registros)).toBeUndefined();
    expect(encerrarPendente(d)).toBe(d);
  });
});

describe('Conversa guardada no chrome.storage.session', () => {
  // storage.session falso: o que o background grava é o que o painel vai ler ao reabrir.
  const guardado: Record<string, unknown> = {};
  // O navegador foi fechado no meio do p2, com a opção ligada: é o que sobrou no disco.
  const disco: Record<string, unknown> = {
    guardarSessao: true,
    conversa: {
      conversaId: 'de-ontem',
      registros: [
        { tipo: 'resultado', pedidoId: 'p1', ok: true, ia: 'codex', sessao: 's1', texto: 'feito' },
        { tipo: 'inicio', pedidoId: 'p2' },
      ],
    },
  };
  (globalThis as { chrome?: unknown }).chrome = {
    storage: {
      session: {
        get: async (k: string) => ({ [k]: guardado[k] }),
        set: async (o: Record<string, unknown>) => {
          // Escrita lenta de propósito: duas anotações seguidas se atropelariam sem a fila.
          await new Promise((r) => setTimeout(r, 5));
          Object.assign(guardado, structuredClone(o));
        },
      },
      local: {
        get: async (ks: string[]) => structuredClone(Object.fromEntries(ks.filter((k) => k in disco).map((k) => [k, disco[k]]))),
        set: async (o: Record<string, unknown>) => {
          Object.assign(disco, structuredClone(o));
        },
        remove: async (ks: string[]) => {
          for (const k of ks) delete disco[k];
        },
      },
    },
  };

  it('ligada, a conversa volta depois de fechar, com a sessão da IA e sem pedido preso', async () => {
    const voltou = (await atenderPainel({ tipo: 'historico' })) as Awaited<ReturnType<typeof lerConversa>>;
    expect(voltou.conversaId).toBe('de-ontem');
    expect(sessoesDe(voltou.registros)).toEqual({ codex: 's1' });
    expect(pedidoEmAndamento(voltou.registros)).toBeUndefined();
    await atenderPainel({ tipo: 'guardar_sessao', ligado: false });
    await recomecarConversa();
  });

  it('anotações seguidas, sem esperar uma pela outra, não se perdem', async () => {
    const id = (await lerConversa()).conversaId;
    await Promise.all([
      anotarNaConversa({ tipo: 'eu', texto: 'um' }),
      anotarNaConversa({ tipo: 'inicio', pedidoId: 'p1' }),
      anotarNaConversa({ tipo: 'status', pedidoId: 'p1', texto: 'lendo' }),
    ]);
    const salvo = guardado.conversa as { conversaId: string; registros: Registro[] };
    expect(salvo.conversaId).toBe(id);
    expect(salvo.registros.map((r) => r.tipo)).toEqual(['eu', 'inicio', 'status']);
  });

  it('recomeçar troca o id (a IA esquece) e zera os registros', async () => {
    const antes = (await lerConversa()).conversaId;
    const nova = await recomecarConversa();
    expect(nova.conversaId).not.toBe(antes);
    expect((guardado.conversa as { registros: unknown[] }).registros).toHaveLength(0);
  });

  it('desligada (o padrão), nada vai para o disco; ligar copia a conversa atual', async () => {
    await anotarNaConversa({ tipo: 'eu', texto: 'oi' });
    expect(disco).toEqual({});
    expect(await atenderPainel({ tipo: 'guardar_sessao', ligado: true })).toEqual({ ok: true });
    await anotarNaConversa({ tipo: 'eu', texto: 'de novo' });
    expect((disco.conversa as { registros: unknown[] }).registros).toHaveLength(2);
  });

  it('a lixeira também esvazia a cópia do disco; desligar apaga a cópia', async () => {
    await atenderPainel({ tipo: 'limpar_conversa' });
    expect((disco.conversa as { registros: unknown[] }).registros).toHaveLength(0);
    // Escrita que já estava na fila não pode ressuscitar a cópia.
    await Promise.all([anotarNaConversa({ tipo: 'eu', texto: 'x' }), atenderPainel({ tipo: 'guardar_sessao', ligado: false })]);
    await anotarNaConversa({ tipo: 'eu', texto: 'y' });
    expect(disco).toEqual({});
  });

  it('disco que recusa a escrita: o painel fica sabendo, e a conversa segue', async () => {
    const local = chrome.storage.local as unknown as { set: unknown };
    const set = local.set;
    local.set = async () => {
      throw new Error('disco cheio');
    };
    expect(await atenderPainel({ tipo: 'guardar_sessao', ligado: true })).toEqual({ ok: false });
    local.set = set;
    const { registros } = await anotarNaConversa({ tipo: 'eu', texto: 'z' });
    expect(registros.at(-1)).toEqual({ tipo: 'eu', texto: 'z' });
  });

  it('limpar com um pedido rodando: o fim dele não ressuscita a conversa apagada', async () => {
    await anotarNaConversa({ tipo: 'inicio', pedidoId: 'velho' });
    await recomecarConversa();
    const fim = (pedidoId: string): Registro => ({ tipo: 'resultado', pedidoId, ok: true, ia: 'codex', sessao: pedidoId, texto: '' });
    await anotarNaConversa(fim('velho'));
    expect((await lerConversa()).registros).toHaveLength(0);
    expect((await anotarNaConversa(fim('novo'))).registros).toHaveLength(1);
  });

  it('mensagem de outro assunto não é da conversa', () => {
    expect(atenderPainel({ tipo: 'pedido' })).toBeUndefined();
  });

  it('só eventos de pedido entram no registro', () => {
    expect(ehEventoDoPedido({ tipo: 'status' })).toBe(true);
    expect(ehEventoDoPedido({ tipo: 'resultado' })).toBe(true);
    expect(ehEventoDoPedido({ tipo: 'status_assinaturas' })).toBe(false);
    expect(ehEventoDoPedido({ tipo: 'login_ia' })).toBe(false);
  });
});
