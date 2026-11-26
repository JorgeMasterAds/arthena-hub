import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { ErroApp } from '../core/erros';
import { MODELOS_INICIAIS, validarModelo } from '../core/modelos-nota';
import type { ModeloNota } from '../core/tipos';
import { alterarJson, lerJson } from './armazenamento';
import type { Caminhos } from './caminhos';

export interface ServicoModelosNota {
  listar(): Promise<ModeloNota[]>;
  salvar(dados: { id?: string; titulo: string; texto: string }): Promise<ModeloNota>;
  excluir(id: string): Promise<void>;
}

const ARQUIVO = 'modelos-nota.json';
const MENSAGEM_NAO_ENCONTRADO = 'Este modelo não existe mais. Atualize a lista e tente de novo.';

/** Conteúdo do arquivo: a lista de modelos. Arquivo ainda inexistente (primeira execução) é null. */
type Lista = ModeloNota[] | null;

/** Lista atual. Sem arquivo, ou com formato inesperado, começa com os modelos iniciais. */
function listaOuSemente(atual: Lista): ModeloNota[] {
  if (Array.isArray(atual)) return atual;
  const agora = new Date().toISOString();
  return MODELOS_INICIAIS.map((modelo) => ({
    id: randomUUID(),
    titulo: modelo.titulo,
    texto: modelo.texto,
    criadoEm: agora,
    atualizadoEm: agora,
  }));
}

/**
 * Modelos de nota guardados em modelos-nota.json. Na primeira execução grava os cinco modelos iniciais.
 * Depois disso a lista é do usuário: se ele excluir todos, a lista fica vazia e não é reposta.
 */
export function criarServicoModelosNota(deps: { caminhos: Caminhos }): ServicoModelosNota {
  const arquivo = join(deps.caminhos.dados, ARQUIVO);

  return {
    async listar() {
      const atual = await lerJson<Lista>(arquivo, null);
      if (Array.isArray(atual)) return atual;
      // Primeira execução: a semente é gravada dentro da fila do arquivo, sem disputa com outra escrita.
      return (await alterarJson<Lista>(arquivo, null, listaOuSemente)) ?? [];
    },

    async salvar(dados) {
      const erro = validarModelo(dados);
      if (erro !== null) throw new ErroApp(erro, 'MODELO_INVALIDO');
      const agora = new Date().toISOString();
      const titulo = dados.titulo.trim();
      const id = dados.id ?? randomUUID();
      const lista =
        (await alterarJson<Lista>(arquivo, null, (atual) => {
          const existentes = listaOuSemente(atual);
          if (dados.id === undefined) {
            return [...existentes, { id, titulo, texto: dados.texto, criadoEm: agora, atualizadoEm: agora }];
          }
          if (!existentes.some((modelo) => modelo.id === id)) {
            throw new ErroApp(MENSAGEM_NAO_ENCONTRADO, 'MODELO_NAO_ENCONTRADO');
          }
          return existentes.map((modelo) =>
            modelo.id === id ? { ...modelo, titulo, texto: dados.texto, atualizadoEm: agora } : modelo,
          );
        })) ?? [];
      const salvo = lista.find((modelo) => modelo.id === id);
      if (salvo === undefined) throw new ErroApp('Não consegui salvar o modelo. Tente de novo.', 'MODELO_NAO_SALVO');
      return salvo;
    },

    async excluir(id) {
      await alterarJson<Lista>(arquivo, null, (atual) => {
        const existentes = listaOuSemente(atual);
        if (!existentes.some((modelo) => modelo.id === id)) {
          throw new ErroApp(MENSAGEM_NAO_ENCONTRADO, 'MODELO_NAO_ENCONTRADO');
        }
        return existentes.filter((modelo) => modelo.id !== id);
      });
    },
  };
}
