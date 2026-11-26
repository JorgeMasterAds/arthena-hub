import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { ErroApp } from '../core/erros';
import { ordenarRespostas, validarRespostaPronta } from '../core/respostas';
import { RESPOSTAS_PADRAO } from '../core/respostas-padrao';
import type { RespostaPronta } from '../core/tipos';
import { alterarJson, lerJson } from './armazenamento';
import type { Caminhos } from './caminhos';

/** Respostas prontas do app inteiro, guardadas em respostas.json e compartilhadas por todas as contas. */
export interface ServicoRespostas {
  /** Respostas na ordem de uso (as mais usadas primeiro). Na primeira execução grava as respostas padrão. */
  listar(): Promise<RespostaPronta[]>;
  /** Sem id, cria uma resposta nova. Com id, edita a existente. O título é opcional. */
  salvar(dados: { id?: string; titulo?: string; atalho: string; texto: string }): Promise<RespostaPronta>;
  excluir(id: string): Promise<void>;
  /** Soma 1 ao uso da resposta. Chamado depois que o texto entrou na caixa. */
  registrarUso(id: string): Promise<void>;
}

const ARQUIVO = 'respostas.json';

/** Conteúdo do arquivo: a lista de respostas. Arquivo ainda inexistente (primeira execução) é null. */
type Lista = RespostaPronta[] | null;

function respostaNaoEncontrada(): ErroApp {
  return new ErroApp('Resposta não encontrada.', 'NAO_ENCONTRADA');
}

/** Respostas padrão, sem nenhum uso. Só entram na primeira execução. */
function sementes(): RespostaPronta[] {
  const agora = new Date().toISOString();
  return RESPOSTAS_PADRAO.map((resposta) => ({
    id: randomUUID(),
    ...resposta,
    usos: 0,
    criadaEm: agora,
    atualizadaEm: agora,
  }));
}

/** Lista atual. Sem arquivo (primeira execução), começa com as respostas padrão. Resposta antiga sem título ou uso ganha o padrão. */
function listaOuSementes(atual: Lista): RespostaPronta[] {
  if (!Array.isArray(atual)) return sementes();
  return atual.map((resposta) => ({ ...resposta, titulo: resposta.titulo ?? '', usos: resposta.usos ?? 0 }));
}

/**
 * Respostas prontas guardadas em respostas.json. Na primeira execução grava as padrão. Depois disso a lista é do
 * usuário: se ele excluir todas, a lista fica vazia e não é reposta.
 */
export function criarServicoRespostas(caminhos: Caminhos): ServicoRespostas {
  const arquivo = join(caminhos.dados, ARQUIVO);

  return {
    async listar() {
      const atual = await lerJson<Lista>(arquivo, null);
      if (Array.isArray(atual)) return ordenarRespostas(listaOuSementes(atual));
      // Primeira execução: as sementes são gravadas dentro da fila do arquivo, sem disputa com outra escrita.
      return ordenarRespostas((await alterarJson<Lista>(arquivo, null, listaOuSementes)) ?? []);
    },

    async salvar(dados) {
      const idEditado = dados.id;
      const id = idEditado ?? globalThis.crypto.randomUUID();
      const agora = new Date().toISOString();
      const lista =
        (await alterarJson<Lista>(arquivo, null, (atual) => {
          const existentes = listaOuSementes(atual);
          const anterior = idEditado === undefined ? undefined : existentes.find((item) => item.id === idEditado);
          if (idEditado !== undefined && !anterior) {
            throw respostaNaoEncontrada();
          }
          const validacao = validarRespostaPronta(
            { titulo: dados.titulo, atalho: dados.atalho, texto: dados.texto },
            existentes,
            idEditado,
          );
          if (!validacao.ok) {
            throw new ErroApp(validacao.erro, validacao.codigo);
          }
          const resposta: RespostaPronta = {
            id,
            titulo: validacao.titulo,
            atalho: validacao.atalho,
            texto: validacao.texto,
            usos: anterior?.usos ?? 0,
            criadaEm: anterior?.criadaEm ?? agora,
            atualizadaEm: agora
          };
          return [...existentes.filter((item) => item.id !== id), resposta];
        })) ?? [];
      const salva = lista.find((item) => item.id === id);
      if (!salva) {
        throw new ErroApp('Não consegui salvar a resposta. Tente de novo.', 'SALVAR_FALHOU');
      }
      return salva;
    },

    async excluir(id) {
      await alterarJson<Lista>(arquivo, null, (atual) => {
        const existentes = listaOuSementes(atual);
        if (!existentes.some((item) => item.id === id)) {
          throw respostaNaoEncontrada();
        }
        return existentes.filter((item) => item.id !== id);
      });
    },

    async registrarUso(id) {
      await alterarJson<Lista>(arquivo, null, (atual) => {
        const existentes = listaOuSementes(atual);
        if (!existentes.some((item) => item.id === id)) {
          throw respostaNaoEncontrada();
        }
        return existentes.map((item) => (item.id === id ? { ...item, usos: item.usos + 1 } : item));
      });
    }
  };
}
