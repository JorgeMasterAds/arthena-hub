import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ErroApp } from '../../core/erros';
import { CAMINHOS_API, erroDaResposta, type RespostaApi, trechoDoLimite } from '../nucleo/api-instagram';
import { montarLinhasDiagnosticoConexao, ROTULOS_CONEXAO, type TesteConexao } from '../nucleo/diagnostico-conexao';
import { erroDeEspera } from '../nucleo/espera-instagram';
import { idDaContaPeloCookie } from '../nucleo/perfil';
import type { ContaId, ResultadoDiagnosticoConexao } from '../nucleo/tipos';
import type { EsperaInstagram } from './espera-instagram';
import { clienteDaConta, cookiesDaConta, MENSAGEM_REDE, obterSemLogin } from './sessao-instagram';

/** Pausa entre duas chamadas que saem para o Instagram. */
export const PAUSA_ENTRE_TESTES_MS = 4000;
const NOME_DO_ARQUIVO = 'conexao-instagram.txt';
/** Perfil público usado nos dois primeiros testes. */
const PERFIL_PUBLICO = 'instagram';

export interface DependenciasDiagnosticoConexao {
  /** Pasta de dados do app (dados\). O arquivo vai para dados\diagnostico. */
  pastaDeDados: string;
  agora(): Date;
  esperar(ms: number): Promise<void>;
  /** Espera guardada da conta. Com espera ativa, nenhum teste sai. Limite do teste sem login também é gravado aqui. */
  espera: EsperaInstagram;
}

let emAndamento = false;

/**
 * Teste de conexão de uma conta: 4 leituras, uma de cada vez, para ver se o Instagram recusa a conta ou o pedido.
 * Só GET: nada segue, curte, comenta nem envia. Grava o resultado (sobrescreve) e devolve as linhas.
 * Nunca grava cookies, ids, nomes nem corpo de resposta: só rótulo, status e a mensagem do app.
 */
export async function testarConexaoComInstagram(
  contaId: ContaId,
  deps: DependenciasDiagnosticoConexao
): Promise<ResultadoDiagnosticoConexao> {
  if (emAndamento) throw new ErroApp('O teste já está rodando. Espere ele terminar.', 'DIAGNOSTICO_EM_ANDAMENTO');
  emAndamento = true;
  try {
    // Conta em espera: nenhum teste sai (nem o sem login), e a mensagem traz a hora.
    const ateInicial = await deps.espera.ateQuando(contaId);
    if (ateInicial !== null) throw erroDeEspera(ateInicial, deps.agora());
    const cliente = clienteDaConta(contaId);
    const testes: TesteConexao[] = [];
    let algumaSaiu = false;

    // Pausa só entre duas chamadas que saíram. Teste que não sai (espera ou sem id) não espera.
    const sair = async (): Promise<void> => {
      if (algumaSaiu) await deps.esperar(PAUSA_ENTRE_TESTES_MS);
      algumaSaiu = true;
    };

    // Teste que usa a conta: com a espera guardada, não chama o Instagram e diz até quando.
    const testeDaConta = async (rotulo: string, pedido: () => Promise<RespostaApi>): Promise<TesteConexao> => {
      const ate = await deps.espera.ateQuando(contaId);
      if (ate !== null) return { rotulo, tipo: 'espera', ate };
      await sair();
      return testeComResposta(rotulo, pedido);
    };

    // a) Perfil público, sem login. Conta fora de espera (conferido no começo).
    await sair();
    const semLogin = await testeComResposta(ROTULOS_CONEXAO.semLogin, () =>
      obterSemLogin(CAMINHOS_API.perfil(PERFIL_PUBLICO))
    );
    // Este teste não passa pelo ritmo da conta: o limite dele é gravado aqui (os testes com login gravam pelo ritmo).
    await anotarLimite(deps.espera, contaId, semLogin);
    testes.push(semLogin);

    // b) Perfil público, com login: pela página da conta.
    testes.push(await testeDaConta(ROTULOS_CONEXAO.comLogin, () => cliente.obter(CAMINHOS_API.perfil(PERFIL_PUBLICO))));

    // c) e d) Precisam do id da conta. Sem id, não chamam.
    const id = await idDaConta(contaId);
    testes.push(
      id === null
        ? { rotulo: ROTULOS_CONEXAO.seuPerfil, tipo: 'sem-id' }
        : await testeDaConta(ROTULOS_CONEXAO.seuPerfil, () => cliente.obter(CAMINHOS_API.infoUsuario(id)))
    );
    testes.push(
      id === null
        ? { rotulo: ROTULOS_CONEXAO.seguidores, tipo: 'sem-id' }
        : await testeDaConta(ROTULOS_CONEXAO.seguidores, () => cliente.obter(CAMINHOS_API.seguidores(id, 1, null)))
    );

    const linhas = montarLinhasDiagnosticoConexao(testes, deps.agora());
    const arquivo = await gravarArquivo(deps.pastaDeDados, linhas);
    return { linhas, arquivo };
  } finally {
    emAndamento = false;
  }
}

/** Roda o pedido e transforma o resultado (ou a falha) num teste. Nunca lança. */
async function testeComResposta(rotulo: string, pedido: () => Promise<RespostaApi>): Promise<TesteConexao> {
  try {
    return { rotulo, tipo: 'resposta', resposta: await pedido() };
  } catch (erro) {
    return { rotulo, tipo: 'sem-resposta', mensagem: erro instanceof ErroApp ? erro.message : MENSAGEM_REDE };
  }
}

/**
 * Limite de verdade do Instagram (o mesmo sinal da API: código IG_LIMITE) grava a espera da conta, como o ritmo faz.
 * Não muda a mensagem que a tela mostra. Falha ao gravar não derruba o teste.
 */
async function anotarLimite(espera: EsperaInstagram, contaId: ContaId, teste: TesteConexao): Promise<void> {
  if (teste.tipo !== 'resposta' || erroDaResposta(teste.resposta)?.codigo !== 'IG_LIMITE') return;
  await espera.registrarSinal(contaId, { origem: 'API', trecho: trechoDoLimite(teste.resposta) }).catch(() => undefined);
}

/** Id da conta logada (cookie ds_user_id). Nulo quando não há, ou quando o cookie não pode ser lido. */
async function idDaConta(contaId: ContaId): Promise<string | null> {
  try {
    return idDaContaPeloCookie(await cookiesDaConta(contaId));
  } catch {
    return null;
  }
}

/** Grava as linhas (sobrescreve). Devolve o caminho, ou nulo se a gravação falhar: o resultado da tela continua valendo. */
async function gravarArquivo(pastaDeDados: string, linhas: string[]): Promise<string | null> {
  const caminho = join(pastaDeDados, 'diagnostico', NOME_DO_ARQUIVO);
  try {
    await mkdir(dirname(caminho), { recursive: true });
    await writeFile(caminho, `${linhas.join('\r\n')}\r\n`, 'utf8');
    return caminho;
  } catch {
    return null;
  }
}
