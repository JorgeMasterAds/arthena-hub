/**
 * Visualizador de imagem do WhatsApp: o Ctrl+C copia a imagem que está aberta. Funções puras: a página mede as
 * imagens e entrega a lista; aqui se escolhe a imagem e o ponto onde o processo principal copia. Sem acesso à página.
 */

/** Uma imagem ou canvas da página, já medido na janela. */
export interface ImagemNaJanela {
  x: number;
  y: number;
  largura: number;
  altura: number;
  /** Falso quando a imagem está escondida (display ou visibility). */
  visivel: boolean;
  /** Verdadeiro quando a imagem está dentro da conversa aberta ou da lista de conversas (miniaturas e fotos do chat). */
  naAreaDaConversa: boolean;
  /** Verdadeiro quando a imagem está dentro de um diálogo do WhatsApp (o visualizador costuma ser um). */
  emDialogo: boolean;
}

export interface TamanhoDaJanela {
  largura: number;
  altura: number;
}

/**
 * Parte da janela que a imagem precisa cobrir (na área visível) para ser o visualizador. As miniaturas da conversa
 * são bem menores que isso.
 */
export const FRACAO_MINIMA_VISUALIZADOR = 0.25;

/**
 * Centro da parte visível da maior imagem que serve de visualizador. Serve a imagem visível que cobre a fração mínima
 * da janela e que fica dentro de um diálogo ou fora da conversa. Uma foto grande no meio do chat não conta, para o
 * Ctrl+C não trocar a área de transferência quando nenhum visualizador está aberto. Null quando nenhuma imagem serve.
 */
export function pontoDoVisualizador(
  imagens: readonly ImagemNaJanela[],
  janela: TamanhoDaJanela
): { x: number; y: number } | null {
  const minimo = janela.largura * janela.altura * FRACAO_MINIMA_VISUALIZADOR;
  let escolhido: { x: number; y: number } | null = null;
  let maiorArea = 0;
  for (const imagem of imagens) {
    if (!imagem.visivel || (imagem.naAreaDaConversa && !imagem.emDialogo)) {
      continue;
    }
    const parte = parteVisivel(imagem, janela);
    const area = parte.largura * parte.altura;
    if (area >= minimo && area > maiorArea) {
      maiorArea = area;
      escolhido = { x: parte.x + parte.largura / 2, y: parte.y + parte.altura / 2 };
    }
  }
  return escolhido;
}

/** Retângulo da imagem cortado pela janela. Largura ou altura zero quando ela sai toda da janela. */
function parteVisivel(
  imagem: ImagemNaJanela,
  janela: TamanhoDaJanela
): { x: number; y: number; largura: number; altura: number } {
  const x = Math.max(imagem.x, 0);
  const y = Math.max(imagem.y, 0);
  const fim = Math.min(imagem.x + imagem.largura, janela.largura);
  const base = Math.min(imagem.y + imagem.altura, janela.altura);
  return { x, y, largura: Math.max(0, fim - x), altura: Math.max(0, base - y) };
}
