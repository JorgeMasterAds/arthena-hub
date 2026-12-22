import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ehAtalhoCtrl, type TeclaPressionada } from '../../src/whatsapp/teclas';
import { type ImagemNaJanela, pontoDoVisualizador } from '../../src/whatsapp/visualizador';

function tecla(sobrescrever: Partial<TeclaPressionada> = {}): TeclaPressionada {
  return { key: 'c', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, repeat: false, ...sobrescrever };
}

describe('ehAtalhoCtrl', () => {
  it('reconhece Ctrl+C sem Shift, em maiúscula ou minúscula', () => {
    assert.equal(ehAtalhoCtrl(tecla(), 'c', false), true);
    assert.equal(ehAtalhoCtrl(tecla({ key: 'C' }), 'c', false), true);
  });

  it('separa Ctrl+Shift de Ctrl sozinho', () => {
    assert.equal(ehAtalhoCtrl(tecla({ shiftKey: true }), 'c', false), false);
    assert.equal(ehAtalhoCtrl(tecla({ key: 'B', shiftKey: true }), 'b', true), true);
    assert.equal(ehAtalhoCtrl(tecla({ key: 'b' }), 'b', true), false);
  });

  it('não conta Alt (AltGr), tecla do Windows, tecla segurada, outra letra nem Ctrl apertado', () => {
    assert.equal(ehAtalhoCtrl(tecla({ altKey: true }), 'c', false), false);
    assert.equal(ehAtalhoCtrl(tecla({ metaKey: true }), 'c', false), false);
    assert.equal(ehAtalhoCtrl(tecla({ repeat: true }), 'c', false), false);
    assert.equal(ehAtalhoCtrl(tecla({ key: 'v' }), 'c', false), false);
    assert.equal(ehAtalhoCtrl(tecla({ ctrlKey: false }), 'c', false), false);
  });
});

function imagem(sobrescrever: Partial<ImagemNaJanela> = {}): ImagemNaJanela {
  return { x: 0, y: 0, largura: 100, altura: 100, visivel: true, naAreaDaConversa: false, emDialogo: false, ...sobrescrever };
}

const JANELA = { largura: 1000, altura: 800 };

describe('pontoDoVisualizador', () => {
  it('não acha visualizador quando só há miniaturas da conversa', () => {
    assert.equal(pontoDoVisualizador([imagem({ x: 500, y: 300, largura: 300, altura: 300 })], JANELA), null);
  });

  it('acha a imagem grande e devolve o centro dela', () => {
    assert.deepEqual(pontoDoVisualizador([imagem({ x: 100, y: 50, largura: 800, altura: 700 })], JANELA), { x: 500, y: 400 });
  });

  it('ignora imagens escondidas, mesmo que sejam grandes', () => {
    const grandeEscondida = imagem({ x: 0, y: 0, largura: 1000, altura: 800, visivel: false });
    assert.equal(pontoDoVisualizador([grandeEscondida], JANELA), null);
  });

  it('não copia uma foto grande no meio da conversa, sem diálogo aberto', () => {
    // Um Ctrl+C com a conversa aberta e nada selecionado não pode trocar a área de transferência por uma foto do chat.
    const fotoDoChat = imagem({ x: 300, y: 100, largura: 600, altura: 600, naAreaDaConversa: true });
    assert.equal(pontoDoVisualizador([fotoDoChat], JANELA), null);
  });

  it('aceita a imagem grande dentro de um diálogo, mesmo que esteja na área da conversa', () => {
    const visualizador = imagem({ x: 0, y: 0, largura: 1000, altura: 800, naAreaDaConversa: true, emDialogo: true });
    assert.deepEqual(pontoDoVisualizador([visualizador], JANELA), { x: 500, y: 400 });
  });

  it('escolhe a maior entre as imagens que servem', () => {
    const media = imagem({ x: 100, y: 100, largura: 500, altura: 400 });
    const maior = imagem({ x: 0, y: 0, largura: 900, altura: 700 });
    assert.deepEqual(pontoDoVisualizador([media, maior], JANELA), { x: 450, y: 350 });
  });

  it('usa só a parte da imagem que cai dentro da janela', () => {
    // Sai pela esquerda e por cima: a parte visível vai de x 0 a 600 e de y 0 a 500.
    const parcial = imagem({ x: -200, y: -100, largura: 800, altura: 600 });
    assert.deepEqual(pontoDoVisualizador([parcial], JANELA), { x: 300, y: 250 });
  });

  it('recusa imagem que cobre menos que a fração mínima da janela', () => {
    // 25% de 1000 x 800 são 200000 px². Uma imagem de 400 x 400 (160000 px²) fica de fora.
    assert.equal(pontoDoVisualizador([imagem({ x: 0, y: 0, largura: 400, altura: 400 })], JANELA), null);
  });
});
