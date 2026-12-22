import type { SituacaoChipNexus } from '../../../core/tipos';
import { cn } from '../../lib/utils';

/** Ação que o chip pede ao painel: escolher o projeto desta conta, ou abrir as Configurações. */
export type AcaoChipNexus = 'escolher-projeto' | 'abrir-configuracoes';

interface PropsChipNexus {
  situacao: SituacaoChipNexus | null;
  onAcao(acao: AcaoChipNexus): void;
}

const ESTILO_BASE =
  'inline-flex max-w-full items-center gap-1.5 truncate rounded-full px-2.5 py-1 text-[11.5px] leading-none font-medium';

/** Chip de status do Nexus no topo do painel: diz qual projeto a conta usa e o que falta resolver. */
export function ChipNexus({ situacao, onAcao }: PropsChipNexus) {
  if (situacao === null) return null;

  switch (situacao.tipo) {
    case 'projeto':
      return (
        <button
          type="button"
          onClick={() => onAcao('escolher-projeto')}
          data-testid="chip-nexus"
          data-situacao="projeto"
          title={`Este número usa o projeto "${situacao.nome}" do Nexus. Clique para ver todos os projetos ou trocar.`}
          className={cn(ESTILO_BASE, 'cursor-pointer bg-success/12 text-success hover:bg-success/20 transition-colors')}
        >
          Nexus · {situacao.nome}
        </button>
      );
    case 'escolher-projeto':
      return (
        <button
          type="button"
          data-testid="chip-nexus"
          data-situacao="escolher-projeto"
          onClick={() => onAcao('escolher-projeto')}
          className={cn(ESTILO_BASE, 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300')}
        >
          Nexus · escolher projeto
        </button>
      );
    case 'sem-crm':
      return (
        <button
          type="button"
          data-testid="chip-nexus"
          data-situacao="sem-crm"
          onClick={() => onAcao('escolher-projeto')}
          className={cn(ESTILO_BASE, 'bg-secondary text-muted-foreground hover:bg-accent')}
        >
          Nexus · não usado neste número
        </button>
      );
    case 'chave-recusada':
      return (
        <button
          type="button"
          data-testid="chip-nexus"
          data-situacao="chave-recusada"
          onClick={() => onAcao('abrir-configuracoes')}
          className={cn(ESTILO_BASE, 'bg-destructive/12 text-destructive hover:bg-destructive/20')}
        >
          Nexus · chave recusada
        </button>
      );
    case 'desligado':
      return (
        <button
          type="button"
          data-testid="chip-nexus"
          data-situacao="desligado"
          onClick={() => onAcao('abrir-configuracoes')}
          className={cn(ESTILO_BASE, 'bg-secondary text-muted-foreground hover:bg-accent')}
        >
          Nexus desligado
        </button>
      );
  }
}
