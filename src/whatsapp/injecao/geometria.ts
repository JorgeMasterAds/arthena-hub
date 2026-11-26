/**
 * Geometria da janela, em pixels de viewport (os mesmos valores de clientX, clientY e getBoundingClientRect).
 * Funções puras, usadas pela escolha de linha e pelo posicionamento dos menus.
 */

export interface Ponto {
  x: number;
  y: number;
}

export interface Retangulo {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

export interface Dimensoes {
  largura: number;
  altura: number;
}

/** Distância do ponto até o retângulo. Zero quando o ponto está dentro dele ou na borda. */
export function distanciaAteRetangulo(ponto: Ponto, caixa: Retangulo): number {
  const dx = Math.max(caixa.x - ponto.x, 0, ponto.x - (caixa.x + caixa.largura));
  const dy = Math.max(caixa.y - ponto.y, 0, ponto.y - (caixa.y + caixa.altura));
  return Math.hypot(dx, dy);
}

/** Área do retângulo, nunca negativa. */
export function areaDoRetangulo(caixa: Retangulo): number {
  return Math.max(0, caixa.largura) * Math.max(0, caixa.altura);
}

/**
 * Posição de um menu flutuante ancorado a um elemento (por exemplo, o botão do cabeçalho).
 * Abre logo abaixo da âncora, alinhado à borda esquerda dela. Sem espaço à direita, alinha pela borda
 * direita. Sem espaço embaixo, abre acima. O resultado nunca sai da janela, respeitando a margem.
 */
export function posicionarMenu(ancora: Retangulo, menu: Dimensoes, janela: Dimensoes, margem = 8): Ponto {
  const abaixo = ancora.y + ancora.altura + margem;
  const acima = ancora.y - menu.altura - margem;
  const cabeEmBaixo = abaixo + menu.altura <= janela.altura - margem;
  const y = cabeEmBaixo || acima < margem ? abaixo : acima;
  const x = ancora.x + menu.largura <= janela.largura - margem ? ancora.x : ancora.x + ancora.largura - menu.largura;
  return {
    x: limitar(x, margem, janela.largura - menu.largura - margem),
    y: limitar(y, margem, janela.altura - menu.altura - margem),
  };
}

/** Limita o valor ao intervalo. Se o intervalo ficar invertido (menu maior que a janela), usa o mínimo. */
function limitar(valor: number, minimo: number, maximo: number): number {
  if (maximo < minimo) {
    return minimo;
  }
  return Math.min(Math.max(valor, minimo), maximo);
}
