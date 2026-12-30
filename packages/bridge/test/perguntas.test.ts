import { describe, expect, it } from 'bun:test';
import { motivoPedeSenha, motivoPerguntaVaga } from '../src/perguntas';

describe('perguntas da IA ao usuário', () => {
  it('recusa pergunta vaga (o caso real: "teste")', () => {
    for (const pergunta of ['teste', 'ok', '?', '   ', 'CPF?', 'qual opção?']) {
      expect(motivoPerguntaVaga({ pergunta })).toContain('Reescreva');
    }
  });

  it('deixa passar pergunta que se sustenta sozinha', () => {
    expect(motivoPerguntaVaga({ pergunta: "Qual opção escolher em 'Primary Discovery Channel'?" })).toBeNull();
    expect(motivoPerguntaVaga({ pergunta: 'Qual é o seu CPF para o campo "CPF do titular"?' })).toBeNull();
  });

  it('senha não passa pela IA: a pergunta é recusada e aponta pedir_senha', () => {
    expect(motivoPedeSenha({ pergunta: 'Qual é a sua senha do portal?' })).toContain('pedir_senha');
    expect(motivoPedeSenha({ pergunta: 'Preciso dos dados de acesso', campos: ['E-mail', 'Password'] })).toContain('pedir_senha');
    expect(motivoPedeSenha({ pergunta: 'Preencha os dados', campos: ['senha_atual'] })).toContain('pedir_senha');
    expect(motivoPedeSenha({ pergunta: 'Qual opinião devo escrever?' })).toBeNull();
    expect(motivoPedeSenha({ pergunta: 'Usar "Esqueci a senha"?', opcoes: ['Sim', 'Não'] })).toBeNull();
    expect(motivoPedeSenha({ pergunta: 'Qual é o número do seu CPF?' })).toBeNull();
  });

  it('a recusa cita a pergunta vaga para a IA saber o que corrigir', () => {
    expect(motivoPerguntaVaga({ pergunta: 'teste' })).toContain('"teste"');
  });
});
