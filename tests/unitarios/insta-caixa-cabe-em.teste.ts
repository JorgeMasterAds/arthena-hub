import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { camadaCobreOVideo, type CaixaTela, caixaCabeEm, ehCamadaDecorativa, type Pintura } from '../../src/insta/nucleo/player-regras';

const VIDEO: CaixaTela = { esquerda: 100, topo: 50, direita: 500, base: 450 };

describe('caixaCabeEm (camada que cabe na caixa do vídeo não cobre a barra)', () => {
  it('uma caixa igual à do vídeo cabe', () => {
    assert.equal(caixaCabeEm({ ...VIDEO }, VIDEO), true);
  });

  it('uma caixa menor, dentro do vídeo, cabe', () => {
    assert.equal(caixaCabeEm({ esquerda: 120, topo: 300, direita: 480, base: 440 }, VIDEO), true);
  });

  it('uma caixa 3 px maior que o vídeo cabe com a folga padrão', () => {
    assert.equal(caixaCabeEm({ esquerda: 97, topo: 47, direita: 503, base: 453 }, VIDEO), true);
  });

  it('uma caixa maior que o vídeo, além da folga, não cabe (fundo de janela)', () => {
    assert.equal(caixaCabeEm({ esquerda: 0, topo: 0, direita: 1200, base: 900 }, VIDEO), false);
  });

  it('uma caixa fora do vídeo não cabe', () => {
    assert.equal(caixaCabeEm({ esquerda: 520, topo: 300, direita: 600, base: 440 }, VIDEO), false);
  });

  it('com folga zero, 1 px a mais já não cabe', () => {
    assert.equal(caixaCabeEm({ esquerda: 99, topo: 50, direita: 500, base: 450 }, VIDEO, 0), false);
  });
});

const MENOR: CaixaTela = { esquerda: 120, topo: 300, direita: 480, base: 440 };
/** Degradê dos controles do próprio post: fundo transparente, só gradiente, sem texto, borda nem imagem. */
const DEGRADE: Pintura = { opacidade: 1, alphaDoFundo: 0, fundo: 'gradiente', temBorda: false, temConteudo: false };

describe('camadaCobreOVideo (só camada decorativa que cabe no vídeo deixa a barra à mostra)', () => {
  it('degradê com a mesma caixa do vídeo não cobre', () => {
    assert.equal(ehCamadaDecorativa(DEGRADE), true);
    assert.equal(camadaCobreOVideo(DEGRADE, { ...VIDEO }, VIDEO), false);
  });

  it('degradê menor que o vídeo, dentro dele, também não cobre', () => {
    assert.equal(camadaCobreOVideo(DEGRADE, MENOR, VIDEO), false);
  });

  it('menu com texto menor que o vídeo cobre', () => {
    const menu: Pintura = { opacidade: 1, alphaDoFundo: 1, fundo: 'nenhum', temBorda: false, temConteudo: true };
    assert.equal(ehCamadaDecorativa(menu), false);
    assert.equal(camadaCobreOVideo(menu, MENOR, VIDEO), true);
  });

  it('véu de cor sólida menor que o vídeo cobre', () => {
    const veu: Pintura = { opacidade: 1, alphaDoFundo: 1, fundo: 'nenhum', temBorda: false, temConteudo: false };
    assert.equal(camadaCobreOVideo(veu, MENOR, VIDEO), true);
  });

  it('véu semitransparente cobre: a cor de fundo não é transparente', () => {
    assert.equal(camadaCobreOVideo({ ...DEGRADE, alphaDoFundo: 0.5 }, MENOR, VIDEO), true);
  });

  it('imagem, degradê com borda cobrem, mesmo menores que o vídeo', () => {
    assert.equal(camadaCobreOVideo({ ...DEGRADE, fundo: 'imagem' }, MENOR, VIDEO), true);
    assert.equal(camadaCobreOVideo({ ...DEGRADE, temBorda: true }, MENOR, VIDEO), true);
  });

  it('degradê maior que o vídeo (fundo de janela) cobre', () => {
    assert.equal(camadaCobreOVideo(DEGRADE, { esquerda: 0, topo: 0, direita: 1200, base: 900 }, VIDEO), true);
  });
});
