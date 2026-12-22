import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  definicoesDeCampos,
  historicoDoLead,
  montarFichaLead,
  tipoDoCampoNexus,
  textoDoValorDoCampo,
  valorParaNexus,
  type DefinicaoCampoLead,
} from '../../src/core/ficha-lead';

const definicaoNumero: DefinicaoCampoLead = { id: 'c1', nome: 'nota_do_lead', rotulo: 'Nota do lead', tipo: 'numero', opcoes: [] };
const definicaoSelecao: DefinicaoCampoLead = {
  id: 'c2',
  nome: 'lead_qualificado',
  rotulo: 'Lead qualificado',
  tipo: 'selecao',
  opcoes: ['Sim', 'Não'],
};

describe('tipoDoCampoNexus', () => {
  it('traduz os tipos do Nexus e cai para texto quando o tipo não é conhecido', () => {
    assert.equal(tipoDoCampoNexus('textarea'), 'longo');
    assert.equal(tipoDoCampoNexus('currency'), 'moeda');
    assert.equal(tipoDoCampoNexus('checkbox'), 'marcado');
    assert.equal(tipoDoCampoNexus('multi_select'), 'multipla');
    assert.equal(tipoDoCampoNexus('algo-novo'), 'texto');
    assert.equal(tipoDoCampoNexus(undefined), 'texto');
  });
});

describe('definicoesDeCampos', () => {
  it('lê nome, rótulo, tipo e opções, aceitando opções como texto ou como objeto', () => {
    const definicoes = definicoesDeCampos({
      fields: [
        { id: 'c1', field_name: 'segmento', field_label: 'Segmento', field_type: 'select', field_options: ['Saúde', 'Varejo', 'Saúde'] },
        { id: 'c2', field_name: 'origem_x', field_label: '', field_type: 'text', field_options: [{ label: 'Site' }, { value: 'Indicação' }] },
        { field_label: 'Sem nome', field_type: 'text' },
      ],
    });
    assert.deepEqual(definicoes, [
      { id: 'c1', nome: 'segmento', rotulo: 'Segmento', tipo: 'selecao', opcoes: ['Saúde', 'Varejo'] },
      { id: 'c2', nome: 'origem_x', rotulo: 'origem_x', tipo: 'texto', opcoes: ['Site', 'Indicação'] },
    ]);
  });
});

describe('valorParaNexus', () => {
  it('texto vazio vira null, que apaga o valor no Nexus', () => {
    assert.deepEqual(valorParaNexus(definicaoNumero, '   '), { ok: true, valor: null });
  });

  it('número em formato brasileiro e moeda com R$', () => {
    assert.deepEqual(valorParaNexus(definicaoNumero, '1.234,56'), { ok: true, valor: 1234.56 });
    assert.deepEqual(valorParaNexus(definicaoNumero, '12.5'), { ok: true, valor: 12.5 });
    assert.deepEqual(valorParaNexus({ ...definicaoNumero, tipo: 'moeda' }, 'R$ 1.997,00'), { ok: true, valor: 1997 });
    assert.equal(valorParaNexus(definicaoNumero, 'abc').ok, false);
  });

  it('seleção só aceita uma das opções', () => {
    assert.deepEqual(valorParaNexus(definicaoSelecao, 'Sim'), { ok: true, valor: 'Sim' });
    assert.equal(valorParaNexus(definicaoSelecao, 'Talvez').ok, false);
  });

  it('marcado vira verdadeiro ou falso, e lista separa por vírgula', () => {
    assert.deepEqual(valorParaNexus({ ...definicaoNumero, tipo: 'marcado' }, 'sim'), { ok: true, valor: true });
    assert.deepEqual(valorParaNexus({ ...definicaoNumero, tipo: 'marcado' }, 'não'), { ok: true, valor: false });
    assert.deepEqual(valorParaNexus({ ...definicaoNumero, tipo: 'multipla' }, 'a, b ,, c'), { ok: true, valor: ['a', 'b', 'c'] });
  });

  it('data, link e e-mail são conferidos antes de ir para o Nexus', () => {
    assert.deepEqual(valorParaNexus({ ...definicaoNumero, tipo: 'data' }, '2026-10-15'), { ok: true, valor: '2026-10-15' });
    assert.equal(valorParaNexus({ ...definicaoNumero, tipo: 'data' }, '15/10/2026').ok, false);
    assert.equal(valorParaNexus({ ...definicaoNumero, tipo: 'link' }, 'exemplo.com').ok, false);
    assert.equal(valorParaNexus({ ...definicaoNumero, tipo: 'email' }, 'pessoa@exemplo.com').ok, true);
    assert.equal(valorParaNexus({ ...definicaoNumero, tipo: 'email' }, 'pessoa@').ok, false);
  });
});

describe('textoDoValorDoCampo', () => {
  it('mostra marcado como sim ou não, e lista como texto', () => {
    assert.equal(textoDoValorDoCampo('marcado', true), 'sim');
    assert.equal(textoDoValorDoCampo('marcado', 'false'), 'nao');
    assert.equal(textoDoValorDoCampo('marcado', undefined), '');
    assert.equal(textoDoValorDoCampo('multipla', ['a', 'b']), 'a, b');
    assert.equal(textoDoValorDoCampo('data', '2026-10-15T00:00:00Z'), '2026-10-15');
    assert.equal(textoDoValorDoCampo('numero', 7), '7');
  });
});

describe('montarFichaLead', () => {
  const resposta = {
    lead: {
      id: 'lead-1',
      name: 'Tamiris',
      email: 'tami@exemplo.com',
      phone: '+5519999999999',
      organization: 'Loja X',
      job_title: null,
      website: 'https://exemplo.com',
      instagram: '@tami',
      source: 'Prospecção Instagram',
      stage: { id: 's1', name: 'Recém-extraído' },
      created_at: '2026-10-01T10:00:00Z',
    },
    tags: [{ id: 't1', name: 'cliente' }, { id: 't2' }],
    custom_fields: [{ field_name: 'nota_do_lead', value: 8 }],
    notes: [{ id: 'n1', title: 'Primeiro contato', content: 'Pediu proposta', created_at: '2026-10-05T12:00:00Z' }],
    deals: [{ id: 'd1', title: 'Consultoria', deal_value: 1997, created_at: '2026-10-03T09:00:00Z', closed_won_at: null }],
    tasks: [{ id: 'k1', title: 'Retornar', due_date: '2026-10-20T15:00:00Z', created_at: '2026-10-04T08:00:00Z' }],
    purchases: [
      { product_name: 'Mentoria', amount_brl: 997, status: 'approved', payment_method: 'pix', created_at: '2026-10-02T18:00:00Z' },
      { product_name: 'Antiga', amount_brl: 10, status: 'refunded', excluded_at: '2026-10-02T19:00:00Z' },
    ],
    edit_url: 'https://nexus.exemplo/lead/1',
  };

  it('monta contato, etapa, etiquetas, campos com valor e compras sem as excluídas', () => {
    const ficha = montarFichaLead(resposta, [definicaoNumero, definicaoSelecao]);
    assert.ok(ficha);
    assert.equal(ficha.id, 'lead-1');
    assert.equal(ficha.nome, 'Tamiris');
    assert.deepEqual(ficha.contato, {
      nome: 'Tamiris',
      email: 'tami@exemplo.com',
      telefone: '+5519999999999',
      empresa: 'Loja X',
      cargo: '',
      site: 'https://exemplo.com',
      instagram: '@tami',
      origem: 'Prospecção Instagram',
    });
    assert.equal(ficha.etapa, 'Recém-extraído');
    assert.deepEqual(ficha.etiquetas, ['cliente']);
    assert.deepEqual(
      ficha.campos.map((campo) => [campo.nome, campo.valor]),
      [
        ['nota_do_lead', '8'],
        ['lead_qualificado', ''],
      ],
    );
    assert.equal(ficha.compras.length, 1);
    assert.equal(ficha.compras[0].valor, 997);
    assert.equal(ficha.url, 'https://nexus.exemplo/lead/1');
  });

  it('devolve null quando a resposta não traz o lead', () => {
    assert.equal(montarFichaLead({ lead: {} }, []), null);
    assert.equal(montarFichaLead(null, []), null);
  });

  it('o histórico vem do mais recente para o mais antigo, com detalhe em real', () => {
    const historico = historicoDoLead(resposta);
    assert.deepEqual(
      historico.map((evento) => evento.tipo),
      ['nota', 'tarefa', 'negocio', 'compra', 'criacao'],
    );
    assert.equal(historico.find((evento) => evento.tipo === 'compra')?.detalhe, 'R$ 997,00 · aprovada');
    assert.equal(historico.find((evento) => evento.tipo === 'negocio')?.detalhe, 'Em aberto · R$ 1.997,00');
  });

  it('nota longa é cortada no histórico', () => {
    const historico = historicoDoLead({ notes: [{ id: 'n', content: 'x'.repeat(300) }] });
    assert.ok((historico[0].detalhe ?? '').endsWith('…'));
    assert.ok((historico[0].detalhe ?? '').length <= 141);
  });
});
