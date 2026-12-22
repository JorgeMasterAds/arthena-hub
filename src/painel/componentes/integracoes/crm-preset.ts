import { copiarMapa, PRESET_NEXUS_METRICS } from '../../../core/crm';
import type { MapaCrm, OperacaoCrm } from '../../../core/tipos';

/** Endereço do servidor MCP do Nexus Metrics. */
export const URL_NEXUS_METRICS = 'https://nexusmetrics.jmads.com.br/api/mcp';

export interface CampoLogicoCrm {
  /** Chave do campo no mapa de argumentos. O backend preenche o valor desse campo ao executar a operação. */
  chave: string;
  rotulo: string;
}

export interface OperacaoNoMapa {
  operacao: OperacaoCrm;
  rotulo: string;
  descricao: string;
  campos: CampoLogicoCrm[];
}

const CAMPO_PROJETO: CampoLogicoCrm = { chave: 'projeto', rotulo: 'Projeto' };
const CAMPO_LEAD: CampoLogicoCrm = { chave: 'leadId', rotulo: 'ID do lead' };

/** As operações do CRM e os campos lógicos de cada uma. O mapa diz qual argumento da ferramenta recebe cada campo. */
export const OPERACOES_CRM: OperacaoNoMapa[] = [
  {
    operacao: 'buscarLead',
    rotulo: 'Buscar lead',
    descricao: 'Procura leads pelo nome, e-mail ou telefone.',
    campos: [CAMPO_PROJETO, { chave: 'texto', rotulo: 'Texto da busca' }],
  },
  { operacao: 'obterLead', rotulo: 'Ler lead', descricao: 'Traz a ficha de um lead.', campos: [CAMPO_LEAD] },
  {
    operacao: 'listarColunas',
    rotulo: 'Listar colunas',
    descricao: 'Lista as etapas do funil do projeto.',
    campos: [CAMPO_PROJETO],
  },
  {
    operacao: 'listarEtiquetas',
    rotulo: 'Listar etiquetas',
    descricao: 'Lista as etiquetas do projeto.',
    campos: [CAMPO_PROJETO],
  },
  {
    operacao: 'moverLead',
    rotulo: 'Mover lead',
    descricao: 'Muda o lead de coluna.',
    campos: [CAMPO_LEAD, { chave: 'colunaId', rotulo: 'ID da coluna' }],
  },
  {
    operacao: 'etiquetarLead',
    rotulo: 'Adicionar etiqueta',
    descricao: 'Marca o lead com uma etiqueta.',
    campos: [CAMPO_LEAD, { chave: 'etiqueta', rotulo: 'Etiqueta' }],
  },
  {
    operacao: 'removerEtiqueta',
    rotulo: 'Remover etiqueta',
    descricao: 'Tira uma etiqueta do lead.',
    campos: [CAMPO_LEAD, { chave: 'etiqueta', rotulo: 'Etiqueta' }],
  },
  {
    operacao: 'adicionarNota',
    rotulo: 'Adicionar nota',
    descricao: 'Cria uma nota na ficha do lead.',
    campos: [CAMPO_LEAD, { chave: 'texto', rotulo: 'Texto da nota' }, { chave: 'titulo', rotulo: 'Título da nota' }],
  },
  {
    operacao: 'listarNotas',
    rotulo: 'Listar notas',
    descricao: 'Lista as notas da ficha do lead.',
    campos: [CAMPO_LEAD],
  },
  {
    operacao: 'apagarNota',
    rotulo: 'Apagar nota',
    descricao: 'Apaga uma nota da ficha do lead. Não tem volta.',
    campos: [
      { chave: 'notaId', rotulo: 'ID da nota' },
      { chave: 'confirmar', rotulo: 'Confirmação' },
    ],
  },
  {
    operacao: 'criarLead',
    rotulo: 'Criar lead',
    descricao: 'Cria um lead novo na etapa escolhida do funil.',
    campos: [
      CAMPO_PROJETO,
      { chave: 'nome', rotulo: 'Nome' },
      { chave: 'telefone', rotulo: 'Telefone' },
      { chave: 'colunaId', rotulo: 'ID da etapa' },
      { chave: 'email', rotulo: 'E-mail' },
    ],
  },
  {
    operacao: 'criarEtiqueta',
    rotulo: 'Criar categoria',
    descricao: 'Cria uma etiqueta nova no projeto.',
    campos: [CAMPO_PROJETO, { chave: 'etiqueta', rotulo: 'Nome da categoria' }],
  },
];

/**
 * Preset Nexus Metrics: o mesmo mapa que o serviço usa (core/crm), para a tela e o serviço falarem dos mesmos nomes.
 * Os nomes foram conferidos no servidor MCP do Nexus; listar colunas usa get_lead_pipeline.
 */
export const MAPA_NEXUS_METRICS: MapaCrm = copiarMapa(PRESET_NEXUS_METRICS);

/** Completa o mapa recebido: operação que faltar vira vazia, para a tela sempre mostrar todas. */
export function completarMapa(mapa: Partial<MapaCrm> | undefined): MapaCrm {
  const completo = {} as MapaCrm;
  for (const item of OPERACOES_CRM) {
    completo[item.operacao] = mapa?.[item.operacao] ?? { ferramenta: '', argumentos: {} };
  }
  return completo;
}

/** Quantas operações ainda estão sem ferramenta. */
export function operacoesSemFerramenta(mapa: MapaCrm): number {
  return OPERACOES_CRM.filter((item) => mapa[item.operacao].ferramenta.trim() === '').length;
}

/** Troca uma operação do mapa sem mexer nas outras. */
export function trocarOperacao(mapa: MapaCrm, operacao: OperacaoCrm, valor: MapaCrm[OperacaoCrm]): MapaCrm {
  const proximo: MapaCrm = { ...mapa };
  proximo[operacao] = valor;
  return proximo;
}
