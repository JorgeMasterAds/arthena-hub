import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mesmaConversa } from '../../src/core/conversa';

describe('mesmaConversa', () => {
  it('é a mesma conversa quando a conta e o contato são iguais', () => {
    assert.equal(mesmaConversa({ contaId: 'conta-1', contato: 'Ana' }, { contaId: 'conta-1', contato: 'Ana' }), true);
  });

  it('outro contato na mesma conta é outra conversa', () => {
    assert.equal(mesmaConversa({ contaId: 'conta-1', contato: 'Ana' }, { contaId: 'conta-1', contato: 'Bruno' }), false);
  });

  it('a mesma pessoa em outra conta é outra conversa', () => {
    assert.equal(mesmaConversa({ contaId: 'conta-1', contato: 'Ana' }, { contaId: 'conta-2', contato: 'Ana' }), false);
  });

  it('sem contato aberto só é igual a outra referência sem contato', () => {
    assert.equal(mesmaConversa({ contaId: 'conta-1', contato: null }, { contaId: 'conta-1', contato: null }), true);
    assert.equal(mesmaConversa({ contaId: 'conta-1', contato: null }, { contaId: 'conta-1', contato: 'Ana' }), false);
  });
});
