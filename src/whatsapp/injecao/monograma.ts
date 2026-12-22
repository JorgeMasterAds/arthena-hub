/**
 * Monograma "Az" da Arthena Hub, com o mesmo desenho de build/icon.svg (coordenadas de 1024 x 1024).
 * As cores são fixas: o botão não herda nada da página do WhatsApp. Um teste confere o caminho com o arquivo.
 */
export const CAMINHO_MONOGRAMA_AZ =
  'M212 707.7 L361.7 316.3 L408.5 316.3 L558.2 707.7 L478.8 707.7 L385.1 440.4 L291.4 707.7 Z M283.9 645 L283.9 573.9 L489.8 573.9 L489.8 645 Z M804.7 428.3 L804.7 490.7 L681.2 640.7 L812 640.7 L812 707.7 L593.2 707.7 L593.2 644.2 L720.2 495.3 L596.9 495.3 L596.9 428.3 Z';

export const COR_FUNDO_INICIO = '#25D366';
export const COR_FUNDO_FIM = '#128C7E';
export const COR_LETRA = '#FFFFFF';

/**
 * SVG do monograma dentro de um círculo. O idUnico identifica o degradê dentro da raiz em que o SVG é colocado.
 * O texto é fixo: nenhum dado da página entra aqui.
 */
export function svgMarcaAz(idUnico: string): string {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" aria-hidden="true" focusable="false">' +
    `<defs><linearGradient id="${idUnico}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${COR_FUNDO_INICIO}"/><stop offset="1" stop-color="${COR_FUNDO_FIM}"/>` +
    '</linearGradient></defs>' +
    `<circle cx="512" cy="512" r="512" fill="url(#${idUnico})"/>` +
    `<path fill="${COR_LETRA}" d="${CAMINHO_MONOGRAMA_AZ}"/>` +
    '</svg>'
  );
}
