import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ehRotaDoDirect, escolherCaixaDoDirect, limparTextoDaCaixa } from '../../src/insta/pagina/direct-regras';

describe('ehRotaDoDirect', () => {
  it('vale para /direct e para tudo que está dentro dele', () => {
    assert.equal(ehRotaDoDirect('/direct'), true);
    assert.equal(ehRotaDoDirect('/direct/'), true);
    assert.equal(ehRotaDoDirect('/direct/inbox/'), true);
    assert.equal(ehRotaDoDirect('/direct/t/340282366841710300949128/'), true);
  });

  it('não vale fora do Direct, nem para rota que só começa com as mesmas letras', () => {
    assert.equal(ehRotaDoDirect('/'), false);
    assert.equal(ehRotaDoDirect('/p/ABC123/'), false);
    assert.equal(ehRotaDoDirect('/jorgemaster.ads/'), false);
    assert.equal(ehRotaDoDirect('/directory/'), false);
    assert.equal(ehRotaDoDirect(''), false);
  });
});

describe('escolherCaixaDoDirect', () => {
  it('escolhe o primeiro candidato visível e fora de diálogo, na ordem da página', () => {
    const escolhida = escolherCaixaDoDirect([
      { elemento: 'escondida', visivel: false, emDialogo: false },
      { elemento: 'do-dialogo', visivel: true, emDialogo: true },
      { elemento: 'composer', visivel: true, emDialogo: false },
      { elemento: 'outra', visivel: true, emDialogo: false },
    ]);
    assert.equal(escolhida, 'composer');
  });

  it('devolve null quando nenhum candidato serve', () => {
    assert.equal(escolherCaixaDoDirect([]), null);
    assert.equal(escolherCaixaDoDirect([{ elemento: 'x', visivel: true, emDialogo: true }]), null);
    assert.equal(escolherCaixaDoDirect([{ elemento: 'x', visivel: false, emDialogo: false }]), null);
  });
});

describe('limparTextoDaCaixa', () => {
  it('tira os caracteres de largura zero que o editor deixa na caixa', () => {
    assert.equal(limparTextoDaCaixa('​/oi﻿'), '/oi');
    assert.equal(limparTextoDaCaixa('‍/preco​'), '/preco');
  });

  it('não mexe no resto do texto', () => {
    assert.equal(limparTextoDaCaixa('/oi tudo'), '/oi tudo');
    assert.equal(limparTextoDaCaixa(''), '');
  });
});
