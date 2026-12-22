import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { montarLinhasDiagnosticoConexao, ROTULOS_CONEXAO, type TesteConexao } from '../../src/insta/nucleo/diagnostico-conexao';

/** 27/10/2026 12:30 em Brasília (15:30 UTC). */
const AGORA = new Date('2026-10-27T15:30:00.000Z');
const SEM_RESPOSTA = 'Não consegui falar com o Instagram. Confira a internet e tente de novo.';
const ESPERA_DO_INSTAGRAM = 'O Instagram pediu para esperar um pouco. Aguarde alguns minutos antes de tentar de novo.';

/** Linha de um teste: a linha 0 é a data, então o teste fica na linha 1. */
function linhaDe(teste: TesteConexao): string {
  return montarLinhasDiagnosticoConexao([teste], AGORA)[1];
}

describe('rótulos do diagnóstico', () => {
  it('os 4 testes têm os nomes da tela, na ordem', () => {
    assert.deepEqual(Object.values(ROTULOS_CONEXAO), [
      'Perfil público, sem login',
      'Perfil público, com login',
      'Seu perfil',
      'Seguidores (1 item)'
    ]);
  });
});

describe('montarLinhasDiagnosticoConexao', () => {
  it('a primeira linha é a data e hora de Brasília; depois sai uma linha por teste, na mesma ordem', () => {
    const linhas = montarLinhasDiagnosticoConexao(
      [
        { rotulo: ROTULOS_CONEXAO.semLogin, tipo: 'sem-resposta', mensagem: SEM_RESPOSTA },
        { rotulo: ROTULOS_CONEXAO.comLogin, tipo: 'sem-id' }
      ],
      AGORA
    );
    assert.equal(linhas.length, 3);
    assert.equal(linhas[0], 'Teste feito em 27/10/2026 12:30 (horário de Brasília).');
    assert.match(linhas[1], /^Perfil público, sem login: /);
    assert.match(linhas[2], /^Perfil público, com login: /);
  });

  it('resposta normal: status HTTP e "Resposta normal."', () => {
    assert.equal(
      linhaDe({ rotulo: 'Seu perfil', tipo: 'resposta', resposta: { status: 200, json: { user: { pk: 1 } } } }),
      'Seu perfil: HTTP 200. Resposta normal.'
    );
  });

  it('429 e pedido de espera (mesmo com status 200) mostram a mensagem de esperar, como o app', () => {
    assert.equal(
      linhaDe({ rotulo: 'X', tipo: 'resposta', resposta: { status: 429, json: null } }),
      `X: HTTP 429. ${ESPERA_DO_INSTAGRAM}`
    );
    assert.equal(
      linhaDe({
        rotulo: 'X',
        tipo: 'resposta',
        resposta: { status: 200, json: { message: 'Please wait a few minutes before you try again.' } }
      }),
      `X: HTTP 200. ${ESPERA_DO_INSTAGRAM}`
    );
  });

  it('401 mostra que a conta não está logada', () => {
    assert.equal(
      linhaDe({ rotulo: 'X', tipo: 'resposta', resposta: { status: 401, json: null } }),
      'X: HTTP 401. Esta conta não está logada no Instagram. Entre na conta e tente de novo.'
    );
  });

  it('404 e 500 mostram o status e a mensagem do app', () => {
    assert.equal(
      linhaDe({ rotulo: 'X', tipo: 'resposta', resposta: { status: 404, json: { message: 'not found' } } }),
      'X: HTTP 404. O Instagram não encontrou isso. O link pode estar errado ou o conteúdo foi apagado.'
    );
    assert.equal(
      linhaDe({ rotulo: 'X', tipo: 'resposta', resposta: { status: 500, json: null } }),
      'X: HTTP 500. O Instagram respondeu com erro (500). Tente de novo mais tarde.'
    );
  });

  it('200 sem objeto JSON mostra a mensagem de formato que o app não entende', () => {
    assert.equal(
      linhaDe({ rotulo: 'X', tipo: 'resposta', resposta: { status: 200, json: null } }),
      'X: HTTP 200. O Instagram respondeu de um jeito que o app não entendeu. Tente de novo mais tarde.'
    );
  });

  it('sem resposta mostra a mensagem recebida, sem status HTTP', () => {
    assert.equal(
      linhaDe({ rotulo: 'Seguidores (1 item)', tipo: 'sem-resposta', mensagem: SEM_RESPOSTA }),
      `Seguidores (1 item): sem resposta. ${SEM_RESPOSTA}`
    );
  });

  it('espera ativa da conta: diz até que hora (Brasília) ela fica em espera, com o dia quando passa da meia-noite', () => {
    const espera = (esperaMs: number) => linhaDe({ rotulo: 'X', tipo: 'espera', ate: new Date(AGORA.getTime() + esperaMs) });
    const limitada = 'X: não chamado. Esta conta está limitada pelo Instagram. O app só volta a tentar';
    assert.equal(espera(60_000), `${limitada} depois das 12:31.`);
    assert.equal(espera(60 * 60_000), `${limitada} depois das 13:30.`);
    assert.equal(espera(13 * 60 * 60_000), `${limitada} depois das 01:30 do dia 28/10.`);
  });

  it('sem id da conta: diz que não chamou e pede para entrar de novo', () => {
    assert.equal(
      linhaDe({ rotulo: 'Seu perfil', tipo: 'sem-id' }),
      'Seu perfil: não chamado. Não achei o id da conta. Entre na conta de novo.'
    );
  });

  it('nunca traz o corpo da resposta: nomes, ids e textos ficam de fora', () => {
    const texto = montarLinhasDiagnosticoConexao(
      [
        {
          rotulo: ROTULOS_CONEXAO.comLogin,
          tipo: 'resposta',
          resposta: { status: 200, json: { user: { username: 'anaclara', pk: '987654' }, cookie: 'SEGREDO' } }
        },
        { rotulo: ROTULOS_CONEXAO.seguidores, tipo: 'resposta', resposta: { status: 500, json: { message: 'SEGREDO do corpo' } } },
        { rotulo: ROTULOS_CONEXAO.seuPerfil, tipo: 'espera', ate: new Date(AGORA.getTime() + 60_000) }
      ],
      AGORA
    ).join('\n');
    assert.equal(texto.includes('anaclara'), false);
    assert.equal(texto.includes('987654'), false);
    assert.equal(texto.includes('SEGREDO'), false);
  });
});
