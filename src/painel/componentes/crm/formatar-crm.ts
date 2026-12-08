import type { NotaCrm } from '../../../core/tipos';
import { formatarDataHora } from '../../../core/formatacao';

/** Limites do texto da nota no CRM. */
export const LIMITE_TEXTO_NOTA_CRM = 2000;
export const LIMITE_TITULO_NOTA_CRM = 80;
/** Quantas notas aparecem antes do "Ver mais". */
export const NOTAS_VISIVEIS_CRM = 3;
/** Notas acima deste tamanho ganham "Ver texto completo". */
export const LIMITE_PREVIA_NOTA_CRM = 160;

const formatadorReal = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** R$ 1.234,56, ou "Sem valor" quando o CRM não informa valor. */
export function formatarValorCrm(valor: number | null): string {
  return valor === null || !Number.isFinite(valor) ? 'Sem valor' : formatadorReal.format(valor);
}

/**
 * Valor digitado no campo do negócio para número. Aceita o jeito brasileiro ("1.234,56", "1.997", "R$ 2.500")
 * e o com ponto decimal ("1234.56"). Ponto seguido de grupos de 3 dígitos, sem vírgula, é milhar: "1.997" é mil
 * novecentos e noventa e sete, não 1,997. Vazio vira null; texto inválido vira NaN.
 */
export function lerValorCrm(texto: string): number | null {
  const limpo = texto.trim().replace(/[R$\s]/g, '');
  if (limpo === '') return null;
  if (limpo.includes(',')) return Number(limpo.replace(/\./g, '').replace(',', '.'));
  if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) return Number(limpo.replace(/\./g, ''));
  return Number(limpo);
}

/** Número para o campo do negócio no padrão brasileiro: 1997 vira "1.997,00". Sem valor, campo vazio. */
export function valorCrmParaCampo(valor: number | null): string {
  if (valor === null || !Number.isFinite(valor)) return '';
  return valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** (11) 91234-5678 ou +55 (11) 1234-5678. Número fora desse padrão aparece como veio. */
export function formatarTelefoneCrm(bruto: string | null): string {
  if (bruto === null || bruto.trim() === '') return 'Sem telefone';
  const semSufixo = bruto.split('@')[0] ?? bruto;
  const digitos = semSufixo.replace(/\D/g, '');
  const comPais = digitos.length >= 12 && digitos.startsWith('55');
  const base = comPais ? digitos.slice(2) : digitos;
  const prefixo = comPais ? '+55 ' : '';
  if (base.length === 11) return `${prefixo}(${base.slice(0, 2)}) ${base.slice(2, 7)}-${base.slice(7)}`;
  if (base.length === 10) return `${prefixo}(${base.slice(0, 2)}) ${base.slice(2, 6)}-${base.slice(6)}`;
  return bruto;
}

/** DD/MM/AAAA HH:mm, ou "Sem data". */
export function formatarDataCrm(iso: string | null): string {
  if (iso === null) return 'Sem data';
  return formatarDataHora(iso) || 'Sem data';
}

/** Notas mais recentes primeiro. Notas sem data vão para o fim. */
export function ordenarNotasCrm(notas: NotaCrm[]): NotaCrm[] {
  const instante = (nota: NotaCrm): number => (nota.criadaEm ? Date.parse(nota.criadaEm) || 0 : 0);
  return [...notas].sort((a, b) => instante(b) - instante(a));
}
