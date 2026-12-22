import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { acaoDaTecla } from '../../src/pagina-comum/teclado-respostas';

/** Tecla com a lista aberta e sem modificador, salvo o que a chamada mudar. */
function tecla(nome: string, extra: { comItens?: boolean; inserindo?: boolean; modificadores?: boolean } = {}) {
  return acaoDaTecla({ tecla: nome, comItens: true, inserindo: false, modificadores: false, ...extra });
}

describe('acaoDaTecla com a lista aberta', () => {
  it('as setas movem a seleção', () => {
    assert.equal(tecla('ArrowDown'), 'descer');
    assert.equal(tecla('ArrowUp'), 'subir');
  });

  it('Enter e Tab escolhem o item quando não há modificador', () => {
    assert.equal(tecla('Enter'), 'escolher');
    assert.equal(tecla('Tab'), 'escolher');
  });

  it('Enter e Tab com Shift, Ctrl, Alt ou Meta seguem para a página', () => {
    assert.equal(tecla('Enter', { modificadores: true }), 'nada');
    assert.equal(tecla('Tab', { modificadores: true }), 'nada');
  });

  it('Esc fecha a lista', () => {
    assert.equal(tecla('Escape'), 'fechar');
  });

  it('as outras teclas seguem para a página sem serem consumidas', () => {
    assert.equal(tecla('a'), 'nada');
    assert.equal(tecla('ArrowLeft'), 'nada');
    assert.equal(tecla(' '), 'nada');
  });
});

describe('acaoDaTecla sem itens', () => {
  it('nenhuma tecla é da lista', () => {
    for (const nome of ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape']) {
      assert.equal(tecla(nome, { comItens: false }), 'nada', nome);
    }
  });
});

describe('acaoDaTecla durante a inserção', () => {
  it('Enter é segurado para não enviar, mesmo com modificador', () => {
    assert.equal(tecla('Enter', { comItens: false, inserindo: true }), 'segurar-enter');
    assert.equal(tecla('Enter', { inserindo: true, modificadores: true }), 'segurar-enter');
  });

  it('as outras teclas seguem normais enquanto a resposta entra', () => {
    assert.equal(tecla('Tab', { inserindo: true }), 'nada');
    assert.equal(tecla('ArrowDown', { inserindo: true }), 'nada');
    assert.equal(tecla('Escape', { inserindo: true }), 'nada');
  });
});
