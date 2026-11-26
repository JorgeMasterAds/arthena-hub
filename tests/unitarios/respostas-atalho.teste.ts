import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ehDigitacaoDeAtalho, LIMITE_SUGESTOES_ATALHO, respostasDoAtalho } from '../../src/core/respostas';
import type { RespostaPronta } from '../../src/core/tipos';

function resposta(atalho: string, usos = 0, titulo = atalho): RespostaPronta {
  return {
    id: `id${atalho}`,
    titulo,
    atalho,
    texto: `Texto de ${atalho}`,
    usos,
    criadaEm: '2026-10-22T10:00:00.000Z',
    atualizadaEm: '2026-10-22T10:00:00.000Z',
  };
}

const RESPOSTAS = [
  resposta('/oi', 1, 'Primeiro contato'),
  resposta('/preco', 5, 'Preço'),
  resposta('/orcamento', 3, 'Orçamento'),
  resposta('/proposta', 0, 'Proposta'),
];

const atalhosDe = (respostas: RespostaPronta[]) => respostas.map((item) => item.atalho);

describe('ehDigitacaoDeAtalho', () => {
  it('vale para a barra sozinha e para a barra seguida de letras, sem espaço', () => {
    assert.equal(ehDigitacaoDeAtalho('/'), true);
    assert.equal(ehDigitacaoDeAtalho('/oi'), true);
  });

  it('não vale para texto vazio, sem barra no começo, com espaço ou com quebra de linha', () => {
    assert.equal(ehDigitacaoDeAtalho(''), false);
    assert.equal(ehDigitacaoDeAtalho('oi'), false);
    assert.equal(ehDigitacaoDeAtalho('oi /oi'), false);
    assert.equal(ehDigitacaoDeAtalho('/oi tudo'), false);
    assert.equal(ehDigitacaoDeAtalho('/oi\n'), false);
  });
});

describe('respostasDoAtalho', () => {
  it('com só a barra, devolve as respostas com atalho na ordem do menu (mais usadas primeiro)', () => {
    assert.deepEqual(atalhosDe(respostasDoAtalho('/', RESPOSTAS)), ['/preco', '/orcamento', '/oi', '/proposta']);
  });

  it('deixa de fora as respostas cujo atalho não começa com barra', () => {
    assert.deepEqual(atalhosDe(respostasDoAtalho('/', [resposta('oi', 9), resposta('/tudo', 0)])), ['/tudo']);
  });

  it('filtra pelo começo do atalho digitado', () => {
    assert.deepEqual(atalhosDe(respostasDoAtalho('/o', RESPOSTAS)), ['/orcamento', '/oi']);
    assert.deepEqual(atalhosDe(respostasDoAtalho('/oi', RESPOSTAS)), ['/oi']);
  });

  it('não diferencia maiúsculas nem acentos, nos dois sentidos', () => {
    assert.deepEqual(atalhosDe(respostasDoAtalho('/OR', RESPOSTAS)), ['/orcamento']);
    const comAcento = [resposta('/preço', 2), resposta('/orçamento', 1), resposta('/proposta', 0)];
    assert.deepEqual(atalhosDe(respostasDoAtalho('/prec', comAcento)), ['/preço']);
    assert.deepEqual(atalhosDe(respostasDoAtalho('/ORÇ', comAcento)), ['/orçamento']);
  });

  it('mostra no máximo 8 respostas, as mais usadas primeiro', () => {
    const muitas = Array.from({ length: 12 }, (_, indice) => resposta(`/x${indice}`, indice));
    const achadas = respostasDoAtalho('/x', muitas);
    assert.equal(LIMITE_SUGESTOES_ATALHO, 8);
    assert.equal(achadas.length, 8);
    assert.equal(achadas[0].atalho, '/x11');
    assert.equal(achadas[7].atalho, '/x4');
  });

  it('devolve lista vazia quando o texto não é um atalho em digitação', () => {
    assert.deepEqual(respostasDoAtalho('/oi tudo', RESPOSTAS), []);
    assert.deepEqual(respostasDoAtalho('oi', RESPOSTAS), []);
    assert.deepEqual(respostasDoAtalho('', RESPOSTAS), []);
  });

  it('devolve lista vazia quando nenhum atalho começa com o que foi digitado', () => {
    assert.deepEqual(respostasDoAtalho('/zzz', RESPOSTAS), []);
  });

  it('não altera a lista recebida', () => {
    const antes = atalhosDe(RESPOSTAS);
    respostasDoAtalho('/', RESPOSTAS);
    assert.deepEqual(atalhosDe(RESPOSTAS), antes);
  });
});
