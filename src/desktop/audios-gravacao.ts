import { rm } from 'node:fs/promises';

/** Etapa final de salvar um áudio: o registro no JSON e a limpeza dos arquivos. */
export interface EtapaFinalSalvamento<T> {
  /** Cópia já gravada em Documentos. */
  caminhoSalvo: string;
  /** Bytes temporários da captura. Só podem sumir depois que o registro estiver gravado. */
  temporario: string;
  /** Grava caminhoSalvo no capturas.json e devolve o registro atualizado (ou null se ele sumiu). */
  gravarRegistro(): Promise<T | null>;
  /** Erro devolvido quando o JSON não pôde ser gravado. */
  erroAoGravar(): Error;
  /** Erro devolvido quando o registro não existe mais. */
  erroSemRegistro(): Error;
}

async function removerSemFalhar(caminho: string): Promise<void> {
  await rm(caminho, { force: true }).catch(() => undefined);
}

/**
 * Primeiro grava o registro, depois apaga o temporário. Se o JSON falhar, o temporário fica para uma
 * nova tentativa e a cópia em Documentos sai, para a próxima tentativa não criar um arquivo repetido.
 */
export async function concluirSalvamento<T>(etapa: EtapaFinalSalvamento<T>): Promise<T> {
  let registro: T | null;
  try {
    registro = await etapa.gravarRegistro();
  } catch {
    await removerSemFalhar(etapa.caminhoSalvo);
    throw etapa.erroAoGravar();
  }
  if (registro === null) {
    await removerSemFalhar(etapa.caminhoSalvo);
    throw etapa.erroSemRegistro();
  }
  await removerSemFalhar(etapa.temporario);
  return registro;
}
