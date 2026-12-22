import { ArrowRightLeft, StickyNote, Tag } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '../ui/button';
import type { TipoAcaoCrm } from './modelo-crm';

const ACOES: { tipo: TipoAcaoCrm; rotulo: string; icone: LucideIcon; testid: string }[] = [
  { tipo: 'mover', rotulo: 'Mover para coluna', icone: ArrowRightLeft, testid: 'crm-acao-mover' },
  { tipo: 'etiqueta', rotulo: 'Categoria do contato (cliente, potencial cliente…)', icone: Tag, testid: 'crm-acao-etiqueta' },
  { tipo: 'nota', rotulo: 'Escrever nota no CRM', icone: StickyNote, testid: 'crm-acao-nota' },
];

interface PropsBlocoAcoesLead {
  onAcao(tipo: TipoAcaoCrm): void;
}

/** Atalhos de escrita no CRM. Cada um abre o diálogo de escolha; a gravação só acontece depois da confirmação. */
export function BlocoAcoesLead({ onAcao }: PropsBlocoAcoesLead) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-1">
        <h3 className="text-[13px] font-semibold tracking-[-0.01em]">Ações no CRM</h3>
        <p className="text-[12px] leading-snug text-muted-foreground">Cada ação pede confirmação. Nada é enviado no WhatsApp.</p>
      </div>
      <div className="grid gap-2">
        {ACOES.map(({ tipo, rotulo, icone: Icone, testid }) => (
          <Button
            key={tipo}
            variante="contorno"
            className="w-full justify-start"
            data-testid={testid}
            onClick={() => onAcao(tipo)}
          >
            <Icone className="size-4 text-muted-foreground" aria-hidden="true" />
            {rotulo}
          </Button>
        ))}
      </div>
    </section>
  );
}
