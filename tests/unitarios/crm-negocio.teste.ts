import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { montarNegocio } from '../../src/core/crm';

const quadros = {
  boards: [
    {
      id: 'q1',
      name: 'Comercial',
      currency: 'BRL',
      columns: [
        { id: 'c1', name: 'Primeiro contato', type: 'Open' },
        { id: 'c2', name: 'Ganho', type: 'Won' },
        { id: 'c3', name: 'Perdido', type: 'Lost' },
      ],
    },
  ],
};

describe('montarNegocio', () => {
  it('mostra quadros, o negócio mais recente e os pagamentos aprovados', () => {
    const ficha = {
      edit_url: 'https://exemplo.test/lead/1',
      deals: [
        { id: 'antigo', title: 'Antigo', deal_value: 10, kanban_id: 'q1', status_id: 'c1', created_at: '2026-01-01', archived_at: null },
        { id: 'novo', title: 'Novo', deal_value: '1967', currency: 'BRL', kanban_id: 'q1', status_id: 'c2', created_at: '2026-02-01', closed_won_at: '2026-02-02' },
        { id: 'arquivado', title: 'X', created_at: '2026-03-01', archived_at: '2026-03-02' },
      ],
      purchases: [
        { product_name: 'Jornada', amount_brl: 44, status: 'approved', payment_method: 'PIX', created_at: '2026-01-02' },
        { product_name: 'Outro', amount_brl: 99, status: 'refunded' },
        { product_name: 'Excluída', amount_brl: 5, status: 'approved', excluded_at: '2026-01-03' },
      ],
    };
    const resultado = montarNegocio(ficha, quadros);
    assert.equal(resultado.negocio?.id, 'novo');
    assert.equal(resultado.negocio?.valor, 1967);
    assert.equal(resultado.negocio?.ganhoEm, '2026-02-02');
    assert.deepEqual(resultado.quadros[0]?.colunas.map((c) => c.tipo), ['aberta', 'ganha', 'perdida']);
    assert.equal(resultado.pagamentos.aprovados, 1);
    assert.equal(resultado.pagamentos.receitaBrl, 44);
    assert.equal(resultado.pagamentos.itens.length, 2);
    assert.equal(resultado.url, 'https://exemplo.test/lead/1');
  });

  it('aguenta resposta vazia ou fora do formato', () => {
    const resultado = montarNegocio(null, 'lixo');
    assert.equal(resultado.negocio, null);
    assert.deepEqual(resultado.quadros, []);
    assert.equal(resultado.pagamentos.receitaBrl, 0);
    assert.equal(resultado.url, null);
  });
});
