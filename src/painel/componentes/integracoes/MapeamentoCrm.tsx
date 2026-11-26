import { ArrowLeft, RotateCcw } from 'lucide-react';
import type { MapaCrm, OperacaoCrm } from '../../../core/tipos';
import { CampoTexto } from '../CampoTexto';
import { Button } from '../ui/button';
import { OPERACOES_CRM } from './crm-preset';

export interface MapeamentoCrmProps {
  mapa: MapaCrm;
  /** Depois de uma tentativa de salvar, operação sem ferramenta aparece com o aviso em vermelho. */
  mostrarFaltas: boolean;
  onFerramenta(operacao: OperacaoCrm, ferramenta: string): void;
  onArgumento(operacao: OperacaoCrm, campo: string, argumento: string): void;
  onRestaurar(): void;
  onVoltar(): void;
}

/** Mapeamento: para cada uma das operações, a ferramenta do servidor e o argumento que recebe cada campo. */
export function MapeamentoCrm({
  mapa,
  mostrarFaltas,
  onFerramenta,
  onArgumento,
  onRestaurar,
  onVoltar,
}: MapeamentoCrmProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Button
          variante="fantasma"
          tamanho="pequeno"
          className="self-start"
          data-testid="crm-mapeamento-voltar"
          onClick={onVoltar}
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Voltar ao formulário
        </Button>
        <p className="text-[12px] leading-relaxed text-muted-foreground">
          Diga qual ferramenta do servidor faz cada ação e qual argumento recebe cada campo. O preset Nexus Metrics já vem
          preenchido.
        </p>
      </div>

      {OPERACOES_CRM.map((item) => {
        const entrada = mapa[item.operacao];
        return (
          <section
            key={item.operacao}
            data-testid={`crm-mapeamento-${item.operacao}`}
            aria-labelledby={`crm-mapa-${item.operacao}-titulo`}
            className="flex flex-col gap-3 border-t border-border pt-3"
          >
            <div className="flex flex-col gap-0.5">
              <h4 id={`crm-mapa-${item.operacao}-titulo`} className="text-[13px] font-semibold">
                {item.rotulo}
              </h4>
              <p className="text-[12px] leading-snug text-muted-foreground">{item.descricao}</p>
            </div>
            <CampoTexto
              id={`crm-mapa-${item.operacao}-ferramenta`}
              data-testid={`crm-mapa-${item.operacao}-ferramenta`}
              rotulo="Ferramenta do servidor"
              placeholder="Nome da ferramenta"
              valor={entrada.ferramenta}
              onChange={(valor) => onFerramenta(item.operacao, valor)}
              erro={mostrarFaltas && entrada.ferramenta.trim() === '' ? 'Informe a ferramenta desta ação.' : null}
            />
            {item.campos.map((campo) => (
              <CampoTexto
                key={campo.chave}
                id={`crm-mapa-${item.operacao}-${campo.chave}`}
                data-testid={`crm-mapa-${item.operacao}-${campo.chave}`}
                rotulo={`Argumento para ${campo.rotulo}`}
                placeholder="Nome do argumento"
                valor={entrada.argumentos[campo.chave] ?? ''}
                onChange={(valor) => onArgumento(item.operacao, campo.chave, valor)}
              />
            ))}
          </section>
        );
      })}

      <Button
        variante="contorno"
        tamanho="pequeno"
        className="self-start"
        data-testid="crm-restaurar-nexus"
        onClick={onRestaurar}
      >
        <RotateCcw className="size-3.5" aria-hidden="true" />
        Restaurar preset Nexus Metrics
      </Button>
    </div>
  );
}
