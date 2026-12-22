/**
 * Diagnóstico e regras da foto do próprio número. Funções puras: não usam a página, o Electron nem o disco.
 * O processo principal e os testes unitários usam as mesmas regras.
 *
 * Regra de privacidade: o diagnóstico nunca leva texto visível, nomes, aria-label, alt nem endereço completo de
 * imagem (só o host). A captura do cabeçalho (foto-perfil.ts) lê só tag, role, data-testid, presença de aria-label
 * e alt, e o endereço da imagem. Esta função descarta, de novo, tudo que não estiver na lista.
 */

/** Falhas seguidas de envio da foto. Ao chegar aqui, a página para de tentar até a próxima rodada periódica. */
export const LIMITE_TENTATIVAS_FOTO = 5;
/** Quantos elementos do cabeçalho lateral entram no esqueleto. */
export const LIMITE_NOS_ESQUELETO = 60;
/** Até que profundidade do cabeçalho lateral o esqueleto desce. */
export const PROFUNDIDADE_ESQUELETO = 8;
/** Linhas máximas do arquivo de diagnóstico, contando o cabeçalho. */
export const LIMITE_LINHAS_DIAGNOSTICO = 40;
/** Quantas imagens candidatas entram no diagnóstico (as outras só são contadas). */
export const LIMITE_IMAGENS_NO_DIAGNOSTICO = 6;
/** Quantos ancestrais de cada imagem candidata entram no diagnóstico. */
export const LIMITE_PAIS_NO_DIAGNOSTICO = 6;

const LIMITE_CARACTERES_DIAGNOSTICO = 3000;
const LIMITE_CARACTERES_MOTIVO = 300;
const PADRAO_ENDERECO = /\b(?:https?|blob|data):[^\s'"<>]+/gi;

/** Elemento do cabeçalho lateral, já reduzido ao que o diagnóstico pode mostrar. */
export interface NoCapturado {
  tag: string;
  role: string | null;
  testid: string | null;
  temAriaLabel: boolean;
  temAlt: boolean;
  /** Endereço da imagem. Só vale para img, e no arquivo só sai o host. */
  src: string | null;
  filhos: NoCapturado[];
  /** Quantos filhos ficaram de fora da captura (por limite de elementos ou de profundidade). */
  filhosOmitidos: number;
}

/** Resposta do processo principal ao envio da foto. */
export interface RespostaFotoPerfil {
  ok: boolean;
  motivo?: string;
}

export interface DadosDoDiagnostico {
  dataHora: Date;
  contaId: string | null;
  motivo: string;
  esqueleto: string;
}

/** Só o que ajuda a entender a imagem: o host, ou o tipo de endereço (blob:, data:). Nunca caminho nem query. */
export function resumirEndereco(endereco: string | null): string {
  if (endereco === null || endereco.trim() === '') {
    return 'sem src';
  }
  const valor = endereco.trim();
  if (/^blob:/i.test(valor)) {
    return 'blob:';
  }
  if (/^data:/i.test(valor)) {
    return 'data:';
  }
  try {
    const url = new URL(valor);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return hostSeguro(url.hostname);
    }
    return 'outro-protocolo';
  } catch {
    return 'relativo-ou-invalido';
  }
}

function hostSeguro(host: string): string {
  const limpo = host.toLowerCase().replace(/[^a-z0-9.-]/g, '').slice(0, 100);
  return limpo === '' ? 'desconhecido' : limpo;
}

/** Valor de atributo que pode aparecer no arquivo: nome simples, sem sequência longa de números (telefone). */
function valorSeguro(valor: string | null): string | null {
  if (valor === null || valor === '') {
    return null;
  }
  return /^[A-Za-z0-9_-]{1,40}$/.test(valor) && !/\d{6,}/.test(valor) ? valor : '(removido)';
}

function tagSegura(tag: string): string {
  return /^[a-z][a-z0-9-]{0,40}$/.test(tag) ? tag : 'desconhecida';
}

function descreverNo(no: NoCapturado): string {
  const tag = tagSegura(no.tag);
  const partes = [`<${tag}>`];
  const role = valorSeguro(no.role);
  if (role !== null) {
    partes.push(`role=${role}`);
  }
  const testid = valorSeguro(no.testid);
  if (testid !== null) {
    partes.push(`data-testid=${testid}`);
  }
  partes.push(`aria-label=${no.temAriaLabel ? 'sim' : 'não'}`, `alt=${no.temAlt ? 'sim' : 'não'}`);
  if (tag === 'img') {
    partes.push(`src=${resumirEndereco(no.src)}`);
  }
  return partes.join(' ');
}

/**
 * Esqueleto do cabeçalho lateral: uma linha por elemento, com dois espaços de recuo por nível.
 * Não recebe texto: só tag, role, data-testid, presença de aria-label e alt, e o host da imagem.
 */
export function esqueletoDoCabecalho(raiz: NoCapturado | null): string {
  if (raiz === null) {
    return 'Cabeçalho lateral não encontrado na página.';
  }
  const linhas: string[] = [];
  const descer = (no: NoCapturado, nivel: number): void => {
    const recuo = '  '.repeat(nivel);
    linhas.push(`${recuo}${descreverNo(no)}`);
    for (const filho of no.filhos) {
      descer(filho, nivel + 1);
    }
    if (no.filhosOmitidos > 0) {
      linhas.push(`${recuo}  ... (${no.filhosOmitidos} elementos omitidos)`);
    }
  };
  descer(raiz, 0);
  return linhas.join('\n');
}

/** Motivo em uma frase só: sem endereços completos e sem quebras de linha. */
export function limparMotivo(texto: string): string {
  const semEnderecos = texto.replace(PADRAO_ENDERECO, (endereco) => resumirEndereco(endereco));
  const umaLinha = semEnderecos.replace(/\s+/g, ' ').trim();
  if (umaLinha === '') {
    return 'Motivo não informado.';
  }
  return umaLinha.length > LIMITE_CARACTERES_MOTIVO
    ? `${umaLinha.slice(0, LIMITE_CARACTERES_MOTIVO - 3)}...`
    : umaLinha;
}

/** Data e hora no formato DD/MM/YYYY HH:mm, no horário local. */
function formatarDataHora(data: Date): string {
  const doisDigitos = (valor: number): string => String(valor).padStart(2, '0');
  const dia = doisDigitos(data.getDate());
  const mes = doisDigitos(data.getMonth() + 1);
  const hora = doisDigitos(data.getHours());
  const minuto = doisDigitos(data.getMinutes());
  return `${dia}/${mes}/${data.getFullYear()} ${hora}:${minuto}`;
}

/** Texto do arquivo de diagnóstico. No máximo LIMITE_LINHAS_DIAGNOSTICO linhas e 3000 caracteres. */
export function montarDiagnosticoFoto(dados: DadosDoDiagnostico): string {
  const contaId =
    dados.contaId !== null && /^[A-Za-z0-9_-]{1,40}$/.test(dados.contaId)
      ? dados.contaId
      : 'nenhuma conta identificada';
  const cabecalho = [
    'DIAGNÓSTICO DA FOTO DE PERFIL DO NÚMERO (Arthena Hub)',
    `Data e hora: ${formatarDataHora(dados.dataHora)}`,
    `Conta: ${contaId}`,
    `Motivo: ${limparMotivo(dados.motivo)}`,
    '',
  ].join('\n');
  const conteudo = `${cabecalho}\n${dados.esqueleto}\n`;
  // O último item do split é vazio (o texto termina em quebra de linha): as linhas reais são uma a menos.
  const linhas = conteudo.split('\n');
  const texto =
    linhas.length - 1 > LIMITE_LINHAS_DIAGNOSTICO
      ? `${linhas.slice(0, LIMITE_LINHAS_DIAGNOSTICO - 1).join('\n')}\n[diagnóstico cortado no limite de ${LIMITE_LINHAS_DIAGNOSTICO} linhas]\n`
      : conteudo;
  if (texto.length <= LIMITE_CARACTERES_DIAGNOSTICO) {
    return texto;
  }
  const aviso = '\n[conteúdo cortado no limite de 3000 caracteres]\n';
  return `${texto.slice(0, LIMITE_CARACTERES_DIAGNOSTICO - aviso.length)}${aviso}`;
}

/** Só falha volta a tentar, e só enquanto as falhas seguidas não chegaram ao limite. */
export function deveTentarNovamenteFoto(
  resultadoOk: boolean,
  tentativasFeitas: number,
  limite = LIMITE_TENTATIVAS_FOTO
): boolean {
  return !resultadoOk && tentativasFeitas < limite;
}

/** Lê a resposta do processo principal. Qualquer coisa que não seja {ok: true} conta como falha, com motivo. */
export function lerRespostaFotoPerfil(valor: unknown): RespostaFotoPerfil {
  if (typeof valor !== 'object' || valor === null) {
    return { ok: false, motivo: 'Resposta inválida do app ao envio da foto.' };
  }
  const { ok, motivo } = valor as { ok?: unknown; motivo?: unknown };
  if (ok === true) {
    return { ok: true };
  }
  return {
    ok: false,
    motivo: typeof motivo === 'string' && motivo !== '' ? limparMotivo(motivo) : 'O app não guardou a foto.',
  };
}

/** Nome do erro (TimeoutError, SecurityError...). A mensagem fica de fora, porque pode trazer endereços. */
export function nomeDoErro(erro: unknown): string {
  if (typeof erro === 'object' && erro !== null && 'name' in erro && typeof erro.name === 'string') {
    return erro.name;
  }
  return 'erro desconhecido';
}

/** Final do nome da conversa consigo mesmo na lista de conversas: "Jorge (você)", ou "(you)" em inglês. */
const PADRAO_LINHA_DO_PROPRIO_NUMERO = /\((você|you)\)$/i;

/**
 * Diz se o nome de uma linha da lista de conversas é o da conversa consigo mesmo (termina com "(você)" ou "(you)").
 * Só responde sim ou não: o nome não sai daqui nem vai para o diagnóstico.
 */
export function linhaEhDoProprioNumero(nome: string | null | undefined): boolean {
  if (typeof nome !== 'string') {
    return false;
  }
  return PADRAO_LINHA_DO_PROPRIO_NUMERO.test(nome.replace(/\s+/g, ' ').trim());
}

/**
 * Estratégias de busca da foto do próprio número, da mais específica à mais geral. 'seletor': seletores antigos do
 * cabeçalho lateral (não casam mais com o WhatsApp Web; ficam para a página simulada de testes). 'botao-perfil': a
 * imagem do botão Perfil do menu lateral. 'linha-voce': a imagem da linha da lista de conversas cujo nome termina com
 * "(você)", a conversa consigo mesmo. Não há outra: imagem de contato nunca é candidata.
 */
export type EstrategiaFoto = 'seletor' | 'botao-perfil' | 'linha-voce';

const ORDEM_ESTRATEGIAS: readonly EstrategiaFoto[] = ['seletor', 'botao-perfil', 'linha-voce'];
/** Domínio fixo das fotos do WhatsApp, e o padrão dos servidores de mídia (media-gru2-1.cdn.whatsapp.net e parecidos). */
const HOST_FOTOS_WHATSAPP = 'pps.whatsapp.net';
const PADRAO_HOST_MIDIA_WHATSAPP = /^media(-[a-z0-9]+)*\.cdn\.whatsapp\.net$/;
const TAMANHO_MINIMO_FOTO_PX = 20;
const TAMANHO_MAXIMO_FOTO_PX = 80;
/** Distância máxima, da borda esquerda da linha até a foto. A foto de perfil fica na coluna da esquerda da linha. */
export const LIMITE_DESLOCAMENTO_AVATAR_PX = 80;

/** Host de foto do WhatsApp: o domínio fixo ou um servidor de mídia. Só olha o nome do host, não o protocolo. */
function ehHostDeFotoDoWhatsApp(host: string): boolean {
  return host === HOST_FOTOS_WHATSAPP || PADRAO_HOST_MIDIA_WHATSAPP.test(host);
}

/**
 * Endereço de foto que o app aceita: https, sem porta, de um host de foto do WhatsApp. Usada pela busca da foto e
 * pelo download (foto-perfil-baixar.ts), para a regra ficar em um lugar só.
 */
export function hostDeFotoAceito(endereco: string): boolean {
  let url: URL;
  try {
    url = new URL(endereco);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && url.port === '' && ehHostDeFotoDoWhatsApp(url.hostname);
}

/**
 * Descritor de uma imagem candidata à foto do próprio número. A página monta; a regra escolhe. Não tem texto, nome,
 * alt nem aria-label. A origem vem de origemDaFoto: só o host ou o tipo do endereço, nunca caminho nem query.
 */
export interface CandidatoFoto {
  host: string;
  largura: number;
  altura: number;
  x: number;
  y: number;
  dentroDeMain: boolean;
  /** Dentro da lista de conversas. Só barra o cabeçalho antigo: a linha do próprio número fica dentro da lista. */
  dentroDeListaConversas: boolean;
  /** A imagem já carregou (complete e naturalWidth > 0). Imagem carregada vence a que ainda não carregou. */
  carregada: boolean;
  estrategia: EstrategiaFoto;
  /**
   * Só na linha do próprio número: distância, em pixels, da borda esquerda da linha até a imagem. A foto de perfil fica
   * na coluna da esquerda; a miniatura da última mensagem (mídia) fica à direita, mais longe.
   */
  deslocamentoNaLinha?: number;
}

/**
 * Uma candidata só vale se for a foto do próprio número, e nunca se estiver na conversa aberta (#main). A estratégia
 * 'seletor' segue o comportamento antigo: fora da lista de conversas, de qualquer origem e tamanho. As outras duas
 * (botão Perfil e linha "(você)") só aceitam origem do WhatsApp ou blob: e tamanho de 20 a 80 px. A da linha "(você)"
 * também precisa estar na coluna da esquerda da linha (até LIMITE_DESLOCAMENTO_AVATAR_PX): miniatura de mensagem fica fora.
 */
export function aceitaCandidatoFoto(candidato: CandidatoFoto): boolean {
  if (candidato.dentroDeMain) {
    return false;
  }
  if (candidato.estrategia === 'seletor') {
    return !candidato.dentroDeListaConversas;
  }
  const origemAceita = candidato.host === 'blob:' || ehHostDeFotoDoWhatsApp(candidato.host);
  if (!origemAceita) {
    return false;
  }
  if (candidato.estrategia === 'linha-voce') {
    const deslocamento = candidato.deslocamentoNaLinha;
    if (deslocamento === undefined || deslocamento < 0 || deslocamento > LIMITE_DESLOCAMENTO_AVATAR_PX) {
      return false;
    }
  }
  const tamanhoDeFoto = (medida: number): boolean => medida >= TAMANHO_MINIMO_FOTO_PX && medida <= TAMANHO_MAXIMO_FOTO_PX;
  return tamanhoDeFoto(candidato.largura) && tamanhoDeFoto(candidato.altura);
}

/**
 * Escolhe a foto do próprio número entre as candidatas, ou devolve null. Ordem de preferência: imagem carregada antes
 * da pendente; depois a estratégia (seletor, botao-perfil, linha-voce); empatando, a de maior y; se ainda empatar, a primeira da
 * página. Devolve a própria candidata.
 */
export function escolherFotoPropria<T extends CandidatoFoto>(candidatos: readonly T[]): T | null {
  let escolhida: T | null = null;
  let pesoEscolhida = Number.POSITIVE_INFINITY;
  for (const candidato of candidatos) {
    if (!aceitaCandidatoFoto(candidato)) {
      continue;
    }
    const peso =
      (candidato.carregada ? 0 : ORDEM_ESTRATEGIAS.length) + ORDEM_ESTRATEGIAS.indexOf(candidato.estrategia);
    const maisEmBaixo = escolhida !== null && peso === pesoEscolhida && candidato.y > escolhida.y;
    if (peso < pesoEscolhida || maisEmBaixo) {
      escolhida = candidato;
      pesoEscolhida = peso;
    }
  }
  return escolhida;
}

/**
 * Origem da imagem, já resumida para a regra e para o diagnóstico. Foto do WhatsApp aceita por hostDeFotoAceito vira só
 * o host. blob: vira 'blob:' (só em minúsculas: BLOB: vira 'outro:blob:'). Um host de foto do WhatsApp que não passa
 * (http, porta) vira 'outro:<host>'. Outro endereço vira o host ou o tipo (data:, sem src...).
 */
export function origemDaFoto(endereco: string | null): string {
  const resumo = resumirEndereco(endereco);
  if (resumo === 'blob:') {
    return (endereco ?? '').startsWith('blob:') ? 'blob:' : 'outro:blob:';
  }
  if (ehHostDeFotoDoWhatsApp(resumo) && !hostDeFotoAceito(endereco ?? '')) {
    return `outro:${resumo}`;
  }
  return resumo;
}

/** Retângulo em pixels, arredondado. Só posição e tamanho. */
export interface CaixaCapturada {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

/** Painel da página para o diagnóstico: se existe, onde está e quantos elementos casaram com o seletor. */
export interface PainelCapturado {
  nome: string;
  caixa: CaixaCapturada | null;
  quantidade: number;
}

/** Ancestral de uma imagem candidata: tag, role e data-testid. Sem class. */
export interface PaiCapturado {
  tag: string;
  role: string | null;
  testid: string | null;
}

/** Imagem candidata à foto do próprio número, para o diagnóstico. */
export interface ImagemCapturada {
  caixa: CaixaCapturada;
  origem: string;
  pais: PaiCapturado[];
}

/** Estrutura da página para o diagnóstico. A página preenche; o texto que sai daqui passa pela limpeza. */
export interface EstruturaCapturada {
  paineis: PainelCapturado[];
  /** Até LIMITE_IMAGENS_NO_DIAGNOSTICO imagens candidatas. */
  imagens: ImagemCapturada[];
  /** Todas as imagens candidatas, inclusive as que não entraram na lista. */
  totalImagensCandidatas: number;
  imagensNaLista: number;
  imagensNaConversa: number;
  /** Imagens do botão Perfil do menu lateral (data-testid menu-bar-userpic). Só a contagem. */
  imagensNoBotaoPerfil: number;
  /** A linha do próprio número ("(você)") na lista: se existe e quantas imagens tem. Nunca traz o nome. */
  linhaDoProprioNumero: { encontrada: boolean; imagens: number };
}

/** Texto da estrutura da página: painéis, imagens candidatas e contagens. Uma linha por item, sem texto da página. */
export function formatarEstruturaDaPagina(estrutura: EstruturaCapturada): string {
  const linhas = ['Painéis da página (sem textos; posição em pixels, arredondada):'];
  for (const painel of estrutura.paineis) {
    linhas.push(`  ${painel.nome}: ${descreverPainel(painel)}`);
  }
  linhas.push(`Botão Perfil do menu lateral (menu-bar-userpic): ${estrutura.imagensNoBotaoPerfil} imagem(ns).`);
  const linhaDoProprio = descreverLinhaDoProprioNumero(estrutura.linhaDoProprioNumero);
  linhas.push(`Linha do próprio número na lista (nome termina com "(você)"): ${linhaDoProprio}.`);
  linhas.push('Imagens à esquerda da lista de conversas, fora da conversa (sem texto, nome, alt ou aria-label):');
  if (estrutura.imagens.length === 0) {
    linhas.push('  Nenhuma.');
  }
  estrutura.imagens.forEach((imagem, indice) => {
    const { caixa } = imagem;
    linhas.push(
      `  ${indice + 1}. <img> ${caixa.largura}x${caixa.altura} em x=${caixa.x} y=${caixa.y}, origem=${origemSegura(imagem.origem)}`
    );
    linhas.push(`     pais: ${descreverPais(imagem.pais)}`);
  });
  const naoListadas = estrutura.totalImagensCandidatas - estrutura.imagens.length;
  if (naoListadas > 0) {
    linhas.push(`  Mais ${naoListadas} imagem(ns) não listadas.`);
  }
  linhas.push(
    `Imagens na lista de conversas: ${estrutura.imagensNaLista}. Imagens na conversa aberta: ${estrutura.imagensNaConversa}.`
  );
  return linhas.join('\n');
}

function descreverLinhaDoProprioNumero(linha: EstruturaCapturada['linhaDoProprioNumero']): string {
  return linha.encontrada ? `encontrada, com ${linha.imagens} imagem(ns)` : 'não encontrada';
}

function descreverPainel(painel: PainelCapturado): string {
  if (painel.caixa === null || painel.quantidade === 0) {
    return 'não';
  }
  const { caixa } = painel;
  const elementos = painel.quantidade > 1 ? `, ${painel.quantidade} elementos` : '';
  return `sim, x=${caixa.x} y=${caixa.y} largura=${caixa.largura} altura=${caixa.altura}${elementos}`;
}

function descreverPais(pais: PaiCapturado[]): string {
  if (pais.length === 0) {
    return 'nenhum';
  }
  return pais
    .map((pai) => {
      const partes = [`<${tagSegura(pai.tag)}>`];
      const role = valorSeguro(pai.role);
      if (role !== null) {
        partes.push(`role=${role}`);
      }
      const testid = valorSeguro(pai.testid);
      if (testid !== null) {
        partes.push(`data-testid=${testid}`);
      }
      return partes.join(' ');
    })
    .join(' > ');
}

/** A origem já sai resumida (origemDaFoto). Aqui só passa o que parece host ou tipo de endereço. */
function origemSegura(origem: string): string {
  return /^[A-Za-z0-9.:\- ]{1,100}$/.test(origem) ? origem : 'desconhecida';
}
