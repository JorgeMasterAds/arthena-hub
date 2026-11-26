import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { montarDiagnostico, respostaTemChaves } from '../../src/insta/principal/diagnostico';

/** 27/10/2026 12:30 em Brasília (15:30 UTC). */
const AGORA = new Date('2026-10-27T15:30:00.000Z');

describe('respostaTemChaves', () => {
  it('objeto com pelo menos uma chave passa; objeto vazio, lista, nulo e texto não', () => {
    assert.equal(respostaTemChaves({ status: 'ok' }), true);
    assert.equal(respostaTemChaves({}), false);
    assert.equal(respostaTemChaves([{ a: 1 }]), false);
    assert.equal(respostaTemChaves(null), false);
    assert.equal(respostaTemChaves('texto'), false);
  });
});

describe('montarDiagnostico', () => {
  it('traz a data de Brasília, o caminho da API sem a query e só os nomes das chaves', () => {
    const texto = montarDiagnostico(
      '/api/v1/friendships/1/followers/?count=100&max_id=SEGREDO',
      { users: [{ username: 'ana', pk: 1 }], next_max_id: 'SEGREDO2', status: 'ok' },
      AGORA
    );
    assert.match(texto, /^Data: 27\/10\/2026 12:30 \(horário de Brasília\)\r\n/);
    assert.match(texto, /Caminho da API: \/api\/v1\/friendships\/1\/followers\/\r\n/);
    assert.match(texto, /Chaves de primeiro nível: users, next_max_id, status\r\n/);
  });

  it('nunca grava valores, nem a query da chamada', () => {
    const texto = montarDiagnostico(
      '/api/v1/x/?max_id=SEGREDO',
      { users: [{ username: 'anaclara' }], next_max_id: 'SEGREDO2' },
      AGORA
    );
    assert.equal(texto.includes('SEGREDO'), false);
    assert.equal(texto.includes('anaclara'), false);
  });

  it('resposta que não é objeto diz só o tipo', () => {
    assert.match(montarDiagnostico('/api/v1/x/', null, AGORA), /Resposta: não é um objeto JSON \(null\)\./);
    assert.match(montarDiagnostico('/api/v1/x/', [1, 2], AGORA), /Resposta: não é um objeto JSON \(lista\)\./);
    const texto = montarDiagnostico('/api/v1/x/', 'texto secreto', AGORA);
    assert.match(texto, /\(string\)/);
    assert.equal(texto.includes('secreto'), false);
  });

  it('objeto sem chaves diz (nenhuma), e nome de chave com quebra de linha não quebra o arquivo', () => {
    assert.match(montarDiagnostico('/api/v1/x/', {}, AGORA), /Chaves de primeiro nível: \(nenhuma\)/);
    assert.match(montarDiagnostico('/api/v1/x/', { 'linha\nquebrada': 1 }, AGORA), /Chaves de primeiro nível: linha\?quebrada\r\n/);
  });
});
