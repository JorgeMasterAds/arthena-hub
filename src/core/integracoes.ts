import type { IdIntegracao, StatusIntegracao } from './tipos';

/** Contrato que todo serviço de integração segue. Ver o contrato v1.1, seção 5. */
export interface AdaptadorIntegracao {
  /** Mínimo para a integração funcionar, sem testar a conexão. */
  configurado(): Promise<boolean>;
  /** Teste real da conexão. Nunca lança: erro vira ok false. */
  testar(): Promise<{ ok: boolean; mensagem: string }>;
  /** Apaga a configuração e os segredos desta integração. */
  desconectar(): Promise<void>;
}

/** Último teste de uma integração. Fica em dados/integracoes/estado.json, sem segredos. */
export interface UltimoTesteIntegracao {
  ok: boolean;
  mensagem: string;
  /** ISO 8601: quando o teste foi feito. */
  em: string;
}

export const NOMES_INTEGRACAO: Record<IdIntegracao, string> = {
  crm: 'CRM via MCP',
  'google-agenda': 'Google Agenda'
};

/** Detalhe de integração salva e nunca testada. A barra da conversa compara com esta frase para indicar o botão Testar. */
export const DETALHE_FALTA_TESTAR = 'Falta testar a conexão.';

/**
 * Status mostrado no card da integração. Sem configuração, qualquer teste antigo deixa de valer.
 * Configurada mas nunca testada ainda não está conectada: falta testar.
 */
export function calcularStatus(
  configurado: boolean,
  ultimoTeste: UltimoTesteIntegracao | null
): { status: StatusIntegracao; detalhe: string } {
  if (!configurado) {
    return { status: 'nao-configurado', detalhe: 'Não configurado.' };
  }
  if (ultimoTeste === null) {
    return { status: 'nao-configurado', detalhe: DETALHE_FALTA_TESTAR };
  }
  if (!ultimoTeste.ok) {
    return { status: 'erro', detalhe: ultimoTeste.mensagem };
  }
  return { status: 'conectado', detalhe: 'Conexão testada.' };
}
