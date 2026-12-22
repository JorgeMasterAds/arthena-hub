import { useState } from 'react';
import { cn } from '../../../painel/lib/utils';

export interface AvatarContaProps {
  nome: string;
  /** Foto a mostrar (a escolhida pelo usuário ou a do Instagram). Nulo ou vazio: mostra a inicial do nome. */
  foto: string | null;
  className?: string;
}

/**
 * Foto da conta em círculo. Sem foto, ou se a imagem falhar ao carregar, mostra a inicial do nome sobre um fundo neutro.
 * Decorativo: quem usa o avatar já tem o nome em texto ou em aria-label.
 */
export function AvatarConta({ nome, foto, className }: AvatarContaProps) {
  // Guarda a foto que falhou: se chegar outra foto depois, ela é tentada de novo.
  const [fotoFalhou, setFotoFalhou] = useState<string | null>(null);
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-[13px] font-semibold text-foreground',
        className,
      )}
    >
      {foto !== null && foto !== '' && foto !== fotoFalhou ? (
        <img src={foto} alt="" className="size-full object-cover" onError={() => setFotoFalhou(foto)} />
      ) : (
        inicialDoNome(nome)
      )}
    </span>
  );
}

function inicialDoNome(nome: string): string {
  const primeira = Array.from(nome.trim())[0];
  return primeira ? primeira.toUpperCase() : '?';
}
