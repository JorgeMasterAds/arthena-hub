import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calcularStatus } from '../../src/core/integracoes';

const TESTE_OK = { ok: true, mensagem: 'A ARTHENA respondeu.', em: '2026-10-13T10:00:00.000Z' };
const TESTE_FALHOU = { ok: false, mensagem: 'A chave foi recusada.', em: '2026-10-13T10:00:00.000Z' };

describe('calcularStatus', () => {
  it('sem configuração fica não configurado, mesmo com um teste antigo bem-sucedido', () => {
    assert.deepEqual(calcularStatus(false, null), { status: 'nao-configurado', detalhe: 'Não configurado.' });
    assert.deepEqual(calcularStatus(false, TESTE_OK), { status: 'nao-configurado', detalhe: 'Não configurado.' });
  });

  it('configurado mas nunca testado pede o teste', () => {
    assert.deepEqual(calcularStatus(true, null), { status: 'nao-configurado', detalhe: 'Falta testar a conexão.' });
  });

  it('teste ok vira conectado', () => {
    assert.deepEqual(calcularStatus(true, TESTE_OK), { status: 'conectado', detalhe: 'Conexão testada.' });
  });

  it('teste que falhou vira erro com a mensagem do teste', () => {
    assert.deepEqual(calcularStatus(true, TESTE_FALHOU), { status: 'erro', detalhe: 'A chave foi recusada.' });
  });
});
