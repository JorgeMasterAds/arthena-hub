import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

/** Fila por arquivo: leituras e gravações do mesmo JSON nunca se misturam. */
const filas = new Map<string, Promise<unknown>>();

function naFila<T>(arquivo: string, tarefa: () => Promise<T>): Promise<T> {
  const anterior = filas.get(arquivo) ?? Promise.resolve();
  const atual = anterior.then(tarefa);
  filas.set(
    arquivo,
    atual.then(
      () => undefined,
      () => undefined
    )
  );
  return atual;
}

async function renomearComTentativas(origem: string, destino: string): Promise<void> {
  for (let tentativa = 1; ; tentativa++) {
    try {
      await rename(origem, destino);
      return;
    } catch (erro) {
      // No Windows o arquivo de destino pode estar momentaneamente travado (antivírus, indexação).
      const codigo = (erro as NodeJS.ErrnoException).code;
      const transitorio = codigo === 'EPERM' || codigo === 'EBUSY';
      if (!transitorio || tentativa >= 5) throw erro;
      await new Promise((resolver) => setTimeout(resolver, 60 * tentativa));
    }
  }
}

/** Cópia do último JSON gravado com sucesso. Usada quando o arquivo principal aparece corrompido. */
function arquivoReserva(arquivo: string): string {
  return `${arquivo}.bak`;
}

/** Lê e interpreta a cópia de reserva. Devolve undefined se ela não existir ou também estiver corrompida. */
async function lerReserva(arquivo: string): Promise<{ texto: string; dados: unknown } | undefined> {
  try {
    const texto = await readFile(arquivoReserva(arquivo), 'utf8');
    return { texto, dados: JSON.parse(texto) as unknown };
  } catch {
    return undefined;
  }
}

async function lerArquivo<T>(arquivo: string, padrao: T): Promise<T> {
  let conteudo = '';
  for (let tentativa = 1; ; tentativa++) {
    try {
      conteudo = await readFile(arquivo, 'utf8');
      break;
    } catch (erro) {
      const codigo = (erro as NodeJS.ErrnoException).code;
      if (codigo === 'ENOENT') return structuredClone(padrao);
      // Arquivo travado por um instante (antivírus, indexação): tenta de novo antes de desistir.
      if ((codigo !== 'EPERM' && codigo !== 'EBUSY') || tentativa >= 5) throw erro;
      await new Promise((resolver) => setTimeout(resolver, 60 * tentativa));
    }
  }
  try {
    return JSON.parse(conteudo) as T;
  } catch {
    // Arquivo corrompido: guarda uma cópia com a data, sem apagar o original.
    await rename(arquivo, `${arquivo}.corrompido-${Date.now()}`).catch(() => undefined);
    // Tenta voltar à última versão boa. Só sem ela começa do zero.
    const reserva = await lerReserva(arquivo);
    if (reserva) {
      console.warn(`[armazenamento] ${basename(arquivo)} estava corrompido. Restaurei a última cópia boa.`);
      await escreverAtomico(arquivo, reserva.texto).catch(() => undefined);
      return reserva.dados as T;
    }
    console.warn(`[armazenamento] ${basename(arquivo)} estava corrompido e não havia cópia boa. Comecei do zero.`);
    return structuredClone(padrao);
  }
}

/**
 * Escrita atômica: grava num temporário, força a ida ao disco (fsync) e troca pelo arquivo final.
 * Queda de energia não deixa o JSON pela metade.
 */
async function escreverAtomico(arquivo: string, texto: string): Promise<void> {
  const temporario = join(dirname(arquivo), `.${basename(arquivo)}.${randomUUID()}.tmp`);
  try {
    const manipulador = await open(temporario, 'w');
    try {
      await manipulador.writeFile(texto, 'utf8');
      await manipulador.sync();
    } finally {
      await manipulador.close();
    }
    await renomearComTentativas(temporario, arquivo);
  } catch (erro) {
    await unlink(temporario).catch(() => undefined);
    throw erro;
  }
}

async function gravarArquivo(arquivo: string, dados: unknown): Promise<void> {
  await mkdir(dirname(arquivo), { recursive: true });
  const texto = JSON.stringify(dados, null, 2);
  await escreverAtomico(arquivo, texto);
  // Reserva da versão que acabou de ser gravada. Falhar aqui não desfaz a gravação principal.
  await escreverAtomico(arquivoReserva(arquivo), texto).catch(() => undefined);
}

/** Lê um JSON. Se o arquivo não existir, devolve uma cópia do valor padrão. */
export function lerJson<T>(arquivo: string, padrao: T): Promise<T> {
  return naFila(arquivo, () => lerArquivo(arquivo, padrao));
}

/**
 * Lê, altera e grava na mesma fila. Assim duas alterações feitas ao mesmo tempo
 * (por exemplo, duas notas salvas em sequência) não apagam uma a outra.
 */
export function alterarJson<T>(arquivo: string, padrao: T, alterar: (atual: T) => T): Promise<T> {
  return naFila(arquivo, async () => {
    const novo = alterar(await lerArquivo(arquivo, padrao));
    await gravarArquivo(arquivo, novo);
    return novo;
  });
}

/** Remove um arquivo, se existir, junto com a cópia de reserva. Usado ao apagar os dados de uma conta. */
export async function removerArquivo(arquivo: string): Promise<void> {
  for (const alvo of [arquivo, arquivoReserva(arquivo)]) {
    await unlink(alvo).catch((erro: NodeJS.ErrnoException) => {
      if (erro.code !== 'ENOENT') throw erro;
    });
  }
}
