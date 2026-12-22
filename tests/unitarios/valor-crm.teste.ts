import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lerValorCrm, valorCrmParaCampo } from '../../src/painel/componentes/crm/formatar-crm';

describe('Valor do negócio no CRM', () => {
  it('ponto de milhar sem vírgula é milhar, não decimal', () => {
    assert.equal(lerValorCrm('1.997'), 1997);
    assert.equal(lerValorCrm('R$ 2.500'), 2500);
    assert.equal(lerValorCrm('1.234.567'), 1234567);
  });

  it('jeito brasileiro com vírgula e ponto decimal continuam valendo', () => {
    assert.equal(lerValorCrm('1.234,56'), 1234.56);
    assert.equal(lerValorCrm('R$ 97,90'), 97.9);
    assert.equal(lerValorCrm('1234.56'), 1234.56);
    assert.equal(lerValorCrm('497'), 497);
  });

  it('vazio vira null; texto inválido vira NaN', () => {
    assert.equal(lerValorCrm('  '), null);
    assert.ok(Number.isNaN(lerValorCrm('abc') as number));
  });

  it('campo mostra no padrão brasileiro e volta ao mesmo número', () => {
    assert.equal(valorCrmParaCampo(1997), '1.997,00');
    assert.equal(valorCrmParaCampo(1234.5), '1.234,50');
    assert.equal(valorCrmParaCampo(null), '');
    assert.equal(lerValorCrm(valorCrmParaCampo(1997)), 1997);
  });
});
