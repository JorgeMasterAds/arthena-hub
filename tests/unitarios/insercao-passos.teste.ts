import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dividirEmPassosDeInsercao, normalizarEspacos } from '../../src/pagina-comum/insercao';

describe('dividirEmPassosDeInsercao', () => {
  it('texto de uma linha vira um trecho só', () => {
    assert.deepEqual(dividirEmPassosDeInsercao('Bom dia'), [{ tipo: 'texto', valor: 'Bom dia' }]);
  });

  it('cada quebra de linha vira uma quebra entre os trechos, na ordem do texto', () => {
    assert.deepEqual(dividirEmPassosDeInsercao('Oi\nTudo bem'), [
      { tipo: 'texto', valor: 'Oi' },
      { tipo: 'quebra' },
      { tipo: 'texto', valor: 'Tudo bem' },
    ]);
  });

  it('linha vazia não gera trecho, mas mantém as quebras', () => {
    assert.deepEqual(dividirEmPassosDeInsercao('Oi\n\nTudo'), [
      { tipo: 'texto', valor: 'Oi' },
      { tipo: 'quebra' },
      { tipo: 'quebra' },
      { tipo: 'texto', valor: 'Tudo' },
    ]);
  });

  it('texto que termina em quebra leva a quebra no fim, e texto vazio não tem passo', () => {
    assert.deepEqual(dividirEmPassosDeInsercao('Oi\n'), [{ tipo: 'texto', valor: 'Oi' }, { tipo: 'quebra' }]);
    assert.deepEqual(dividirEmPassosDeInsercao(''), []);
  });
});

describe('normalizarEspacos', () => {
  it('troca espaço não separável por espaço comum', () => {
    assert.equal(normalizarEspacos('Bom dia'), 'Bom dia');
  });
});
