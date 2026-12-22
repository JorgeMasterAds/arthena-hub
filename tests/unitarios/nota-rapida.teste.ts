import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { EstadoNotaDaPagina } from '../../src/core/tipos';
import { chipNotaVisivel, LIMITE_PREVIA_NOTA, validarEstadoNota } from '../../src/whatsapp/injecao/pedidos';

const NOTA: EstadoNotaDaPagina = {
  contato: 'Maria Souza',
  previa: 'Ligar depois das 14h',
  linha: 'Ligar depois das 14h',
};

const VAZIO: EstadoNotaDaPagina = { contato: null, previa: null, linha: null };

describe('chipNotaVisivel: o chip só aparece na conversa do contato da nota', () => {
  it('aparece quando o contato aberto é o da nota', () => {
    assert.equal(chipNotaVisivel(NOTA, 'Maria Souza'), true);
  });

  it('ignora diferença de maiúsculas e de acento, como o chip da etapa', () => {
    assert.equal(chipNotaVisivel(NOTA, 'maria souza'), true);
    assert.equal(chipNotaVisivel({ ...NOTA, contato: 'João Pêra' }, 'JOAO pera'), true);
  });

  it('some quando a conversa aberta é de outro contato', () => {
    assert.equal(chipNotaVisivel(NOTA, 'Ana Lima'), false);
  });

  it('some quando não há prévia, ou seja, a nota está vazia ou nula', () => {
    assert.equal(chipNotaVisivel({ ...NOTA, previa: null, linha: null }, 'Maria Souza'), false);
  });

  it('some quando não há conversa aberta ou o estado não traz contato', () => {
    assert.equal(chipNotaVisivel(NOTA, null), false);
    assert.equal(chipNotaVisivel({ ...NOTA, contato: null }, 'Maria Souza'), false);
  });
});

describe('validarEstadoNota: o que chega do processo principal', () => {
  it('dado de tipo errado vira estado vazio, que esconde o chip', () => {
    for (const bruto of [null, undefined, 'Maria Souza', 42, ['Maria Souza']]) {
      assert.deepEqual(validarEstadoNota(bruto), VAZIO);
    }
    assert.equal(chipNotaVisivel(validarEstadoNota(null), 'Maria Souza'), false);
  });

  it('campo de tipo errado vira null e não derruba os outros campos', () => {
    assert.deepEqual(validarEstadoNota({ contato: '  Maria   Souza ', previa: 99, linha: 'Ligar' }), {
      contato: 'Maria Souza',
      previa: null,
      linha: 'Ligar',
    });
  });

  it('prévia acima de 40 caracteres é cortada em 40, contando cada emoji como um caractere', () => {
    const { previa } = validarEstadoNota({ contato: 'Maria', previa: '😀'.repeat(50), linha: 'x' });
    assert.equal(LIMITE_PREVIA_NOTA, 40);
    assert.equal(previa, '😀'.repeat(40));
  });

  it('prévia e primeira linha só com espaços viram null', () => {
    const estado = validarEstadoNota({ contato: 'Maria', previa: '   ', linha: '\t' });
    assert.equal(estado.previa, null);
    assert.equal(estado.linha, null);
  });

  it('a primeira linha do título vai até 300 caracteres', () => {
    assert.equal(validarEstadoNota({ linha: 'a'.repeat(300) }).linha?.length, 300);
    assert.equal(validarEstadoNota({ linha: 'a'.repeat(301) }).linha?.length, 300);
  });
});
