import { join } from 'node:path';
import { ErroApp } from '../core/erros';
import type { ContaId } from '../core/tipos';
import { alterarJson, lerJson } from './armazenamento';
import type { Caminhos } from './caminhos';

/**
 * Vínculos entre o contato da conversa e o lead do Nexus, em integracoes/vinculos.json.
 * Formato: { "<conta>": { "<chave do contato>": "<id do lead>" } }. Não tem segredo.
 * A chave do contato vem de chaveDoContato (telefone, id @lid ou nome).
 */
export interface ServicoVinculos {
  /** Id do lead ligado a este contato nesta conta, ou null. */
  obter(contaId: ContaId, chave: string): Promise<string | null>;
  /** Liga o contato ao lead. Trocar o vínculo substitui o anterior. */
  gravar(contaId: ContaId, chave: string, leadId: string): Promise<void>;
  /** Desfaz o vínculo do contato nesta conta. Sem vínculo, não faz nada. */
  remover(contaId: ContaId, chave: string): Promise<void>;
}

type Vinculos = Record<ContaId, Record<string, string>>;

function ehRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** Lê o conteúdo do arquivo e descarta o que não tem o formato. Um arquivo estranho não derruba a leitura. */
function lerVinculos(bruto: unknown): Vinculos {
  const vinculos: Vinculos = {};
  if (!ehRegistro(bruto)) {
    return vinculos;
  }
  for (const [contaId, porContato] of Object.entries(bruto)) {
    if (!ehRegistro(porContato)) {
      continue;
    }
    const contatos: Record<string, string> = {};
    for (const [chave, leadId] of Object.entries(porContato)) {
      if (typeof leadId === 'string' && chave.trim() !== '' && leadId.trim() !== '') {
        contatos[chave] = leadId.trim();
      }
    }
    vinculos[contaId] = contatos;
  }
  return vinculos;
}

export function criarServicoVinculos(deps: { caminhos: Caminhos }): ServicoVinculos {
  const arquivo = join(deps.caminhos.dados, 'integracoes', 'vinculos.json');

  async function ler(): Promise<Vinculos> {
    return lerVinculos(await lerJson<unknown>(arquivo, {}));
  }

  return {
    async obter(contaId, chave) {
      return (await ler())[contaId]?.[chave] ?? null;
    },

    async gravar(contaId, chave, leadId) {
      const contato = chave.trim();
      const lead = leadId.trim();
      if (contato === '' || lead === '') {
        throw new ErroApp('Não consegui guardar a ligação com o lead.', 'DADOS_INVALIDOS');
      }
      // Leitura e escrita na mesma fila de gravação: dois vínculos seguidos não se perdem.
      await alterarJson<unknown>(arquivo, {}, (atual) => {
        const vinculos = lerVinculos(atual);
        vinculos[contaId] = { ...(vinculos[contaId] ?? {}), [contato]: lead };
        return vinculos;
      });
    },

    async remover(contaId, chave) {
      await alterarJson<unknown>(arquivo, {}, (atual) => {
        const vinculos = lerVinculos(atual);
        const contatos = { ...(vinculos[contaId] ?? {}) };
        delete contatos[chave];
        vinculos[contaId] = contatos;
        return vinculos;
      });
    },
  };
}
