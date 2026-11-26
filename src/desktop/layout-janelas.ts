/**
 * Layout da janela principal: faixa de contas (trilho), painel de ferramentas e área do WhatsApp.
 * Função pura, sem Electron: o teste unitário confere os números sem abrir janela.
 */

/** Largura da faixa de contas (trilho) no modo largo. Fica sempre no x = 0. */
export const LARGURA_TRILHO = 64;
/** Largura da faixa de contas nos modos estreitos (vertical e celular): sobra mais espaço para a conta. */
export const LARGURA_TRILHO_ESTREITO = 48;
/** Largura do painel de ferramentas quando está aberto. */
export const LARGURA_PAINEL = 360;
/** Largura do painel recolhido: sobra só a faixa dos botões. */
export const LARGURA_PAINEL_RECOLHIDO = 52;
/** Menor largura da janela principal. É também o minWidth da janela, então o cálculo nunca recebe menos que isso. */
export const LARGURA_MINIMA_JANELA = 980;
/** Menor altura da janela principal. É também o minHeight da janela. */
export const ALTURA_MINIMA_JANELA = 600;

export interface ParametrosLayout {
  /** Tamanho da área de conteúdo da janela, em pixels. */
  largura: number;
  altura: number;
  /** false: trilho, painel e WhatsApp, nessa ordem. true: trilho, WhatsApp e painel no extremo direito. */
  painelADireita: boolean;
  painelRecolhido: boolean;
}

export interface RetanguloVista {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutJanela {
  trilho: RetanguloVista;
  painel: RetanguloVista;
  /** Área das contas (WhatsApp): o espaço que sobra entre a faixa e o painel. */
  contas: RetanguloVista;
}

/**
 * Bounds de cada vista. Janela menor que o mínimo é calculada como se tivesse o mínimo,
 * assim nenhuma largura sai negativa, mesmo quando a janela é encolhida além do permitido.
 */
export function calcularLayout(parametros: ParametrosLayout): LayoutJanela {
  const largura = Math.max(parametros.largura, LARGURA_MINIMA_JANELA);
  const altura = Math.max(parametros.altura, ALTURA_MINIMA_JANELA);
  const larguraPainel = parametros.painelRecolhido ? LARGURA_PAINEL_RECOLHIDO : LARGURA_PAINEL;
  const larguraContas = largura - LARGURA_TRILHO - larguraPainel;
  const trilho: RetanguloVista = { x: 0, y: 0, width: LARGURA_TRILHO, height: altura };

  if (parametros.painelADireita) {
    return {
      trilho,
      contas: { x: LARGURA_TRILHO, y: 0, width: larguraContas, height: altura },
      painel: { x: largura - larguraPainel, y: 0, width: larguraPainel, height: altura },
    };
  }
  return {
    trilho,
    painel: { x: LARGURA_TRILHO, y: 0, width: larguraPainel, height: altura },
    contas: { x: LARGURA_TRILHO + larguraPainel, y: 0, width: larguraContas, height: altura },
  };
}
