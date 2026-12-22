/**
 * Publicar no Instagram Web: regras puras, sem Electron e sem disco. A tela e o processo principal usam este arquivo.
 * Os números são os recomendados. Nada aqui bloqueia a publicação, exceto o que o Instagram recusa de cara: sem arquivo,
 * tipo errado ou mais arquivos do que o tipo aceita. Medida, duração, peso e legenda fora do recomendado viram aviso.
 */
import type { Agendamento, ArquivoPublicacao, ModeloLegenda, RegistroPublicacao, TipoPublicacao } from './tipos';

export const TIPOS_PUBLICACAO: readonly TipoPublicacao[] = ['post', 'reel', 'story'];

export const LIMITE_CARROSSEL = 20;
export const LIMITE_LEGENDA = 2200;
export const LIMITE_HASHTAGS = 30;
export const LIMITE_BYTES_VIDEO = 4 * 1024 ** 3;
export const DURACAO_MAXIMA_REEL_S = 90;
export const DURACAO_MINIMA_REEL_S = 3;
export const DURACAO_MAXIMA_STORY_S = 60;
export const LARGURA_RECOMENDADA = 1080;
export const LIMITE_NOME_MODELO = 60;
export const LIMITE_MODELOS = 100;
export const LIMITE_AGENDAMENTOS = 100;
export const LIMITE_PUBLICACOES = 500;

/** Tolerância na proporção (1%): 1080 x 1351 ainda conta como 4:5. */
const TOLERANCIA_PROPORCAO = 0.01;
const PROPORCAO_VERTICAL = 9 / 16;
const PROPORCOES_POST = [4 / 5, 1] as const;

const EXTENSOES_FOTO = ['jpg', 'jpeg', 'png', 'webp'] as const;
const EXTENSOES_VIDEO = ['mp4', 'mov'] as const;

const ROTULOS: Record<TipoPublicacao, string> = {
  post: 'Post ou carrossel',
  reel: 'Reel',
  story: 'Story',
};

/** Texto da tela para cada tipo: o que o Instagram aceita, com os números recomendados. */
export const RECOMENDACOES: Record<TipoPublicacao, readonly string[]> = {
  post: [
    'Foto em 4:5 (1080 x 1350 px) ou quadrada 1:1 (1080 x 1080 px). JPG ou PNG.',
    'Vídeo também serve: MP4 ou MOV com H.264 e áudio AAC.',
    `Carrossel: até ${LIMITE_CARROSSEL} arquivos, todos na mesma proporção.`,
    `Legenda: até ${LIMITE_LEGENDA} caracteres e ${LIMITE_HASHTAGS} hashtags.`,
  ],
  reel: [
    'Vídeo na vertical 9:16, em 1080 x 1920 px.',
    `Até ${DURACAO_MAXIMA_REEL_S} segundos. Mínimo recomendado: ${DURACAO_MINIMA_REEL_S} segundos.`,
    'MP4 ou MOV com vídeo H.264 e áudio AAC. Até 4 GB.',
    'Um vídeo por Reel.',
  ],
  story: [
    'Foto ou vídeo na vertical 9:16, em 1080 x 1920 px.',
    `Vídeo: até ${DURACAO_MAXIMA_STORY_S} segundos por story. Foto: JPG ou PNG.`,
    'MP4 ou MOV com H.264 e áudio AAC. Até 4 GB.',
    'Um arquivo por story.',
  ],
};

/** Endereço que a aba abre em Modo celular, para cair na tela de criar. */
export const ENDERECO_DE_CRIACAO: Record<TipoPublicacao, string> = {
  post: 'https://www.instagram.com/create/select/',
  reel: 'https://www.instagram.com/create/select/',
  story: 'https://www.instagram.com/',
};

/** Confere se o texto é um dos três tipos. */
export function ehTipoPublicacao(valor: unknown): valor is TipoPublicacao {
  return typeof valor === 'string' && (TIPOS_PUBLICACAO as readonly string[]).includes(valor);
}

export function rotuloDoTipo(tipo: TipoPublicacao): string {
  return ROTULOS[tipo];
}

/** Nome do arquivo, sem as pastas (aceita barras do Windows e do Mac/Linux). */
export function nomeDoArquivo(caminho: string): string {
  const partes = caminho.split(/[\\/]/);
  return partes[partes.length - 1] ?? caminho;
}

/** Foto ou vídeo pela extensão, ou null quando o arquivo não serve para o Instagram. */
export function classificarArquivo(caminho: string): { tipo: 'foto' | 'video'; extensao: string } | null {
  const casa = /\.([a-z0-9]+)$/i.exec(caminho.trim());
  if (casa === null) return null;
  const extensao = casa[1].toLowerCase();
  if ((EXTENSOES_FOTO as readonly string[]).includes(extensao)) return { tipo: 'foto', extensao };
  if ((EXTENSOES_VIDEO as readonly string[]).includes(extensao)) return { tipo: 'video', extensao };
  return null;
}

/** Filtro do diálogo de arquivo: vídeo só no Reel, foto e vídeo nos outros tipos. */
export function extensoesDoSeletor(tipo: TipoPublicacao): string[] {
  return tipo === 'reel' ? [...EXTENSOES_VIDEO] : [...EXTENSOES_FOTO, ...EXTENSOES_VIDEO];
}

/** Hashtags da legenda: cada "#" seguido de letras, números ou sublinhado. */
export function contarHashtags(texto: string): number {
  return texto.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
}

/** Caracteres como a pessoa conta (um emoji conta como um). */
export function contarCaracteres(texto: string): number {
  return Array.from(texto).length;
}

function proporcaoCabe(razao: number, alvo: number): boolean {
  return Math.abs(razao - alvo) / alvo <= TOLERANCIA_PROPORCAO;
}

export interface AvisoPublicacao {
  /** erro: o Instagram recusa e o app não prepara. aviso: publica, mas está fora do recomendado. */
  nivel: 'erro' | 'aviso';
  mensagem: string;
}

export interface AnalisePublicacao {
  avisos: AvisoPublicacao[];
  /** Falso só com erro. Avisos não bloqueiam. */
  podeContinuar: boolean;
  caracteres: number;
  hashtags: number;
}

function conferirArquivo(tipo: TipoPublicacao, arquivo: ArquivoPublicacao, aviso: (mensagem: string) => void): void {
  const { nome } = arquivo;
  if (arquivo.largura === null || arquivo.altura === null) {
    aviso(`Não consegui ler as medidas de ${nome}. Confira no Instagram antes de publicar.`);
  } else {
    const { largura, altura } = arquivo;
    if (tipo === 'post') {
      if (!PROPORCOES_POST.some((alvo) => proporcaoCabe(largura / altura, alvo))) {
        aviso(`${nome} está em ${largura} x ${altura}. Para post, use 4:5 (1080 x 1350) ou 1:1 (1080 x 1080).`);
      }
    } else if (!proporcaoCabe(largura / altura, PROPORCAO_VERTICAL)) {
      aviso(`${nome} está em ${largura} x ${altura}. Para ${rotuloDoTipo(tipo)}, use vertical 9:16 (1080 x 1920).`);
    }
    if (largura < LARGURA_RECOMENDADA) {
      aviso(`${nome} tem ${largura} px de largura. O recomendado é ${LARGURA_RECOMENDADA} px: pode ficar borrado.`);
    } else if (largura > LARGURA_RECOMENDADA) {
      aviso(`${nome} tem ${largura} px de largura. Acima de ${LARGURA_RECOMENDADA} px o Instagram reduz a imagem.`);
    }
  }
  if (arquivo.tipo !== 'video') return;
  const duracao = arquivo.duracaoSegundos;
  if (duracao !== null) {
    if (tipo === 'reel' && duracao > DURACAO_MAXIMA_REEL_S) {
      aviso(`${nome} tem ${duracaoParaAviso(duracao, 'acima')}. O Reel aceita até ${DURACAO_MAXIMA_REEL_S} segundos.`);
    } else if (tipo === 'reel' && duracao < DURACAO_MINIMA_REEL_S) {
      aviso(`${nome} tem ${duracaoParaAviso(duracao, 'abaixo')}. O mínimo recomendado para Reel é ${DURACAO_MINIMA_REEL_S} segundos.`);
    } else if (tipo === 'story' && duracao > DURACAO_MAXIMA_STORY_S) {
      aviso(`${nome} tem ${duracaoParaAviso(duracao, 'acima')}. Cada story aceita até ${DURACAO_MAXIMA_STORY_S} segundos: corte o vídeo.`);
    }
  }
  if (arquivo.tamanhoBytes > LIMITE_BYTES_VIDEO) aviso(`${nome} passa de 4 GB. O Instagram pode recusar.`);
  if (arquivo.codecVideo !== null && arquivo.codecVideo !== 'avc1') {
    aviso(`${nome} não está em H.264 (${arquivo.codecVideo}). Exporte em MP4 com H.264 para o Instagram aceitar.`);
  }
  if (arquivo.codecAudio !== null && arquivo.codecAudio !== 'mp4a') {
    aviso(`O áudio de ${nome} não está em AAC. Exporte com áudio AAC.`);
  }
}

/** Carrossel: a proporção do primeiro arquivo vale para todos, então misturar 4:5 com 1:1 corta fotos. */
function conferirProporcoesDoCarrossel(arquivos: readonly ArquivoPublicacao[], aviso: (mensagem: string) => void): void {
  const proporcoes = new Set<string>();
  for (const arquivo of arquivos) {
    if (arquivo.largura !== null && arquivo.altura !== null) {
      proporcoes.add((arquivo.largura / arquivo.altura).toFixed(2));
    }
  }
  if (proporcoes.size > 1) {
    aviso('Os arquivos do carrossel têm proporções diferentes. O Instagram corta todos pela proporção do primeiro.');
  }
}

/**
 * Confere os arquivos e a legenda contra o recomendado do tipo. Devolve os avisos, em português, e se dá para continuar.
 * Função pura: as medidas e a duração chegam já lidas.
 */
export function analisarPublicacao(
  tipo: TipoPublicacao,
  arquivos: readonly ArquivoPublicacao[],
  legenda: string,
): AnalisePublicacao {
  const avisos: AvisoPublicacao[] = [];
  const erro = (mensagem: string): void => {
    avisos.push({ nivel: 'erro', mensagem });
  };
  const aviso = (mensagem: string): void => {
    avisos.push({ nivel: 'aviso', mensagem });
  };
  const caracteres = contarCaracteres(legenda);
  const hashtags = contarHashtags(legenda);

  if (arquivos.length === 0) {
    erro('Escolha pelo menos um arquivo.');
  } else if (tipo === 'reel') {
    if (arquivos.length > 1) erro('Reel leva um vídeo só. Deixe só um arquivo.');
    if (arquivos.some((arquivo) => arquivo.tipo !== 'video')) erro('Reel precisa de vídeo (MP4 ou MOV).');
  } else if (tipo === 'story') {
    if (arquivos.length > 1) erro('Story leva um arquivo por vez. Deixe só um.');
  } else if (arquivos.length > LIMITE_CARROSSEL) {
    erro(`O carrossel aceita até ${LIMITE_CARROSSEL} arquivos. Tire ${arquivos.length - LIMITE_CARROSSEL}.`);
  }
  for (const arquivo of arquivos) conferirArquivo(tipo, arquivo, aviso);
  if (tipo === 'post' && arquivos.length > 1) conferirProporcoesDoCarrossel(arquivos, aviso);
  if (caracteres > LIMITE_LEGENDA) {
    aviso(`A legenda tem ${formatarNumero(caracteres)} caracteres. O Instagram aceita até ${formatarNumero(LIMITE_LEGENDA)}.`);
  }
  if (hashtags > LIMITE_HASHTAGS) {
    aviso(`A legenda tem ${formatarNumero(hashtags)} hashtags. O Instagram aceita até ${LIMITE_HASHTAGS}.`);
  }
  return { avisos, podeContinuar: !avisos.some((item) => item.nivel === 'erro'), caracteres, hashtags };
}

/** Entrada de arquivo que a página tem (atributos accept e multiple), lida pelo processo principal. */
export interface EntradaDeArquivo {
  accept: string;
  multiple: boolean;
}

/**
 * Qual campo de arquivo da página recebe os arquivos: o que aceita a mídia do tipo e, com mais de um arquivo,
 * o que aceita vários. Devolve o índice ou -1 quando nenhum campo serve (a página ainda não mostrou o seletor).
 */
export function escolherEntradaDeArquivo(
  entradas: readonly EntradaDeArquivo[],
  tipo: TipoPublicacao,
  quantidade: number,
): number {
  const aceitaVideo = /video|\.(mp4|mov)\b/i;
  const aceitaFoto = /image|\.(jpe?g|png|webp|heic|heif)\b/i;
  let melhor = -1;
  let pontuacaoMelhor = -1;
  entradas.forEach((entrada, indice) => {
    const aceitaMidia = tipo === 'reel' ? aceitaVideo.test(entrada.accept) : aceitaFoto.test(entrada.accept) || aceitaVideo.test(entrada.accept);
    if (!aceitaMidia) return;
    // Entrada específica do tipo (vídeo no Reel, foto nos outros) ganha ponto; com vários arquivos, a de múltipla escolha ganha mais.
    const especifica = tipo === 'reel' ? aceitaVideo.test(entrada.accept) : aceitaFoto.test(entrada.accept);
    const pontos = (quantidade > 1 && entrada.multiple ? 2 : 0) + (especifica ? 1 : 0);
    if (pontos > pontuacaoMelhor) {
      melhor = indice;
      pontuacaoMelhor = pontos;
    }
  });
  return melhor;
}

/** Tamanho do arquivo para a tela: KB, MB ou GB, com vírgula decimal. */
export function formatarTamanho(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024 ** 2) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1).replace('.', ',')} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2).replace('.', ',')} GB`;
}

/** Duração para a tela: "45 s" ou "1 min 30 s". */
export function formatarDuracao(segundos: number): string {
  const total = Math.max(0, Math.round(segundos));
  const minutos = Math.floor(total / 60);
  const resto = total % 60;
  return minutos > 0 ? `${minutos} min ${resto} s` : `${resto} s`;
}

/**
 * Duração no aviso de limite, com décimo de segundo quando não é inteira: "1 min 30,4 s", "2,6 s". Arredondar para o
 * segundo cheio fazia o aviso contradizer o limite ("tem 1 min 30 s. O Reel aceita até 90 segundos"). Acima do limite
 * o décimo arredonda para cima; abaixo do mínimo, para baixo: o número mostrado nunca cai dentro do limite.
 */
export function duracaoParaAviso(segundos: number, lado: 'acima' | 'abaixo'): string {
  // A folga de 1e-6 evita o erro de ponto flutuante (0,7 x 10 dá 7,000000000000001, que subiria para 8).
  const bruto = Math.max(0, segundos) * 10;
  const decimos = lado === 'acima' ? Math.ceil(bruto - 1e-6) : Math.floor(bruto + 1e-6);
  const minutos = Math.floor(decimos / 600);
  const resto = (decimos - minutos * 600) / 10;
  const textoResto = `${String(resto).replace('.', ',')} s`;
  return minutos > 0 ? `${minutos} min ${textoResto}` : textoResto;
}

/** Número com separador de milhar do português: 2200 vira 2.200. */
export function formatarNumero(valor: number): string {
  return String(Math.round(valor)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Medidas para a tela: "1080 x 1920 px", ou um texto quando o arquivo não deu para ler. */
export function medidasDoArquivo(arquivo: Pick<ArquivoPublicacao, 'largura' | 'altura'>): string {
  return arquivo.largura !== null && arquivo.altura !== null ? `${arquivo.largura} x ${arquivo.altura} px` : 'medidas não lidas';
}

/** Modelo de legenda ou de hashtags como está no disco. Formato errado devolve null (o item é ignorado). */
export function lerModelo(valor: unknown): ModeloLegenda | null {
  if (typeof valor !== 'object' || valor === null) return null;
  const bruto = valor as Record<string, unknown>;
  const { id, nome, tipo, texto, atualizadoEm } = bruto;
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return null;
  if (typeof nome !== 'string' || nome.trim() === '') return null;
  if (tipo !== 'legenda' && tipo !== 'hashtags') return null;
  if (typeof texto !== 'string' || contarCaracteres(texto) > LIMITE_LEGENDA) return null;
  if (typeof atualizadoEm !== 'string' || Number.isNaN(Date.parse(atualizadoEm))) return null;
  return { id, nome: nome.trim(), tipo, texto, atualizadoEm };
}

export interface DadosModelo {
  nome: string;
  tipo: 'legenda' | 'hashtags';
  texto: string;
}

/** Confere o que a tela mandou para salvar um modelo. Devolve os dados limpos ou a mensagem para mostrar. */
export function validarModelo(entrada: {
  nome?: unknown;
  tipo?: unknown;
  texto?: unknown;
}): { ok: true; dados: DadosModelo } | { ok: false; erro: string } {
  const nome = typeof entrada.nome === 'string' ? entrada.nome.trim() : '';
  if (nome === '') return { ok: false, erro: 'Dê um nome para o modelo.' };
  if (contarCaracteres(nome) > LIMITE_NOME_MODELO) {
    return { ok: false, erro: `O nome do modelo pode ter até ${LIMITE_NOME_MODELO} caracteres.` };
  }
  if (entrada.tipo !== 'legenda' && entrada.tipo !== 'hashtags') {
    return { ok: false, erro: 'Escolha se o modelo é de legenda ou de hashtags.' };
  }
  const texto = typeof entrada.texto === 'string' ? entrada.texto.trim() : '';
  if (texto === '') return { ok: false, erro: 'O modelo está vazio. Escreva a legenda ou as hashtags.' };
  if (contarCaracteres(texto) > LIMITE_LEGENDA) {
    return { ok: false, erro: `O texto do modelo passa de ${formatarNumero(LIMITE_LEGENDA)} caracteres.` };
  }
  return { ok: true, dados: { nome, tipo: entrada.tipo, texto } };
}

/** Modelos por tipo (legendas antes das hashtags) e, dentro de cada um, por nome. */
export function ordenarModelos(lista: readonly ModeloLegenda[]): ModeloLegenda[] {
  return [...lista].sort((a, b) => {
    if (a.tipo !== b.tipo) return a.tipo === 'legenda' ? -1 : 1;
    return a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' });
  });
}

/** Data e hora do lembrete: precisa ser um horário futuro. Devolve o ISO ou a mensagem para mostrar. */
export function validarQuandoAgendar(
  valor: unknown,
  agoraMs: number,
): { ok: true; iso: string } | { ok: false; erro: string } {
  if (typeof valor !== 'string' || valor.trim() === '') return { ok: false, erro: 'Escolha a data e a hora do lembrete.' };
  const ms = Date.parse(valor);
  if (!Number.isFinite(ms)) return { ok: false, erro: 'Data e hora inválidas.' };
  if (ms <= agoraMs) return { ok: false, erro: 'Escolha um horário no futuro.' };
  return { ok: true, iso: new Date(ms).toISOString() };
}

/** Lembretes agendados que já deviam ter saído e ainda não saíram. Do mais antigo para o mais novo. */
export function agendamentosVencidos(lista: readonly Agendamento[], agoraMs: number): Agendamento[] {
  return lista
    .filter((item) => item.situacao === 'agendada' && Date.parse(item.quando) <= agoraMs)
    .sort((a, b) => Date.parse(a.quando) - Date.parse(b.quando));
}

/** Lembrete como está no disco. Formato errado devolve null: o item é ignorado sem apagar os outros. */
export function lerAgendamento(valor: unknown): Agendamento | null {
  if (typeof valor !== 'object' || valor === null) return null;
  const bruto = valor as Record<string, unknown>;
  const { id, contaId, tipo, legenda, quando, criadoEm, situacao } = bruto;
  const caminhos = bruto.caminhos;
  const disparadaEm = bruto.disparadaEm ?? null;
  const motivo = bruto.motivo ?? null;
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || typeof contaId !== 'string') return null;
  if (!ehTipoPublicacao(tipo) || typeof legenda !== 'string') return null;
  if (!Array.isArray(caminhos) || !caminhos.every((item) => typeof item === 'string' && item !== '')) return null;
  if (typeof quando !== 'string' || Number.isNaN(Date.parse(quando))) return null;
  if (typeof criadoEm !== 'string' || Number.isNaN(Date.parse(criadoEm))) return null;
  if (situacao !== 'agendada' && situacao !== 'disparada') return null;
  if (disparadaEm !== null && (typeof disparadaEm !== 'string' || Number.isNaN(Date.parse(disparadaEm)))) return null;
  if (motivo !== null && typeof motivo !== 'string') return null;
  return {
    id,
    contaId,
    tipo,
    caminhos: [...caminhos],
    legenda,
    quando,
    criadoEm,
    situacao,
    disparadaEm: disparadaEm as string | null,
    motivo: motivo as string | null,
  };
}

/** Agendados primeiro (do mais próximo), depois os já disparados (do mais recente). */
export function ordenarAgendamentos(lista: readonly Agendamento[]): Agendamento[] {
  return [...lista].sort((a, b) => {
    if (a.situacao !== b.situacao) return a.situacao === 'agendada' ? -1 : 1;
    if (a.situacao === 'agendada') return Date.parse(a.quando) - Date.parse(b.quando);
    return Date.parse(b.disparadaEm ?? b.quando) - Date.parse(a.disparadaEm ?? a.quando);
  });
}

/** Registro de publicação como está no disco. Formato errado devolve null. */
export function lerRegistro(valor: unknown): RegistroPublicacao | null {
  if (typeof valor !== 'object' || valor === null) return null;
  const bruto = valor as Record<string, unknown>;
  const { id, contaId, tipo, quantidade, arquivos, em, origem, situacao } = bruto;
  const confirmadaEm = bruto.confirmadaEm ?? null;
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || typeof contaId !== 'string') return null;
  if (!ehTipoPublicacao(tipo) || typeof quantidade !== 'number' || !Number.isInteger(quantidade) || quantidade < 0) return null;
  if (!Array.isArray(arquivos) || !arquivos.every((item) => typeof item === 'string')) return null;
  if (typeof em !== 'string' || Number.isNaN(Date.parse(em))) return null;
  if (origem !== 'agora' && origem !== 'agendada') return null;
  if (situacao !== 'aguardando' && situacao !== 'publicada' && situacao !== 'descartada') return null;
  if (confirmadaEm !== null && (typeof confirmadaEm !== 'string' || Number.isNaN(Date.parse(confirmadaEm)))) return null;
  return {
    id,
    contaId,
    tipo,
    quantidade,
    arquivos: [...arquivos],
    em,
    origem,
    situacao,
    confirmadaEm: confirmadaEm as string | null,
  };
}

/** Mais nova primeiro. */
export function ordenarPublicacoes(lista: readonly RegistroPublicacao[]): RegistroPublicacao[] {
  return [...lista].sort((a, b) => Date.parse(b.em) - Date.parse(a.em));
}
