import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { faixaPodeAparecer } from '../../src/whatsapp/injecao/faixa-fotos-regras';
import { LARGURA_MAXIMA_DO_MODO_ESTREITO, modoEstreitoEfetivo } from '../../src/whatsapp/injecao/vertical-regras';

describe('modoEstreitoEfetivo: o aviso do Hub vale só com a página até 900 px', () => {
  it('aviso de modo estreito com a página até 900 px vale', () => {
    assert.equal(modoEstreitoEfetivo(true, 800), true);
    assert.equal(modoEstreitoEfetivo(true, LARGURA_MAXIMA_DO_MODO_ESTREITO), true);
  });

  it('página acima de 900 px não é estreita, mesmo com o último aviso do Hub dizendo estreito', () => {
    assert.equal(modoEstreitoEfetivo(true, 901), false);
    assert.equal(modoEstreitoEfetivo(true, 2000), false);
  });

  it('sem aviso de modo estreito, não é estreito, em qualquer largura', () => {
    assert.equal(modoEstreitoEfetivo(false, 500), false);
  });

  it('largura inválida não vale', () => {
    assert.equal(modoEstreitoEfetivo(true, Number.NaN), false);
  });

  it('a regra de modo acompanha a troca de tamanho: estreito, largo, estreito, largo', () => {
    const larguras = [800, 1600, 800, 1600];
    assert.deepEqual(
      larguras.map((largura) => modoEstreitoEfetivo(true, largura)),
      [true, false, true, false],
    );
  });
});

describe('faixaPodeAparecer: a faixa só existe com modo estreito, conversa aberta e página até 900 px', () => {
  it('estreito, conversa na frente e página de 800 px: aparece', () => {
    assert.equal(faixaPodeAparecer({ modoEstreito: true, tela: 'conversa', larguraDaPagina: 800 }), true);
  });

  it('na lista não aparece', () => {
    assert.equal(faixaPodeAparecer({ modoEstreito: true, tela: 'lista', larguraDaPagina: 800 }), false);
  });

  it('página acima de 900 px não tem faixa, mesmo com conversa aberta e aviso estreito', () => {
    assert.equal(faixaPodeAparecer({ modoEstreito: true, tela: 'conversa', larguraDaPagina: 1600 }), false);
  });

  it('modo largo não tem faixa', () => {
    assert.equal(faixaPodeAparecer({ modoEstreito: false, tela: 'conversa', larguraDaPagina: 500 }), false);
  });
});
