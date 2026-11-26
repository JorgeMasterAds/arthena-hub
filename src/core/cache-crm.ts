/**
 * Cache em memória das consultas ao CRM: o lead de cada contato e as listas de cada conta (colunas, etiquetas).
 * Serve para não gastar o limite do Nexus com a mesma consulta. Puro: o relógio entra por parâmetro.
 *
 * Cada consulta tem validade. Escrita no lead (mover, etiquetar, nota, editar) tira o lead do cache,
 * para que a próxima leitura venha do Nexus.
 */

export interface OpcoesCacheCrm {
  /** Por quanto tempo vale a consulta de um lead. */
  ttlLeadMs: number;
  /** Por quanto tempo vale uma lista (colunas, etiquetas). */
  ttlListasMs: number;
}

export interface CacheCrm {
  /** Lead guardado para o contato desta conta. Undefined quando não há consulta válida. */
  obterLead<T>(contaId: string, chaveContato: string): T | undefined;
  /**
   * Guarda a consulta do contato. O id do lead, quando houver, permite tirar do cache depois por lead.
   * validadeMs troca a validade só desta entrada (por exemplo, "sem IA" vale menos que "IA atendendo").
   */
  guardarLead<T>(contaId: string, chaveContato: string, valor: T, leadId?: string | null, validadeMs?: number): void;
  /** Tira a consulta deste contato. */
  invalidarLead(contaId: string, chaveContato: string): void;
  /** Tira todas as consultas guardadas para este lead nesta conta. */
  invalidarLeadPorId(contaId: string, leadId: string): void;
  /** Tira as consultas deste lead em todas as contas. A ficha crua do lead fica guardada sob o projeto. */
  invalidarLeadEmTodas(leadId: string): void;
  obterLista<T>(contaId: string, chave: string): T | undefined;
  /** Guarda uma lista da conta. validadeMs troca a validade só desta lista (a lista de pausas vale 60 s). */
  guardarLista<T>(contaId: string, chave: string, valor: T, validadeMs?: number): void;
  invalidarLista(contaId: string, chave: string): void;
  /** Tira tudo o que é desta conta (leads e listas). Usado quando o projeto dela muda. */
  invalidarConta(contaId: string): void;
}

interface Entrada {
  valor: unknown;
  expiraEm: number;
  leadId: string | null;
}

/** Separador que não aparece em id de conta nem em chave de contato. */
const SEPARADOR = '\u0000';

export function criarCacheCrm(opcoes: OpcoesCacheCrm, agora: () => number = () => Date.now()): CacheCrm {
  const leads = new Map<string, Entrada>();
  const listas = new Map<string, Entrada>();

  const chaveDe = (contaId: string, chave: string): string => `${contaId}${SEPARADOR}${chave}`;

  function obter<T>(mapa: Map<string, Entrada>, chave: string): T | undefined {
    const entrada = mapa.get(chave);
    if (entrada === undefined) return undefined;
    if (entrada.expiraEm <= agora()) {
      mapa.delete(chave);
      return undefined;
    }
    return entrada.valor as T;
  }

  function guardar(mapa: Map<string, Entrada>, chave: string, valor: unknown, validadeMs: number, leadId: string | null): void {
    mapa.set(chave, { valor, expiraEm: agora() + validadeMs, leadId });
  }

  return {
    obterLead: <T,>(contaId: string, chaveContato: string) => obter<T>(leads, chaveDe(contaId, chaveContato)),

    guardarLead<T>(contaId: string, chaveContato: string, valor: T, leadId: string | null = null, validadeMs?: number): void {
      guardar(leads, chaveDe(contaId, chaveContato), valor, validadeMs ?? opcoes.ttlLeadMs, leadId);
    },

    invalidarLead(contaId: string, chaveContato: string): void {
      leads.delete(chaveDe(contaId, chaveContato));
    },

    invalidarLeadPorId(contaId: string, leadId: string): void {
      for (const [chave, entrada] of leads) {
        if (chave.startsWith(`${contaId}${SEPARADOR}`) && entrada.leadId === leadId) {
          leads.delete(chave);
        }
      }
    },

    invalidarLeadEmTodas(leadId: string): void {
      for (const [chave, entrada] of leads) {
        if (entrada.leadId === leadId) {
          leads.delete(chave);
        }
      }
    },

    obterLista: <T,>(contaId: string, chave: string) => obter<T>(listas, chaveDe(contaId, chave)),

    guardarLista<T>(contaId: string, chave: string, valor: T, validadeMs?: number): void {
      guardar(listas, chaveDe(contaId, chave), valor, validadeMs ?? opcoes.ttlListasMs, null);
    },

    invalidarLista(contaId: string, chave: string): void {
      listas.delete(chaveDe(contaId, chave));
    },

    invalidarConta(contaId: string): void {
      for (const mapa of [leads, listas]) {
        for (const chave of mapa.keys()) {
          if (chave.startsWith(`${contaId}${SEPARADOR}`)) mapa.delete(chave);
        }
      }
    },
  };
}
