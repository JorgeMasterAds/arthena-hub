import { ipcRenderer } from 'electron';
import { fotoTemTamanhoMinimo, imagemSemConteudo, LADO_MINIMO_FOTO_PX } from '../core/contas';
import { CANAIS_WHATSAPP } from './canais-locais';
import {
  type CaixaCapturada,
  type CandidatoFoto,
  deveTentarNovamenteFoto,
  escolherFotoPropria,
  esqueletoDoCabecalho,
  type EstrategiaFoto,
  type EstruturaCapturada,
  formatarEstruturaDaPagina,
  type ImagemCapturada,
  LIMITE_IMAGENS_NO_DIAGNOSTICO,
  LIMITE_NOS_ESQUELETO,
  LIMITE_PAIS_NO_DIAGNOSTICO,
  LIMITE_TENTATIVAS_FOTO,
  lerRespostaFotoPerfil,
  linhaEhDoProprioNumero,
  nomeDoErro,
  type NoCapturado,
  type PainelCapturado,
  type PaiCapturado,
  origemDaFoto,
  PROFUNDIDADE_ESQUELETO,
  type RespostaFotoPerfil,
} from './diagnostico-foto';
import { relogioDaPagina } from './injecao/dom';
import { criarDebounce } from './injecao/observador';
import { SELETORES } from './seletores';

/**
 * Foto do próprio número, enviada ao processo principal. A imagem da página é recortada num quadrado de
 * 96x96 (pelo centro) e enviada como JPEG pequeno. Nada aqui altera a página.
 *
 * Quando verifica: 3 segundos depois de a página carregar, depois de cada rodada de mudanças da página (o observador
 * do preload chama agendarVerificacaoFotoPerfil) e a cada 10 minutos (rodada periódica, mesmo sem mudança na tela).
 * Quando envia: só se a origem da imagem (src) ainda não foi confirmada pelo processo principal, com no máximo
 * uma tentativa por minuto. A origem só fica confirmada quando o processo principal responde ok. O processo principal
 * troca a foto guardada só se ela for outra e a conta não tiver foto própria (deveTrocarFoto).
 * Quando falha: o processo principal grava o motivo em diagnostico/foto-perfil.txt e responde com a falha. Aí
 * a página tenta de novo pelo mesmo intervalo, até LIMITE_TENTATIVAS_FOTO falhas seguidas. Um envio que deu certo
 * zera a contagem, e cada rodada periódica começa com a contagem zerada.
 * Quando não acha a foto: grava o diagnóstico (no máximo 1 por minuto) e repete a busca: a cada 5 segundos nos
 * primeiros 2 minutos da página e depois a cada 60 segundos, até achar. Gravar o diagnóstico não para a busca, e a
 * busca sem foto não conta como tentativa de envio.
 * Busca, nesta ordem (a escolha fica em diagnostico-foto.ts, em escolherFotoPropria): os seletores antigos do
 * cabeçalho lateral; a imagem do botão Perfil do menu lateral (data-testid menu-bar-userpic); e a imagem da linha da
 * lista de conversas cujo nome termina com "(você)", a conversa consigo mesmo. Nenhuma outra imagem é candidata:
 * imagem de contato nunca é escolhida. As duas últimas só aceitam endereço de foto do WhatsApp (https, pps.whatsapp.net
 * ou media-xxx.cdn.whatsapp.net) ou blob:, de 20 a 80 px. A da linha também precisa estar na coluna da esquerda da linha:
 * a miniatura da última mensagem, à direita, fica de fora. Do nome da linha só se usa a comparação com "(você)": ele não
 * é guardado nem enviado.
 * Antes de enviar: a imagem precisa ter pelo menos LADO_MINIMO_FOTO_PX dos dois lados e não pode ser uma cor só
 * (placeholder de carregamento). Se a página trocar a imagem enquanto ela carrega, a foto não é enviada: a busca recomeça.
 *
 * Se a imagem vier de outra origem, o navegador bloqueia a leitura do canvas (SecurityError). Nesse caso a
 * página envia só o endereço da imagem, e o processo principal baixa a miniatura.
 */

const TAMANHO_FOTO_PX = 96;
const QUALIDADE_JPEG = 0.85;
const LIMITE_DATA_URL_CARACTERES = 60000;
const INTERVALO_MINIMO_ENVIO_MS = 60000;
const ATRASO_APOS_CARREGAR_MS = 3000;
/** Tempo máximo esperando a imagem da foto terminar de carregar, antes de dar a tentativa por falha. */
const TEMPO_ESPERA_IMAGEM_MS = 5000;
/** Espera antes de procurar a foto de novo, quando a página trocou a imagem enquanto ela carregava. */
const INTERVALO_REVALIDACAO_MS = 500;
/** Intervalo mínimo entre diagnósticos sem foto: a página muda muito, e o arquivo não deve ser regravado a cada mudança. */
const INTERVALO_DIAGNOSTICO_MS = 60000;
/** Busca da foto enquanto ela não aparece: a cada 5 s nos primeiros 2 min da página, depois a cada 60 s, até achar. */
const INTERVALO_BUSCA_RAPIDA_MS = 5000;
const DURACAO_BUSCA_RAPIDA_MS = 120000;
const INTERVALO_BUSCA_LENTA_MS = 60000;
/** Rodada periódica: a página confere a foto de novo a cada 10 minutos, mesmo sem mudança na tela. */
const INTERVALO_REVERIFICACAO_FOTO_MS = 600000;
/** Cabeçalho do painel lateral, só para o diagnóstico. Os seletores da foto ficam em seletores.ts. */
const CABECALHO_LATERAL = '#side header';
const MOTIVO_SEM_FOTO =
  'A foto do próprio número não foi encontrada: nem o botão Perfil da barra de ícones nem a linha "(você)" da lista têm imagem na tela. Pode ser que o número não tenha foto, ou que o WhatsApp tenha mudado a estrutura da página. A busca continua.';

let ligada = false;
let novaTentativaAgendada = false;
/** Origem (src) da foto cujo envio o processo principal confirmou. Igual a esta, não há o que fazer. */
let origemConfirmada: string | null = null;
/** Conteúdo da última foto confirmada pelo processo principal. */
let dataUrlConfirmada: string | null = null;
/** Momento da última tentativa (envio ou falha), em milissegundos. Zero enquanto nada foi tentado nesta página. */
let momentoUltimaTentativa = 0;
/** Falhas seguidas de envio. Ao chegar ao limite, a página para de tentar até a próxima rodada periódica. */
let tentativasFeitas = 0;
/** Momento do último diagnóstico sem foto, em milissegundos. */
let momentoUltimoDiagnostico = 0;
/** Momento em que a página começou a buscar a foto (iniciarFotoPerfil). Define a fase rápida da busca. */
let momentoInicioDaPagina = 0;

/** Agrupa as mudanças da página: verifica 500 ms depois da última, e no máximo 2 s depois da primeira. */
const verificacaoAposMudanca = criarDebounce(verificarFotoPerfil, {
  atrasoMs: 500,
  tetoMs: 2000,
  relogio: relogioDaPagina,
});

/** Imagem candidata com o elemento da página. A regra (escolherFotoPropria) só enxerga o descritor. */
type CandidatoNaPagina = CandidatoFoto & { elemento: HTMLImageElement };

/**
 * Limite do lado esquerdo: a borda direita da lista de conversas, que fica sempre à esquerda da conversa. Sem lista
 * medida, usa a metade da janela. A janela pode medir zero (painel oculto), por isso a lista vem primeiro.
 */
function limiteDoLadoEsquerdo(lista: Element | null): number {
  const caixaDaLista = lista === null ? null : lista.getBoundingClientRect();
  if (caixaDaLista !== null && caixaDaLista.width > 0) {
    return caixaDaLista.right;
  }
  return window.innerWidth / 2;
}

function caixaArredondada(caixa: DOMRect): CaixaCapturada {
  return {
    x: Math.round(caixa.left),
    y: Math.round(caixa.top),
    largura: Math.round(caixa.width),
    altura: Math.round(caixa.height),
  };
}

/** Diz se o primeiro título da linha (o nome do chat) é o da conversa consigo mesmo. */
function ehNomeDoProprioNumero(nome: Element): boolean {
  return linhaEhDoProprioNumero(nome.getAttribute('title')) || linhaEhDoProprioNumero(nome.textContent);
}

/** Imagem dentro da linha do próprio número, com a distância dela até a borda esquerda da linha. */
interface ImagemDaLinha {
  elemento: HTMLImageElement;
  deslocamento: number;
}

/**
 * Linhas da lista de conversas que são a conversa consigo mesmo, e as imagens dentro delas, com a distância de cada uma
 * até a borda esquerda da linha. O nome só é lido para essa comparação. Linhas aninhadas não repetem a mesma imagem.
 */
function linhaDoProprioNumero(): { linhas: Element[]; imagens: ImagemDaLinha[] } {
  const linhas = new Set<Element>();
  const imagens = new Map<HTMLImageElement, number>();
  for (const seletor of SELETORES.linhaDaLista) {
    for (const linha of Array.from(document.querySelectorAll(seletor))) {
      const nome = linha.querySelector(SELETORES.tituloDaLinha.join(', '));
      if (nome === null || !ehNomeDoProprioNumero(nome)) {
        continue;
      }
      linhas.add(linha);
      const bordaEsquerda = linha.getBoundingClientRect().left;
      for (const imagem of Array.from(linha.querySelectorAll('img'))) {
        if (!imagens.has(imagem)) {
          imagens.set(imagem, Math.round(imagem.getBoundingClientRect().left - bordaEsquerda));
        }
      }
    }
  }
  return {
    linhas: Array.from(linhas),
    imagens: Array.from(imagens, ([elemento, deslocamento]) => ({ elemento, deslocamento })),
  };
}

/** Imagens que casam com algum dos seletores, na ordem dos seletores. */
function imagensDosSeletores(seletores: readonly string[]): HTMLImageElement[] {
  const imagens: HTMLImageElement[] = [];
  for (const seletor of seletores) {
    for (const elemento of Array.from(document.querySelectorAll(seletor))) {
      if (elemento instanceof HTMLImageElement) {
        imagens.push(elemento);
      }
    }
  }
  return imagens;
}

/**
 * Todas as imagens candidatas, nas três estratégias, com o que a regra precisa: posição, tamanho, origem, se estão na
 * conversa ou na lista e se já carregaram. Não lê texto, alt, aria-label nem class.
 */
function coletarCandidatosDaPagina(): CandidatoNaPagina[] {
  const painel = document.querySelector(SELETORES.painelDaConversa);
  const lista = document.querySelector(SELETORES.listaDeConversas);
  const candidatos: CandidatoNaPagina[] = [];
  const adicionar = (elemento: HTMLImageElement, estrategia: EstrategiaFoto, deslocamentoNaLinha?: number): void => {
    const arredondada = caixaArredondada(elemento.getBoundingClientRect());
    candidatos.push({
      elemento,
      host: origemDaFoto(elemento.src),
      largura: arredondada.largura,
      altura: arredondada.altura,
      x: arredondada.x,
      y: arredondada.y,
      dentroDeMain: painel !== null && painel.contains(elemento),
      dentroDeListaConversas: lista !== null && lista.contains(elemento),
      carregada: elemento.complete && elemento.naturalWidth > 0,
      estrategia,
      deslocamentoNaLinha,
    });
  };
  // Estratégia 'seletor': os seletores antigos do cabeçalho lateral, na ordem da lista.
  for (const elemento of imagensDosSeletores(SELETORES.fotoDoProprioNumero)) {
    adicionar(elemento, 'seletor');
  }
  // Estratégia 'botao-perfil': a foto do botão Perfil do menu lateral.
  for (const elemento of imagensDosSeletores(SELETORES.fotoDoBotaoPerfil)) {
    adicionar(elemento, 'botao-perfil');
  }
  // Também 'botao-perfil': no layout de 12/2026 o botão Perfil não tem mais o data-testid e fica no pé da barra de
  // ícones, à esquerda da lista de conversas. Vale imagem dentro de botão que termina antes da borda esquerda da lista;
  // a regra ainda exige foto do WhatsApp (ícones vêm de static.whatsapp.net e ficam fora) e escolhe a mais de baixo.
  if (lista !== null) {
    const bordaEsquerdaDaLista = lista.getBoundingClientRect().left;
    const jaAdicionadas = new Set(candidatos.map((candidato) => candidato.elemento));
    for (const elemento of Array.from(document.querySelectorAll('button img'))) {
      if (!(elemento instanceof HTMLImageElement) || jaAdicionadas.has(elemento)) {
        continue;
      }
      const caixa = elemento.getBoundingClientRect();
      if (bordaEsquerdaDaLista > 0 && caixa.width > 0 && caixa.right <= bordaEsquerdaDaLista + 2) {
        adicionar(elemento, 'botao-perfil');
      }
    }
  }
  // Estratégia 'linha-voce': as imagens da linha da conversa consigo mesmo, com a posição de cada uma dentro da linha.
  for (const { elemento, deslocamento } of linhaDoProprioNumero().imagens) {
    adicionar(elemento, 'linha-voce', deslocamento);
  }
  return candidatos;
}

/** Foto do próprio número: a candidata que a regra escolhe entre as três estratégias, ou null. */
function localizarFotoDoProprioNumero(): HTMLImageElement | null {
  const escolhida = escolherFotoPropria(coletarCandidatosDaPagina());
  return escolhida === null ? null : escolhida.elemento;
}

/** Recusa data URL que não seja de imagem ou que passe do limite do canal. */
function dataUrlAceita(dataUrl: string): boolean {
  return dataUrl.startsWith('data:image/') && dataUrl.length <= LIMITE_DATA_URL_CARACTERES;
}

/** Sem conteúdo (uma cor só, placeholder) vem com semConteudo: não é enviada e não conta como tentativa. */
type ResultadoCaptura = { ok: true; dataUrl: string } | { ok: false; motivo: string; semConteudo?: boolean };

/** Recorta o centro da imagem num quadrado de 96x96 e devolve a data URL JPEG, ou o motivo de não ter dado certo. */
function fotoEmDataUrl(foto: HTMLImageElement): ResultadoCaptura {
  try {
    const largura = foto.naturalWidth;
    const altura = foto.naturalHeight;
    const lado = Math.min(largura, altura);
    if (lado <= 0) {
      return { ok: false, motivo: 'A imagem da foto veio sem tamanho (vazia ou quebrada).' };
    }
    const tela = document.createElement('canvas');
    tela.width = TAMANHO_FOTO_PX;
    tela.height = TAMANHO_FOTO_PX;
    const contexto = tela.getContext('2d');
    if (contexto === null) {
      return { ok: false, motivo: 'O navegador não deu acesso ao desenho da foto (canvas).' };
    }
    contexto.drawImage(
      foto,
      (largura - lado) / 2,
      (altura - lado) / 2,
      lado,
      lado,
      0,
      0,
      TAMANHO_FOTO_PX,
      TAMANHO_FOTO_PX
    );
    // Imagem de uma cor só (placeholder de carregamento) não é foto. Imagem de outra origem deixa o canvas contaminado:
    // getImageData e toDataURL lançam SecurityError e caem no catch.
    const pixels = contexto.getImageData(0, 0, TAMANHO_FOTO_PX, TAMANHO_FOTO_PX).data;
    if (imagemSemConteudo(pixels, 4)) {
      return {
        ok: false,
        semConteudo: true,
        motivo: 'A imagem da foto é uma cor só (placeholder de carregamento), então não foi enviada.',
      };
    }
    const dataUrl = tela.toDataURL('image/jpeg', QUALIDADE_JPEG);
    if (!dataUrlAceita(dataUrl)) {
      return { ok: false, motivo: 'A miniatura da foto não ficou no formato ou tamanho aceito pelo app.' };
    }
    return { ok: true, dataUrl };
  } catch (erro) {
    return { ok: false, motivo: `O navegador não deixou ler a imagem da foto (${nomeDoErro(erro)}).` };
  }
}

type ResultadoEspera = 'carregou' | 'quebrou' | 'tempo';

/** Espera a imagem terminar de carregar, por no máximo TEMPO_ESPERA_IMAGEM_MS. Nunca lança. */
function esperarCarregamento(foto: HTMLImageElement): Promise<ResultadoEspera> {
  return new Promise<ResultadoEspera>((resolver) => {
    let temporizador: number | undefined;
    const terminar = (resultado: ResultadoEspera): void => {
      window.clearTimeout(temporizador);
      foto.removeEventListener('load', aoCarregar);
      foto.removeEventListener('error', aoQuebrar);
      resolver(resultado);
    };
    const aoCarregar = (): void => terminar('carregou');
    const aoQuebrar = (): void => terminar('quebrou');
    temporizador = window.setTimeout(() => terminar('tempo'), TEMPO_ESPERA_IMAGEM_MS);
    foto.addEventListener('load', aoCarregar);
    foto.addEventListener('error', aoQuebrar);
  });
}

/** Converte o cabeçalho lateral em dados sem texto, respeitando o limite de elementos e de profundidade. */
function converterNo(elemento: Element, orcamento: { restantes: number }, profundidade: number): NoCapturado {
  orcamento.restantes -= 1;
  const todos = Array.from(elemento.children);
  const filhos: NoCapturado[] = [];
  if (profundidade + 1 < PROFUNDIDADE_ESQUELETO) {
    for (const filho of todos) {
      if (orcamento.restantes <= 0) {
        break;
      }
      filhos.push(converterNo(filho, orcamento, profundidade + 1));
    }
  }
  return {
    tag: elemento.tagName.toLowerCase(),
    role: elemento.getAttribute('role'),
    testid: elemento.getAttribute('data-testid'),
    temAriaLabel: elemento.hasAttribute('aria-label'),
    temAlt: elemento.hasAttribute('alt'),
    src: elemento.tagName === 'IMG' ? elemento.getAttribute('src') : null,
    filhos,
    filhosOmitidos: todos.length - filhos.length,
  };
}

/** Medidas de um painel da página: se existe, onde está (arredondado) e quantos elementos casaram com o seletor. */
function medirPainel(nome: string, seletor: string): PainelCapturado {
  const encontrados = Array.from(document.querySelectorAll(seletor));
  const primeiro = encontrados.length > 0 ? encontrados[0] : undefined;
  return {
    nome,
    caixa: primeiro === undefined ? null : caixaArredondada(primeiro.getBoundingClientRect()),
    quantidade: encontrados.length,
  };
}

/** Ancestrais de uma imagem, do pai para cima, até LIMITE_PAIS_NO_DIAGNOSTICO e sem chegar ao body. Só tag, role e testid. */
function cadeiaDePais(elemento: Element): PaiCapturado[] {
  const pais: PaiCapturado[] = [];
  let atual: Element | null = elemento.parentElement;
  while (
    atual !== null &&
    atual !== document.body &&
    atual !== document.documentElement &&
    pais.length < LIMITE_PAIS_NO_DIAGNOSTICO
  ) {
    pais.push({
      tag: atual.tagName.toLowerCase(),
      role: atual.getAttribute('role'),
      testid: atual.getAttribute('data-testid'),
    });
    atual = atual.parentElement;
  }
  return pais;
}

/** Imagens candidatas à esquerda da lista de conversas (fora da lista e da conversa), com as contagens. */
function capturarImagens(): Pick<
  EstruturaCapturada,
  'imagens' | 'totalImagensCandidatas' | 'imagensNaLista' | 'imagensNaConversa'
> {
  const painel = document.querySelector(SELETORES.painelDaConversa);
  const lista = document.querySelector(SELETORES.listaDeConversas);
  const limite = limiteDoLadoEsquerdo(lista);
  const imagens: ImagemCapturada[] = [];
  let totalImagensCandidatas = 0;
  let imagensNaLista = 0;
  let imagensNaConversa = 0;
  for (const elemento of Array.from(document.querySelectorAll('img'))) {
    if (lista !== null && lista.contains(elemento)) {
      imagensNaLista += 1;
      continue;
    }
    if (painel !== null && painel.contains(elemento)) {
      imagensNaConversa += 1;
      continue;
    }
    const caixa = elemento.getBoundingClientRect();
    if (caixa.left >= limite) {
      continue;
    }
    totalImagensCandidatas += 1;
    if (imagens.length < LIMITE_IMAGENS_NO_DIAGNOSTICO) {
      imagens.push({
        caixa: caixaArredondada(caixa),
        origem: origemDaFoto(elemento.src),
        pais: cadeiaDePais(elemento),
      });
    }
  }
  return { imagens, totalImagensCandidatas, imagensNaLista, imagensNaConversa };
}

/** Estrutura da página para o diagnóstico: painéis, imagens candidatas, contagens e a linha do próprio número. */
function capturarEstrutura(): EstruturaCapturada {
  const linha = linhaDoProprioNumero();
  return {
    paineis: [
      medirPainel('lista de conversas (#pane-side)', SELETORES.listaDeConversas),
      medirPainel('conversa aberta (#main)', SELETORES.painelDaConversa),
      medirPainel('barra esquerda (nav)', SELETORES.barraDeNavegacao),
    ],
    ...capturarImagens(),
    imagensNoBotaoPerfil: imagensDosSeletores(SELETORES.fotoDoBotaoPerfil).length,
    linhaDoProprioNumero: { encontrada: linha.linhas.length > 0, imagens: linha.imagens.length },
  };
}

/**
 * Texto do diagnóstico da página: a estrutura (painéis e imagens candidatas) e, depois, o esqueleto do cabeçalho
 * lateral. Cada parte tem a própria proteção: se uma falhar, a outra ainda sai.
 */
function esqueletoDaPagina(): string {
  let estrutura: string;
  try {
    estrutura = formatarEstruturaDaPagina(capturarEstrutura());
  } catch (erro) {
    estrutura = `Não consegui ler a estrutura da página (${nomeDoErro(erro)}).`;
  }
  let cabecalho: string;
  try {
    const elemento = document.querySelector(CABECALHO_LATERAL);
    const raiz = elemento === null ? null : converterNo(elemento, { restantes: LIMITE_NOS_ESQUELETO }, 0);
    cabecalho = esqueletoDoCabecalho(raiz);
  } catch (erro) {
    cabecalho = `Não consegui ler o cabeçalho lateral (${nomeDoErro(erro)}).`;
  }
  return `${estrutura}\n\nCabeçalho lateral (sem textos, nomes, aria-label ou alt; endereço de imagem só com o host):\n${cabecalho}`;
}

/** Envia ao processo principal e devolve a resposta. Nunca lança: falha de canal vira resposta de falha. */
async function enviarAoPrincipal(campos: Record<string, unknown>): Promise<RespostaFotoPerfil> {
  try {
    return lerRespostaFotoPerfil(await ipcRenderer.invoke(CANAIS_WHATSAPP.fotoPerfil, campos));
  } catch {
    return { ok: false, motivo: 'O app não respondeu ao envio da foto.' };
  }
}

/**
 * Envia a foto, o endereço ou um motivo de falha. Só confirma a origem quando o processo principal responde ok.
 * Falha agenda nova tentativa, desde que as falhas seguidas não tenham chegado ao limite.
 */
async function enviar(campos: Record<string, unknown>, origem: string, dataUrl: string | null): Promise<void> {
  const resposta = await enviarAoPrincipal(campos);
  // Só falhas seguidas contam: um envio que deu certo zera a contagem, e a página segue acompanhando a foto.
  tentativasFeitas = resposta.ok ? 0 : tentativasFeitas + 1;
  if (resposta.ok) {
    origemConfirmada = origem;
    if (dataUrl !== null) {
      dataUrlConfirmada = dataUrl;
    }
  }
  if (deveTentarNovamenteFoto(resposta.ok, tentativasFeitas)) {
    agendarNovaTentativa(INTERVALO_MINIMO_ENVIO_MS);
  }
}

/** Sem foto encontrada, ou erro inesperado: grava o diagnóstico no máximo uma vez por intervalo. Não conta como tentativa. */
function registrarDiagnosticoLimitado(motivo: string): void {
  const agora = Date.now();
  if (momentoUltimoDiagnostico > 0 && agora - momentoUltimoDiagnostico < INTERVALO_DIAGNOSTICO_MS) {
    return;
  }
  momentoUltimoDiagnostico = agora;
  void enviarAoPrincipal({ motivo, esqueleto: esqueletoDaPagina() });
}

/** Agenda uma nova verificação daqui a esperaMs. Se já houver uma agendada, não agenda outra. */
function agendarNovaTentativa(esperaMs: number): void {
  if (novaTentativaAgendada) {
    return;
  }
  novaTentativaAgendada = true;
  window.setTimeout(() => {
    novaTentativaAgendada = false;
    verificarFotoPerfil();
  }, esperaMs);
}

/**
 * Agenda a próxima busca quando a foto não apareceu: a cada 5 s nos primeiros 2 min da página, depois a cada 60 s.
 * Não depende do diagnóstico, que é gravado no máximo uma vez por minuto.
 */
function agendarBuscaSemFoto(): void {
  const decorrido = Date.now() - momentoInicioDaPagina;
  agendarNovaTentativa(decorrido < DURACAO_BUSCA_RAPIDA_MS ? INTERVALO_BUSCA_RAPIDA_MS : INTERVALO_BUSCA_LENTA_MS);
}

/** Uma passada: encontra a foto, espera carregar, lê o conteúdo e envia. Cada falha vira diagnóstico. */
async function executarVerificacao(): Promise<void> {
  if (tentativasFeitas >= LIMITE_TENTATIVAS_FOTO) {
    return;
  }
  const foto = localizarFotoDoProprioNumero();
  if (foto === null) {
    registrarDiagnosticoLimitado(MOTIVO_SEM_FOTO);
    agendarBuscaSemFoto();
    return;
  }
  const origem = foto.src;
  if (origem === origemConfirmada) {
    return;
  }
  const agora = Date.now();
  const esperaMs = momentoUltimaTentativa + INTERVALO_MINIMO_ENVIO_MS - agora;
  if (momentoUltimaTentativa > 0 && esperaMs > 0) {
    agendarNovaTentativa(esperaMs);
    return;
  }
  // Marca o momento antes de esperar a imagem: uma verificação que chegar nesse meio tempo espera a próxima rodada.
  // Se nada for enviado (imagem trocada, pequena ou sem conteúdo), o momento anterior volta: não conta como tentativa.
  const momentoAnterior = momentoUltimaTentativa;
  momentoUltimaTentativa = agora;

  if (!foto.complete) {
    const espera = await esperarCarregamento(foto);
    if (espera !== 'carregou') {
      const motivo =
        espera === 'tempo'
          ? 'A imagem da foto não terminou de carregar em 5 segundos.'
          : 'A imagem da foto falhou ao carregar (imagem quebrada ou bloqueada).';
      await enviar({ motivo, esqueleto: esqueletoDaPagina() }, origem, null);
      return;
    }
    // A lista de conversas reaproveita o elemento: se a página trocou a imagem enquanto ela carregava, esta já não é a
    // foto procurada. Procura de novo, sem enviar.
    if (!foto.isConnected || foto.src !== origem) {
      momentoUltimaTentativa = momentoAnterior;
      agendarNovaTentativa(INTERVALO_REVALIDACAO_MS);
      return;
    }
  }
  if (foto.naturalWidth === 0) {
    await enviar({ motivo: 'A imagem da foto veio vazia ou quebrada.', esqueleto: esqueletoDaPagina() }, origem, null);
    return;
  }
  // Imagem menor que o mínimo (placeholder ou miniatura) não é foto: não é enviada, e a busca segue.
  if (!fotoTemTamanhoMinimo(foto.naturalWidth, foto.naturalHeight)) {
    momentoUltimaTentativa = momentoAnterior;
    registrarDiagnosticoLimitado(
      `A imagem da foto tem ${foto.naturalWidth}x${foto.naturalHeight} px, menos que o mínimo de ${LADO_MINIMO_FOTO_PX} px (placeholder ou miniatura).`
    );
    agendarBuscaSemFoto();
    return;
  }

  const captura = fotoEmDataUrl(foto);
  if (captura.ok) {
    if (captura.dataUrl === dataUrlConfirmada) {
      origemConfirmada = origem;
      return;
    }
    await enviar({ dataUrl: captura.dataUrl }, origem, captura.dataUrl);
    return;
  }
  if (captura.semConteudo) {
    momentoUltimaTentativa = momentoAnterior;
    registrarDiagnosticoLimitado(captura.motivo);
    agendarBuscaSemFoto();
    return;
  }
  // A página não pôde ler a imagem (ela vem de outro domínio). O processo principal baixa a miniatura pelo
  // endereço, que só é aceito se for do WhatsApp.
  if (origem.startsWith('https://')) {
    await enviar({ url: origem, esqueleto: esqueletoDaPagina() }, origem, null);
    return;
  }
  await enviar({ motivo: captura.motivo, esqueleto: esqueletoDaPagina() }, origem, null);
}

/** Confere a foto do próprio número e envia se ela mudou. Erro inesperado vira diagnóstico, nunca estoura. */
function verificarFotoPerfil(): void {
  executarVerificacao().catch((erro: unknown) => {
    registrarDiagnosticoLimitado(`Erro inesperado ao verificar a foto do próprio número (${nomeDoErro(erro)}).`);
    agendarBuscaSemFoto();
  });
}

/** Pede uma verificação da foto depois de uma mudança da página. Chamado pelo observador do preload. */
export function agendarVerificacaoFotoPerfil(): void {
  verificacaoAposMudanca.acionar();
}

/** Liga a verificação da foto: 3 segundos depois de a página carregar. Chamado uma vez pelo preload. */
export function iniciarFotoPerfil(): void {
  if (ligada) {
    return;
  }
  ligada = true;
  momentoInicioDaPagina = Date.now();
  // Rodada periódica: confere a foto de novo mesmo sem mudança na tela. Cada rodada começa com a contagem de falhas zerada.
  window.setInterval(() => {
    tentativasFeitas = 0;
    verificarFotoPerfil();
  }, INTERVALO_REVERIFICACAO_FOTO_MS);
  const aoCarregar = (): void => {
    window.setTimeout(verificarFotoPerfil, ATRASO_APOS_CARREGAR_MS);
  };
  if (document.readyState === 'complete') {
    aoCarregar();
    return;
  }
  window.addEventListener('load', aoCarregar, { once: true });
}
