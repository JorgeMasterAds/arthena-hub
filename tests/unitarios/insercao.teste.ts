import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decidirResultadoInsercao, fragmentoEsperado, MOTIVOS_DE_INSERCAO } from '../../src/whatsapp/insercao';

describe('decidirResultadoInsercao', () => {
  it('dá como inserido quando o conteúdo mudou e o fim esperado apareceu', () => {
    assert.deepEqual(decidirResultadoInsercao({ antes: '', depois: 'Bom dia, tudo bem?', esperado: 'Bom dia, tudo bem?' }), {
      entrou: true,
    });
  });

  it('dá como não inserido quando o conteúdo não mudou, mesmo que o texto já estivesse na caixa', () => {
    assert.deepEqual(decidirResultadoInsercao({ antes: 'Bom dia', depois: 'Bom dia', esperado: 'Bom dia' }), {
      entrou: false,
      motivo: MOTIVOS_DE_INSERCAO.comandoSemEfeito,
    });
  });

  it('dá como não inserido quando a caixa mudou mas o fim esperado não apareceu', () => {
    assert.deepEqual(decidirResultadoInsercao({ antes: '', depois: 'lixo', esperado: 'Bom dia' }), {
      entrou: false,
      motivo: MOTIVOS_DE_INSERCAO.textoNaoApareceu,
    });
  });

  it('aceita o texto quando a caixa já tinha conteúdo antes', () => {
    assert.deepEqual(decidirResultadoInsercao({ antes: 'Oi. ', depois: 'Oi. Bom dia', esperado: 'Bom dia' }), { entrou: true });
  });

  it('trata espaço não separável como espaço comum', () => {
    assert.deepEqual(decidirResultadoInsercao({ antes: '', depois: 'Bom dia', esperado: 'Bom dia' }), { entrou: true });
  });
});

describe('fragmentoEsperado', () => {
  it('tira as quebras de linha, porque a caixa não guarda quebras como texto', () => {
    assert.equal(fragmentoEsperado('Olá\nmundo'), 'Olámundo');
  });

  it('fica só com os últimos 30 caracteres do texto', () => {
    const texto = `${'a'.repeat(40)}FIM`;
    assert.equal(fragmentoEsperado(texto), texto.slice(-30));
  });
});
