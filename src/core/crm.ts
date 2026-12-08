/**
 * CRM via MCP: mapa de ferramentas, preset do Nexus Metrics, normalização das respostas e funções de telefone.
 * Puro: não importa Electron nem Node.
 *
 * Os nomes de ferramenta e de campo do preset vêm do código do Nexus Metrics
 * (supabase/functions/mcp/index.ts e tools/*.ts). Se o Nexus renomear uma ferramenta, o teste de conexão
 * aponta a falta e o mapeamento se ajusta na tela Integrações.
 *
 * Convenção do mapa: a chave de cada argumento é o nome usado pelo ARTHENA; o valor é o nome desse argumento
 * na ferramenta. Nome que termina em [] recebe o valor dentro de uma lista (ex.: "tags[]" vira tags: ["hot"]).
 */
import { normalizarBusca } from './formatacao';
import type {
  PrioridadeTarefa,
  TarefaCrm,
  ColunaNegocio,
  DadosNegocio,
  NegocioCrm,
  PagamentoCrm,
  QuadroNegocio,
  ColunaCrm,
  ContaId,
  LeadCrm,
  MapaCrm,
  MapaFerramentaCrm,
  NotaCrm,
  OperacaoCrm,
  PresetCrm,
  SituacaoLeadDaConversa,
} from './tipos';

/**
 * Valor de projetoPorConta para "este número não usa o CRM". Um projeto de verdade é um id do Nexus,
 * então este texto nunca colide com um projeto. Conta sem valor (null ou vazio) ainda não escolheu o projeto.
 */
export const VALOR_SEM_CRM = 'sem-crm';
export const EXPRESSAO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Operações do CRM, na ordem em que o mapa as lista. */
export const OPERACOES_CRM: readonly OperacaoCrm[] = [
  'buscarLead',
  'obterLead',
  'listarColunas',
  'listarEtiquetas',
  'moverLead',
  'etiquetarLead',
  'removerEtiqueta',
  'adicionarNota',
  'listarNotas',
  'apagarNota',
  'criarLead',
  'criarEtiqueta',
];

/** Preset do Nexus Metrics: cada operação aponta para a ferramenta MCP real do Nexus. */
export const PRESET_NEXUS_METRICS: MapaCrm = {
  buscarLead: { ferramenta: 'search_leads', argumentos: { projeto: 'project_id', texto: 'text', limite: 'limit' } },
  obterLead: { ferramenta: 'get_lead', argumentos: { leadId: 'lead_id' } },
  // Colunas de lead = etapas do funil. É o que update_lead aceita em stage_id.
  listarColunas: { ferramenta: 'get_lead_pipeline', argumentos: { projeto: 'project_id' } },
  listarEtiquetas: { ferramenta: 'list_tags', argumentos: { projeto: 'project_id' } },
  moverLead: { ferramenta: 'update_lead', argumentos: { leadId: 'lead_id', colunaId: 'stage_id' } },
  etiquetarLead: { ferramenta: 'tag_lead', argumentos: { leadId: 'lead_id', etiqueta: 'tags[]' } },
  removerEtiqueta: { ferramenta: 'untag_lead', argumentos: { leadId: 'lead_id', etiqueta: 'tags[]' } },
  adicionarNota: { ferramenta: 'add_note', argumentos: { leadId: 'lead_id', texto: 'content', titulo: 'title' } },
  listarNotas: { ferramenta: 'list_notes', argumentos: { leadId: 'lead_id' } },
  // Nota apagada não vai para lixeira no Nexus. confirm: true só é mandado depois da confirmação da tela.
  apagarNota: { ferramenta: 'delete_note', argumentos: { notaId: 'note_id', confirmar: 'confirm' } },
  criarLead: {
    ferramenta: 'create_lead',
    argumentos: { projeto: 'project_id', nome: 'name', telefone: 'phone', colunaId: 'stage_id', email: 'email' },
  },
  criarEtiqueta: { ferramenta: 'create_tag', argumentos: { projeto: 'project_id', etiqueta: 'name' } },
};

/** Nome legível de cada operação, para as mensagens de mapeamento. */
export const ROTULOS_OPERACAO: Record<OperacaoCrm, string> = {
  buscarLead: 'buscar leads',
  obterLead: 'ver a ficha do lead',
  listarColunas: 'listar as colunas do funil',
  listarEtiquetas: 'listar etiquetas',
  moverLead: 'mover o lead de coluna',
  etiquetarLead: 'pôr etiqueta',
  removerEtiqueta: 'tirar etiqueta',
  adicionarNota: 'adicionar nota',
  listarNotas: 'listar notas',
  apagarNota: 'apagar nota',
  criarLead: 'criar lead',
  criarEtiqueta: 'criar categoria',
};

export const MENSAGEM_SEM_CONFIGURACAO = 'Configure o CRM em Configurações > Integrações.';
export const MENSAGEM_SEM_PROJETO = 'Escolha o projeto do CRM desta conta em Configurações > Integrações.';
export const MENSAGEM_SEM_CONVERSA = 'Abra uma conversa no WhatsApp para buscar o lead.';
export const MENSAGEM_NUMERO_NAO_VISIVEL = 'O número deste contato não aparece na conversa aberta.';
export const MENSAGEM_CONVERSA_EM_GRUPO = 'Conversa em grupo: o CRM vale só para conversas individuais.';
export const MENSAGEM_NAO_ENCONTRADO = 'Nenhum lead encontrado para este contato.';
export const MENSAGEM_TELEFONE_CURTO = 'O número deste contato tem dígitos demais ou de menos para buscar no CRM.';
export const MENSAGEM_RESPOSTA_INVALIDA = 'O CRM respondeu em um formato que não consigo ler. Confira o mapeamento de ferramentas.';
export const MENSAGEM_URL_INVALIDA = 'Informe a URL do servidor MCP começando com https://.';
export const MENSAGEM_BUSCA_VAZIA = 'Digite um nome, e-mail ou telefone para buscar.';
export const MENSAGEM_LEAD_OUTRO_PROJETO = 'Este lead não pertence ao projeto desta conta.';
export const MENSAGEM_NOTA_VAZIA = 'Escreva o texto da nota antes de salvar.';
export const MENSAGEM_NOTA_OUTRO_LEAD = 'Esta nota não é deste lead. Atualize a ficha e tente de novo.';
export const MENSAGEM_ETIQUETA_VAZIA = 'Escreva o nome da etiqueta.';
export const MENSAGEM_ID_VAZIO = 'Escolha o lead antes de continuar.';
export const MENSAGEM_ETAPA_INEXISTENTE = 'Esta etapa não existe mais no funil. Atualize a lista de etapas e tente de novo.';
export const MENSAGEM_SEM_ETAPAS = 'O funil deste projeto não tem etapas. Crie uma etapa no Nexus e tente de novo.';
export const MENSAGEM_NOME_LEAD_VAZIO = 'Escreva o nome do contato antes de criar o lead.';
export const MENSAGEM_TELEFONE_LEAD_INVALIDO = 'Informe um telefone com DDD para criar o lead.';
export const MENSAGEM_CATEGORIA_LONGA = 'A categoria passou de 60 caracteres.';
export const LIMITE_CATEGORIA = 60;
export const MENSAGEM_CONVERSA_VAZIA = 'Escolha a conversa antes de continuar.';

/** Motivo curto para o menu de botão direito, quando não há lead para a conversa. */
const MOTIVOS_LEAD_INDISPONIVEL: Record<Exclude<SituacaoLeadDaConversa, 'encontrado'>, string> = {
  grupo: 'Conversa em grupo: o CRM vale só para conversas individuais',
  'sem-configuracao': 'Configure o CRM em Configurações > Integrações',
  'sem-projeto': 'Escolha o projeto do CRM em Configurações > Integrações',
  'sem-conversa': 'Abra uma conversa no WhatsApp',
  'nao-encontrado': 'Nenhum lead encontrado para este contato',
  erro: 'Não consegui consultar o CRM agora',
};

/** Campos de telefone que um lead pode trazer, na ordem de preferência. */
const CHAVES_TELEFONE = ['telefone', 'phone', 'mobile_no', 'whatsapp', 'celular'] as const;

/** Configuração do CRM guardada em disco. Não tem segredo: o token fica no cofre. */
export interface ConfiguracaoCrmSalva {
  preset: PresetCrm;
  urlMcp: string;
  projetoPorConta: Record<ContaId, string | null>;
  /** Nome de cada projeto já visto (id do projeto para nome). Serve para mostrar o nome com o Nexus fora do ar. Sem segredo. */
  nomesProjetos: Record<string, string>;
  mapa: MapaCrm;
}

/** Lead vindo do servidor, com todos os telefones que ele traz (para conferir o número da conversa). */
export interface LeadRecebido {
  lead: LeadCrm;
  telefones: string[];
}

type Objeto = Record<string, unknown>;

function ehObjeto(valor: unknown): valor is Objeto {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** Texto aparado. Vazio, nulo ou de outro tipo vira null. Número vira texto. */
function texto(valor: unknown): string | null {
  if (typeof valor === 'string') {
    const aparado = valor.trim();
    return aparado === '' ? null : aparado;
  }
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    return String(valor);
  }
  return null;
}

function primeiroTexto(objeto: Objeto, chaves: readonly string[]): string | null {
  for (const chave of chaves) {
    const achado = texto(objeto[chave]);
    if (achado !== null) {
      return achado;
    }
  }
  return null;
}

function numero(valor: unknown): number | null {
  if (typeof valor === 'number') {
    return Number.isFinite(valor) ? valor : null;
  }
  if (typeof valor === 'string' && valor.trim() !== '') {
    const convertido = Number(valor.trim());
    return Number.isFinite(convertido) ? convertido : null;
  }
  return null;
}

/** Lista de itens de uma resposta: a própria lista, ou a lista dentro de uma das chaves informadas. */
function listaDaResposta(dados: unknown, chaves: readonly string[]): unknown[] | null {
  if (Array.isArray(dados)) {
    return dados;
  }
  if (!ehObjeto(dados)) {
    return null;
  }
  for (const chave of chaves) {
    const lista = dados[chave];
    if (Array.isArray(lista)) {
      return lista;
    }
  }
  return null;
}

/** Nomes de etiquetas, sem repetição. Aceita texto puro ou objeto com name/nome. */
function nomesDeEtiquetas(valor: unknown): string[] {
  if (!Array.isArray(valor)) {
    return [];
  }
  const nomes: string[] = [];
  for (const item of valor) {
    const nome = typeof item === 'string' ? texto(item) : ehObjeto(item) ? primeiroTexto(item, ['name', 'nome', 'label']) : null;
    if (nome !== null && !nomes.includes(nome)) {
      nomes.push(nome);
    }
  }
  return nomes;
}

/**
 * Coluna do lead. Nexus manda stage_id e stage_name na lista e um objeto "stage" na ficha.
 * Outros formatos podem trazer coluna/stage como texto ou objeto. "status" não entra: é a situação do lead, não a coluna.
 */
function colunaDoLead(bruto: Objeto): { id: string | null; nome: string | null } {
  let id = primeiroTexto(bruto, ['colunaId', 'coluna_id', 'stage_id']);
  let nome = primeiroTexto(bruto, ['colunaNome', 'coluna_nome', 'stage_name']);
  for (const chave of ['stage', 'coluna']) {
    const valor = bruto[chave];
    if (typeof valor === 'string' && texto(valor) !== null) {
      id = id ?? texto(valor);
      nome = nome ?? texto(valor);
    } else if (ehObjeto(valor)) {
      id = id ?? primeiroTexto(valor, ['id']);
      nome = nome ?? primeiroTexto(valor, ['name', 'nome', 'title']);
    }
  }
  return { id, nome };
}

/** Endereço público da ficha do lead no Nexus (mesmo endereço que o próprio Nexus usa). */
export function urlFichaDoLeadNexus(origem: string, leadId: string): string {
  return `${origem}/crm/leads?lead=${encodeURIComponent(leadId)}`;
}

/** Cópia profunda de um mapa, para que a alteração de um não mude o outro. */
export function copiarMapa(mapa: MapaCrm): MapaCrm {
  const copia = {} as MapaCrm;
  for (const operacao of OPERACOES_CRM) {
    copia[operacao] = { ferramenta: mapa[operacao].ferramenta, argumentos: { ...mapa[operacao].argumentos } };
  }
  return copia;
}

/** Mapa sem nenhuma ferramenta preenchida: ponto de partida do preset "personalizado". */
export function mapaVazio(): MapaCrm {
  const mapa = {} as MapaCrm;
  for (const operacao of OPERACOES_CRM) {
    mapa[operacao] = { ferramenta: '', argumentos: {} };
  }
  return mapa;
}

export function mapaDoPreset(preset: PresetCrm): MapaCrm {
  return preset === 'nexus-metrics' ? copiarMapa(PRESET_NEXUS_METRICS) : mapaVazio();
}

/**
 * Completa um mapa lido do disco ou recebido da tela. Operação que faltar usa a do mapa base.
 * Operação com dado fora do formato é ignorada, e o mapa base vale para ela.
 * Operação salva com a mesma ferramenta do base (crm.json de versão anterior) ganha os argumentos que o arquivo não tem.
 * Argumento que o usuário deixou em branco continua em branco.
 */
export function completarMapa(lido: unknown, base: MapaCrm): MapaCrm {
  const origem: Objeto = ehObjeto(lido) ? lido : {};
  const mapa = copiarMapa(base);
  for (const operacao of OPERACOES_CRM) {
    const entrada = origem[operacao];
    if (!ehObjeto(entrada)) {
      continue;
    }
    const ferramenta = typeof entrada.ferramenta === 'string' ? entrada.ferramenta.trim() : mapa[operacao].ferramenta;
    const argumentos: Record<string, string> = {};
    if (ehObjeto(entrada.argumentos)) {
      for (const [chave, valor] of Object.entries(entrada.argumentos)) {
        if (typeof valor === 'string') {
          argumentos[chave] = valor.trim();
        }
      }
    }
    if (ferramenta === base[operacao].ferramenta) {
      for (const [chave, valor] of Object.entries(base[operacao].argumentos)) {
        if (!Object.hasOwn(argumentos, chave)) {
          argumentos[chave] = valor;
        }
      }
    }
    mapa[operacao] = { ferramenta, argumentos };
  }
  return mapa;
}

/** Operações cuja ferramenta ainda não foi preenchida no mapa. */
export function operacoesSemFerramenta(mapa: MapaCrm): OperacaoCrm[] {
  return OPERACOES_CRM.filter((operacao) => mapa[operacao].ferramenta.trim() === '');
}

/** Ferramentas do mapa que o servidor não tem na lista (sem repetição). */
export function ferramentasAusentes(mapa: MapaCrm, disponiveis: readonly string[]): string[] {
  const existentes = new Set(disponiveis);
  const ausentes = new Set<string>();
  for (const operacao of OPERACOES_CRM) {
    const nome = mapa[operacao].ferramenta.trim();
    if (nome !== '' && !existentes.has(nome)) {
      ausentes.add(nome);
    }
  }
  return [...ausentes];
}

/**
 * Monta os argumentos da ferramenta a partir dos valores do ARTHENA. Valor ausente ou nulo não é enviado.
 * Nome que termina em [] recebe o valor dentro de uma lista.
 */
export function montarArgumentos(
  ferramenta: MapaFerramentaCrm,
  valores: Record<string, unknown>
): Record<string, unknown> {
  const argumentos: Record<string, unknown> = {};
  for (const [campo, nomeNaFerramenta] of Object.entries(ferramenta.argumentos)) {
    const valor = valores[campo];
    if (valor === undefined || valor === null || nomeNaFerramenta.trim() === '') {
      continue;
    }
    if (nomeNaFerramenta.endsWith('[]')) {
      argumentos[nomeNaFerramenta.slice(0, -2)] = [valor];
    } else {
      argumentos[nomeNaFerramenta] = valor;
    }
  }
  return argumentos;
}

export function configuracaoPadrao(): ConfiguracaoCrmSalva {
  return { preset: 'nexus-metrics', urlMcp: '', projetoPorConta: {}, nomesProjetos: {}, mapa: mapaDoPreset('nexus-metrics') };
}

/** Lê a configuração salva. Tudo que estiver fora do formato volta ao padrão, campo a campo. */
export function lerConfiguracaoSalva(bruto: unknown): ConfiguracaoCrmSalva {
  if (!ehObjeto(bruto)) {
    return configuracaoPadrao();
  }
  const preset: PresetCrm = bruto.preset === 'personalizado' ? 'personalizado' : 'nexus-metrics';
  const projetoPorConta: Record<ContaId, string | null> = {};
  if (ehObjeto(bruto.projetoPorConta)) {
    for (const [contaId, projeto] of Object.entries(bruto.projetoPorConta)) {
      projetoPorConta[contaId] = texto(projeto);
    }
  }
  const nomesProjetos: Record<string, string> = {};
  if (ehObjeto(bruto.nomesProjetos)) {
    for (const [id, nome] of Object.entries(bruto.nomesProjetos)) {
      const limpo = texto(nome);
      if (limpo !== null) {
        nomesProjetos[id] = limpo;
      }
    }
  }
  return {
    preset,
    urlMcp: typeof bruto.urlMcp === 'string' ? bruto.urlMcp.trim() : '',
    projetoPorConta,
    nomesProjetos,
    mapa: completarMapa(bruto.mapa, mapaDoPreset(preset)),
  };
}

/**
 * Confere a URL do servidor MCP. Aceita https em qualquer endereço e http só para o próprio computador
 * (localhost), para que o token nunca viaje sem criptografia para outro servidor. Devolve a URL normalizada ou null.
 */
export function validarUrlMcp(entrada: string): string | null {
  const aparada = entrada.trim();
  if (aparada === '') {
    return null;
  }
  let url: URL;
  try {
    url = new URL(aparada);
  } catch {
    return null;
  }
  if (url.protocol === 'https:') {
    return url.href;
  }
  const localhost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  return url.protocol === 'http:' && localhost ? url.href : null;
}

/** Origem (esquema, servidor e porta) de uma URL válida, para montar links. Null se a URL não for válida. */
export function origemDaUrl(url: string): string | null {
  const valida = validarUrlMcp(url);
  return valida === null ? null : new URL(valida).origin;
}

/** Só os dígitos de um texto. "+55 (11) 99999-9999" vira "5511999999999". */
export function digitosDoTelefone(textoDoTelefone: string | null | undefined): string {
  return (textoDoTelefone ?? '').replace(/\D/g, '');
}

/**
 * Dígitos do número sem o 0 de discagem à frente ("011...") e sem o DDI 55 quando o número tem DDI.
 * Assim "+55 (11) 99999-9999", "011 99999-9999" e "11999999999" dão os mesmos dígitos.
 */
function digitosSemDdi(texto: string | null | undefined): string {
  let digitos = digitosDoTelefone(texto).replace(/^0+/, '');
  if (digitos.startsWith('55') && (digitos.length === 12 || digitos.length === 13)) {
    digitos = digitos.slice(2);
  }
  return digitos;
}

/**
 * Dígitos usados na busca no CRM: sem o DDI 55 quando o número tem DDI, e no máximo 11 dígitos (DDD + número).
 * Devolve vazio quando sobram menos de 8 dígitos, porque número mais curto que isso não identifica ninguém.
 */
export function ultimosDigitosParaBusca(telefone: string | null | undefined): string {
  let digitos = digitosSemDdi(telefone);
  if (digitos.length > 11) {
    digitos = digitos.slice(-11);
  }
  return digitos.length >= 8 ? digitos : '';
}

/**
 * Chave que identifica o contato numa conversa, nesta ordem: telefone (tel:, só dígitos), id @lid (lid:),
 * nome sem acento e em minúsculas (nome:). Devolve vazio quando não há nada para identificar.
 */
export function chaveDoContato(dados: { telefone: string | null; lid: string | null; nome: string | null }): string {
  return chavesDoContato(dados)[0] ?? '';
}

/** Todas as chaves que identificam o contato, na ordem: telefone, id @lid e nome sem acento. Sem repetição. */
export function chavesDoContato(dados: { telefone: string | null; lid: string | null; nome: string | null }): string[] {
  const chaves: string[] = [];
  const digitos = digitosDoTelefone(dados.telefone);
  if (digitos.length >= 8) {
    chaves.push(`tel:${digitos}`);
  }
  const lid = dados.lid?.trim() ?? '';
  if (lid !== '') {
    chaves.push(`lid:${lid}`);
  }
  const nome = normalizarBusca(dados.nome ?? '').replace(/\s+/g, ' ').trim();
  if (nome !== '') {
    chaves.push(`nome:${nome}`);
  }
  return chaves;
}

/**
 * Forma comparável de um telefone: só dígitos, sem o DDI 55, com o DDD e os últimos 8 dígitos. O nono dígito
 * do celular não entra, então "551991234567" e "+5519991234567" dão a mesma forma. Null com menos de 8 dígitos.
 */
export function formaComparavelDoTelefone(texto: string | null | undefined): string | null {
  const digitos = digitosSemDdi(texto);
  if (digitos.length < 8) {
    return null;
  }
  const numero = digitos.slice(-8);
  return digitos.length >= 10 ? `${digitos.slice(0, 2)}${numero}` : numero;
}

/** Id @lid de um contato no formato "<número>@lid" (de 4 a 25 dígitos). Qualquer outro valor devolve null. */
export function lidValido(valor: unknown): string | null {
  return typeof valor === 'string' && /^\d{4,25}@lid$/.test(valor) ? valor : null;
}

/** Dois telefones são o mesmo quando a forma comparável bate (DDD e últimos 8 dígitos, sem o 9). */
export function telefonesIguais(a: string | null | undefined, b: string | null | undefined): boolean {
  const formaA = formaComparavelDoTelefone(a);
  return formaA !== null && formaA === formaComparavelDoTelefone(b);
}

/** Dígitos do telefone do contato, ou null quando há menos de 8 (número que não identifica ninguém). */
export function telefoneDoContato(texto: string | null | undefined): string | null {
  const digitos = digitosDoTelefone(texto);
  return digitos.length >= 8 ? digitos : null;
}

/**
 * A conversa é deste contato. Sem número do contato, qualquer conversa do lead conta (quem decide é a contagem).
 * Com número, o telefone da conversa tem de ser o mesmo, com ou sem o 9 depois do DDD.
 */
export function conversaDoContato(conversa: { telefone: string | null }, telefone: string | null): boolean {
  return telefone === null || (conversa.telefone !== null && telefonesIguais(conversa.telefone, telefone));
}

/**
 * Textos de busca no CRM para um telefone: o número como veio (até DDD + número) e a outra forma de celular,
 * com ou sem o 9 depois do DDD. Vazio quando não há 8 dígitos. Quem busca confere o resultado com telefonesIguais.
 */
export function textosDeBuscaDoTelefone(texto: string | null | undefined): string[] {
  const digitos = digitosSemDdi(texto);
  if (digitos.length < 8) {
    return [];
  }
  if (digitos.length < 10) {
    return [digitos];
  }
  const ddd = digitos.slice(0, 2);
  const numero = digitos.slice(2);
  const outraForma =
    numero.length === 8 ? `${ddd}9${numero}` : numero.length === 9 && numero.startsWith('9') ? `${ddd}${numero.slice(1)}` : null;
  const textos = [digitos.slice(-11)];
  if (outraForma !== null) {
    textos.push(outraForma);
  }
  return textos;
}

/**
 * Último texto de busca de um telefone: os 4 dígitos finais. Eles ficam juntos em qualquer formato salvo no CRM
 * ("+55 (11) 99999-9999", "11 9 9999 9999"), então acham o lead mesmo quando a busca por todos os dígitos falha.
 * Quem busca confere cada resultado com telefonesIguais. Null quando o número não tem 8 dígitos.
 */
export function textoDeBuscaPeloFinalDoTelefone(texto: string | null | undefined): string | null {
  const digitos = digitosSemDdi(texto);
  return digitos.length >= 8 ? digitos.slice(-4) : null;
}

/** Título que é só número: contato sem nome salvo, que o WhatsApp mostra com o próprio número. Não é nome de contato. */
export function tituloEhSoNumero(titulo: string | null | undefined): boolean {
  if (titulo === null || titulo === undefined || !/^\+?[\d\s().-]+$/.test(titulo.trim())) {
    return false;
  }
  const quantidade = titulo.replace(/\D/g, '').length;
  return quantidade >= 8 && quantidade <= 15;
}

/**
 * Título que parece nome de grupo: participantes separados por vírgula, com "~" antes de quem não está salvo
 * (ex.: "Thiago, ~ Adriana, ~ Adriana Antônio"). Vale só quando a conversa não mostra número nem @lid.
 */
export function pareceTituloDeGrupo(titulo: string | null | undefined): boolean {
  return typeof titulo === 'string' && /,\s*~/.test(titulo);
}

/** Normaliza um lead do servidor. Null quando o item não tem identificador. */
export function normalizarLeadComTelefones(bruto: unknown, origemNexus: string | null = null): LeadRecebido | null {
  if (!ehObjeto(bruto)) {
    return null;
  }
  const id = primeiroTexto(bruto, ['id', 'lead_id']);
  if (id === null) {
    return null;
  }
  const telefones: string[] = [];
  for (const chave of CHAVES_TELEFONE) {
    const valor = texto(bruto[chave]);
    if (valor !== null) {
      telefones.push(valor);
    }
  }
  const nomeCompleto = [texto(bruto.first_name), texto(bruto.last_name)].filter((parte) => parte !== null).join(' ');
  const nome =
    primeiroTexto(bruto, ['nome', 'name']) ??
    (nomeCompleto === '' ? null : nomeCompleto) ??
    primeiroTexto(bruto, ['email']) ??
    telefones[0] ??
    'Lead sem nome';
  const coluna = colunaDoLead(bruto);
  const url =
    origemNexus !== null ? urlFichaDoLeadNexus(origemNexus, id) : primeiroTexto(bruto, ['url', 'edit_url']);
  return {
    lead: {
      id,
      nome,
      telefone: telefones[0] ?? null,
      colunaId: coluna.id,
      colunaNome: coluna.nome,
      etiquetas: nomesDeEtiquetas(bruto.etiquetas ?? bruto.tags),
      valor: numero(bruto.valor ?? bruto.value ?? bruto.total_value),
      atualizadoEm: primeiroTexto(bruto, ['atualizadoEm', 'updated_at']),
      url,
    },
    telefones,
  };
}

/** Normaliza um lead do servidor, sem os telefones extras. */
export function normalizarLead(bruto: unknown, origemNexus: string | null = null): LeadCrm | null {
  return normalizarLeadComTelefones(bruto, origemNexus)?.lead ?? null;
}

/** Leads de uma resposta de busca. Null quando a resposta não tem lista de leads. */
export function normalizarLeadsComTelefones(dados: unknown, origemNexus: string | null = null): LeadRecebido[] | null {
  const itens = listaDaResposta(dados, ['leads', 'items', 'resultados', 'data']);
  if (itens === null) {
    return null;
  }
  return itens
    .map((item) => normalizarLeadComTelefones(item, origemNexus))
    .filter((item): item is LeadRecebido => item !== null);
}

export function normalizarLeads(dados: unknown, origemNexus: string | null = null): LeadCrm[] | null {
  return normalizarLeadsComTelefones(dados, origemNexus)?.map((recebido) => recebido.lead) ?? null;
}

/** Colunas do funil. Null quando a resposta não tem lista. */
export function normalizarColunas(dados: unknown): ColunaCrm[] | null {
  const itens = listaDaResposta(dados, ['stages', 'colunas', 'columns', 'etapas', 'items', 'data']);
  if (itens === null) {
    return null;
  }
  const lidas: { coluna: ColunaCrm; posicao: number | null }[] = [];
  for (const item of itens) {
    if (!ehObjeto(item)) {
      continue;
    }
    const id = primeiroTexto(item, ['id']);
    if (id === null) {
      continue;
    }
    lidas.push({
      coluna: { id, nome: primeiroTexto(item, ['name', 'nome', 'title']) ?? id },
      posicao: numero(item.position ?? item.posicao ?? null),
    });
  }
  // A ordem do funil é a posição (1..N). Etapa sem posição mantém a ordem em que veio.
  lidas.sort((a, b) => (a.posicao === null || b.posicao === null ? 0 : a.posicao - b.posicao));
  return lidas.map((item) => item.coluna);
}

/** Nomes das etiquetas. Null quando a resposta não tem lista. */
export function normalizarEtiquetas(dados: unknown): string[] | null {
  const itens = listaDaResposta(dados, ['tags', 'etiquetas', 'labels', 'items', 'data']);
  return itens === null ? null : nomesDeEtiquetas(itens);
}

/** Uma nota. Null quando o item não tem identificador. */
export function normalizarNota(bruto: unknown): NotaCrm | null {
  if (!ehObjeto(bruto)) {
    return null;
  }
  const id = primeiroTexto(bruto, ['id']);
  if (id === null) {
    return null;
  }
  return {
    id,
    titulo: primeiroTexto(bruto, ['title', 'titulo']),
    texto: primeiroTexto(bruto, ['content', 'texto', 'text', 'body']) ?? '',
    criadaEm: primeiroTexto(bruto, ['created_at', 'criadaEm', 'criada_em']),
  };
}

/** Notas de uma resposta de listagem. Null quando a resposta não tem lista. */
export function normalizarNotas(dados: unknown): NotaCrm[] | null {
  const itens = listaDaResposta(dados, ['notes', 'notas', 'items', 'data']);
  if (itens === null) {
    return null;
  }
  return itens.map((item) => normalizarNota(item)).filter((nota): nota is NotaCrm => nota !== null);
}

/** Nota criada: a resposta do servidor traz a nota dentro de "note". */
export function notaDaResposta(dados: unknown): NotaCrm | null {
  return normalizarNota(ehObjeto(dados) && ehObjeto(dados.note) ? dados.note : dados);
}

/** Dados do lead numa resposta de escrita: o servidor pode trazer o lead dentro de "lead". */
export function leadDaResposta(dados: unknown): unknown {
  return ehObjeto(dados) && ehObjeto(dados.lead) ? dados.lead : dados;
}

/**
 * Ficha do lead (get_lead). O servidor manda as etiquetas fora do objeto do lead, então elas são juntadas aqui.
 * Null quando a resposta não tem lead.
 */
export function fichaDoLead(dados: unknown): Objeto | null {
  if (!ehObjeto(dados) || !ehObjeto(dados.lead)) {
    return null;
  }
  return { ...dados.lead, tags: dados.lead.tags ?? dados.tags };
}

/** Primeiro lead cujo telefone bate com o número da conversa. */
export function escolherLeadDoTelefone(candidatos: readonly LeadRecebido[], telefone: string): LeadCrm | null {
  const achado = candidatos.find((candidato) => candidato.telefones.some((fone) => telefonesIguais(fone, telefone)));
  return achado?.lead ?? null;
}

/** Texto curto que explica por que o menu não tem lead. Null quando há lead. */
export function motivoDoLeadIndisponivel(situacao: SituacaoLeadDaConversa): string | null {
  return situacao === 'encontrado' ? null : MOTIVOS_LEAD_INDISPONIVEL[situacao];
}

/** Endereço do lead no Nexus, só quando a URL é https. Null nos outros casos. */
export function linkSeguroDoLead(url: string | null): string | null {
  return url !== null && url.startsWith('https://') ? url : null;
}

// ---------- Negócio (Kanban de negócios) e pagamentos ----------

function objetoOuVazio(valor: unknown): Record<string, unknown> {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {};
}

function textoOuNulo(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor : null;
}

function numeroOuNulo(valor: unknown): number | null {
  const numero = typeof valor === 'string' ? Number(valor) : valor;
  return typeof numero === 'number' && Number.isFinite(numero) ? numero : null;
}

function tipoDaColuna(valor: unknown): 'aberta' | 'ganha' | 'perdida' {
  return valor === 'Won' ? 'ganha' : valor === 'Lost' ? 'perdida' : 'aberta';
}

/**
 * Junta a ficha do lead (get_lead) e os quadros de negócios (list_crm_deal_boards) do Nexus no que a tela mostra.
 * Negócio arquivado não conta. Se o lead tiver mais de um negócio aberto, mostra o mais recente.
 */
export function montarNegocio(ficha: unknown, quadros: unknown): NegocioCrm {
  const raiz = objetoOuVazio(ficha);
  const listaQuadros = Array.isArray(objetoOuVazio(quadros).boards) ? (objetoOuVazio(quadros).boards as unknown[]) : [];
  const quadrosTela: QuadroNegocio[] = [];
  for (const bruto of listaQuadros) {
    const quadro = objetoOuVazio(bruto);
    if (typeof quadro.id !== 'string' || typeof quadro.name !== 'string') continue;
    const colunas: ColunaNegocio[] = [];
    for (const itemColuna of Array.isArray(quadro.columns) ? quadro.columns : []) {
      const coluna = objetoOuVazio(itemColuna);
      if (typeof coluna.id === 'string' && typeof coluna.name === 'string') {
        colunas.push({ id: coluna.id, nome: coluna.name, tipo: tipoDaColuna(coluna.type) });
      }
    }
    quadrosTela.push({ id: quadro.id, nome: quadro.name, moeda: textoOuNulo(quadro.currency) ?? 'BRL', colunas });
  }

  const negocios = (Array.isArray(raiz.deals) ? raiz.deals : [])
    .map(objetoOuVazio)
    .filter((negocio) => typeof negocio.id === 'string' && negocio.archived_at == null)
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
  const primeiro = negocios[0];
  const negocio: DadosNegocio | null =
    primeiro === undefined
      ? null
      : {
          id: String(primeiro.id),
          titulo: textoOuNulo(primeiro.title) ?? 'Negócio',
          valor: numeroOuNulo(primeiro.deal_value),
          moeda: textoOuNulo(primeiro.currency) ?? 'BRL',
          quadroId: textoOuNulo(primeiro.kanban_id),
          colunaId: textoOuNulo(primeiro.status_id),
          ganhoEm: textoOuNulo(primeiro.closed_won_at),
          perdidoEm: textoOuNulo(primeiro.closed_lost_at),
        };

  const compras = (Array.isArray(raiz.purchases) ? raiz.purchases : []).map(objetoOuVazio);
  const itens: PagamentoCrm[] = compras
    .filter((compra) => compra.excluded_at == null)
    .map((compra) => ({
      produto: textoOuNulo(compra.product_name) ?? 'Compra',
      valor: numeroOuNulo(compra.amount_brl) ?? numeroOuNulo(compra.amount) ?? 0,
      metodo: textoOuNulo(compra.payment_method),
      status: textoOuNulo(compra.status) ?? 'desconhecido',
      data: textoOuNulo(compra.created_at),
    }));
  const aprovados = itens.filter((item) => item.status === 'approved');
  return {
    quadros: quadrosTela,
    negocio,
    pagamentos: {
      aprovados: aprovados.length,
      receitaBrl: aprovados.reduce((soma, item) => soma + item.valor, 0),
      itens,
    },
    url: textoOuNulo(raiz.edit_url),
  };
}

const PRIORIDADES_TAREFA: readonly PrioridadeTarefa[] = ['baixa', 'normal', 'alta', 'urgente'];

/** Tarefas de uma resposta de listagem do Nexus (campo "tasks"). Item sem identificador ou título é descartado. */
export function normalizarTarefas(dados: unknown): TarefaCrm[] {
  const itens = listaDaResposta(dados, ['tasks', 'tarefas', 'items', 'data']) ?? [];
  const tarefas: TarefaCrm[] = [];
  for (const bruto of itens) {
    if (!ehObjeto(bruto)) {
      continue;
    }
    const id = primeiroTexto(bruto, ['id']);
    const titulo = primeiroTexto(bruto, ['title', 'titulo']);
    if (id === null || titulo === null) {
      continue;
    }
    const prioridade = primeiroTexto(bruto, ['priority', 'prioridade']);
    const prazo = primeiroTexto(bruto, ['due_date', 'prazo']);
    tarefas.push({
      id,
      titulo,
      prazo: prazo === null ? null : prazo.slice(0, 10),
      prioridade: PRIORIDADES_TAREFA.find((p) => p === prioridade) ?? 'normal',
      coluna: primeiroTexto(bruto, ['column_name', 'coluna']),
      atrasada: bruto.overdue === true,
    });
  }
  return tarefas;
}

// ---------- Ordem dos cards no Kanban ----------
// O Nexus não guarda a posição do lead dentro da etapa (update_lead e search_leads não têm campo nem ordenação).
// Por isso a ordem escolhida na tela fica neste computador, por projeto e etapa.

/** Ordem salva: projeto -> etapa -> ids dos leads, de cima para baixo. */
export type OrdemKanbanCrm = Record<string, Record<string, string[]>>;

/** Quantos cards uma etapa guarda na ordem. A busca do Kanban traz até 200 leads, então o limite nunca corta um funil real. */
export const LIMITE_ORDEM_POR_ETAPA = 500;
const TAMANHO_MAXIMO_ID_LEAD = 200;

/** Ids de leads de uma etapa: aparados, sem vazio, sem repetição e no limite. Outro formato devolve lista vazia. */
export function limparIdsDaEtapa(valor: unknown): string[] {
  if (!Array.isArray(valor)) {
    return [];
  }
  const ids: string[] = [];
  for (const item of valor) {
    const id = typeof item === 'string' ? item.trim() : '';
    if (id !== '' && id.length <= TAMANHO_MAXIMO_ID_LEAD && !ids.includes(id)) {
      ids.push(id);
      if (ids.length === LIMITE_ORDEM_POR_ETAPA) {
        break;
      }
    }
  }
  return ids;
}

/** Lê o arquivo da ordem. O que estiver fora do formato é descartado, projeto a projeto e etapa a etapa. */
export function lerOrdemKanban(bruto: unknown): OrdemKanbanCrm {
  if (!ehObjeto(bruto)) {
    return {};
  }
  const projetos: [string, Record<string, string[]>][] = [];
  for (const [projeto, etapas] of Object.entries(bruto)) {
    if (!ehObjeto(etapas)) {
      continue;
    }
    const porEtapa: [string, string[]][] = [];
    for (const [colunaId, ids] of Object.entries(etapas)) {
      const limpos = limparIdsDaEtapa(ids);
      if (limpos.length > 0) {
        porEtapa.push([colunaId, limpos]);
      }
    }
    if (porEtapa.length > 0) {
      projetos.push([projeto, Object.fromEntries(porEtapa)]);
    }
  }
  return Object.fromEntries(projetos);
}

/**
 * Põe os leads de cada etapa na ordem salva. Lead sem posição salva (novo, ou que acabou de entrar na etapa)
 * vai para o topo, na ordem em que o Nexus trouxe. Id salvo que não está mais na lista é ignorado.
 * Lead sem etapa conhecida conta como da primeira etapa do funil, igual à tela.
 */
export function ordenarLeadsDoKanban(
  leads: readonly LeadCrm[],
  etapas: readonly string[],
  ordemDoProjeto: Readonly<Record<string, readonly string[]>>,
): LeadCrm[] {
  const porEtapa = new Map<string, LeadCrm[]>();
  for (const lead of leads) {
    const etapa = lead.colunaId !== null && etapas.includes(lead.colunaId) ? lead.colunaId : (etapas[0] ?? '');
    const grupo = porEtapa.get(etapa);
    if (grupo === undefined) {
      porEtapa.set(etapa, [lead]);
    } else {
      grupo.push(lead);
    }
  }
  const ordenados: LeadCrm[] = [];
  for (const [etapa, grupo] of porEtapa) {
    const salvos = ordemDoProjeto[etapa];
    if (salvos === undefined || salvos.length === 0) {
      ordenados.push(...grupo);
      continue;
    }
    const posicao = new Map<string, number>(salvos.map((id, indice): [string, number] => [id, indice]));
    const novos = grupo.filter((lead) => !posicao.has(lead.id));
    const conhecidos = grupo
      .filter((lead) => posicao.has(lead.id))
      .sort((a, b) => (posicao.get(a.id) ?? 0) - (posicao.get(b.id) ?? 0));
    ordenados.push(...novos, ...conhecidos);
  }
  return ordenados;
}
