// Filtro das perguntas que a IA faz ao usuário (ferramenta perguntar_ao_usuario).
// O usuário não pode receber "teste", "ok" ou "?": se a pergunta não se sustenta sozinha,
// ela volta para a IA reescrever e o cartão nem aparece no painel.

const MIN_CARACTERES = 15;
const MIN_PALAVRAS = 3;

export type Pergunta = { pergunta: string; campos?: string[]; opcoes?: string[] };

/**
 * Senha não passa pela IA: a resposta desta ferramenta entra no histórico que o CLI grava em disco
 * sem criptografia (issue #26). Com `opcoes` é escolha ("usar 'Esqueci a senha'?"), não segredo.
 */
export function motivoPedeSenha({ pergunta, campos, opcoes }: Pergunta): string | null {
  if (
    opcoes?.length ||
    !/(?<!\p{L})(senhas?|passwords?|passwd|passcode|contraseñas?|palavra-passe|pin)(?!\p{L})/iu.test(
      [pergunta, ...(campos ?? [])].join(' '),
    )
  )
    return null;
  return 'Pergunta NÃO mostrada: você não pode receber senha. Use pedir_senha com a ref do campo: a pessoa digita e o valor vai direto para a página. Se for uma escolha, use o parâmetro "opcoes".';
}

/** Motivo da recusa (para devolver à IA), ou null se a pergunta pode ir para o usuário. */
export function motivoPerguntaVaga({ pergunta }: Pergunta): string | null {
  const texto = pergunta.replace(/\s+/g, ' ').trim();
  const palavras = texto.split(' ').filter((p) => /\p{L}{2,}/u.test(p));
  if (texto.length >= MIN_CARACTERES && palavras.length >= MIN_PALAVRAS) return null;
  return (
    `Pergunta recusada e NÃO mostrada ao usuário ("${texto}" é vaga demais). ` +
    'Reescreva como uma pergunta completa que ele entenda sem contexto: diga qual campo da página ' +
    'precisa do dado, por que você não o tem e, se houver, as opções (use o parâmetro "opcoes"). ' +
    'Exemplo: "Qual opção escolher em \'Primary Discovery Channel\' (como você conheceu a SignPath)?"'
  );
}
