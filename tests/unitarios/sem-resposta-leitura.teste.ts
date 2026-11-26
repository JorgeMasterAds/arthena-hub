import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NoPagina } from '../../src/whatsapp/injecao/arvore';
import { lerLinhaSemResposta, lerListaSemResposta, tipoDaConversa } from '../../src/whatsapp/sem-resposta-leitura';

/** Quarta-feira, 11/11/2026, 12:00 no fuso local. */
const AGORA = new Date(2026, 10, 11, 12, 0).getTime();
const INICIO_DE_HOJE = new Date(2026, 10, 11).getTime();
const ANA = 'false_5511987654321@c.us';

/**
 * Nó falso. `casa` lista os seletores que o nó casa (a página real casa por querySelectorAll). Quem busca nos
 * descendentes filtra por esse `casa`.
 */
function elemento(casa: string[], opcoes: { atributos?: Record<string, string>; texto?: string } = {}): NoPagina {
  return {
    caixa: () => null,
    atributo: (nome) => opcoes.atributos?.[nome] ?? null,
    texto: () => opcoes.texto ?? '',
    procurar: () => [],
    corresponde: (seletor) => casa.includes(seletor),
    pai: () => null,
  };
}

/** Linha da lista com os descendentes dados. */
function linha(descendentes: NoPagina[]): NoPagina {
  return {
    caixa: () => null,
    atributo: () => null,
    texto: () => descendentes.map((filho) => filho.texto()).join(' '),
    procurar: (seletor) => descendentes.filter((filho) => filho.corresponde(seletor)),
    corresponde: () => false,
    pai: () => null,
  };
}

// Pedaços de uma linha. Cada um casa com o seletor que a leitura usa, e com "*" (usado para achar a hora).
const identificador = (valor: string) => elemento(['[data-id]', '*'], { atributos: { 'data-id': valor } });
const nome = (valor: string) => elemento(['span[title]', '*'], { atributos: { title: valor }, texto: valor });
const hora = (valor: string) => elemento(['*'], { texto: valor });
const icone = (valor: string) => elemento(['[data-icon]', '*'], { atributos: { 'data-icon': valor } });

describe('tipoDaConversa', () => {
  it('individual com telefone (@c.us), com ou sem sufixo depois dele', () => {
    assert.equal(tipoDaConversa(ANA), 'individual');
    assert.equal(tipoDaConversa('true_5511987654321@c.us_3EB0ABC'), 'individual');
  });

  it('sem telefone visível (@lid) é individual sem telefone', () => {
    assert.equal(tipoDaConversa('123456789012345@lid'), 'sem-telefone');
  });

  it('grupo, lista de transmissão, identificador ausente e outro formato ficam de fora', () => {
    assert.equal(tipoDaConversa('120363000000000000@g.us'), null);
    assert.equal(tipoDaConversa('status@broadcast'), null);
    assert.equal(tipoDaConversa(null), null);
    assert.equal(tipoDaConversa('canal-desconhecido'), null);
  });
});

describe('lerLinhaSemResposta', () => {
  it('conversa individual com a última mensagem do contato sai com nome, telefone, hora e momento', () => {
    const lida = lerLinhaSemResposta(linha([identificador(ANA), nome('Ana'), hora('10:32')]), AGORA);
    assert.deepEqual(lida, {
      chave: ANA,
      item: {
        nome: 'Ana',
        telefone: '5511987654321',
        rotuloHora: '10:32',
        quandoMs: new Date(2026, 10, 11, 10, 32).getTime(),
      },
    });
  });

  it('a hora mais recente vale mesmo com uma prévia "Sábado" antes dela na linha', () => {
    const lida = lerLinhaSemResposta(linha([identificador(ANA), nome('Ana'), hora('Sábado'), hora('10:32')]), AGORA);
    assert.equal(lida?.item.rotuloHora, '10:32');
    assert.equal(lida?.item.quandoMs, new Date(2026, 10, 11, 10, 32).getTime());
  });

  it('conversa sem telefone (@lid) sai com telefone nulo', () => {
    const lida = lerLinhaSemResposta(linha([identificador('123456789012345@lid'), nome('Bia'), hora('Ontem')]), AGORA);
    assert.equal(lida?.item.telefone, null);
    assert.equal(lida?.item.quandoMs, INICIO_DE_HOJE);
    assert.equal(lida?.item.rotuloHora, 'Ontem');
  });

  it('a última mensagem minha (ícone de envio msg-) deixa a linha de fora', () => {
    const minha = linha([identificador(ANA), nome('Ana'), icone('msg-dblcheck'), hora('10:32')]);
    assert.equal(lerLinhaSemResposta(minha, AGORA), null);
  });

  it('outro ícone da linha (fixada, silenciada) não conta como mensagem minha', () => {
    const fixada = linha([identificador(ANA), nome('Ana'), icone('pinned'), hora('10:32')]);
    assert.notEqual(lerLinhaSemResposta(fixada, AGORA), null);
  });

  it('grupo fica de fora mesmo com hora antiga', () => {
    const grupo = linha([identificador('120363000000000000@g.us'), nome('Turma'), hora('Ontem')]);
    assert.equal(lerLinhaSemResposta(grupo, AGORA), null);
  });

  it('linha sem identificador, sem nome ou sem hora reconhecida fica de fora', () => {
    assert.equal(lerLinhaSemResposta(linha([nome('Ana'), hora('10:32')]), AGORA), null);
    assert.equal(lerLinhaSemResposta(linha([identificador(ANA), hora('10:32')]), AGORA), null);
    assert.equal(lerLinhaSemResposta(linha([identificador(ANA), nome('Ana'), hora('Digitando...')]), AGORA), null);
  });

  it('a hora vem antes da prévia: uma prévia escrita como "Ontem" não troca a hora', () => {
    const lida = lerLinhaSemResposta(linha([identificador(ANA), nome('Ana'), hora('10:32'), hora('Ontem')]), AGORA);
    assert.equal(lida?.item.rotuloHora, '10:32');
  });
});

describe('lerListaSemResposta', () => {
  it('a mesma conversa aparece uma vez só (linha aninhada) e a ordem da página se mantém', () => {
    const itens = lerListaSemResposta(
      [
        linha([identificador(ANA), nome('Ana'), hora('10:32')]),
        linha([identificador(ANA), nome('Ana'), hora('10:32')]),
        linha([identificador('120363000000000000@g.us'), nome('Turma'), hora('Ontem')]),
        linha([identificador('123456789012345@lid'), nome('Bia'), hora('Segunda')]),
      ],
      AGORA,
    );
    assert.deepEqual(itens.map((item) => item.nome), ['Ana', 'Bia']);
  });

  it('respeita o limite de 500 conversas por leitura', () => {
    const linhas = Array.from({ length: 600 }, (_, indice) =>
      linha([identificador(`false_55119${String(indice).padStart(8, '0')}@c.us`), nome(`Contato ${indice}`), hora('Ontem')]),
    );
    assert.equal(lerListaSemResposta(linhas, AGORA).length, 500);
  });

  it('lista vazia devolve lista vazia', () => {
    assert.deepEqual(lerListaSemResposta([], AGORA), []);
  });
});
