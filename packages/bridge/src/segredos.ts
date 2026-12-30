// Senhas que a pessoa digitou no painel (pedir_senha), só em memória. O campo esconde o valor, mas o
// "mostrar senha" do site o transforma em texto comum, e a próxima leitura o levaria para a IA.
// Tudo que volta da página passa por semSenhas (main.ts, enviar), então basta tirar aqui.
const digitadas = new Set<string>();
// ponytail: senha com menos de 4 caracteres não é escondida, senão "12" apagaria pedaços da página.
const MINIMO = 4;

export function lembrarSenha(senha: string): void {
  const limpa = senha.trim(); // as leituras tiram o espaço das pontas
  if (limpa.length >= MINIMO) digitadas.add(limpa);
}

export function semSenhas<T>(v: T): T {
  if (!digitadas.size) return v;
  if (typeof v === 'string') return [...digitadas].reduce((t, s) => t.replaceAll(s, '••••••'), v as string) as T;
  if (Array.isArray(v)) return v.map(semSenhas) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, semSenhas(x)])) as T;
  return v;
}
