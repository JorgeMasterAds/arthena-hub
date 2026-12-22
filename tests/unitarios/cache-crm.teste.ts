import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { criarCacheCrm } from '../../src/core/cache-crm';

const MINUTO = 60_000;

/** Cache com relógio falso: quem move o tempo é o próprio teste. */
function cacheComRelogio() {
  let agora = 0;
  const cache = criarCacheCrm({ ttlLeadMs: 5 * MINUTO, ttlListasMs: 10 * MINUTO }, () => agora);
  return {
    cache,
    avancar(ms: number) {
      agora += ms;
    },
  };
}

describe('cache de leads', () => {
  it('devolve o lead do mesmo contato sem consultar de novo por 5 minutos', () => {
    const { cache, avancar } = cacheComRelogio();
    cache.guardarLead('c1', 'tel:5511999999999', { nome: 'Ana' }, 'L1');
    avancar(5 * MINUTO - 1);
    assert.deepEqual(cache.obterLead('c1', 'tel:5511999999999'), { nome: 'Ana' });
  });

  it('depois de 5 minutos, a consulta guardada vence', () => {
    const { cache, avancar } = cacheComRelogio();
    cache.guardarLead('c1', 'tel:5511999999999', { nome: 'Ana' }, 'L1');
    avancar(5 * MINUTO);
    assert.equal(cache.obterLead('c1', 'tel:5511999999999'), undefined);
  });

  it('invalidarLead tira o contato do cache, para a próxima consulta ir ao Nexus', () => {
    const { cache } = cacheComRelogio();
    cache.guardarLead('c1', 'tel:5511999999999', { nome: 'Ana' }, 'L1');
    cache.invalidarLead('c1', 'tel:5511999999999');
    assert.equal(cache.obterLead('c1', 'tel:5511999999999'), undefined);
  });

  it('invalidarLeadPorId tira todos os contatos ligados ao lead, sem mexer nos outros', () => {
    const { cache } = cacheComRelogio();
    cache.guardarLead('c1', 'tel:5511999999999', { nome: 'Ana' }, 'L1');
    cache.guardarLead('c1', 'nome:bia', { nome: 'Bia' }, 'L2');
    cache.invalidarLeadPorId('c1', 'L1');
    assert.equal(cache.obterLead('c1', 'tel:5511999999999'), undefined);
    assert.deepEqual(cache.obterLead('c1', 'nome:bia'), { nome: 'Bia' });
  });

  it('contas diferentes não compartilham consultas', () => {
    const { cache } = cacheComRelogio();
    cache.guardarLead('c1', 'tel:5511999999999', { nome: 'Ana' }, 'L1');
    assert.equal(cache.obterLead('c2', 'tel:5511999999999'), undefined);
  });

  it('invalidarConta limpa os leads e as listas só daquela conta', () => {
    const { cache } = cacheComRelogio();
    cache.guardarLead('c1', 'tel:5511999999999', { nome: 'Ana' }, 'L1');
    cache.guardarLista('c1', 'colunas', [{ id: 'S1' }]);
    cache.guardarLista('c2', 'colunas', [{ id: 'S9' }]);
    cache.invalidarConta('c1');
    assert.equal(cache.obterLead('c1', 'tel:5511999999999'), undefined);
    assert.equal(cache.obterLista('c1', 'colunas'), undefined);
    assert.deepEqual(cache.obterLista('c2', 'colunas'), [{ id: 'S9' }]);
  });
});

describe('cache de listas (colunas e etiquetas)', () => {
  it('guarda a lista por 10 minutos e depois a deixa vencer', () => {
    const { cache, avancar } = cacheComRelogio();
    cache.guardarLista('c1', 'etiquetas', ['quente']);
    avancar(10 * MINUTO - 1);
    assert.deepEqual(cache.obterLista('c1', 'etiquetas'), ['quente']);
    avancar(1);
    assert.equal(cache.obterLista('c1', 'etiquetas'), undefined);
  });

  it('invalidarLista tira só a lista pedida', () => {
    const { cache } = cacheComRelogio();
    cache.guardarLista('c1', 'etiquetas', ['quente']);
    cache.guardarLista('c1', 'colunas', [{ id: 'S1' }]);
    cache.invalidarLista('c1', 'etiquetas');
    assert.equal(cache.obterLista('c1', 'etiquetas'), undefined);
    assert.deepEqual(cache.obterLista('c1', 'colunas'), [{ id: 'S1' }]);
  });
});
