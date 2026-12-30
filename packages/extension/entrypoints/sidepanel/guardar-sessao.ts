// Interruptor "Continuar depois de fechar o navegador" (Termos §6.6). O aviso do que é bom e do que é
// ruim está no index.html, sempre à vista: a pessoa lê antes de decidir, não depois.
import { CHAVE_GUARDAR, type MensagemPainel } from '../../utils/conversa-log';

export function iniciarGuardarSessao(avisar: (titulo: string, erro?: boolean, detalhe?: string) => void): void {
  const sw = document.getElementById('sw-guardar-sessao') as HTMLButtonElement;
  const pintar = (ligado: boolean) => sw.setAttribute('aria-checked', String(ligado));
  chrome.storage.local
    .get(CHAVE_GUARDAR)
    .then((r) => pintar(r[CHAVE_GUARDAR] === true))
    .catch(() => {});
  sw.addEventListener('click', async () => {
    const ligado = sw.getAttribute('aria-checked') !== 'true';
    sw.disabled = true;
    const r = await chrome.runtime.sendMessage({ tipo: 'guardar_sessao', ligado } satisfies MensagemPainel).catch(() => undefined);
    sw.disabled = false;
    if (!r?.ok) return avisar('Não deu para mudar a opção', true, 'Tente de novo.');
    pintar(ligado);
    avisar(ligado ? 'A conversa vai continuar depois de fechar' : 'Cópia da conversa apagada', false);
  });
}
