import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ErroApp } from '../core/erros';
import type { ModeloAudio } from '../core/tipos';
import { alterarJson, lerJson } from './armazenamento';
import type { Caminhos } from './caminhos';

const LIMITE_TITULO = 80;
const LIMITE_AUDIO_BYTES = 25 * 1024 * 1024;

export interface DadosSalvarModeloAudio {
  id?: string;
  titulo: string;
  mime?: string;
  base64?: string;
  duracaoSegundos?: number | null;
}

export interface ServicoModelosAudio {
  listar(): Promise<ModeloAudio[]>;
  salvar(dados: DadosSalvarModeloAudio): Promise<ModeloAudio>;
  obterAudio(id: string): Promise<{ modelo: ModeloAudio; mime: string; base64: string }>;
  registrarUso(id: string): Promise<void>;
  excluir(id: string): Promise<void>;
}

function ordenarModelos(lista: ModeloAudio[]): ModeloAudio[] {
  return [...lista].sort((a, b) => {
    if (b.usos !== a.usos) return b.usos - a.usos;
    return b.atualizadoEm.localeCompare(a.atualizadoEm);
  });
}

function validarTitulo(titulo: string): string {
  const limpo = titulo.trim().replace(/\s+/g, ' ');
  if (limpo === '') {
    throw new ErroApp('Informe um título para o template de áudio.', 'TITULO_VAZIO');
  }
  if (Array.from(limpo).length > LIMITE_TITULO) {
    throw new ErroApp(`O título pode ter no máximo ${LIMITE_TITULO} caracteres.`, 'TITULO_LONGO');
  }
  return limpo;
}

function validarDuracao(duracao: number | null | undefined): number | null {
  if (typeof duracao !== 'number' || !Number.isFinite(duracao) || duracao <= 0) {
    return null;
  }
  return Math.min(Math.round(duracao), 3600);
}

export function criarServicoModelosAudio(caminhos: Caminhos): ServicoModelosAudio {
  const pasta = join(caminhos.dados, 'modelos-audio');
  const arquivoJson = join(caminhos.dados, 'modelos-audio.json');

  function caminhoBinario(id: string): string {
    const seguro = id.replace(/[^a-zA-Z0-9_-]/g, '');
    if (seguro === '' || seguro !== id) {
      throw new ErroApp('Identificador de template inválido.', 'DADOS_INVALIDOS');
    }
    return join(pasta, `${seguro}.bin`);
  }

  return {
    async listar() {
      const lista = await lerJson<ModeloAudio[]>(arquivoJson, []);
      return ordenarModelos(Array.isArray(lista) ? lista : []);
    },

    async salvar(dados) {
      const titulo = validarTitulo(dados.titulo);
      const agora = new Date().toISOString();

      if (dados.id !== undefined && dados.id.trim() !== '') {
        const idAlvo = dados.id.trim();
        let bytesNovos: Buffer | null = null;
        let mimeNovo: string | null = null;

        if (typeof dados.base64 === 'string' && dados.base64.trim() !== '') {
          const mimeBruto = (dados.mime ?? '').trim().toLowerCase();
          if (!mimeBruto.startsWith('audio/')) {
            throw new ErroApp('Formato de áudio inválido.', 'AUDIO_INVALIDO');
          }
          bytesNovos = Buffer.from(dados.base64, 'base64');
          if (bytesNovos.length === 0 || bytesNovos.length > LIMITE_AUDIO_BYTES) {
            throw new ErroApp('O áudio precisa ter até 25 MB.', 'AUDIO_INVALIDO');
          }
          mimeNovo = mimeBruto;
          await mkdir(pasta, { recursive: true });
          await writeFile(caminhoBinario(idAlvo), bytesNovos);
        }

        let atualizado: ModeloAudio | null = null;
        await alterarJson<ModeloAudio[]>(arquivoJson, [], (atuais) => {
          const base = Array.isArray(atuais) ? atuais : [];
          return base.map((item) => {
            if (item.id !== idAlvo) return item;
            atualizado = {
              ...item,
              titulo,
              ...(mimeNovo !== null && bytesNovos !== null
                ? {
                    mime: mimeNovo,
                    tamanhoBytes: bytesNovos.length,
                    duracaoSegundos: validarDuracao(dados.duracaoSegundos),
                  }
                : {}),
              atualizadoEm: agora,
            };
            return atualizado;
          });
        });

        if (atualizado === null) {
          throw new ErroApp('Template de áudio não encontrado.', 'NAO_ENCONTRADO');
        }
        return atualizado;
      }

      const mime = (dados.mime ?? '').trim().toLowerCase();
      if (!mime.startsWith('audio/')) {
        throw new ErroApp('Grave um áudio ou escolha um arquivo de áudio válido.', 'AUDIO_INVALIDO');
      }
      if (typeof dados.base64 !== 'string' || dados.base64.trim() === '') {
        throw new ErroApp('Grave um áudio ou escolha um arquivo antes de salvar.', 'AUDIO_VAZIO');
      }
      const bytes = Buffer.from(dados.base64, 'base64');
      if (bytes.length === 0) {
        throw new ErroApp('Áudio vazio. Grave novamente.', 'AUDIO_VAZIO');
      }
      if (bytes.length > LIMITE_AUDIO_BYTES) {
        throw new ErroApp('Este áudio passa do limite de 25 MB.', 'AUDIO_GRANDE');
      }

      const id = randomUUID();
      const binario = caminhoBinario(id);
      await mkdir(pasta, { recursive: true });
      await writeFile(binario, bytes);

      const novo: ModeloAudio = {
        id,
        titulo,
        mime,
        tamanhoBytes: bytes.length,
        duracaoSegundos: validarDuracao(dados.duracaoSegundos),
        usos: 0,
        criadoEm: agora,
        atualizadoEm: agora,
      };

      try {
        await alterarJson<ModeloAudio[]>(arquivoJson, [], (atuais) => [
          ...(Array.isArray(atuais) ? atuais : []),
          novo,
        ]);
      } catch (erro) {
        await rm(binario, { force: true }).catch(() => undefined);
        throw erro;
      }

      return novo;
    },

    async obterAudio(id) {
      const lista = await lerJson<ModeloAudio[]>(arquivoJson, []);
      const modelo = (Array.isArray(lista) ? lista : []).find((item) => item.id === id) ?? null;
      if (modelo === null) {
        throw new ErroApp('Template de áudio não encontrado.', 'NAO_ENCONTRADO');
      }
      let bytes: Buffer;
      try {
        bytes = await readFile(caminhoBinario(modelo.id));
      } catch {
        throw new ErroApp('O arquivo deste template de áudio não foi encontrado no disco.', 'ARQUIVO_AUSENTE');
      }
      return {
        modelo,
        mime: modelo.mime,
        base64: bytes.toString('base64'),
      };
    },

    async registrarUso(id) {
      const agora = new Date().toISOString();
      await alterarJson<ModeloAudio[]>(arquivoJson, [], (atuais) =>
        (Array.isArray(atuais) ? atuais : []).map((item) =>
          item.id === id ? { ...item, usos: item.usos + 1, atualizadoEm: agora } : item,
        ),
      );
    },

    async excluir(id) {
      const binario = caminhoBinario(id);
      await alterarJson<ModeloAudio[]>(arquivoJson, [], (atuais) =>
        (Array.isArray(atuais) ? atuais : []).filter((item) => item.id !== id),
      );
      await rm(binario, { force: true }).catch(() => undefined);
    },
  };
}
