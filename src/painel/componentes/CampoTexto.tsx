import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';

export interface CampoTextoProps {
  id: string;
  rotulo: string;
  valor: string;
  onChange: (valor: string) => void;
  multilinha?: boolean;
  tipo?: 'text' | 'password' | 'url';
  maxLength?: number;
  placeholder?: string;
  erro?: string | null;
  ajuda?: string;
  'data-testid'?: string;
  desabilitado?: boolean;
  autoFocus?: boolean;
  onEnter?: () => void;
}

/** Rótulo, campo (linha ou texto longo), ajuda, erro e contador, todos ligados por aria-describedby. */
export function CampoTexto({
  id,
  rotulo,
  valor,
  onChange,
  multilinha = false,
  tipo = 'text',
  maxLength,
  placeholder,
  erro,
  ajuda,
  'data-testid': testId,
  desabilitado = false,
  autoFocus = false,
  onEnter,
}: CampoTextoProps) {
  const idAjuda = `${id}-ajuda`;
  const idErro = `${id}-erro`;
  const idContador = `${id}-contador`;
  const descritores = [
    ajuda ? idAjuda : null,
    erro ? idErro : null,
    maxLength !== undefined ? idContador : null,
  ].filter((descritor): descritor is string => descritor !== null);

  const comum = {
    id,
    value: valor,
    placeholder,
    maxLength,
    disabled: desabilitado,
    autoFocus,
    autoComplete: 'off',
    'aria-invalid': erro ? true : undefined,
    'aria-describedby': descritores.length > 0 ? descritores.join(' ') : undefined,
    'data-testid': testId,
  };

  function aoPressionarTecla(evento: ReactKeyboardEvent<HTMLInputElement>) {
    if (evento.key === 'Enter' && !evento.nativeEvent.isComposing && onEnter) {
      evento.preventDefault();
      onEnter();
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{rotulo}</Label>
      {multilinha ? (
        <Textarea {...comum} rows={4} onChange={(evento) => onChange(evento.target.value)} />
      ) : (
        <Input
          {...comum}
          type={tipo}
          spellCheck={false}
          onChange={(evento) => onChange(evento.target.value)}
          onKeyDown={aoPressionarTecla}
        />
      )}
      {ajuda ? (
        <span id={idAjuda} className="text-[12px] leading-snug text-muted-foreground">
          {ajuda}
        </span>
      ) : null}
      {erro ? (
        <span id={idErro} role="alert" className="text-[12px] leading-snug text-destructive">
          {erro}
        </span>
      ) : null}
      {maxLength !== undefined ? (
        <span id={idContador} className="self-end text-[11px] tabular-nums text-muted-foreground">
          {valor.length}/{maxLength}
        </span>
      ) : null}
    </div>
  );
}
