import { useEffect, useId, useState } from 'react';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Label } from './ui/label';

export interface ConfirmarAcaoProps {
  aberto: boolean;
  titulo: string;
  descricao: string;
  textoConfirmar: string;
  /** Ação destrutiva: o confirmar fica vermelho e o foco inicial vai para Cancelar. */
  perigoso?: boolean;
  /** Mostra "Permitir sempre para esta IA", sempre desmarcado ao abrir. */
  mostrarPermitirSempre?: boolean;
  /** Ação em andamento: o confirmar mostra spinner e nada fecha o diálogo até terminar. */
  carregando?: boolean;
  onConfirmar(permitirSempre: boolean): void;
  onCancelar(): void;
}

/** Descrições acima deste tamanho são recolhidas, com "Ver mais". */
const LIMITE_DESCRICAO = 160;

/**
 * Pede confirmação antes de escrita externa (CRM, assumir conversa) ou de pedido da IA.
 * Esc, o X e Cancelar fecham sem confirmar. Nada fecha enquanto `carregando` for verdadeiro.
 */
export function ConfirmarAcao({
  aberto,
  titulo,
  descricao,
  textoConfirmar,
  perigoso = false,
  mostrarPermitirSempre = false,
  carregando = false,
  onConfirmar,
  onCancelar,
}: ConfirmarAcaoProps) {
  const idPermitirSempre = useId();
  const [permitirSempre, setPermitirSempre] = useState(false);
  const [descricaoAberta, setDescricaoAberta] = useState(false);

  // Ao fechar, zera as escolhas: "permitir sempre" nunca vale por inércia de um pedido anterior.
  useEffect(() => {
    if (!aberto) {
      setPermitirSempre(false);
      setDescricaoAberta(false);
    }
  }, [aberto]);

  const descricaoLonga = descricao.length > LIMITE_DESCRICAO;
  const recolhida = descricaoLonga && !descricaoAberta;

  function aoMudarAberto(proximo: boolean) {
    if (!proximo && !carregando) onCancelar();
  }

  function aoAbrir(evento: Event) {
    // Assume o foco inicial: em ação perigosa, Cancelar; nas demais, Confirmar.
    evento.preventDefault();
    const raiz = evento.currentTarget as HTMLElement | null;
    raiz?.querySelector<HTMLButtonElement>(`[data-acao="${perigoso ? 'cancelar' : 'confirmar'}"]`)?.focus();
  }

  return (
    <Dialog open={aberto} onOpenChange={aoMudarAberto}>
      <DialogContent data-testid="confirmar-acao" onOpenAutoFocus={aoAbrir}>
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription className={recolhida ? 'line-clamp-4' : undefined}>{descricao}</DialogDescription>
          {descricaoLonga ? (
            <button
              type="button"
              aria-expanded={descricaoAberta}
              onClick={() => setDescricaoAberta((atual) => !atual)}
              className="cursor-pointer self-start rounded-[6px] text-[12.5px] font-medium text-primary-texto underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {descricaoAberta ? 'Ver menos' : 'Ver mais'}
            </button>
          ) : null}
        </DialogHeader>
        {mostrarPermitirSempre ? (
          <div className="flex items-center gap-2.5">
            <Checkbox
              id={idPermitirSempre}
              data-testid="confirmar-sempre"
              checked={permitirSempre}
              disabled={carregando}
              onCheckedChange={(marcado) => setPermitirSempre(marcado === true)}
            />
            <Label htmlFor={idPermitirSempre}>Permitir sempre para esta IA</Label>
          </div>
        ) : null}
        <DialogFooter>
          <Button data-acao="cancelar" data-testid="confirmar-acao-cancelar" variante="secundario" disabled={carregando} onClick={onCancelar}>
            Cancelar
          </Button>
          <Button
            data-acao="confirmar"
            data-testid="confirmar-acao-confirmar"
            variante={perigoso ? 'perigo' : 'primario'}
            carregando={carregando}
            onClick={() => onConfirmar(mostrarPermitirSempre && permitirSempre)}
          >
            {textoConfirmar}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
