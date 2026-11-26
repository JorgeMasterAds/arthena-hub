import type { LucideIcon } from 'lucide-react';
import { cn } from '../lib/utils';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs';

export interface ItemAba {
  id: string;
  rotulo: string;
  testid: string;
  /** Ícone acima do rótulo. Com seis abas, o texto sozinho não cabe em 360px. */
  icone?: LucideIcon;
}

export interface AbasSecaoProps {
  itens: ItemAba[];
  ativa: string;
  onMudar: (id: string) => void;
  rotuloGrupo: string;
}

/**
 * Abas de seção em pílula. A pílula ativa desliza por transform entre as abas, com larguras iguais.
 * Setas, Home e End funcionam pelo Radix Tabs.
 */
export function AbasSecao({ itens, ativa, onMudar, rotuloGrupo }: AbasSecaoProps) {
  const indice = Math.max(0, itens.findIndex((item) => item.id === ativa));
  return (
    <Tabs value={ativa} onValueChange={onMudar}>
      <TabsList aria-label={rotuloGrupo} className="p-1">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-1 left-1 rounded-full bg-primary shadow-[0_10px_22px_-12px_var(--brilho)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          style={{ width: `calc((100% - 8px) / ${itens.length})`, transform: `translate3d(${indice * 100}%, 0, 0)` }}
        />
        {itens.map((item) => {
          const Icone = item.icone;
          return (
            <TabsTrigger
              key={item.id}
              value={item.id}
              data-testid={item.testid}
              id={`aba-${item.id}`}
              aria-controls={`painel-${item.id}`}
              onClick={() => onMudar(item.id)}
              className={cn(
                'flex-1 data-[state=active]:text-primary-foreground',
                Icone && 'h-auto flex-col gap-0.5 px-0 py-1.5 text-[10px] leading-none',
              )}
            >
              {Icone ? <Icone className="size-4" aria-hidden="true" /> : null}
              {item.rotulo}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
