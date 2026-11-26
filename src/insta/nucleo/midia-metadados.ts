/**
 * Medidas e duração lidas do cabeçalho dos arquivos, sem ffprobe e sem abrir o vídeo inteiro:
 * - foto (JPEG, PNG, WEBP): largura e altura pelo cabeçalho; o JPEG com orientação EXIF de 90 graus sai com as medidas giradas.
 * - vídeo (MP4 ou MOV): duração, largura e altura (já com a rotação da trilha), e os codecs de vídeo e áudio.
 * Tudo aqui é leitura de bytes. Quando algo não bate com o formato, devolve null, sem lançar erro.
 */

export interface MedidasImagem {
  largura: number;
  altura: number;
}

export interface MetadadosVideo {
  largura: number | null;
  altura: number | null;
  duracaoSegundos: number | null;
  /** avc1 é H.264. Nulo quando o arquivo não tem essa trilha ou não deu para ler. */
  codecVideo: string | null;
  /** mp4a é AAC. Nulo quando não há áudio ou não deu para ler. */
  codecAudio: string | null;
}

/** Acesso a um arquivo por faixas de bytes. O processo principal lê do disco; os testes leem de um buffer. */
export interface LeitorDeArquivo {
  tamanho: number;
  ler(inicio: number, quantidade: number): Promise<Buffer>;
}

/** Quanto do começo de uma foto é lido para achar as medidas (o EXIF e o JPEG vêm no começo). */
export const BYTES_PARA_LER_FOTO = 1024 * 1024;

/** Teto do bloco "moov" (o índice do vídeo). Vídeo de 90 s fica bem abaixo disso. */
const LIMITE_BYTES_MOOV = 64 * 1024 * 1024;

const ASSINATURA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Marcadores JPEG de quadro (SOF): trazem altura e largura. */
const MARCADORES_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function girar(largura: number, altura: number, quarto: boolean): MedidasImagem {
  return quarto ? { largura: altura, altura: largura } : { largura, altura };
}

/** Orientação EXIF (tag 0x0112) do segmento APP1 que começa em `inicio`. 5 a 8 giram a imagem em 90 graus. */
function orientacaoExif(bytes: Buffer, inicio: number, fim: number): number | null {
  if (bytes.toString('latin1', inicio, inicio + 6) !== 'Exif\0\0') return null;
  const tiff = inicio + 6;
  if (tiff + 8 > fim || tiff + 8 > bytes.length) return null;
  const ordem = bytes.toString('latin1', tiff, tiff + 2);
  if (ordem !== 'II' && ordem !== 'MM') return null;
  const le = ordem === 'II';
  const u16 = (posicao: number): number => (le ? bytes.readUInt16LE(posicao) : bytes.readUInt16BE(posicao));
  const u32 = (posicao: number): number => (le ? bytes.readUInt32LE(posicao) : bytes.readUInt32BE(posicao));
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > bytes.length) return null;
  const quantidade = u16(ifd);
  for (let i = 0; i < quantidade; i++) {
    const entrada = ifd + 2 + i * 12;
    if (entrada + 12 > bytes.length || entrada + 12 > fim) return null;
    if (u16(entrada) === 0x0112) return u16(entrada + 8);
  }
  return null;
}

function medidasJpeg(bytes: Buffer): MedidasImagem | null {
  let posicao = 2;
  let orientacao = 1;
  while (posicao + 4 <= bytes.length) {
    if (bytes[posicao] !== 0xff) return null;
    const marcador = bytes[posicao + 1];
    if (marcador === 0xff) {
      posicao += 1;
      continue;
    }
    if (marcador === 0xd8 || marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) {
      posicao += 2;
      continue;
    }
    // Fim da imagem ou dados de imagem sem medidas antes: não achou.
    if (marcador === 0xd9 || marcador === 0xda) return null;
    const tamanho = bytes.readUInt16BE(posicao + 2);
    if (tamanho < 2) return null;
    if (marcador === 0xe1) {
      orientacao = orientacaoExif(bytes, posicao + 4, posicao + 2 + tamanho) ?? orientacao;
    }
    if (MARCADORES_SOF.has(marcador)) {
      if (posicao + 9 > bytes.length) return null;
      const altura = bytes.readUInt16BE(posicao + 5);
      const largura = bytes.readUInt16BE(posicao + 7);
      if (largura === 0 || altura === 0) return null;
      return girar(largura, altura, orientacao >= 5 && orientacao <= 8);
    }
    posicao += 2 + tamanho;
  }
  return null;
}

function medidasWebp(bytes: Buffer): MedidasImagem | null {
  if (bytes.length < 30) return null;
  const tipo = bytes.toString('latin1', 12, 16);
  if (tipo === 'VP8X') {
    // Tela do arquivo: largura e altura guardadas como valor menos um, em 24 bits.
    return { largura: 1 + bytes.readUIntLE(24, 3), altura: 1 + bytes.readUIntLE(27, 3) };
  }
  if (tipo === 'VP8L') {
    if (bytes[20] !== 0x2f) return null;
    const largura = 1 + (bytes[21] | ((bytes[22] & 0x3f) << 8));
    const altura = 1 + (((bytes[22] & 0xc0) >> 6) | (bytes[23] << 2) | ((bytes[24] & 0x0f) << 10));
    return { largura, altura };
  }
  if (tipo === 'VP8 ') {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return { largura: bytes.readUInt16LE(26) & 0x3fff, altura: bytes.readUInt16LE(28) & 0x3fff };
  }
  return null;
}

/**
 * Medidas de uma foto pelo começo do arquivo (JPEG, PNG ou WEBP). Nulo quando não reconhece o formato ou o
 * começo não traz as medidas. O processo principal lê até BYTES_PARA_LER_FOTO bytes para isso.
 */
export function lerMedidasDeImagem(bytes: Buffer): MedidasImagem | null {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(ASSINATURA_PNG) && bytes.toString('latin1', 12, 16) === 'IHDR') {
    const largura = bytes.readUInt32BE(16);
    const altura = bytes.readUInt32BE(20);
    return largura > 0 && altura > 0 ? { largura, altura } : null;
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) return medidasJpeg(bytes);
  if (bytes.length >= 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') {
    return medidasWebp(bytes);
  }
  return null;
}

/** Caixa do formato ISO de mídia (MP4 e MOV): tipo de quatro letras e faixa de bytes do arquivo ou do bloco. */
interface Caixa {
  tipo: string;
  inicio: number;
  fim: number;
  /** Primeiro byte depois do cabeçalho (o conteúdo). */
  corpo: number;
  cabecalho: number;
}

/** Caixas filhas de uma faixa de bytes já lida. Para no primeiro cabeçalho que não fecha. */
function caixasFilhas(bytes: Buffer, inicio: number, fim: number): Caixa[] {
  const lista: Caixa[] = [];
  let posicao = inicio;
  while (posicao + 8 <= fim) {
    let tamanho = bytes.readUInt32BE(posicao);
    let cabecalho = 8;
    if (tamanho === 1) {
      if (posicao + 16 > fim) break;
      tamanho = Number(bytes.readBigUInt64BE(posicao + 8));
      cabecalho = 16;
    } else if (tamanho === 0) {
      tamanho = fim - posicao;
    }
    if (!Number.isSafeInteger(tamanho) || tamanho < cabecalho || posicao + tamanho > fim) break;
    lista.push({
      tipo: bytes.toString('latin1', posicao + 4, posicao + 8),
      inicio: posicao,
      fim: posicao + tamanho,
      corpo: posicao + cabecalho,
      cabecalho,
    });
    posicao += tamanho;
  }
  return lista;
}

/** Acha uma caixa de topo no arquivo lendo só os cabeçalhos (pula o conteúdo dos blocos grandes, como o mdat). */
async function acharCaixaNoArquivo(leitor: LeitorDeArquivo, tipo: string): Promise<Caixa | null> {
  let posicao = 0;
  while (posicao + 8 <= leitor.tamanho) {
    const cabecalho = await leitor.ler(posicao, Math.min(16, leitor.tamanho - posicao));
    if (cabecalho.length < 8) return null;
    let tamanho = cabecalho.readUInt32BE(0);
    let tamanhoCabecalho = 8;
    if (tamanho === 1) {
      if (cabecalho.length < 16) return null;
      tamanho = Number(cabecalho.readBigUInt64BE(8));
      tamanhoCabecalho = 16;
    } else if (tamanho === 0) {
      tamanho = leitor.tamanho - posicao;
    }
    if (!Number.isSafeInteger(tamanho) || tamanho < tamanhoCabecalho || posicao + tamanho > leitor.tamanho) return null;
    if (cabecalho.toString('latin1', 4, 8) === tipo) {
      return { tipo, inicio: posicao, fim: posicao + tamanho, corpo: posicao + tamanhoCabecalho, cabecalho: tamanhoCabecalho };
    }
    posicao += tamanho;
  }
  return null;
}

/** Codec da primeira amostra da caixa stsd (avc1, mp4a...). Nulo quando a caixa está cortada. */
function codecDoStsd(bytes: Buffer, stsd: Caixa): string | null {
  // Conteúdo do stsd: versão e flags (4), quantidade de entradas (4), e a primeira entrada: tamanho (4) e formato (4).
  if (stsd.corpo + 16 > stsd.fim) return null;
  return bytes.toString('latin1', stsd.corpo + 12, stsd.corpo + 16);
}

/** Largura e altura da trilha de vídeo (tkhd), já giradas quando a matriz de rotação põe a imagem em pé. */
function medidasDaTrilha(bytes: Buffer, tkhd: Caixa): MedidasImagem | null {
  const versao = bytes[tkhd.corpo];
  // Versão 1 tem datas de 64 bits: a matriz e a largura caem 16 bytes depois da versão 0.
  const deslocamentoMatriz = versao === 1 ? 52 : 40;
  const deslocamentoLargura = versao === 1 ? 88 : 76;
  if (tkhd.corpo + deslocamentoLargura + 8 > tkhd.fim) return null;
  const a = bytes.readInt32BE(tkhd.corpo + deslocamentoMatriz);
  const d = bytes.readInt32BE(tkhd.corpo + deslocamentoMatriz + 16);
  const largura = Math.round(bytes.readUInt32BE(tkhd.corpo + deslocamentoLargura) / 65536);
  const altura = Math.round(bytes.readUInt32BE(tkhd.corpo + deslocamentoLargura + 4) / 65536);
  if (largura === 0 || altura === 0) return null;
  // Rotação de 90 ou 270 graus: a matriz tem a e d zerados, e o vídeo gravado de lado sai em pé.
  return girar(largura, altura, a === 0 && d === 0);
}

/** Metadados a partir do bloco moov já lido. Trilha ou caixa fora do formato vira campo nulo, sem lançar erro. */
function metadadosDoMoov(bytes: Buffer, moov: Caixa): MetadadosVideo {
  const resultado: MetadadosVideo = { largura: null, altura: null, duracaoSegundos: null, codecVideo: null, codecAudio: null };
  const filhas = caixasFilhas(bytes, moov.corpo, moov.fim);
  const mvhd = filhas.find((caixa) => caixa.tipo === 'mvhd');
  if (mvhd !== undefined && mvhd.corpo + 20 <= mvhd.fim) {
    const versao = bytes[mvhd.corpo];
    const escala = versao === 1 ? bytes.readUInt32BE(mvhd.corpo + 20) : bytes.readUInt32BE(mvhd.corpo + 12);
    const duracao = versao === 1 && mvhd.corpo + 32 <= mvhd.fim
      ? Number(bytes.readBigUInt64BE(mvhd.corpo + 24))
      : bytes.readUInt32BE(mvhd.corpo + 16);
    if (escala > 0) resultado.duracaoSegundos = duracao / escala;
  }
  for (const trak of filhas.filter((caixa) => caixa.tipo === 'trak')) {
    const dentroDaTrilha = caixasFilhas(bytes, trak.corpo, trak.fim);
    const mdia = dentroDaTrilha.find((caixa) => caixa.tipo === 'mdia');
    if (mdia === undefined) continue;
    const dentroDaMdia = caixasFilhas(bytes, mdia.corpo, mdia.fim);
    const hdlr = dentroDaMdia.find((caixa) => caixa.tipo === 'hdlr');
    if (hdlr === undefined || hdlr.corpo + 12 > hdlr.fim) continue;
    const tipoDaTrilha = bytes.toString('latin1', hdlr.corpo + 8, hdlr.corpo + 12);
    const minf = dentroDaMdia.find((caixa) => caixa.tipo === 'minf');
    const stbl = minf === undefined ? undefined : caixasFilhas(bytes, minf.corpo, minf.fim).find((caixa) => caixa.tipo === 'stbl');
    const stsd = stbl === undefined ? undefined : caixasFilhas(bytes, stbl.corpo, stbl.fim).find((caixa) => caixa.tipo === 'stsd');
    const codec = stsd === undefined ? null : codecDoStsd(bytes, stsd);
    if (tipoDaTrilha === 'vide' && resultado.codecVideo === null) {
      resultado.codecVideo = codec;
      const tkhd = dentroDaTrilha.find((caixa) => caixa.tipo === 'tkhd');
      const medidas = tkhd === undefined ? null : medidasDaTrilha(bytes, tkhd);
      if (medidas !== null) {
        resultado.largura = medidas.largura;
        resultado.altura = medidas.altura;
      }
    } else if (tipoDaTrilha === 'soun' && resultado.codecAudio === null) {
      resultado.codecAudio = codec;
    }
  }
  return resultado;
}

/**
 * Duração, medidas e codecs de um MP4 ou MOV. O bloco moov é lido inteiro (é o índice do vídeo); o resto do arquivo
 * só tem os cabeçalhos lidos. Sem moov (arquivo cortado ou fora do formato), tudo volta nulo.
 */
export async function lerMetadadosDeVideo(leitor: LeitorDeArquivo): Promise<MetadadosVideo> {
  const vazio: MetadadosVideo = { largura: null, altura: null, duracaoSegundos: null, codecVideo: null, codecAudio: null };
  try {
    const moov = await acharCaixaNoArquivo(leitor, 'moov');
    if (moov === null || moov.fim - moov.corpo > LIMITE_BYTES_MOOV) return vazio;
    const bytes = await leitor.ler(moov.inicio, moov.fim - moov.inicio);
    if (bytes.length !== moov.fim - moov.inicio) return vazio;
    return metadadosDoMoov(bytes, { ...moov, inicio: 0, corpo: moov.cabecalho, fim: bytes.length });
  } catch {
    return vazio;
  }
}

/** Leitor de um buffer que já está em memória. Usado pelos testes e por quem já tem o arquivo lido. */
export function leitorDeBuffer(bytes: Buffer): LeitorDeArquivo {
  return {
    tamanho: bytes.length,
    ler: async (inicio, quantidade) => bytes.subarray(inicio, inicio + quantidade),
  };
}
