import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { montarLinkConversa, numeroComDdi, somenteDigitos } from '../../src/core/abrir-conversa';

const INICIO = 'https://web.whatsapp.com/send?phone=';

describe('somenteDigitos', () => {
  it('tira tudo que não é número', () => {
    assert.equal(somenteDigitos('+55 (11) 99999-0000'), '5511999990000');
  });

  it('texto sem nenhum número vira vazio', () => {
    assert.equal(somenteDigitos('oi, tudo bem'), '');
  });
});

describe('numeroComDdi', () => {
  it('põe o 55 quando vem só com DDD (celular de 11 dígitos ou fixo de 10)', () => {
    assert.equal(numeroComDdi('(11) 99999-0000'), '5511999990000');
    assert.equal(numeroComDdi('(11) 3333-4444'), '551133334444');
  });

  it('não repete o 55 quando o número já vem com o código do país', () => {
    assert.equal(numeroComDdi('+55 11 99999-0000'), '5511999990000');
    assert.equal(numeroComDdi('55 11 3333-4444'), '551133334444');
  });

  it('DDD 55 sem o código do país também ganha o 55 do Brasil', () => {
    assert.equal(numeroComDdi('(55) 3333-4444'), '555533334444');
  });

  it('número com outra quantidade de dígitos fica como está', () => {
    assert.equal(numeroComDdi('99990000'), '99990000');
    assert.equal(numeroComDdi('5511999990000'), '5511999990000');
  });
});

describe('montarLinkConversa', () => {
  it('monta o link só com o número limpo quando não há texto', () => {
    assert.deepEqual(montarLinkConversa({ numero: '(11) 99999-0000' }), {
      ok: true,
      numero: '5511999990000',
      url: `${INICIO}5511999990000`,
    });
  });

  it('aceita o número com sinal de mais, código do país e espaços', () => {
    assert.deepEqual(montarLinkConversa({ numero: ' +55 11 99999-0000 ' }), {
      ok: true,
      numero: '5511999990000',
      url: `${INICIO}5511999990000`,
    });
  });

  it('codifica o texto no link', () => {
    assert.deepEqual(montarLinkConversa({ numero: '11999990000', texto: 'Olá, tudo bem? Vale 10% + frete & brinde' }), {
      ok: true,
      numero: '5511999990000',
      url: `${INICIO}5511999990000&text=Ol%C3%A1%2C%20tudo%20bem%3F%20Vale%2010%25%20%2B%20frete%20%26%20brinde`,
    });
  });

  it('texto só com espaços não entra no link', () => {
    assert.deepEqual(montarLinkConversa({ numero: '11999990000', texto: '   ' }), {
      ok: true,
      numero: '5511999990000',
      url: `${INICIO}5511999990000`,
    });
  });

  it('tira os espaços das pontas do texto', () => {
    assert.deepEqual(montarLinkConversa({ numero: '11999990000', texto: '  oi  ' }), {
      ok: true,
      numero: '5511999990000',
      url: `${INICIO}5511999990000&text=oi`,
    });
  });

  it('exige o DDD: de 10 a 15 dígitos; 8 ou 9 dígitos sem DDD são recusados', () => {
    assert.deepEqual(montarLinkConversa({ numero: '99990000' }), { ok: false, erro: 'Número incompleto. Digite o número com DDD.' });
    assert.deepEqual(montarLinkConversa({ numero: '999990000' }), { ok: false, erro: 'Número incompleto. Digite o número com DDD.' });
    assert.equal(montarLinkConversa({ numero: '1133334444' }).ok, true);
    assert.equal(montarLinkConversa({ numero: '123456789012345' }).ok, true);
  });

  it('campo vazio ou sem nenhum dígito pede o DDD', () => {
    const pedido = { ok: false, erro: 'Digite o número com DDD.' };
    assert.deepEqual(montarLinkConversa({ numero: '' }), pedido);
    assert.deepEqual(montarLinkConversa({ numero: '  -  ' }), pedido);
    assert.deepEqual(montarLinkConversa({ numero: 'abc' }), pedido);
  });

  it('número com menos de 8 dígitos fica incompleto', () => {
    assert.deepEqual(montarLinkConversa({ numero: '9999-000' }), {
      ok: false,
      erro: 'Número incompleto. Digite o número com DDD.',
    });
  });

  it('número com mais de 15 dígitos é longo demais', () => {
    assert.deepEqual(montarLinkConversa({ numero: '1234567890123456' }), {
      ok: false,
      erro: 'Número longo demais. Confira os dígitos.',
    });
  });
});
