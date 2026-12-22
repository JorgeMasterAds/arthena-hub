/**
 * Imagem e cópia no botão direito da conversa do WhatsApp. Funções sem o Electron, então são testáveis sem o app:
 * o menu nativo, a cópia e a leitura da página ficam em menu-contexto.ts.
 */
import { dataDoArquivoBrasilia, formatarDataHoraBrasilia } from '../core/formatacao';

export const ROTULO_COPIAR_IMAGEM = 'Copiar imagem';
export const ROTULO_SALVAR_IMAGEM = 'Salvar imagem como...';
export const ROTULO_COPIAR_MENSAGEM = 'Copiar mensagem';
export const AVISO_COPIADO = 'Copiado.';
export const AVISO_IMAGEM_SALVA = 'Imagem salva.';
export const MENSAGEM_FALHA_COPIAR_IMAGEM = 'Não consegui copiar esta imagem. Tente de novo.';
export const MENSAGEM_FALHA_SALVAR_IMAGEM = 'Não consegui salvar esta imagem. Tente de novo.';

/** Maior coordenada aceita num pedido da página. Acima disso o pedido é recusado. */
const LIMITE_COORDENADA = 10_000;

/** Extensão pelo tipo MIME, para quando os bytes não mostram o formato. */
const EXTENSAO_POR_MIME: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
};

/** Data URL em base64: tipo (pode estar vazio) e conteúdo. */
const EXPRESSAO_DATA_URL = /^data:([^;,]*)(;base64)?,(.*)$/s;

/**
 * Tipo da imagem sob o botão direito, pelo mediaType do Electron: 'imagem' (elemento img), 'canvas' ou null
 * (qualquer outra coisa). Só imagem e canvas ganham os itens de copiar e salvar.
 */
export function tipoDeImagem(mediaType: string): 'imagem' | 'canvas' | null {
  if (mediaType === 'image') {
    return 'imagem';
  }
  if (mediaType === 'canvas') {
    return 'canvas';
  }
  return null;
}

function comecaCom(bytes: Uint8Array, assinatura: readonly number[], deslocamento = 0): boolean {
  return assinatura.every((valor, indice) => bytes[deslocamento + indice] === valor);
}

/**
 * Extensão do arquivo: pelos primeiros bytes (PNG, JPEG, GIF, WebP, BMP), depois pelo tipo MIME e, por último, PNG.
 */
export function extensaoDaImagem(bytes: Uint8Array, mime: string): string {
  if (comecaCom(bytes, [0x89, 0x50, 0x4e, 0x47])) {
    return 'png';
  }
  if (comecaCom(bytes, [0xff, 0xd8, 0xff])) {
    return 'jpg';
  }
  if (comecaCom(bytes, [0x47, 0x49, 0x46, 0x38])) {
    return 'gif';
  }
  if (comecaCom(bytes, [0x52, 0x49, 0x46, 0x46]) && comecaCom(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return 'webp';
  }
  if (comecaCom(bytes, [0x42, 0x4d])) {
    return 'bmp';
  }
  const tipo = (mime.split(';')[0] ?? '').trim().toLowerCase();
  return EXTENSAO_POR_MIME[tipo] ?? 'png';
}

/**
 * Bytes e tipo de um data URL em base64 (o formato que a página devolve). Null quando o texto não tem esse formato
 * ou quando não traz nenhum byte.
 */
export function decodificarDataUrl(texto: string): { mime: string; bytes: Buffer } | null {
  const casamento = EXPRESSAO_DATA_URL.exec(texto);
  if (casamento === null || casamento[2] === undefined) {
    return null;
  }
  const bytes = Buffer.from(casamento[3] ?? '', 'base64');
  if (bytes.length === 0) {
    return null;
  }
  return { mime: casamento[1] || 'application/octet-stream', bytes };
}

/** Nome sugerido para a imagem salva: "Imagem WhatsApp AAAA-MM-DD HHhMM.ext", no horário de Brasília. */
export function nomeDaImagem(agora: Date, extensao: string): string {
  const hora = (formatarDataHoraBrasilia(agora).split(' ')[1] ?? '').replace(':', 'h');
  return `Imagem WhatsApp ${dataDoArquivoBrasilia(agora)} ${hora}.${extensao}`;
}

function coordenadaValida(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 && valor <= LIMITE_COORDENADA ? valor : null;
}

/** Ponto (em pixels) que a página manda para copiar a imagem do visualizador. Formato errado recusa o pedido. */
export function lerPontoDaImagem(dados: unknown): { x: number; y: number } | null {
  if (typeof dados !== 'object' || dados === null) {
    return null;
  }
  const registro = dados as Record<string, unknown>;
  const x = coordenadaValida(registro.x);
  const y = coordenadaValida(registro.y);
  return x === null || y === null ? null : { x: Math.round(x), y: Math.round(y) };
}

/**
 * Código que a página executa para ler a imagem sob o ponto, como data URL. Canvas vira PNG. Imagem vira o próprio
 * arquivo, lido pelo endereço dela; se a página não puder lê-lo, desenha a imagem num canvas. Devolve null se nada der.
 * O ponto entra como número inteiro, já conferido em lerPontoDaImagem.
 */
export function scriptLerImagem(x: number, y: number): string {
  const ponto = JSON.stringify({ x: Math.round(x), y: Math.round(y) });
  return `(async () => {
  const ponto = ${ponto};
  const alvo = document.elementFromPoint(ponto.x, ponto.y);
  if (!(alvo instanceof Element)) return null;
  const tela = alvo.closest('canvas');
  if (tela instanceof HTMLCanvasElement) {
    try { return tela.toDataURL('image/png'); } catch (erro) { return null; }
  }
  const imagem = alvo.closest('img');
  if (!(imagem instanceof HTMLImageElement)) return null;
  try {
    const arquivo = await (await fetch(imagem.currentSrc || imagem.src)).blob();
    return await new Promise((resolver, recusar) => {
      const leitor = new FileReader();
      leitor.onload = () => resolver(String(leitor.result));
      leitor.onerror = () => recusar(leitor.error);
      leitor.readAsDataURL(arquivo);
    });
  } catch (erro) {
    try {
      const copia = document.createElement('canvas');
      copia.width = imagem.naturalWidth;
      copia.height = imagem.naturalHeight;
      copia.getContext('2d').drawImage(imagem, 0, 0);
      return copia.toDataURL('image/png');
    } catch (erro2) { return null; }
  }
})()`;
}
