import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALTURA_MINIMA_JANELA,
  LARGURA_MINIMA_JANELA,
  type LayoutJanela,
  type RetanguloVista,
  calcularLayout,
} from '../../src/desktop/layout-janelas';

const JANELA = { largura: 1280, altura: 820 };

/** Confere que as três vistas se encostam na ordem certa e cobrem a largura inteira, sem sobrepor. */
function conferirCobertura(layout: LayoutJanela, larguraEsperada: number): void {
  const ordenadas: RetanguloVista[] = [layout.trilho, layout.painel, layout.contas].sort((a, b) => a.x - b.x);
  assert.equal(ordenadas[0].x, 0, 'a primeira vista começa no x = 0');
  for (let indice = 1; indice < ordenadas.length; indice++) {
    const anterior = ordenadas[indice - 1];
    assert.equal(anterior.x + anterior.width, ordenadas[indice].x, 'as vistas se encostam sem buraco nem sobreposição');
  }
  const ultima = ordenadas[ordenadas.length - 1];
  assert.equal(ultima.x + ultima.width, larguraEsperada, 'a última vista termina na borda direita');
}

describe('calcularLayout: painel à esquerda do WhatsApp (padrão)', () => {
  it('painel aberto em 1280 x 820: trilho 64, painel 360 e WhatsApp com o resto', () => {
    assert.deepEqual(calcularLayout({ ...JANELA, painelADireita: false, painelRecolhido: false }), {
      trilho: { x: 0, y: 0, width: 64, height: 820 },
      painel: { x: 64, y: 0, width: 360, height: 820 },
      contas: { x: 424, y: 0, width: 856, height: 820 },
    });
  });

  it('painel recolhido: 52 px colados ao trilho e o WhatsApp ganha o espaço', () => {
    assert.deepEqual(calcularLayout({ ...JANELA, painelADireita: false, painelRecolhido: true }), {
      trilho: { x: 0, y: 0, width: 64, height: 820 },
      painel: { x: 64, y: 0, width: 52, height: 820 },
      contas: { x: 116, y: 0, width: 1164, height: 820 },
    });
  });
});

describe('calcularLayout: painel à direita', () => {
  it('trilho à esquerda, WhatsApp no meio e painel no extremo direito', () => {
    assert.deepEqual(calcularLayout({ ...JANELA, painelADireita: true, painelRecolhido: false }), {
      trilho: { x: 0, y: 0, width: 64, height: 820 },
      contas: { x: 64, y: 0, width: 856, height: 820 },
      painel: { x: 920, y: 0, width: 360, height: 820 },
    });
  });

  it('painel recolhido fica colado na borda direita com 52 px', () => {
    assert.deepEqual(calcularLayout({ ...JANELA, painelADireita: true, painelRecolhido: true }), {
      trilho: { x: 0, y: 0, width: 64, height: 820 },
      contas: { x: 64, y: 0, width: 1164, height: 820 },
      painel: { x: 1228, y: 0, width: 52, height: 820 },
    });
  });
});

describe('calcularLayout: janela estreita', () => {
  it('largura abaixo do mínimo é calculada com 980 e nenhuma vista fica com largura negativa', () => {
    const layout = calcularLayout({ largura: 500, altura: 300, painelADireita: false, painelRecolhido: false });
    assert.equal(LARGURA_MINIMA_JANELA, 980);
    assert.deepEqual(layout.contas, { x: 424, y: 0, width: 556, height: 600 });
    assert.equal(layout.trilho.height, ALTURA_MINIMA_JANELA);
    assert.ok(layout.contas.width > 0);
    conferirCobertura(layout, LARGURA_MINIMA_JANELA);
  });

  it('com painel à direita e recolhido, a área do WhatsApp continua com a largura mínima', () => {
    const layout = calcularLayout({ largura: 700, altura: 820, painelADireita: true, painelRecolhido: true });
    assert.deepEqual(layout.painel, { x: 928, y: 0, width: 52, height: 820 });
    assert.deepEqual(layout.contas, { x: 64, y: 0, width: 864, height: 820 });
    conferirCobertura(layout, LARGURA_MINIMA_JANELA);
  });
});

describe('calcularLayout: cobertura da janela', () => {
  it('em vários tamanhos e nas quatro combinações, as vistas se encostam e cobrem a largura inteira', () => {
    for (const largura of [980, 1024, 1280, 1366, 1600, 1920, 2560]) {
      for (const painelADireita of [false, true]) {
        for (const painelRecolhido of [false, true]) {
          const layout = calcularLayout({ largura, altura: 820, painelADireita, painelRecolhido });
          conferirCobertura(layout, largura);
          for (const vista of [layout.trilho, layout.painel, layout.contas]) {
            assert.equal(vista.y, 0);
            assert.equal(vista.height, 820);
          }
        }
      }
    }
  });
});
