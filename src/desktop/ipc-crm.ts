import { CANAIS } from '../core/canais';
import { LIMITE_ORDEM_POR_ETAPA, OPERACOES_CRM } from '../core/crm';
import type { ContaId, DadosContatoLead, DadosNovaTarefa, DadosSalvarCrm, DadosSalvarNegocio, PrioridadeTarefa, MapaCrm, MapaFerramentaCrm, PresetCrm } from '../core/tipos';
import {
  type CanalIpc,
  dadosInvalidos,
  garantirConta,
  lerBooleano,
  lerObjeto,
  lerTexto,
  lerTextoOpcional,
  lerTextoOuNulo
} from './ipc-base';
import type { ServicoCrm } from './crm-servico';

const PRESETS: readonly PresetCrm[] = ['nexus-metrics', 'personalizado'];
/** Quantos campos do lead uma gravação pode levar, e quanto cabe em cada um. Acima disso a entrada é recusada. */
const LIMITE_CAMPOS_DO_LEAD = 100;
const LIMITE_VALOR_CAMPO = 2000;

/** Texto de um campo de contato. Campo ausente ou de tipo errado recusa o pedido; texto vazio é válido (apaga). */
function lerTextoLivre(valor: unknown): string {
  if (typeof valor !== 'string' || valor.length > LIMITE_VALOR_CAMPO) {
    throw dadosInvalidos();
  }
  return valor;
}

function lerPreset(valor: unknown): PresetCrm {
  const preset = PRESETS.find((item) => item === valor);
  if (preset === undefined) {
    throw dadosInvalidos();
  }
  return preset;
}

/** Chaves de um contato: lista de textos curtos. Qualquer outro formato recusa o pedido. */
function lerChaves(valor: unknown): string[] {
  if (!Array.isArray(valor) || valor.length > 10) {
    throw dadosInvalidos();
  }
  return valor.map((chave) => lerTexto(chave).slice(0, 200));
}

/** Ids dos cards de uma etapa, de cima para baixo. Lista acima do limite ou com item fora do formato recusa o pedido. */
function lerIdsDeLeads(valor: unknown): string[] {
  if (!Array.isArray(valor) || valor.length > LIMITE_ORDEM_POR_ETAPA) {
    throw dadosInvalidos();
  }
  return valor.map((id) => lerTexto(id).slice(0, 200));
}

/** Confere a conta antes de qualquer ação do CRM. Devolve o id já validado. */
function lerConta(dados: Record<string, unknown>): ContaId {
  const contaId = lerTexto(dados.contaId);
  garantirConta(contaId);
  return contaId;
}

function lerMapaFerramenta(valor: unknown): MapaFerramentaCrm {
  const dados = lerObjeto(valor);
  const argumentos: Record<string, string> = {};
  for (const [nome, texto] of Object.entries(lerObjeto(dados.argumentos))) {
    argumentos[nome] = lerTexto(texto);
  }
  return { ferramenta: lerTexto(dados.ferramenta), argumentos };
}

/** Mapa de ferramentas: uma entrada para cada operação do CRM. Operação que faltar é recusada. */
function lerMapa(valor: unknown): MapaCrm {
  const dados = lerObjeto(valor);
  const mapa = {} as MapaCrm;
  for (const operacao of OPERACOES_CRM) {
    mapa[operacao] = lerMapaFerramenta(dados[operacao]);
  }
  return mapa;
}

/** Projeto do CRM por conta: um texto, ou nulo quando a conta não tem projeto. */
function lerProjetoPorConta(valor: unknown): Record<ContaId, string | null> {
  const projetos: Record<ContaId, string | null> = {};
  for (const [contaId, projeto] of Object.entries(lerObjeto(valor))) {
    projetos[contaId] = lerTextoOuNulo(projeto);
  }
  return projetos;
}

/** Canais do CRM via MCP. Toda ação confere a conta antes de chamar o serviço. */
export function registrarIpcCrm(canal: CanalIpc, servico: ServicoCrm): void {
  canal(CANAIS.crm.obterConfig, async () => servico.obterConfig());
  canal(CANAIS.crm.projetos, async (entrada) =>
    servico.projetos({ atualizar: entrada !== undefined && lerObjeto(entrada).atualizar === true }),
  );
  canal(CANAIS.crm.definirProjeto, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.definirProjeto(lerConta(dados), lerTexto(dados.projeto));
  });
  canal(CANAIS.crm.situacaoChip, async (entrada) => servico.situacaoChip(lerConta(lerObjeto(entrada))));
  canal(CANAIS.crm.quadroKanban, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.quadroKanban(lerConta(dados), { atualizar: dados.atualizar === true });
  });
  canal(CANAIS.crm.criarLead, async (entrada) => {
    const dados = lerObjeto(entrada);
    const bruto = lerObjeto(dados.dados);
    return servico.criarLead(lerConta(dados), {
      chave: typeof bruto.chave === 'string' ? bruto.chave : '',
      chaves: lerChaves(bruto.chaves),
      nome: lerTextoLivre(bruto.nome),
      telefone: lerTextoLivre(bruto.telefone),
      email: typeof bruto.email === 'string' && bruto.email.trim() !== '' ? bruto.email.trim() : undefined,
      colunaId: typeof bruto.colunaId === 'string' && bruto.colunaId.trim() !== '' ? bruto.colunaId.trim() : undefined,
    });
  });
  canal(CANAIS.crm.vincularLead, async (entrada) => {
    const dados = lerObjeto(entrada);
    const contato = lerObjeto(dados.contato);
    return servico.vincularLead(
      lerConta(dados),
      { chave: lerTexto(contato.chave), chaves: lerChaves(contato.chaves) },
      lerTexto(dados.leadId)
    );
  });
  canal(CANAIS.crm.desvincular, async (entrada) => servico.desvincularContato(lerConta(lerObjeto(entrada))));
  canal(CANAIS.crm.criarEtiqueta, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.criarEtiqueta(lerConta(dados), lerTexto(dados.nome));
  });
  canal(CANAIS.crm.ficha, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.ficha(lerConta(dados), lerTexto(dados.leadId));
  });
  canal(CANAIS.crm.salvarContato, async (entrada) => {
    const dados = lerObjeto(entrada);
    const bruto = lerObjeto(dados.dados);
    const contato: DadosContatoLead = {
      nome: lerTextoLivre(bruto.nome),
      email: lerTextoLivre(bruto.email),
      telefone: lerTextoLivre(bruto.telefone),
      empresa: lerTextoLivre(bruto.empresa),
      cargo: lerTextoLivre(bruto.cargo),
      site: lerTextoLivre(bruto.site),
      instagram: lerTextoLivre(bruto.instagram),
      origem: lerTextoLivre(bruto.origem),
    };
    return servico.salvarContato(lerConta(dados), lerTexto(dados.leadId), contato);
  });
  canal(CANAIS.crm.salvarCampos, async (entrada) => {
    const dados = lerObjeto(entrada);
    const bruto = lerObjeto(dados.valores);
    const entradas = Object.entries(bruto);
    if (entradas.length > LIMITE_CAMPOS_DO_LEAD) {
      throw dadosInvalidos();
    }
    const valores: Record<string, string> = {};
    for (const [nome, valor] of entradas) {
      if (typeof valor !== 'string' || valor.length > LIMITE_VALOR_CAMPO) {
        throw dadosInvalidos();
      }
      valores[lerTexto(nome)] = valor;
    }
    return servico.salvarCampos(lerConta(dados), lerTexto(dados.leadId), valores);
  });
  canal(CANAIS.crm.tarefas, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.tarefas(lerConta(dados), lerTexto(dados.leadId));
  });
  canal(CANAIS.crm.criarTarefa, async (entrada) => {
    const dados = lerObjeto(entrada);
    const bruto = lerObjeto(dados.dados);
    const prioridades: readonly PrioridadeTarefa[] = ['baixa', 'normal', 'alta', 'urgente'];
    const prioridade = prioridades.find((item) => item === bruto.prioridade);
    const prazo = lerTextoOuNulo(bruto.prazo);
    if (prioridade === undefined || (prazo !== null && !/^\d{4}-\d{2}-\d{2}$/.test(prazo))) {
      throw dadosInvalidos();
    }
    const tarefa: DadosNovaTarefa = { titulo: lerTexto(bruto.titulo), prazo, prioridade };
    return servico.criarTarefa(lerConta(dados), lerTexto(dados.leadId), tarefa);
  });
  canal(CANAIS.crm.negocio, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.negocio(lerConta(dados), lerTexto(dados.leadId));
  });
  canal(CANAIS.crm.salvarNegocio, async (entrada) => {
    const dados = lerObjeto(entrada);
    const bruto = lerObjeto(dados.dados);
    const valor = bruto.valor === null || bruto.valor === undefined ? null : Number(bruto.valor);
    if (valor !== null && (!Number.isFinite(valor) || valor < 0 || valor > 100_000_000)) {
      throw dadosInvalidos();
    }
    const salvar: DadosSalvarNegocio = {
      negocioId: lerTextoOuNulo(bruto.negocioId),
      titulo: lerTexto(bruto.titulo),
      valor,
      quadroId: lerTextoOuNulo(bruto.quadroId),
      colunaId: lerTextoOuNulo(bruto.colunaId),
      motivoPerda: lerTextoOuNulo(bruto.motivoPerda),
    };
    return servico.salvarNegocio(lerConta(dados), lerTexto(dados.leadId), salvar);
  });
  canal(CANAIS.crm.salvarConfig, async (entrada) => {
    const dados = lerObjeto(entrada);
    const salvar: DadosSalvarCrm = {
      preset: lerPreset(dados.preset),
      urlMcp: lerTexto(dados.urlMcp),
      bearer: lerTextoOpcional(dados.bearer),
      projetoPorConta: lerProjetoPorConta(dados.projetoPorConta),
      mapa: lerMapa(dados.mapa)
    };
    return servico.salvarConfig(salvar);
  });
  canal(CANAIS.crm.leadDaConversa, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.leadDaConversa(lerConta(dados), { deFundo: dados.deFundo === true, atualizar: dados.atualizar === true });
  });
  canal(CANAIS.crm.buscar, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.buscar(lerConta(dados), lerTexto(dados.texto));
  });
  canal(CANAIS.crm.colunas, async (entrada) => servico.colunas(lerConta(lerObjeto(entrada))));
  canal(CANAIS.crm.etiquetas, async (entrada) => servico.etiquetas(lerConta(lerObjeto(entrada))));
  canal(CANAIS.crm.notas, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.notas(lerConta(dados), lerTexto(dados.leadId));
  });
  canal(CANAIS.crm.mover, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.mover(lerConta(dados), lerTexto(dados.leadId), lerTexto(dados.colunaId));
  });
  canal(CANAIS.crm.etiquetar, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.etiquetar(
      lerConta(dados),
      lerTexto(dados.leadId),
      lerTexto(dados.etiqueta),
      lerBooleano(dados.remover)
    );
  });
  canal(CANAIS.crm.adicionarNota, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.adicionarNota(
      lerConta(dados),
      lerTexto(dados.leadId),
      lerTexto(dados.texto),
      lerTextoOuNulo(dados.titulo)
    );
  });
  canal(CANAIS.crm.apagarNota, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.apagarNota(lerConta(dados), lerTexto(dados.leadId), lerTexto(dados.notaId));
  });
  canal(CANAIS.crm.ordenarColuna, async (entrada) => {
    const dados = lerObjeto(entrada);
    return servico.ordenarColuna(lerConta(dados), lerTexto(dados.colunaId), lerIdsDeLeads(dados.leadIds));
  });
}
