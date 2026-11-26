import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calcularDirecao,
  identificarGesto,
  ACOES_GESTO,
  LIMIAR_ATIVACAO_PX,
  LIMIAR_DIRECAO_PX,
  type Ponto,
  type DirecaoGesto,
} from '../../src/insta/pagina/gestos-mouse';
import {
  calcularDirecao as calcWhatsApp,
  identificarGesto as idWhatsApp,
} from '../../src/whatsapp/gestos-mouse';

describe('Gestos do mouse (estilo CRXMouse)', () => {
  it('limiares padrão estão calibrados para evitar cliques acidentais', () => {
    assert.equal(LIMIAR_ATIVACAO_PX, 18);
    assert.equal(LIMIAR_DIRECAO_PX, 28);
  });

  it('calcularDirecao: retorna null se movimento for menor que o limiar', () => {
    const origem: Ponto = { x: 100, y: 100 };
    const destinoPequeno: Ponto = { x: 110, y: 105 }; // dx = 10, dy = 5 (< 28)
    assert.equal(calcularDirecao(origem, destinoPequeno), null);
    assert.equal(calcWhatsApp(origem, destinoPequeno), null);
  });

  it('calcularDirecao: reconhece esquerda (L) quando arrastado para a esquerda', () => {
    const origem: Ponto = { x: 200, y: 200 };
    const destinoEsquerda: Ponto = { x: 160, y: 205 }; // dx = -40, dy = 5
    assert.equal(calcularDirecao(origem, destinoEsquerda), 'L');
    assert.equal(calcWhatsApp(origem, destinoEsquerda), 'L');
  });

  it('calcularDirecao: reconhece direita (R) quando arrastado para a direita', () => {
    const origem: Ponto = { x: 200, y: 200 };
    const destinoDireita: Ponto = { x: 250, y: 195 }; // dx = 50, dy = -5
    assert.equal(calcularDirecao(origem, destinoDireita), 'R');
    assert.equal(calcWhatsApp(origem, destinoDireita), 'R');
  });

  it('calcularDirecao: reconhece cima (U) quando arrastado para cima', () => {
    const origem: Ponto = { x: 200, y: 200 };
    const destinoCima: Ponto = { x: 205, y: 150 }; // dx = 5, dy = -50
    assert.equal(calcularDirecao(origem, destinoCima), 'U');
    assert.equal(calcWhatsApp(origem, destinoCima), 'U');
  });

  it('calcularDirecao: reconhece baixo (D) quando arrastado para baixo', () => {
    const origem: Ponto = { x: 200, y: 200 };
    const destinoBaixo: Ponto = { x: 195, y: 260 }; // dx = -5, dy = 60
    assert.equal(calcularDirecao(origem, destinoBaixo), 'D');
    assert.equal(calcWhatsApp(origem, destinoBaixo), 'D');
  });

  it('identificarGesto: mapeia direções simples corretamente', () => {
    const acaoVoltar = identificarGesto(['L']);
    assert.ok(acaoVoltar);
    assert.equal(acaoVoltar.id, 'voltar');
    assert.equal(acaoVoltar.rotulo, 'Voltar');
    assert.equal(acaoVoltar.icone, '←');

    const acaoAvancar = identificarGesto(['R']);
    assert.ok(acaoAvancar);
    assert.equal(acaoAvancar.id, 'avancar');
    assert.equal(acaoAvancar.rotulo, 'Avançar');
    assert.equal(acaoAvancar.icone, '→');

    const acaoTopo = identificarGesto(['U']);
    assert.ok(acaoTopo);
    assert.equal(acaoTopo.id, 'topo');
    assert.equal(acaoTopo.icone, '↑');

    const acaoFim = identificarGesto(['D']);
    assert.ok(acaoFim);
    assert.equal(acaoFim.id, 'fim');
    assert.equal(acaoFim.icone, '↓');
  });

  it('identificarGesto: reconhece sequências compostas (Recarregar UD e DU)', () => {
    const acaoUD = identificarGesto(['U', 'D']);
    assert.ok(acaoUD);
    assert.equal(acaoUD.id, 'recarregar');
    assert.equal(acaoUD.rotulo, 'Recarregar');

    const acaoDU = idWhatsApp(['D', 'U']);
    assert.ok(acaoDU);
    assert.equal(acaoDU.id, 'recarregar');
  });

  it('identificarGesto: retorna null para lista vazia ou gesto desconhecido', () => {
    assert.equal(identificarGesto([]), null);
    assert.equal(identificarGesto(['L', 'R'] as DirecaoGesto[]), null);
  });
});
