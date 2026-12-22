import { open, stat, type FileHandle } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { BYTES_PARA_LER_FOTO, lerMedidasDeImagem, lerMetadadosDeVideo, type LeitorDeArquivo } from '../nucleo/midia-metadados';
import { classificarArquivo, nomeDoArquivo } from '../nucleo/publicacao';
import type { ArquivoPublicacao } from '../nucleo/tipos';

/** Leitor por faixas de bytes sobre o arquivo aberto: só o que é pedido sai do disco. */
function leitorDoArquivo(arquivo: FileHandle, tamanho: number): LeitorDeArquivo {
  return {
    tamanho,
    ler: async (inicio, quantidade) => {
      const bytes = Buffer.alloc(quantidade);
      const { bytesRead } = await arquivo.read(bytes, 0, quantidade, inicio);
      return bytes.subarray(0, bytesRead);
    },
  };
}

/**
 * Lê um arquivo que a pessoa escolheu para publicar: tipo, tamanho, medidas e duração (quando o cabeçalho traz).
 * Devolve null quando o caminho não é absoluto, não existe, não é um arquivo ou não é foto ou vídeo do Instagram.
 * Medidas ilegíveis não barram: ficam nulas e a tela avisa.
 */
export async function lerArquivoDePublicacao(caminho: string): Promise<ArquivoPublicacao | null> {
  if (!isAbsolute(caminho)) return null;
  const classe = classificarArquivo(caminho);
  if (classe === null) return null;
  let tamanhoBytes: number;
  try {
    const dados = await stat(caminho);
    if (!dados.isFile()) return null;
    tamanhoBytes = dados.size;
  } catch {
    return null;
  }
  const base = { caminho, nome: nomeDoArquivo(caminho), extensao: classe.extensao, tipo: classe.tipo, tamanhoBytes };
  const semMedidas = { largura: null, altura: null, duracaoSegundos: null, codecVideo: null, codecAudio: null };
  let arquivo: FileHandle;
  try {
    arquivo = await open(caminho, 'r');
  } catch {
    return null;
  }
  try {
    const leitor = leitorDoArquivo(arquivo, tamanhoBytes);
    if (classe.tipo === 'foto') {
      const medidas = lerMedidasDeImagem(await leitor.ler(0, Math.min(BYTES_PARA_LER_FOTO, tamanhoBytes)));
      return { ...base, ...semMedidas, largura: medidas?.largura ?? null, altura: medidas?.altura ?? null };
    }
    return { ...base, ...semMedidas, ...(await lerMetadadosDeVideo(leitor)) };
  } catch {
    return { ...base, ...semMedidas };
  } finally {
    await arquivo.close().catch(() => undefined);
  }
}
