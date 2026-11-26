import { erroDaResposta, type RespostaApi } from './api-instagram';
import { mensagemDeEspera } from './espera-instagram';

/**
 * Diagnóstico de conexão do Arthena Hub: transforma os testes em linhas de texto (tela e arquivo).
 * Função pura, sem rede nem disco. Cada linha traz só rótulo, situação e mensagem. Nunca o corpo da resposta.
 */

/** Nomes dos 4 testes, na ordem em que rodam. */
export const ROTULOS_CONEXAO = {
  semLogin: 'Perfil público, sem login',
  comLogin: 'Perfil público, com login',
  seuPerfil: 'Seu perfil',
  seguidores: 'Seguidores (1 item)'
} as const;

/** Como terminou um teste. */
export type TesteConexao =
  // O Instagram respondeu: a mensagem sai de erroDaResposta.
  | { rotulo: string; tipo: 'resposta'; resposta: RespostaApi }
  // Sem resposta (rede, tempo, página fora do Instagram). A mensagem já vem pronta.
  | { rotulo: string; tipo: 'sem-resposta'; mensagem: string }
  // Não chamado: a conta está em espera do Instagram (guardada em disco). ate é até quando.
  | { rotulo: string; tipo: 'espera'; ate: Date }
  // Não chamado: o id da conta (cookie ds_user_id) não foi achado.
  | { rotulo: string; tipo: 'sem-id' };

const RESPOSTA_NORMAL = 'Resposta normal.';
const FORMATO_BRASILIA = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

/** Data e hora de Brasília, no formato DD/MM/YYYY HH:mm. Mesmo formato do diagnóstico de formato. */
function dataBrasilia(data: Date): string {
  const partes: Record<string, string> = {};
  for (const parte of FORMATO_BRASILIA.formatToParts(data)) partes[parte.type] = parte.value;
  return `${partes.day}/${partes.month}/${partes.year} ${partes.hour}:${partes.minute}`;
}

function linhaDoTeste(teste: TesteConexao, agora: Date): string {
  if (teste.tipo === 'resposta') {
    const mensagem = erroDaResposta(teste.resposta)?.message ?? RESPOSTA_NORMAL;
    return `${teste.rotulo}: HTTP ${teste.resposta.status}. ${mensagem}`;
  }
  if (teste.tipo === 'sem-resposta') return `${teste.rotulo}: sem resposta. ${teste.mensagem}`;
  if (teste.tipo === 'espera') return `${teste.rotulo}: não chamado. ${mensagemDeEspera(teste.ate, agora)}`;
  return `${teste.rotulo}: não chamado. Não achei o id da conta. Entre na conta de novo.`;
}

/** Linhas do diagnóstico: a primeira é a data e hora do teste; depois, uma linha por teste, na ordem recebida. */
export function montarLinhasDiagnosticoConexao(testes: TesteConexao[], agora: Date): string[] {
  return [`Teste feito em ${dataBrasilia(agora)} (horário de Brasília).`, ...testes.map((teste) => linhaDoTeste(teste, agora))];
}
