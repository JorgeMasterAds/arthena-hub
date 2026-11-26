import { nativeImage, type WebContents } from 'electron';
import { interpretarLeituraFotoTelegram, type ResultadoLeituraFotoTelegram, SCRIPT_FOTO_DO_TELEGRAM } from '../core/telegram';
import { miniaturaDeFotoBaixada } from './miniatura-foto';

/** Tempo máximo da leitura dentro da página. Passou disso, vira falha e a próxima tentativa é agendada. */
const PRAZO_LEITURA_MS = 15_000;

/**
 * Lê a foto do próprio perfil na página do Telegram (SCRIPT_FOTO_DO_TELEGRAM) e a valida no processo principal, com a regra
 * das fotos baixadas: imagem pequena ou de uma cor só vira falha. Nunca lança. Quem chama mantém a foto que já está
 * guardada quando não recebe uma foto.
 */
export async function lerFotoDoTelegram(conteudo: WebContents): Promise<ResultadoLeituraFotoTelegram> {
  let bruto: unknown;
  try {
    bruto = await comPrazo(conteudo.executeJavaScript(SCRIPT_FOTO_DO_TELEGRAM), PRAZO_LEITURA_MS);
  } catch {
    return { tipo: 'falha', motivo: 'A página do Telegram não respondeu à leitura da foto.' };
  }
  const resultado = interpretarLeituraFotoTelegram(bruto);
  if (resultado.tipo !== 'foto') {
    return resultado;
  }
  const foto = miniaturaDeFotoBaixada(nativeImage.createFromDataURL(resultado.dataUrl));
  if (foto === null) {
    return { tipo: 'falha', motivo: 'A foto do Telegram não tem conteúdo (placeholder) ou é pequena demais.' };
  }
  return { tipo: 'foto', dataUrl: foto };
}

/** Espera a promessa por no máximo ms. Passou disso, rejeita. */
function comPrazo<T>(promessa: Promise<T>, ms: number): Promise<T> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<never>((_, rejeitar) => {
    temporizador = setTimeout(() => rejeitar(new Error(`estourou ${ms} ms`)), ms);
  });
  return Promise.race([promessa, prazo]).finally(() => clearTimeout(temporizador));
}
