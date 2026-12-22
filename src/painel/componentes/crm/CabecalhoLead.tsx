import type { LeadCrm } from '../../../core/tipos';
import { Badge } from '../ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { formatarDataCrm, formatarTelefoneCrm, formatarValorCrm } from './formatar-crm';

interface PropsCabecalhoLead {
  lead: LeadCrm;
}

/** Nome, coluna, telefone, etiquetas, valor e última atualização do lead. */
export function CabecalhoLead({ lead }: PropsCabecalhoLead) {
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex min-w-0 flex-col gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <h2
              data-testid="crm-lead-nome"
              className="line-clamp-2 min-w-0 text-[15px] leading-snug font-semibold tracking-[-0.01em] break-words"
            >
              {lead.nome}
            </h2>
          </TooltipTrigger>
          <TooltipContent>{lead.nome}</TooltipContent>
        </Tooltip>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
          {lead.colunaNome !== null ? (
            <Badge variante="acento" data-testid="crm-lead-coluna" className="max-w-full">
              <span className="min-w-0 truncate">{lead.colunaNome}</span>
            </Badge>
          ) : (
            <Badge variante="neutro" data-testid="crm-lead-coluna">
              Sem coluna
            </Badge>
          )}
          <span data-testid="crm-lead-telefone" className="text-[12.5px] tabular-nums text-muted-foreground">
            {formatarTelefoneCrm(lead.telefone)}
          </span>
        </div>
      </div>
      <div data-testid="crm-lead-etiquetas" className="flex flex-wrap gap-1.5">
        {lead.etiquetas.length > 0 ? (
          lead.etiquetas.map((etiqueta) => (
            <Badge key={etiqueta} variante="neutro" className="max-w-full">
              <span className="min-w-0 truncate">{etiqueta}</span>
            </Badge>
          ))
        ) : (
          <span className="text-[12.5px] text-muted-foreground">Nenhuma etiqueta.</span>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[12.5px]">
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-muted-foreground">Valor</dt>
          <dd data-testid="crm-lead-valor" className="text-[15px] font-semibold tabular-nums">
            {formatarValorCrm(lead.valor)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-muted-foreground">Atualizado em</dt>
          <dd data-testid="crm-lead-atualizado" className="tabular-nums">
            {formatarDataCrm(lead.atualizadoEm)}
          </dd>
        </div>
      </dl>
    </div>
  );
}
