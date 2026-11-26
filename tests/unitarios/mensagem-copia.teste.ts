import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NoPagina } from '../../src/whatsapp/injecao/arvore';
import { montarMensagemSobCursor, type SeletoresMensagem } from '../../src/whatsapp/injecao/pedidos';

interface NoFalsoOpcoes {
  casa?: string[];
  texto?: string;
  filhos?: Record<string, NoPagina[]>;
  atributos?: Record<string, string>;
  pai?: NoPagina | null;
}

/** Nó da página em forma de teste: só o que montarMensagemSobCursor consulta. */
function noFalso(opcoes: NoFalsoOpcoes = {}): NoPagina {
  return {
    caixa: () => ({ x: 0, y: 0, largura: 10, altura: 10 }),
    atributo: (nome) => opcoes.atributos?.[nome] ?? null,
    texto: () => opcoes.texto ?? '',
    procurar: (seletor) => opcoes.filhos?.[seletor] ?? [],
    corresponde: (seletor) => opcoes.casa?.includes(seletor) ?? false,
    pai: () => opcoes.pai ?? null,
  };
}

const SELETORES: SeletoresMensagem = {
  mensagem: ['.message-in', '.message-out'],
  texto: 'span.selectable-text',
  audio: ['audio'],
  identificador: ['[data-id]'],
};

const PONTO = { x: 10, y: 20 };
const SEM_SELECAO = { texto: '', dentroDaMensagem: false };

/** Bolha de texto: o trecho "Bom dia" fica no span de texto; hora e status ficam fora dele. */
function bolha(texto: string): NoPagina {
  return noFalso({
    casa: ['.message-in'],
    atributos: { 'data-id': 'false_5511999999999@c.us_ABC' },
    filhos: { 'span.selectable-text': [noFalso({ texto })] },
  });
}

describe('montarMensagemSobCursor: texto da bolha', () => {
  it('sem seleção, o texto e o texto da bolha são o texto inteiro da bolha', () => {
    const mensagem = montarMensagemSobCursor(bolha('Bom dia'), PONTO, SEM_SELECAO, SELETORES);
    assert.equal(mensagem?.texto, 'Bom dia');
    assert.equal(mensagem?.textoDaBolha, 'Bom dia');
    assert.equal(mensagem?.ehAudio, false);
  });

  it('com seleção dentro da bolha, o texto é a seleção e o texto da bolha continua inteiro', () => {
    const mensagem = montarMensagemSobCursor(bolha('Bom dia'), PONTO, { texto: 'dia', dentroDaMensagem: true }, SELETORES);
    assert.equal(mensagem?.texto, 'dia');
    assert.equal(mensagem?.textoDaBolha, 'Bom dia');
  });

  it('seleção fora da bolha não troca o texto', () => {
    const mensagem = montarMensagemSobCursor(bolha('Bom dia'), PONTO, { texto: 'outra coisa', dentroDaMensagem: false }, SELETORES);
    assert.equal(mensagem?.texto, 'Bom dia');
    assert.equal(mensagem?.textoDaBolha, 'Bom dia');
  });

  it('clique fora de qualquer mensagem não monta nada', () => {
    assert.equal(montarMensagemSobCursor(noFalso({ texto: 'Lista' }), PONTO, SEM_SELECAO, SELETORES), null);
  });

  it('bolha sem texto e sem áudio (só imagem) não vira mensagem', () => {
    assert.equal(montarMensagemSobCursor(bolha(''), PONTO, SEM_SELECAO, SELETORES), null);
  });

  it('mensagem de áudio sem texto sai com o texto da bolha nulo', () => {
    const audio = noFalso({ casa: ['.message-in'], filhos: { audio: [noFalso()] } });
    const mensagem = montarMensagemSobCursor(audio, PONTO, SEM_SELECAO, SELETORES);
    assert.equal(mensagem?.ehAudio, true);
    assert.equal(mensagem?.textoDaBolha, null);
  });
});
