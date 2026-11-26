import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALTURA_MINIMA_HUB,
  LARGURA_MINIMA_HUB,
  LARGURA_MODO_CELULAR,
  LARGURA_MODO_VERTICAL,
  type LayoutHub,
  type RetanguloVista,
  calcularLayoutHub,
  modoDaLargura,
  pedeModoCelularNoInstagram,
} from '../../src/desktop/layout-responsivo';
import { LARGURA_TRILHO, LARGURA_TRILHO_ESTREITO } from '../../src/desktop/layout-janelas';

const BASE = { painelADireita: false, painelRecolhido: false, gavetaAberta: false };

/** Modo largo: as três vistas se encostam na ordem certa, cobrem a largura inteira e não se sobrepõem. */
function conferirCoberturaLateral(layout: LayoutHub, larguraEsperada: number): void {
  const ordenadas: RetanguloVista[] = [layout.trilho, layout.painel, layout.contas].sort((a, b) => a.x - b.x);
  assert.equal(ordenadas[0].x, 0, 'a primeira vista começa no x = 0');
  for (let indice = 1; indice < ordenadas.length; indice++) {
    const anterior = ordenadas[indice - 1];
    assert.equal(anterior.x + anterior.width, ordenadas[indice].x, 'as vistas se encostam sem buraco nem sobreposição');
  }
  const ultima = ordenadas[ordenadas.length - 1];
  assert.equal(ultima.x + ultima.width, larguraEsperada, 'a última vista termina na borda direita');
}

/** Modos vertical e celular: a faixa estreita é a coluna da esquerda, inteira, e a conta ocupa o resto, de cima a baixo. */
function conferirFaixaNaEsquerda(layout: LayoutHub, largura: number, altura: number): void {
  assert.deepEqual(
    layout.trilho,
    { x: 0, y: 0, width: LARGURA_TRILHO_ESTREITO, height: altura },
    'a faixa é a coluna da esquerda, inteira',
  );
  assert.deepEqual(
    layout.contas,
    { x: LARGURA_TRILHO_ESTREITO, y: 0, width: largura - LARGURA_TRILHO_ESTREITO, height: altura },
    'a conta ocupa o que sobra ao lado da faixa, de cima a baixo',
  );
}

describe('pedeModoCelularNoInstagram: a aba normal do Instagram segue a largura da janela', () => {
  it('no modo largo a aba normal fica no desktop', () => {
    assert.equal(pedeModoCelularNoInstagram('largo'), false);
  });

  it('nos modos vertical e celular a aba normal usa o modo celular', () => {
    assert.equal(pedeModoCelularNoInstagram('vertical'), true);
    assert.equal(pedeModoCelularNoInstagram('celular'), true);
  });

  it('o limite de 900 px decide: 900 px ainda é celular, 901 px volta ao desktop', () => {
    assert.equal(pedeModoCelularNoInstagram(modoDaLargura(900)), true);
    assert.equal(pedeModoCelularNoInstagram(modoDaLargura(901)), false);
  });
});

describe('modoDaLargura: os limites de largura', () => {
  it('acima de 900 px é o modo largo', () => {
    assert.equal(modoDaLargura(901), 'largo');
    assert.equal(modoDaLargura(1280), 'largo');
  });

  it('900 px entra no vertical, e 601 px também', () => {
    assert.equal(modoDaLargura(900), 'vertical');
    assert.equal(modoDaLargura(601), 'vertical');
  });

  it('600 px entra no celular, e 360 px também', () => {
    assert.equal(modoDaLargura(600), 'celular');
    assert.equal(modoDaLargura(360), 'celular');
  });

  it('os limites publicados são 900 e 600', () => {
    assert.equal(LARGURA_MODO_VERTICAL, 900);
    assert.equal(LARGURA_MODO_CELULAR, 600);
  });
});

describe('calcularLayoutHub: modo largo (acima de 900 px) não muda', () => {
  it('o trilho continua com 64 px no largo, e a faixa estreita de 48 px não aparece aqui', () => {
    for (const largura of [901, 1280]) {
      assert.equal(calcularLayoutHub({ ...BASE, largura, altura: 700 }).trilho.width, LARGURA_TRILHO);
    }
    assert.equal(LARGURA_TRILHO, 64);
  });

  it('1280 x 820 com painel à esquerda: trilho 64, painel 360 e conta com o resto', () => {
    assert.deepEqual(calcularLayoutHub({ ...BASE, largura: 1280, altura: 820 }), {
      modo: 'largo',
      trilho: { x: 0, y: 0, width: 64, height: 820 },
      painel: { x: 64, y: 0, width: 360, height: 820 },
      contas: { x: 424, y: 0, width: 856, height: 820 },
    });
  });

  it('com painel à direita a conta fica no meio e o painel no extremo direito', () => {
    assert.deepEqual(calcularLayoutHub({ ...BASE, painelADireita: true, largura: 1280, altura: 820 }), {
      modo: 'largo',
      trilho: { x: 0, y: 0, width: 64, height: 820 },
      contas: { x: 64, y: 0, width: 856, height: 820 },
      painel: { x: 920, y: 0, width: 360, height: 820 },
    });
  });

  it('painel recolhido vira a faixa de 52 px e a conta ganha o espaço', () => {
    assert.deepEqual(calcularLayoutHub({ ...BASE, painelRecolhido: true, largura: 1280, altura: 820 }), {
      modo: 'largo',
      trilho: { x: 0, y: 0, width: 64, height: 820 },
      painel: { x: 64, y: 0, width: 52, height: 820 },
      contas: { x: 116, y: 0, width: 1164, height: 820 },
    });
  });

  it('a gaveta não tem efeito no modo largo', () => {
    const semGaveta = calcularLayoutHub({ ...BASE, largura: 1280, altura: 820 });
    const comGaveta = calcularLayoutHub({ ...BASE, largura: 1280, altura: 820, gavetaAberta: true });
    assert.deepEqual(comGaveta, semGaveta);
  });

  it('as vistas cobrem a largura inteira nos dois lados e nos dois recolhimentos, em 901 px e em 1920 px', () => {
    for (const largura of [901, 980, 1280, 1920]) {
      for (const painelADireita of [false, true]) {
        for (const painelRecolhido of [false, true]) {
          const layout = calcularLayoutHub({ largura, altura: 700, painelADireita, painelRecolhido, gavetaAberta: false });
          conferirCoberturaLateral(layout, largura);
        }
      }
    }
  });
});

describe('calcularLayoutHub: modo vertical (601 a 900 px)', () => {
  it('800 x 900: a faixa fica na esquerda, a conta ocupa o resto e o painel fica escondido com a gaveta fechada', () => {
    const layout = calcularLayoutHub({ ...BASE, largura: 800, altura: 900 });
    assert.equal(layout.modo, 'vertical');
    assert.deepEqual(layout.contas, { x: 48, y: 0, width: 752, height: 900 });
    assert.deepEqual(layout.painel, { x: 0, y: 0, width: 0, height: 0 }, 'gaveta fechada: o painel não ocupa espaço');
    conferirFaixaNaEsquerda(layout, 800, 900);
  });

  it('gaveta aberta: o painel cobre a área da conta, e a faixa continua livre à esquerda para fechar a gaveta', () => {
    const layout = calcularLayoutHub({ ...BASE, largura: 800, altura: 900, gavetaAberta: true });
    assert.deepEqual(layout.painel, layout.contas, 'a gaveta cobre a conta inteira (é ali que fica o escurecido que fecha)');
    assert.equal(layout.painel.x, layout.trilho.width, 'a faixa não fica debaixo da gaveta');
    assert.equal(layout.trilho.width, LARGURA_TRILHO_ESTREITO);
  });

  it('o lado do painel e o painel recolhido não mudam o layout compacto', () => {
    const base = calcularLayoutHub({ ...BASE, largura: 800, altura: 900, gavetaAberta: true });
    const outro = calcularLayoutHub({ ...BASE, largura: 800, altura: 900, gavetaAberta: true, painelADireita: true, painelRecolhido: true });
    assert.deepEqual(outro, base);
  });
});

describe('calcularLayoutHub: modo celular (até 600 px)', () => {
  it('390 x 844: mesma faixa à esquerda, em largura de celular', () => {
    const layout = calcularLayoutHub({ ...BASE, largura: 390, altura: 844 });
    assert.equal(layout.modo, 'celular');
    assert.deepEqual(layout.contas, { x: 48, y: 0, width: 342, height: 844 });
    conferirFaixaNaEsquerda(layout, 390, 844);
  });

  it('a faixa estreita tem 48 px nos modos vertical e celular, com a gaveta aberta ou fechada', () => {
    for (const largura of [360, 390, 600, 601, 800, 900]) {
      for (const gavetaAberta of [false, true]) {
        const layout = calcularLayoutHub({ ...BASE, largura, altura: 700, gavetaAberta });
        assert.equal(layout.trilho.width, 48, `faixa de ${largura} px com gaveta ${gavetaAberta ? 'aberta' : 'fechada'}`);
      }
    }
  });

  it('600 px é celular e 601 px é vertical: o limite de cada modo sai certo nos bounds', () => {
    assert.equal(calcularLayoutHub({ ...BASE, largura: 600, altura: 700 }).modo, 'celular');
    assert.equal(calcularLayoutHub({ ...BASE, largura: 601, altura: 700 }).modo, 'vertical');
  });
});

describe('calcularLayoutHub: a área da conta é exatamente o que sobra da janela', () => {
  it('nos modos estreitos a conta vai da faixa até as bordas direita e de baixo, com a gaveta aberta ou fechada', () => {
    for (const largura of [360, 390, 600, 601, 800, 900]) {
      for (const altura of [520, 844, 900]) {
        for (const gavetaAberta of [false, true]) {
          const layout = calcularLayoutHub({ ...BASE, largura, altura, gavetaAberta });
          assert.equal(layout.trilho.y + layout.trilho.height, altura, 'a faixa termina na borda de baixo');
          assert.equal(layout.contas.x, LARGURA_TRILHO_ESTREITO, 'a conta começa logo depois da faixa');
          assert.equal(layout.contas.x + layout.contas.width, largura, 'a conta termina na borda direita');
          assert.equal(layout.contas.y + layout.contas.height, altura, 'a conta termina na borda de baixo');
          if (gavetaAberta) assert.deepEqual(layout.painel, layout.contas);
        }
      }
    }
  });
});

describe('calcularLayoutHub: tamanhos fora do normal', () => {
  it('abaixo do mínimo (300 x 400) é tratado como 360 x 520: nenhuma largura sai negativa', () => {
    const layout = calcularLayoutHub({ ...BASE, largura: 300, altura: 400, gavetaAberta: true });
    assert.deepEqual(layout.trilho, { x: 0, y: 0, width: LARGURA_TRILHO_ESTREITO, height: ALTURA_MINIMA_HUB });
    assert.deepEqual(layout.contas, {
      x: LARGURA_TRILHO_ESTREITO,
      y: 0,
      width: LARGURA_MINIMA_HUB - LARGURA_TRILHO_ESTREITO,
      height: ALTURA_MINIMA_HUB,
    });
    assert.deepEqual(layout.painel, layout.contas);
    conferirFaixaNaEsquerda(layout, LARGURA_MINIMA_HUB, ALTURA_MINIMA_HUB);
  });

  it('largura ou altura que não são número usam o mínimo, sem NaN nos bounds', () => {
    const layout = calcularLayoutHub({ ...BASE, largura: Number.NaN, altura: Number.POSITIVE_INFINITY });
    assert.equal(layout.modo, 'celular');
    for (const vista of [layout.trilho, layout.painel, layout.contas]) {
      for (const valor of Object.values(vista)) {
        assert.ok(Number.isFinite(valor), 'todos os valores são números finitos');
      }
    }
  });

  it('constantes do mínimo publicadas: 360 x 520', () => {
    assert.equal(LARGURA_MINIMA_HUB, 360);
    assert.equal(ALTURA_MINIMA_HUB, 520);
  });
});
