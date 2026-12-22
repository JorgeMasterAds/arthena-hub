import { createHash, randomUUID } from 'node:crypto';
import { constants as constantesFs } from 'node:fs';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { idContaValido } from '../core/contas';
import { ErroApp } from '../core/erros';
import { carimboDeArquivo, nomeSeguro } from '../core/formatacao';
import type { CapturaAudio, ContaId } from '../core/tipos';
import { alterarJson, lerJson } from './armazenamento';
import { concluirSalvamento } from './audios-gravacao';
import { type Caminhos, pastaDaConta } from './caminhos';

const LIMITE_AUDIO_BYTES = 25 * 1024 * 1024;
const SEM_CONVERSA = 'Sem conversa identificada';
const TENTATIVAS_DE_NOME = 99;

/** Áudios capturados do WhatsApp: registro em capturas.json, bytes temporários e cópia salva em Documentos. */
export interface ServicoAudios {
  registrarCaptura(entrada: {
    contaId: ContaId;
    nomeDaConta: string;
    contato: string | null;
    mime: string;
    base64: string;
  }): Promise<{ captura: CapturaAudio; nova: boolean }>;
  listar(contaId: ContaId, contato: string | null): Promise<CapturaAudio[]>;
  obter(contaId: ContaId, id: string): Promise<CapturaAudio | null>;
  salvar(contaId: ContaId, id: string, nomeDaConta: string): Promise<CapturaAudio>;
  abrirPasta(contaId: ContaId, contato: string | null, nomeDaConta: string): Promise<string>;
}

/** Fila: cada tarefa começa só depois da anterior. Uma falha não trava as seguintes. */
interface Fila {
  ultima: Promise<unknown>;
}

function enfileirar<T>(fila: Fila, tarefa: () => Promise<T>): Promise<T> {
  const execucao = fila.ultima.then(tarefa);
  fila.ultima = execucao.catch(() => undefined);
  return execucao;
}

// Salvamentos também rodam em fila, para o mesmo áudio nunca ser copiado duas vezes.
const filaSalvamentos: Fila = { ultima: Promise.resolve() };

function erroAoSalvar(): ErroApp {
  return new ErroApp('Não consegui salvar o áudio. Confira o espaço em disco e tente de novo.', 'SALVAR_FALHOU');
}

function audioNaoEncontrado(): ErroApp {
  return new ErroApp('Áudio não encontrado.', 'NAO_ENCONTRADO');
}

/** Contato sem espaços nas pontas. Quando não há conversa identificada, usa o nome padrão. */
function contatoDaCaptura(contato: string | null): string {
  const limpo = contato?.trim() ?? '';
  return limpo === '' ? SEM_CONVERSA : limpo;
}

/** Extensão do arquivo pelo tipo do áudio. Tipos não reconhecidos são guardados como .ogg. */
function extensaoDoMime(mime: string): string {
  const tipo = mime.split(';')[0].trim().toLowerCase();
  switch (tipo) {
    case 'audio/webm':
      return '.webm';
    case 'audio/mp4':
    case 'audio/x-m4a':
      return '.m4a';
    case 'audio/mpeg':
      return '.mp3';
    case 'audio/wav':
    case 'audio/x-wav':
      return '.wav';
    default:
      return '.ogg';
  }
}

async function removerTemporario(caminho: string): Promise<void> {
  await rm(caminho, { force: true }).catch(() => undefined);
}

/** Copia o temporário para a pasta sem sobrescrever nada: se o nome estiver em uso, tenta base_2, base_3 e assim por diante. */
async function copiarSemSobrescrever(origem: string, pasta: string, base: string, extensao: string): Promise<string> {
  for (let tentativa = 1; tentativa <= TENTATIVAS_DE_NOME; tentativa++) {
    const sufixo = tentativa === 1 ? '' : `_${tentativa}`;
    const destino = join(pasta, `${base}${sufixo}${extensao}`);
    try {
      await copyFile(origem, destino, constantesFs.COPYFILE_EXCL);
      return destino;
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw erro;
      }
    }
  }
  throw new Error('Não há nome livre para o áudio.');
}

function arquivoDeCapturas(caminhos: Caminhos, contaId: ContaId): string {
  return join(pastaDaConta(caminhos, contaId), 'capturas.json');
}

function temporarioDaCaptura(caminhos: Caminhos, contaId: ContaId, id: string): string {
  return join(pastaDaConta(caminhos, contaId), 'capturas', `${id}.bin`);
}

function exigirConta(contaId: ContaId): void {
  if (!idContaValido(contaId)) {
    throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  }
}

export function criarServicoAudios(caminhos: Caminhos): ServicoAudios {
  async function obterRegistro(contaId: ContaId, id: string): Promise<CapturaAudio | null> {
    const lista = await lerJson<CapturaAudio[]>(arquivoDeCapturas(caminhos, contaId), []);
    return lista.find((captura) => captura.id === id) ?? null;
  }

  /** Grava o áudio em Documentos e marca o registro. Se já estiver salvo, devolve o registro como está. */
  async function salvarCaptura(contaId: ContaId, id: string, nomeDaConta: string): Promise<CapturaAudio> {
    const arquivo = arquivoDeCapturas(caminhos, contaId);
    const registro = await obterRegistro(contaId, id);
    if (!registro) {
      throw audioNaoEncontrado();
    }
    if (registro.caminhoSalvo !== null) {
      return registro;
    }

    const temporario = temporarioDaCaptura(caminhos, contaId, id);
    const pasta = join(caminhos.audios, nomeSeguro(nomeDaConta, contaId), nomeSeguro(registro.contato, SEM_CONVERSA));
    let caminhoSalvo: string;
    try {
      await mkdir(pasta, { recursive: true });
      caminhoSalvo = await copiarSemSobrescrever(
        temporario,
        pasta,
        carimboDeArquivo(registro.capturadaEm),
        extensaoDoMime(registro.mime)
      );
    } catch {
      throw erroAoSalvar();
    }

    // Primeiro o registro, depois o temporário: se o JSON falhar, o áudio não se perde. Se a gravação do
    // registro falhar, a cópia em Documentos sai e o temporário fica para a próxima tentativa.
    const salvaEm = new Date().toISOString();
    return concluirSalvamento<CapturaAudio>({
      caminhoSalvo,
      temporario,
      gravarRegistro: async () => {
        const lista = await alterarJson<CapturaAudio[]>(arquivo, [], (atual) =>
          atual.map((captura) => (captura.id === id ? { ...captura, salvaEm, caminhoSalvo } : captura))
        );
        return lista.find((captura) => captura.id === id) ?? null;
      },
      erroAoGravar: erroAoSalvar,
      erroSemRegistro: audioNaoEncontrado
    });
  }

  const servico: ServicoAudios = {
    async registrarCaptura(entrada) {
      const arquivo = arquivoDeCapturas(caminhos, entrada.contaId);
      if (!entrada.mime.startsWith('audio/')) {
        throw new ErroApp('Áudio inválido.', 'AUDIO_INVALIDO');
      }
      const bytes = Buffer.from(entrada.base64, 'base64');
      if (bytes.length === 0) {
        throw new ErroApp('Áudio inválido.', 'AUDIO_INVALIDO');
      }
      if (bytes.length > LIMITE_AUDIO_BYTES) {
        throw new ErroApp('Este áudio é grande demais para guardar (limite de 25 MB).', 'AUDIO_GRANDE');
      }

      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const contato = contatoDaCaptura(entrada.contato);
      const id = randomUUID();
      const temporario = temporarioDaCaptura(caminhos, entrada.contaId, id);
      // Os bytes vão para o disco antes de qualquer mudança no registro.
      await mkdir(join(pastaDaConta(caminhos, entrada.contaId), 'capturas'), { recursive: true });
      await writeFile(temporario, bytes);

      const novaCaptura: CapturaAudio = {
        id,
        contaId: entrada.contaId,
        contato,
        mime: entrada.mime,
        tamanhoBytes: bytes.length,
        sha256,
        capturadaEm: new Date().toISOString(),
        salvaEm: null,
        caminhoSalvo: null
      };
      const mesmoAudio = (captura: CapturaAudio): boolean =>
        captura.contaId === entrada.contaId && captura.contato === contato && captura.sha256 === sha256;

      let lista: CapturaAudio[];
      try {
        lista = await alterarJson<CapturaAudio[]>(arquivo, [], (atual) =>
          atual.some(mesmoAudio) ? atual : [...atual, novaCaptura]
        );
      } catch (erro) {
        await removerTemporario(temporario);
        throw erro;
      }

      const capturaNova = lista.find((captura) => captura.id === id);
      if (capturaNova) {
        return { captura: capturaNova, nova: true };
      }
      // Já existe o mesmo áudio desta conversa: a cópia recém-gravada é descartada.
      await removerTemporario(temporario);
      const existente = lista.find(mesmoAudio);
      if (!existente) {
        throw new ErroApp('Não consegui guardar o áudio. Tente de novo.', 'CAPTURA_FALHOU');
      }
      return { captura: existente, nova: false };
    },

    async listar(contaId, contato) {
      const lista = await lerJson<CapturaAudio[]>(arquivoDeCapturas(caminhos, contaId), []);
      const alvo = contato === null ? null : contatoDaCaptura(contato);
      return lista
        .filter((captura) => alvo === null || captura.contato === alvo)
        .sort((a, b) => b.capturadaEm.localeCompare(a.capturadaEm));
    },

    obter: obterRegistro,

    salvar(contaId, id, nomeDaConta) {
      return enfileirar(filaSalvamentos, () => salvarCaptura(contaId, id, nomeDaConta));
    },

    async abrirPasta(contaId, contato, nomeDaConta) {
      exigirConta(contaId);
      const pasta =
        contato === null
          ? join(caminhos.audios, nomeSeguro(nomeDaConta, contaId))
          : join(caminhos.audios, nomeSeguro(nomeDaConta, contaId), nomeSeguro(contato, SEM_CONVERSA));
      await mkdir(pasta, { recursive: true });
      return pasta;
    },

  };

  return servico;
}
