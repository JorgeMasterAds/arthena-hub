import { CANAIS } from '../core/canais';
import { ErroApp } from '../core/erros';
import { validarTextoLivre } from '../core/respostas';
import type { ContaId, RespostaPronta } from '../core/tipos';
import type { CanalIpc } from './ipc-base';
import { lerObjeto, lerTexto, lerTextoOpcional } from './ipc-leitura';
import type { ServicoRespostas } from './respostas-servico';

/** O que os canais de respostas precisam do resto do app: o serviço, a conta ativa e as duas formas de inserir. */
export interface DependenciasIpcRespostas {
  servico: ServicoRespostas;
  contaAtiva: () => ContaId | null;
  /** Insere a resposta na caixa da conta, com as variáveis trocadas, e conta o uso. Devolve se o nome do contato foi lido. */
  inserirResposta: (contaId: ContaId, resposta: RespostaPronta) => Promise<{ nomeLido: boolean }>;
  /** Insere texto livre na caixa da conta, exatamente como veio: sem variáveis e sem contar uso. Nunca envia. */
  inserirTextoLivre: (contaId: ContaId, texto: string) => Promise<void>;
}

/** Conta ativa para inserir. Sem conta, recusa antes de qualquer outra ação. */
function contaParaInserir(deps: DependenciasIpcRespostas): ContaId {
  const contaId = deps.contaAtiva();
  if (contaId === null) {
    throw new ErroApp('Escolha um número para inserir o texto.', 'SEM_CONTA');
  }
  return contaId;
}

/**
 * Canais das respostas prontas. Inserir uma resposta usa o id; inserir texto livre usa só o texto. Cada canal confere
 * o próprio argumento, para um id nunca ser tratado como texto (e o contrário).
 */
export function registrarIpcRespostas(canal: CanalIpc, deps: DependenciasIpcRespostas): void {
  canal(CANAIS.respostas.listar, async () => deps.servico.listar());
  canal(CANAIS.respostas.salvar, async (entrada) => {
    const dados = lerObjeto(entrada);
    return deps.servico.salvar({
      id: lerTextoOpcional(dados.id),
      titulo: lerTextoOpcional(dados.titulo),
      atalho: lerTexto(dados.atalho),
      texto: lerTexto(dados.texto)
    });
  });
  canal(CANAIS.respostas.excluir, async (entrada) => {
    await deps.servico.excluir(lerTexto(lerObjeto(entrada).id));
  });
  canal(CANAIS.respostas.inserir, async (entrada) => {
    const id = lerTexto(lerObjeto(entrada).id);
    const resposta = (await deps.servico.listar()).find((item) => item.id === id);
    if (resposta === undefined) {
      throw new ErroApp('Esta resposta não existe mais. Atualize a lista e tente de novo.', 'RESPOSTA_NAO_ENCONTRADA');
    }
    return deps.inserirResposta(contaParaInserir(deps), resposta);
  });
  canal(CANAIS.respostas.inserirTexto, async (entrada) => {
    const texto = lerTexto(lerObjeto(entrada).texto);
    const erro = validarTextoLivre(texto);
    if (erro !== null) {
      throw new ErroApp(erro, 'TEXTO_VAZIO');
    }
    await deps.inserirTextoLivre(contaParaInserir(deps), texto);
  });
}
