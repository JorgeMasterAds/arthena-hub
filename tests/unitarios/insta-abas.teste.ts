import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALTURA_BARRA_ABAS,
  DICA_LIMITE_ABAS,
  ID_ABA_PRINCIPAL,
  LIMITE_ABAS_POR_CONTA,
  abaAtivaAoFechar,
  abaParaMostrar,
  podeAbrirAba,
  podeFecharAba,
  retanguloModoCelular,
  rotuloDaAba,
  USER_AGENT_CELULAR
} from '../../src/insta/nucleo/abas';

describe('abas por conta do ARTHENA Insta', () => {
  it('limite de 8 abas, contando a principal', () => {
    assert.equal(LIMITE_ABAS_POR_CONTA, 8);
    assert.equal(podeAbrirAba(1), true);
    assert.equal(podeAbrirAba(7), true);
    assert.equal(podeAbrirAba(8), false);
    assert.equal(podeAbrirAba(9), false);
  });

  it('a principal não fecha; as extras fecham', () => {
    assert.equal(podeFecharAba(ID_ABA_PRINCIPAL), false);
    assert.equal(podeFecharAba('aba-2'), true);
  });

  it('fechar uma aba que não estava ativa mantém a ativa', () => {
    assert.equal(abaAtivaAoFechar(['principal', 'aba-1', 'aba-2'], 'aba-1', 'aba-2'), 'aba-1');
    assert.equal(abaAtivaAoFechar(['principal', 'aba-1'], 'principal', 'aba-1'), 'principal');
  });

  it('fechar a aba ativa mostra a aba da esquerda', () => {
    assert.equal(abaAtivaAoFechar(['principal', 'aba-1', 'aba-2', 'aba-3'], 'aba-2', 'aba-2'), 'aba-1');
    assert.equal(abaAtivaAoFechar(['principal', 'aba-1', 'aba-2'], 'aba-2', 'aba-2'), 'aba-1');
  });

  it('fechar a ativa logo depois da principal mostra a principal', () => {
    assert.equal(abaAtivaAoFechar(['principal', 'aba-1'], 'aba-1', 'aba-1'), 'principal');
  });

  it('ao trocar de conta, mostra a aba que estava ativa nela', () => {
    assert.equal(abaParaMostrar('aba-2', ['principal', 'aba-1', 'aba-2']), 'aba-2');
  });

  it('sem memória, ou com aba que não existe mais, mostra a principal', () => {
    assert.equal(abaParaMostrar(undefined, ['principal', 'aba-1']), 'principal');
    assert.equal(abaParaMostrar('aba-5', ['principal', 'aba-1']), 'principal');
  });

  it('rótulo da aba: título com espaços arrumados, e "Nova aba" quando não há título', () => {
    assert.equal(rotuloDaAba('  Instagram\n  ·  Início  '), 'Instagram · Início');
    assert.equal(rotuloDaAba(''), 'Nova aba');
    assert.equal(rotuloDaAba('   '), 'Nova aba');
    assert.equal(rotuloDaAba(null), 'Nova aba');
    assert.equal(rotuloDaAba(undefined), 'Nova aba');
  });

  it('textos e medidas da barra', () => {
    assert.equal(DICA_LIMITE_ABAS, 'Limite de 8 abas por conta');
    assert.equal(ALTURA_BARRA_ABAS, 36);
  });
});

describe('Modo celular', () => {
  it('a aba celular fica com largura de celular, no centro da área', () => {
    assert.deepEqual(retanguloModoCelular({ x: 100, y: 36, width: 1030, height: 700 }), { x: 400, y: 36, width: 430, height: 700 });
  });

  it('área mais estreita que um celular usa a largura toda', () => {
    assert.deepEqual(retanguloModoCelular({ x: 0, y: 0, width: 300, height: 500 }), { x: 0, y: 0, width: 300, height: 500 });
  });

  it('o identificador de navegador é de iPhone', () => {
    assert.match(USER_AGENT_CELULAR, /iPhone/);
    assert.match(USER_AGENT_CELULAR, /Mobile/);
  });
});
