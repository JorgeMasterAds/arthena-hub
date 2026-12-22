import type { NativeImage } from 'electron';
import { fotoTemTamanhoMinimo, imagemSemConteudo } from '../core/contas';
import { ErroApp } from '../core/erros';
import { fotoPerfilValida } from './contas-servico';

/** Lado da miniatura guardada (96x96). É o mesmo tamanho que a página usa quando consegue ler a imagem. */
const TAMANHO_PX = 96;
const QUALIDADE_JPEG = 85;
/** Foto escolhida no computador que passa disso é recusada antes de ser decodificada. */
export const LIMITE_BYTES_FOTO_ESCOLHIDA = 10 * 1024 * 1024;

/** Recorte quadrado do centro, reduzido a 96x96. Null se a imagem estiver vazia ou sem tamanho. */
function recortarQuadrado(original: NativeImage): NativeImage | null {
  if (original.isEmpty()) {
    return null;
  }
  const { width, height } = original.getSize();
  const lado = Math.min(width, height);
  if (lado <= 0) {
    return null;
  }
  return original
    .crop({ x: Math.floor((width - lado) / 2), y: Math.floor((height - lado) / 2), width: lado, height: lado })
    .resize({ width: TAMANHO_PX, height: TAMANHO_PX });
}

/**
 * Miniatura quadrada de 96x96 (pelo centro) em JPEG, em data URL. Null se a imagem estiver vazia, sem tamanho ou não
 * puder ser lida. Usada pela foto escolhida no computador, que aceita qualquer tamanho.
 */
export function miniaturaDaFoto(original: NativeImage): string | null {
  const miniatura = recortarQuadrado(original);
  if (miniatura === null) {
    return null;
  }
  return fotoPerfilValida(`data:image/jpeg;base64,${miniatura.toJPEG(QUALIDADE_JPEG).toString('base64')}`);
}

/**
 * Miniatura de uma foto baixada da conta (WhatsApp ou Instagram). Além do que a miniatura comum faz, recusa a imagem
 * pequena demais e a que não tem conteúdo (placeholder de carregamento, em branco ou de uma cor só). Null nesses casos:
 * quem chama mantém a foto que já está guardada.
 */
export function miniaturaDeFotoBaixada(original: NativeImage): string | null {
  if (original.isEmpty()) {
    return null;
  }
  const { width, height } = original.getSize();
  if (!fotoTemTamanhoMinimo(width, height)) {
    return null;
  }
  const miniatura = recortarQuadrado(original);
  // 4 canais por pixel (BGRA). Imagem sem conteúdo não vira foto.
  if (miniatura === null || imagemSemConteudo(miniatura.toBitmap(), 4)) {
    return null;
  }
  return fotoPerfilValida(`data:image/jpeg;base64,${miniatura.toJPEG(QUALIDADE_JPEG).toString('base64')}`);
}

/** O que o seletor precisa do sistema. Separado para a regra poder ser testada sem o Electron. */
export interface DependenciasEscolhaFoto {
  /** Abre o seletor e devolve o caminho escolhido, ou null se o usuário cancelar. */
  escolherCaminho(): Promise<string | null>;
  /** Tamanho do arquivo em bytes. É consultado antes de qualquer decodificação. */
  tamanhoDoArquivo(caminho: string): Promise<number>;
  /** Decodifica o arquivo. A imagem vem vazia quando o arquivo não é PNG nem JPG. */
  lerImagem(caminho: string): NativeImage;
}

/**
 * Foto que o usuário escolhe no computador, já reduzida. Cancelar devolve null. Arquivo grande demais é recusado antes
 * de ser decodificado (FOTO_GRANDE). Arquivo que não é imagem PNG ou JPG vira FOTO_INVALIDA.
 */
export async function escolherFotoDoArquivo(dependencias: DependenciasEscolhaFoto): Promise<string | null> {
  const caminho = await dependencias.escolherCaminho();
  if (caminho === null) {
    return null;
  }
  if ((await dependencias.tamanhoDoArquivo(caminho)) > LIMITE_BYTES_FOTO_ESCOLHIDA) {
    throw new ErroApp('A foto passa de 10 MB. Escolha uma menor.', 'FOTO_GRANDE');
  }
  const foto = miniaturaDaFoto(dependencias.lerImagem(caminho));
  if (foto === null) {
    throw new ErroApp('Não consegui abrir essa imagem. Escolha um arquivo PNG ou JPG.', 'FOTO_INVALIDA');
  }
  return foto;
}
