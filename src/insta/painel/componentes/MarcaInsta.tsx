import { useId } from 'react';
import { cn } from '../../../painel/lib/utils';

/**
 * Letras "AINS" desenhadas com traços (sem fonte). Cada letra ocupa cerca de 200 px no quadrado 1024 x 1024 e o traço tem 64 px.
 * Os caminhos são o eixo de cada traço; o contorno branco sai dele. Para mudar o desenho, ajustar os caminhos aqui.
 */
const TRACOS_AINS = [
  // A: pernas e travessa
  'M90 630 L120 394 L196 394 L226 630',
  'M101 540 H215',
  // I: travessas e haste
  'M326 394 H462',
  'M394 394 V630',
  'M326 630 H462',
  // N
  'M562 630 V394 L698 630 V394',
  // S
  'M934 452 C934 414 904 394 866 394 C828 394 798 414 798 450 C798 486 828 500 866 512 C904 524 934 538 934 574 C934 610 904 630 866 630 C828 630 798 610 798 576',
];

interface PropsMarcaInsta {
  /** Classes extras. Sem `tamanho`, o padrão é `size-6`. */
  className?: string;
  /** Lado em pixels. Quando omitido, o tamanho vem das classes. */
  tamanho?: number;
  /** Decorativa por padrão: fica fora da leitura de tela. Com `false`, é anunciada como "Arthena Hub". */
  decorativo?: boolean;
}

/** Ícone do Arthena Hub: "AINS" branco sobre o degradê do Instagram. Cores fixas, em todos os temas. */
export function MarcaInsta({ className, tamanho, decorativo = true }: PropsMarcaInsta) {
  const id = useId().replace(/:/g, '');
  const idFundo = `marca-insta-fundo-${id}`;
  return (
    <svg
      viewBox="0 0 1024 1024"
      width={tamanho}
      height={tamanho}
      role={decorativo ? undefined : 'img'}
      aria-hidden={decorativo ? true : undefined}
      aria-label={decorativo ? undefined : 'Arthena Hub'}
      focusable="false"
      className={cn('shrink-0', tamanho === undefined && 'size-6', className)}
    >
      <defs>
        <linearGradient id={idFundo} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#FEDA77" />
          <stop offset="0.25" stopColor="#F58529" />
          <stop offset="0.5" stopColor="#DD2A7B" />
          <stop offset="0.75" stopColor="#8134AF" />
          <stop offset="1" stopColor="#515BD4" />
        </linearGradient>
      </defs>
      <rect width="1024" height="1024" rx="225" fill={`url(#${idFundo})`} />
      <g fill="none" stroke="#FFFFFF" strokeWidth={64} strokeLinecap="round" strokeLinejoin="round">
        {TRACOS_AINS.map((caminho) => (
          <path key={caminho} d={caminho} />
        ))}
      </g>
    </svg>
  );
}
