import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { avisar } from '../../lib/avisos';
import { cn } from '../../lib/utils';
import { Button, botaoVariantes } from '../ui/button';

interface PropsLinkLead {
  url: string | null;
}

/** Link do lead no Nexus: abre no navegador padrão e pode ser copiado. */
export function LinkLead({ url }: PropsLinkLead) {
  const [copiadoPara, setCopiadoPara] = useState<string | null>(null);

  if (url === null) {
    return <p className="text-[12.5px] text-muted-foreground">Este lead não tem link no Nexus.</p>;
  }

  const endereco: string = url;
  const linkCopiado = copiadoPara === endereco;

  async function copiar(): Promise<void> {
    try {
      await navigator.clipboard.writeText(endereco);
      setCopiadoPara(endereco);
      avisar('sucesso', 'Link copiado.');
    } catch {
      avisar('erro', 'Não consegui copiar o link.');
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <a
        href={endereco}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="crm-lead-abrir"
        className={cn(botaoVariantes({ variante: 'contorno', tamanho: 'pequeno' }), 'no-underline')}
      >
        <ExternalLink className="size-3.5" aria-hidden="true" />
        Abrir no Nexus
      </a>
      <Button variante="secundario" tamanho="pequeno" onClick={() => void copiar()} data-testid="crm-lead-copiar">
        {linkCopiado ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
        {linkCopiado ? 'Link copiado' : 'Copiar link'}
      </Button>
    </div>
  );
}
