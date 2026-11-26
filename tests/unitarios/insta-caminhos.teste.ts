import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nomeParaPasta } from '../../src/insta/principal/caminhos';

describe('nomeParaPasta', () => {
  it('troca caracteres que o Windows não aceita e tira ponto e espaço do fim', () => {
    assert.equal(nomeParaPasta('Ana: <vendas>?'), 'Ana_ _vendas__');
    assert.equal(nomeParaPasta('loja. '), 'loja');
  });

  it('nome reservado do Windows ganha sublinhado, com ou sem extensão', () => {
    assert.equal(nomeParaPasta('CON'), 'CON_');
    assert.equal(nomeParaPasta('nul'), 'nul_');
    assert.equal(nomeParaPasta('COM1'), 'COM1_');
    assert.equal(nomeParaPasta('lpt9.txt'), 'lpt9.txt_');
  });

  it('nome parecido com reservado, mas que não é, fica igual', () => {
    assert.equal(nomeParaPasta('CONSOLE'), 'CONSOLE');
    assert.equal(nomeParaPasta('COM10'), 'COM10');
    assert.equal(nomeParaPasta('ana.consorcio'), 'ana.consorcio');
  });

  it('vazio ou só pontos vira conta, e nome longo corta em 60 caracteres', () => {
    assert.equal(nomeParaPasta('   '), 'conta');
    assert.equal(nomeParaPasta('...'), 'conta');
    assert.equal(nomeParaPasta('a'.repeat(80)).length, 60);
  });
});
