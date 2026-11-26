import { dialog } from 'electron';
import { readFile, stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { CANAIS } from '../core/canais';
import { ErroApp } from '../core/erros';
import type { ArquivoAudioEscolhido, ContaId } from '../core/tipos';
import { type CanalIpc, garantirConta, lerObjeto, lerTexto } from './ipc-base';
import type { Janelas } from './janelas';
import type { ServicoModelosAudio } from './modelos-audio-servico';
import type { PonteWhatsApp } from './ponte-whatsapp';

const LIMITE_ARQUIVO_BYTES = 25 * 1024 * 1024;

function mimePelaExtensao(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.ogg':
    case '.opus':
      return 'audio/ogg';
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.m4a':
    case '.mp4':
      return 'audio/mp4';
    case '.webm':
      return 'audio/webm';
    default:
      return 'audio/ogg';
  }
}

export function registrarIpcModelosAudio(
  canal: CanalIpc,
  deps: {
    servico: ServicoModelosAudio;
    ponte: PonteWhatsApp;
    janelas: () => Janelas;
  },
): void {
  canal(CANAIS.modelosAudio.listar, async () => deps.servico.listar());

  canal(CANAIS.modelosAudio.salvar, async (entrada) => {
    const dados = lerObjeto(entrada);
    const id = typeof dados.id === 'string' && dados.id.trim() !== '' ? dados.id.trim() : undefined;
    const titulo = lerTexto(dados.titulo);
    const mime = typeof dados.mime === 'string' && dados.mime.trim() !== '' ? dados.mime.trim() : undefined;
    const base64 = typeof dados.base64 === 'string' && dados.base64.trim() !== '' ? dados.base64.trim() : undefined;
    const duracaoSegundos =
      typeof dados.duracaoSegundos === 'number' && Number.isFinite(dados.duracaoSegundos)
        ? dados.duracaoSegundos
        : null;
    return deps.servico.salvar({ id, titulo, mime, base64, duracaoSegundos });
  });

  canal(CANAIS.modelosAudio.escolherArquivo, async (): Promise<ArquivoAudioEscolhido | null> => {
    const escolha = await deps.janelas().aguardarEscolhaDeArquivo(() =>
      dialog.showOpenDialog(deps.janelas().janela, {
        title: 'Escolher arquivo de áudio para o template',
        properties: ['openFile'],
        filters: [
          { name: 'Áudios', extensions: ['ogg', 'opus', 'mp3', 'wav', 'm4a', 'webm'] },
          { name: 'Todos os arquivos', extensions: ['*'] },
        ],
      }),
    );
    if (escolha.canceled || escolha.filePaths.length === 0) {
      return null;
    }
    const caminho = escolha.filePaths[0];
    const info = await stat(caminho);
    if (info.size === 0) {
      throw new ErroApp('O arquivo escolhido está vazio.', 'AUDIO_VAZIO');
    }
    if (info.size > LIMITE_ARQUIVO_BYTES) {
      throw new ErroApp('O arquivo passa do limite de 25 MB.', 'AUDIO_GRANDE');
    }
    const bytes = await readFile(caminho);
    const ext = extname(caminho);
    const nomeSugerido = basename(caminho, ext).slice(0, 80);
    return {
      nomeSugerido,
      mime: mimePelaExtensao(ext),
      base64: bytes.toString('base64'),
      tamanhoBytes: bytes.length,
    };
  });

  canal(CANAIS.modelosAudio.obterAudio, async (entrada) => {
    const dados = lerObjeto(entrada);
    const lido = await deps.servico.obterAudio(lerTexto(dados.id));
    return { mime: lido.mime, base64: lido.base64 };
  });

  canal(CANAIS.modelosAudio.excluir, async (entrada) => {
    const dados = lerObjeto(entrada);
    await deps.servico.excluir(lerTexto(dados.id));
  });

  canal(CANAIS.modelosAudio.enviarComoGravado, async (entrada) => {
    const dados = lerObjeto(entrada);
    const contaId: ContaId = lerTexto(dados.contaId);
    garantirConta(contaId);
    const id = lerTexto(dados.id);
    const enviarDireto = dados.enviarDireto !== false;

    if (!deps.ponte.enviarAudioGravado) {
      throw new ErroApp('Envio de áudio gravado indisponível nesta sessão.', 'NAO_SUPORTADO');
    }

    const lido = await deps.servico.obterAudio(id);
    await deps.ponte.enviarAudioGravado(contaId, lido.base64, lido.mime, enviarDireto);
    await deps.servico.registrarUso(id);
  });
}
