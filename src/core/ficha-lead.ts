/**
 * Ficha completa do lead no CRM (Nexus): contato, etapa, etiquetas, campos personalizados, compras e histórico.
 * Funções puras: recebem o que o Nexus respondeu e devolvem o formato da tela. Nada aqui fala com a rede.
 */
import type {
  CampoLead,
  DadosContatoLead,
  EventoLead,
  FichaLead,
  PagamentoCrm,
  TipoCampoLead,
} from './tipos';

/** Definição de um campo personalizado do lead, como o Nexus lista (sem valor). */
export interface DefinicaoCampoLead {
  /** Identificador do campo no Nexus, se a resposta trouxer. */
  id: string | null;
  /** Nome do campo no Nexus (field_name). É a chave usada para gravar. */
  nome: string;
  rotulo: string;
  tipo: TipoCampoLead;
  opcoes: string[];
}

type Objeto = Record<string, unknown>;

const TIPOS_NEXUS: Record<string, TipoCampoLead> = {
  text: 'texto',
  textarea: 'longo',
  number: 'numero',
  currency: 'moeda',
  date: 'data',
  datetime: 'datahora',
  select: 'selecao',
  multi_select: 'multipla',
  checkbox: 'marcado',
  url: 'link',
  phone: 'telefone',
  email: 'email',
};

const MAXIMO_DETALHE_NOTA = 140;

function ehObjeto(valor: unknown): valor is Objeto {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function textoOuNulo(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null;
}

function listaDeObjetos(valor: unknown): Objeto[] {
  return Array.isArray(valor) ? valor.filter(ehObjeto) : [];
}

/** Lista de objetos que vem como a própria resposta ou dentro de uma das chaves indicadas. */
function listaDaResposta(dados: unknown, chaves: readonly string[]): Objeto[] {
  if (Array.isArray(dados)) {
    return listaDeObjetos(dados);
  }
  if (ehObjeto(dados)) {
    for (const chave of chaves) {
      if (Array.isArray(dados[chave])) {
        return listaDeObjetos(dados[chave]);
      }
    }
  }
  return [];
}

/** Tipo de campo do Nexus para o tipo da tela. Tipo desconhecido vira texto, para o campo nunca sumir. */
export function tipoDoCampoNexus(tipoNexus: unknown): TipoCampoLead {
  if (typeof tipoNexus !== 'string') {
    return 'texto';
  }
  return TIPOS_NEXUS[tipoNexus] ?? 'texto';
}

/** Opções de seleção: aceita lista de textos, lista de objetos (label, value ou name) ou texto com quebra de linha ou vírgula. */
function opcoesDoCampo(bruto: unknown): string[] {
  const itens: unknown[] = Array.isArray(bruto) ? bruto : typeof bruto === 'string' ? bruto.split(/[\n,]/) : [];
  const textos = itens.map((item) => {
    if (typeof item === 'string') {
      return item.trim();
    }
    if (ehObjeto(item)) {
      return textoOuNulo(item.label) ?? textoOuNulo(item.value) ?? textoOuNulo(item.name) ?? '';
    }
    return '';
  });
  return textos.filter((texto, indice) => texto !== '' && textos.indexOf(texto) === indice);
}

/** Campos personalizados do lead do projeto, na ordem que o Nexus devolve. Item sem nome é descartado. */
export function definicoesDeCampos(dados: unknown): DefinicaoCampoLead[] {
  const definicoes: DefinicaoCampoLead[] = [];
  for (const campo of listaDaResposta(dados, ['fields', 'custom_fields', 'items', 'data'])) {
    const nome = textoOuNulo(campo.field_name) ?? textoOuNulo(campo.name);
    if (nome === null) {
      continue;
    }
    definicoes.push({
      id: textoOuNulo(campo.id),
      nome,
      rotulo: textoOuNulo(campo.field_label) ?? textoOuNulo(campo.label) ?? nome,
      tipo: tipoDoCampoNexus(campo.field_type ?? campo.type),
      opcoes: opcoesDoCampo(campo.field_options),
    });
  }
  return definicoes;
}

/** Valores dos campos do lead indexados por nome e por identificador, como o Nexus devolve em custom_fields. */
function valoresDosCampos(dados: unknown): Map<string, unknown> {
  const mapa = new Map<string, unknown>();
  for (const item of listaDeObjetos(dados)) {
    let valor: unknown = item.field_value;
    if ('value' in item) {
      valor = item.value;
    } else if ('valor' in item) {
      valor = item.valor;
    }
    for (const chave of [item.field_name, item.name, item.key, item.field_id, item.id]) {
      const texto = textoOuNulo(chave);
      if (texto !== null) {
        mapa.set(texto, valor);
      }
    }
  }
  return mapa;
}

/** Valor de um campo como texto para a tela. Marcado vira 'sim' ou 'nao'; lista vira texto separado por vírgula. */
export function textoDoValorDoCampo(tipo: TipoCampoLead, valor: unknown): string {
  if (valor === null || valor === undefined) {
    return '';
  }
  if (typeof valor === 'boolean') {
    return valor ? 'sim' : 'nao';
  }
  if (typeof valor === 'number') {
    return Number.isFinite(valor) ? String(valor) : '';
  }
  if (Array.isArray(valor)) {
    return valor
      .filter((item): item is string | number => typeof item === 'string' || typeof item === 'number')
      .map(String)
      .join(', ');
  }
  if (typeof valor !== 'string') {
    return '';
  }
  const limpo = valor.trim();
  if (tipo === 'marcado') {
    const minusculo = limpo.toLowerCase();
    if (['sim', 'true', '1', 'yes'].includes(minusculo)) {
      return 'sim';
    }
    if (['nao', 'não', 'false', '0', 'no'].includes(minusculo)) {
      return 'nao';
    }
    return '';
  }
  if (tipo === 'data' && /^\d{4}-\d{2}-\d{2}/.test(limpo)) {
    return limpo.slice(0, 10);
  }
  if (tipo === 'datahora' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(limpo)) {
    return limpo.slice(0, 16);
  }
  return limpo;
}

export type ResultadoValorCampo = { ok: true; valor: string | number | boolean | string[] | null } | { ok: false; erro: string };

/** Número digitado em português ("1.234,56") ou em formato simples ("1234.56"). Texto inválido vira NaN. */
function numeroDigitado(texto: string): number {
  const semSimbolo = texto.replace(/R\$/gi, '').replace(/\s/g, '');
  const normal = semSimbolo.includes(',') ? semSimbolo.replace(/\./g, '').replace(',', '.') : semSimbolo;
  return Number(normal);
}

/**
 * Converte o texto digitado no formato que o Nexus aceita para o campo. Texto vazio vira null, que apaga o valor.
 * Erro com mensagem para a tela quando o texto não cabe no tipo do campo.
 */
export function valorParaNexus(definicao: DefinicaoCampoLead, texto: string): ResultadoValorCampo {
  const limpo = texto.trim();
  const nomeTela = definicao.rotulo;
  if (limpo === '') {
    return { ok: true, valor: null };
  }
  switch (definicao.tipo) {
    case 'numero':
    case 'moeda': {
      const numero = numeroDigitado(limpo);
      return Number.isFinite(numero) ? { ok: true, valor: numero } : { ok: false, erro: `Digite um número em "${nomeTela}".` };
    }
    case 'marcado': {
      const minusculo = limpo.toLowerCase();
      if (minusculo === 'sim') {
        return { ok: true, valor: true };
      }
      if (minusculo === 'nao' || minusculo === 'não') {
        return { ok: true, valor: false };
      }
      return { ok: false, erro: `"${nomeTela}" aceita só sim ou não.` };
    }
    case 'multipla': {
      const itens = limpo
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== '');
      return itens.length === 0 ? { ok: true, valor: null } : { ok: true, valor: itens };
    }
    case 'selecao':
      if (definicao.opcoes.length > 0 && !definicao.opcoes.includes(limpo)) {
        return { ok: false, erro: `Escolha uma das opções em "${nomeTela}".` };
      }
      return { ok: true, valor: limpo };
    case 'data':
      return /^\d{4}-\d{2}-\d{2}$/.test(limpo)
        ? { ok: true, valor: limpo }
        : { ok: false, erro: `Use uma data válida em "${nomeTela}".` };
    case 'datahora':
      return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(limpo)
        ? { ok: true, valor: limpo.length === 16 ? `${limpo}:00` : limpo }
        : { ok: false, erro: `Use data e hora válidas em "${nomeTela}".` };
    case 'link':
      return /^https?:\/\/\S+$/i.test(limpo)
        ? { ok: true, valor: limpo }
        : { ok: false, erro: `"${nomeTela}" precisa começar com http:// ou https://.` };
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpo)
        ? { ok: true, valor: limpo }
        : { ok: false, erro: `Informe um e-mail válido em "${nomeTela}".` };
    default:
      return { ok: true, valor: limpo };
  }
}

/** Dados de contato do lead como a tela os edita. Campo ausente vira texto vazio. */
export function contatoDoLead(lead: Objeto): DadosContatoLead {
  const nomeComposto = [textoOuNulo(lead.first_name), textoOuNulo(lead.last_name)].filter((parte) => parte !== null).join(' ');
  return {
    nome: textoOuNulo(lead.name) ?? nomeComposto,
    email: textoOuNulo(lead.email) ?? '',
    telefone: textoOuNulo(lead.phone) ?? textoOuNulo(lead.mobile_no) ?? '',
    empresa: textoOuNulo(lead.organization) ?? textoOuNulo(lead.company) ?? '',
    cargo: textoOuNulo(lead.job_title) ?? '',
    site: textoOuNulo(lead.website) ?? '',
    instagram: textoOuNulo(lead.instagram) ?? '',
    origem: textoOuNulo(lead.source) ?? '',
  };
}

function formatarReal(valor: number): string {
  return `R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function compraDoLead(compra: Objeto): PagamentoCrm {
  const valor = typeof compra.amount_brl === 'number' ? compra.amount_brl : typeof compra.amount === 'number' ? compra.amount : 0;
  return {
    produto: textoOuNulo(compra.product_name) ?? 'Compra',
    valor,
    metodo: textoOuNulo(compra.payment_method),
    status: textoOuNulo(compra.status) ?? 'desconhecido',
    data: textoOuNulo(compra.created_at),
  };
}

/** Compras do lead, sem as excluídas. Lista vazia quando o Nexus não traz compras. */
export function comprasDoLead(raiz: Objeto): PagamentoCrm[] {
  return listaDeObjetos(raiz.purchases)
    .filter((compra) => compra.excluded_at == null)
    .map(compraDoLead);
}

/** Histórico do lead em ordem: o mais recente primeiro. Evento sem data vai para o fim. */
export function historicoDoLead(raiz: Objeto): EventoLead[] {
  const eventos: EventoLead[] = [];
  const lead = ehObjeto(raiz.lead) ? raiz.lead : {};
  const criadoEm = textoOuNulo(lead.created_at);
  if (criadoEm !== null) {
    eventos.push({ tipo: 'criacao', titulo: 'Lead criado no Nexus', detalhe: null, data: criadoEm });
  }
  for (const nota of listaDeObjetos(raiz.notes)) {
    const conteudo = textoOuNulo(nota.content);
    eventos.push({
      tipo: 'nota',
      titulo: textoOuNulo(nota.title) ?? 'Nota',
      detalhe: conteudo === null ? null : conteudo.length > MAXIMO_DETALHE_NOTA ? `${conteudo.slice(0, MAXIMO_DETALHE_NOTA)}…` : conteudo,
      data: textoOuNulo(nota.created_at),
    });
  }
  for (const negocio of listaDeObjetos(raiz.deals)) {
    const situacao = textoOuNulo(negocio.closed_won_at) ? 'Ganho' : textoOuNulo(negocio.closed_lost_at) ? 'Perdido' : 'Em aberto';
    const valor = typeof negocio.deal_value === 'number' ? ` · ${formatarReal(negocio.deal_value)}` : '';
    eventos.push({
      tipo: 'negocio',
      titulo: `Negócio: ${textoOuNulo(negocio.title) ?? 'sem título'}`,
      detalhe: `${situacao}${valor}`,
      data: textoOuNulo(negocio.created_at),
    });
  }
  for (const tarefa of listaDeObjetos(raiz.tasks)) {
    const prazo = textoOuNulo(tarefa.due_date);
    eventos.push({
      tipo: 'tarefa',
      titulo: textoOuNulo(tarefa.title) ?? 'Tarefa',
      detalhe: prazo === null ? null : `Prazo ${prazo.slice(0, 10).split('-').reverse().join('/')}`,
      data: textoOuNulo(tarefa.created_at),
    });
  }
  for (const compra of comprasDoLead(raiz)) {
    eventos.push({
      tipo: 'compra',
      titulo: compra.produto,
      detalhe: `${formatarReal(compra.valor)} · ${compra.status === 'approved' ? 'aprovada' : compra.status}`,
      data: compra.data,
    });
  }
  return eventos.sort((a, b) => (b.data ?? '').localeCompare(a.data ?? ''));
}

/**
 * Ficha do lead a partir da resposta de get_lead e da lista de campos do projeto. Null quando a resposta não tem lead
 * com identificador. Campo definido no projeto aparece sempre, mesmo sem valor.
 */
export function montarFichaLead(dadosLead: unknown, definicoes: readonly DefinicaoCampoLead[]): FichaLead | null {
  if (!ehObjeto(dadosLead) || !ehObjeto(dadosLead.lead)) {
    return null;
  }
  const raiz = dadosLead;
  const lead = dadosLead.lead;
  const id = textoOuNulo(lead.id);
  if (id === null) {
    return null;
  }
  const valores = valoresDosCampos(raiz.custom_fields);
  const campos: CampoLead[] = definicoes.map((definicao) => {
    const bruto = valores.get(definicao.nome) ?? (definicao.id !== null ? valores.get(definicao.id) : undefined);
    return {
      nome: definicao.nome,
      rotulo: definicao.rotulo,
      tipo: definicao.tipo,
      opcoes: definicao.opcoes,
      valor: textoDoValorDoCampo(definicao.tipo, bruto),
    };
  });
  const etapa = ehObjeto(lead.stage) ? textoOuNulo(lead.stage.name) : null;
  return {
    id,
    nome: textoOuNulo(lead.name) ?? 'Sem nome',
    contato: contatoDoLead(lead),
    etapa,
    etiquetas: listaDeObjetos(raiz.tags)
      .map((tag) => textoOuNulo(tag.name))
      .filter((nome): nome is string => nome !== null),
    campos,
    compras: comprasDoLead(raiz),
    historico: historicoDoLead(raiz),
    url: textoOuNulo(raiz.edit_url),
  };
}
