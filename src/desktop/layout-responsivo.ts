/**
 * Layout responsivo da janela principal do Hub. Função pura, sem Electron: o teste unitário confere os números sem abrir
 * janela.
 * - A faixa de contas fica sempre na coluna da esquerda: 64 px no modo largo e 48 px nos modos estreitos. Ela tem as contas, o
 *   botão de novo número, a engrenagem e, nos modos estreitos, o botão que abre o painel.
 * - Largo (acima de 900 px): painel e conta lado a lado, como antes.
 * - Vertical (até 900 px) e celular (até 600 px): a conta ocupa tudo à direita da faixa, e o painel vira gaveta por cima
 *   da conta, aberta só quando pedida. A página da conta recebe a largura real dessa área e faz o próprio layout estreito.
 */
import type { ModoLayout } from '../core/tipos';
import {
  LARGURA_PAINEL,
  LARGURA_PAINEL_RECOLHIDO,
  LARGURA_TRILHO,
  LARGURA_TRILHO_ESTREITO,
  type RetanguloVista,
} from './layout-janelas';

/** Até esta largura o layout é vertical (painel em gaveta sobre a conta). Acima dela, é o largo. */
export const LARGURA_MODO_VERTICAL = 900;
/** Até esta largura o layout é celular: mesmo desenho do vertical, em largura de celular. */
export const LARGURA_MODO_CELULAR = 600;
/** Menor largura da janela do Hub. A janela não encolhe além disso. */
export const LARGURA_MINIMA_HUB = 360;
/** Menor altura da janela do Hub. */
export const ALTURA_MINIMA_HUB = 520;

export interface ParametrosLayoutHub {
  /** Tamanho da área de conteúdo da janela, em pixels. */
  largura: number;
  altura: number;
  /** Só vale no modo largo: true põe o painel no extremo direito. */
  painelADireita: boolean;
  /** Só vale no modo largo: painel recolhido vira a faixa de 52 px. */
  painelRecolhido: boolean;
  /** Só vale nos modos vertical e celular: a gaveta do painel está aberta sobre a conta. */
  gavetaAberta: boolean;
  /** Conta sem ferramentas (Telegram): o painel some e a conta ocupa tudo à direita da faixa. */
  semPainel?: boolean;
}

export interface LayoutHub {
  modo: ModoLayout;
  /** Faixa de contas: coluna à esquerda em todos os modos. */
  trilho: RetanguloVista;
  /** Painel do Arthena. Nos modos estreitos fica zerado com a gaveta fechada e cobre a área da conta quando aberta. */
  painel: RetanguloVista;
  /** Área da conta (WhatsApp, Instagram ou Telegram): o espaço que sobra ao lado da faixa e do painel. */
  contas: RetanguloVista;
}

const RETANGULO_ZERADO: RetanguloVista = { x: 0, y: 0, width: 0, height: 0 };

/** Modo pela largura: até 600 px é celular, até 900 px é vertical e acima disso é largo. Os limites entram no modo menor. */
export function modoDaLargura(largura: number): ModoLayout {
  if (largura <= LARGURA_MODO_CELULAR) return 'celular';
  if (largura <= LARGURA_MODO_VERTICAL) return 'vertical';
  return 'largo';
}

/**
 * A aba normal do Instagram usa o modo celular (identificador e toque de iPhone) enquanto a janela estiver estreita.
 * No layout de desktop espremido, o balão de comentários de um post aberto não responde; no celular abre a tela de
 * comentários. No modo largo a aba volta ao desktop.
 */
export function pedeModoCelularNoInstagram(modo: ModoLayout): boolean {
  return modo !== 'largo';
}

/**
 * Bounds de cada vista para a janela do tamanho dado. Tamanho abaixo do mínimo é tratado como o mínimo, assim nenhuma
 * largura sai negativa, mesmo quando a janela é encolhida além do permitido.
 */
export function calcularLayoutHub(parametros: ParametrosLayoutHub): LayoutHub {
  const largura = Number.isFinite(parametros.largura)
    ? Math.max(Math.round(parametros.largura), LARGURA_MINIMA_HUB)
    : LARGURA_MINIMA_HUB;
  const altura = Number.isFinite(parametros.altura)
    ? Math.max(Math.round(parametros.altura), ALTURA_MINIMA_HUB)
    : ALTURA_MINIMA_HUB;
  const modo = modoDaLargura(largura);
  // A faixa é mais estreita nos modos estreitos, para a conta ganhar o espaço. No modo largo, continua como era.
  const larguraTrilho = modo === 'largo' ? LARGURA_TRILHO : LARGURA_TRILHO_ESTREITO;
  const trilho: RetanguloVista = { x: 0, y: 0, width: larguraTrilho, height: altura };

  if (parametros.semPainel === true) {
    return {
      modo,
      trilho,
      contas: { x: larguraTrilho, y: 0, width: largura - larguraTrilho, height: altura },
      painel: { ...RETANGULO_ZERADO },
    };
  }

  if (modo === 'largo') {
    const larguraPainel = parametros.painelRecolhido ? LARGURA_PAINEL_RECOLHIDO : LARGURA_PAINEL;
    const larguraContas = largura - larguraTrilho - larguraPainel;
    if (parametros.painelADireita) {
      return {
        modo,
        trilho,
        contas: { x: larguraTrilho, y: 0, width: larguraContas, height: altura },
        painel: { x: largura - larguraPainel, y: 0, width: larguraPainel, height: altura },
      };
    }
    return {
      modo,
      trilho,
      painel: { x: larguraTrilho, y: 0, width: larguraPainel, height: altura },
      contas: { x: larguraTrilho + larguraPainel, y: 0, width: larguraContas, height: altura },
    };
  }

  // Modos estreitos: a conta começa logo depois da faixa e vai até a borda direita. A gaveta cobre essa mesma área.
  const contas: RetanguloVista = { x: larguraTrilho, y: 0, width: largura - larguraTrilho, height: altura };
  return {
    modo,
    trilho,
    contas,
    painel: parametros.gavetaAberta ? { ...contas } : { ...RETANGULO_ZERADO },
  };
}
