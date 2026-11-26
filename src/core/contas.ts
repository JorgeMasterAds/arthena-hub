import { ErroApp } from './erros';
import type { Conta, ContaId, CorConta, PlataformaConta } from './tipos';

/** Cores que o usuário pode dar a cada conta, na ordem em que são oferecidas. */
export const PALETA_CORES: ReadonlyArray<{ id: CorConta; rotulo: string; hex: string }> = [
  { id: 'verde-azulado', rotulo: 'Verde-azulado', hex: '#0f766e' },
  { id: 'indigo', rotulo: 'Índigo', hex: '#4f46e5' },
  { id: 'ambar', rotulo: 'Âmbar', hex: '#b45309' },
  { id: 'rosa', rotulo: 'Rosa', hex: '#be185d' },
  { id: 'verde', rotulo: 'Verde', hex: '#15803d' },
  { id: 'azul', rotulo: 'Azul', hex: '#1d4ed8' },
  { id: 'violeta', rotulo: 'Violeta', hex: '#7c3aed' },
  { id: 'cinza', rotulo: 'Cinza', hex: '#475569' },
];

export const NOME_PADRAO_CONTA = 'WhatsApp';
export const LIMITE_NOME_CONTA = 30;

type ItemPaleta = (typeof PALETA_CORES)[number];

const EXPRESSAO_ID_CONTA = /^c[a-f0-9]{12}$/;

function limparNome(nome: string): string {
  return nome.trim().replace(/\s+/g, ' ');
}

function itemDaCor(cor: CorConta): ItemPaleta {
  const item = PALETA_CORES.find((candidato) => candidato.id === cor);
  if (!item) {
    throw new ErroApp('Cor de conta desconhecida.', 'COR_INVALIDA');
  }
  return item;
}

/** Cria o identificador de uma conta: 'c' seguido de 12 caracteres hexadecimais. */
export function gerarIdConta(): ContaId {
  const hexadecimal = globalThis.crypto.randomUUID().replace(/-/g, '');
  return `c${hexadecimal.slice(0, 12)}`;
}

/** Confere se o texto tem o formato de identificador de conta gerado pelo app. */
export function idContaValido(id: string): boolean {
  return EXPRESSAO_ID_CONTA.test(id);
}

/** Nome da partição de sessão da conta, que isola o login e o cache de cada número. */
export function particaoDaConta(id: ContaId): string {
  if (!idContaValido(id)) {
    throw new ErroApp('Conta não encontrada.', 'CONTA_NAO_ENCONTRADA');
  }
  return `persist:conta-${id}`;
}

/** Remove espaços das pontas, colapsa espaços internos e exige de 1 a 30 caracteres. */
export function validarNomeConta(nome: string): { ok: true; nome: string } | { ok: false; erro: string } {
  const limpo = limparNome(nome);
  const tamanho = Array.from(limpo).length;
  if (tamanho < 1 || tamanho > LIMITE_NOME_CONTA) {
    return { ok: false, erro: `O nome da conta precisa ter de 1 a ${LIMITE_NOME_CONTA} caracteres.` };
  }
  return { ok: true, nome: limpo };
}

/**
 * Nome de uma conta nova: a base (padrão 'WhatsApp'), depois 'WhatsApp 2', 'WhatsApp 3' e assim por diante, sem repetir.
 * Não diferencia maiúsculas de minúsculas.
 */
export function nomeParaNovaConta(contas: Conta[], nomeBase: string = NOME_PADRAO_CONTA): string {
  const emUso = new Set(contas.map((conta) => limparNome(conta.nome).toLowerCase()));
  if (!emUso.has(nomeBase.toLowerCase())) {
    return nomeBase;
  }
  let numero = 2;
  while (emUso.has(`${nomeBase} ${numero}`.toLowerCase())) {
    numero += 1;
  }
  return `${nomeBase} ${numero}`;
}

/** Confere se o valor é uma das plataformas de conta conhecidas. */
export function plataformaValida(valor: unknown): valor is PlataformaConta {
  return valor === 'whatsapp' || valor === 'instagram' || valor === 'telegram';
}

/** Plataforma da conta. Conta sem plataforma válida é do WhatsApp (contas antigas). */
export function plataformaDaConta(conta: { plataforma?: PlataformaConta | null }): PlataformaConta {
  return plataformaValida(conta.plataforma) ? conta.plataforma : 'whatsapp';
}

/** Primeira cor da paleta que nenhuma conta usa. Se todas estiverem em uso, cicla pela paleta. */
export function corParaNovaConta(contas: Conta[]): CorConta {
  const emUso = new Set(contas.map((conta) => conta.cor));
  const livre = PALETA_CORES.find((item) => !emUso.has(item.id));
  if (livre) {
    return livre.id;
  }
  return PALETA_CORES[contas.length % PALETA_CORES.length].id;
}

export function rotuloDaCor(cor: CorConta): string {
  return itemDaCor(cor).rotulo;
}

export function hexDaCor(cor: CorConta): string {
  return itemDaCor(cor).hex;
}

/** Confere se o valor é uma das cores da paleta. Use antes de confiar em dados salvos. */
export function corValida(valor: unknown): valor is CorConta {
  return typeof valor === 'string' && PALETA_CORES.some((item) => item.id === valor);
}

/** Foto que aparece no número: a escolhida pelo usuário, ou a do WhatsApp. Null quando não há nenhuma. */
export function fotoDaConta(conta: Pick<Conta, 'fotoPersonalizada' | 'fotoPerfil'>): string | null {
  return conta.fotoPersonalizada ?? conta.fotoPerfil ?? null;
}

/**
 * Decide se a foto de perfil guardada (WhatsApp ou Instagram) deve ser trocada pela que acabou de ser lida. Só troca
 * quando a foto nova é imagem em data URL (os bytes; endereço de CDN expira e não é guardado), ela é diferente da
 * guardada e o usuário não escolheu foto própria. Leitura que falhou (null ou vazia) nunca apaga a foto guardada.
 */
export function deveTrocarFoto(
  atual: string | null | undefined,
  nova: string | null | undefined,
  personalizada: string | null | undefined
): boolean {
  if (personalizada) {
    return false;
  }
  if (!nova || !nova.startsWith('data:image/')) {
    return false;
  }
  return nova !== atual;
}

/** Lado mínimo, em pixels, de uma foto baixada ou capturada. Menor que isso é placeholder de carregamento ou imagem quebrada. */
export const LADO_MINIMO_FOTO_PX = 32;

/** Foto só serve com os dois lados de pelo menos LADO_MINIMO_FOTO_PX. */
export function fotoTemTamanhoMinimo(largura: number, altura: number): boolean {
  return largura >= LADO_MINIMO_FOTO_PX && altura >= LADO_MINIMO_FOTO_PX;
}

/** Desvio do brilho abaixo do qual a imagem é uma cor só (ou quase): placeholder em branco, cinza ou de uma cor. */
const DESVIO_MINIMO_DO_BRILHO = 4;
/** Quantos pixels, no máximo, entram na conta. Imagem grande é amostrada, para não custar caro. */
const AMOSTRAS_DE_CONTEUDO = 4096;

/**
 * Diz se a imagem não tem conteúdo: o brilho quase não muda de um pixel para outro (placeholder de carregamento, imagem
 * em branco ou de uma cor só). Recebe os pixels em sequência, com `canais` valores por pixel (RGBA ou BGRA; o alfa não
 * entra na conta). Sem pixel nenhum, ou com canais que não dá para ler, também não tem conteúdo.
 */
export function imagemSemConteudo(pixels: ArrayLike<number>, canais: number): boolean {
  if (!Number.isInteger(canais) || canais < 3) {
    return true;
  }
  const total = Math.floor(pixels.length / canais);
  if (total === 0) {
    return true;
  }
  const passo = Math.max(1, Math.floor(total / AMOSTRAS_DE_CONTEUDO));
  let soma = 0;
  let somaDosQuadrados = 0;
  let amostras = 0;
  for (let indice = 0; indice < total; indice += passo) {
    const base = indice * canais;
    const brilho = (pixels[base] + pixels[base + 1] + pixels[base + 2]) / 3;
    soma += brilho;
    somaDosQuadrados += brilho * brilho;
    amostras += 1;
  }
  const media = soma / amostras;
  const variancia = Math.max(0, somaDosQuadrados / amostras - media * media);
  return Math.sqrt(variancia) < DESVIO_MINIMO_DO_BRILHO;
}

/** Cópia das contas na ordem de criação, da mais antiga para a mais nova. */
export function ordenarContas(contas: Conta[]): Conta[] {
  return [...contas].sort((a, b) => Date.parse(a.criadaEm) - Date.parse(b.criadaEm));
}
