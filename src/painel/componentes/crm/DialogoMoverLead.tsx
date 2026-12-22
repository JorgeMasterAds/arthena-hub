import { useEffect, useRef, useState } from 'react';
import type { ColunaCrm } from '../../../core/tipos';
import { resultadoSeguro } from '../../ponte';
import { EstadoErro } from '../Estados';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { SkeletonLinhas } from './EstadosCrm';
import type { AlvoLead } from './modelo-crm';

interface PropsDialogoMoverLead {
  contaId: string;
  alvo: AlvoLead;
  /** Orientação mostrada ao abrir, como a de escolher a etapa depois de salvar o projeto. */
  aviso?: string;
  onFechar(): void;
  onRevisar(colunaId: string, colunaNome: string): void;
}

/** Escolha da coluna de destino. Não grava nada: leva a escolha para a ConfirmarAcao. */
export function DialogoMoverLead({ contaId, alvo, aviso, onFechar, onRevisar }: PropsDialogoMoverLead) {
  const [colunas, setColunas] = useState<ColunaCrm[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [escolhida, setEscolhida] = useState('');
  const avancandoRef = useRef(false);

  useEffect(() => {
    let cancelado = false;
    setCarregando(true);
    setErro(null);
    void resultadoSeguro(window.arthenaZap.crm.colunas(contaId)).then((resultado) => {
      if (cancelado) return;
      setCarregando(false);
      if (resultado.ok) setColunas(resultado.dados);
      else setErro(resultado.erro);
    });
    return () => {
      cancelado = true;
    };
  }, [contaId, tentativa]);

  const coluna = colunas.find((item) => item.id === escolhida) ?? null;
  const podeContinuar = coluna !== null && coluna.id !== alvo.colunaId;

  function continuar(): void {
    if (coluna === null || !podeContinuar) return;
    avancandoRef.current = true;
    onRevisar(coluna.id, coluna.nome);
  }

  return (
    <Dialog
      open
      onOpenChange={(aberto) => {
        if (!aberto) onFechar();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(evento) => {
          // Indo para a confirmação, o foco não volta ao botão que abriu este diálogo.
          if (avancandoRef.current) evento.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Mover para coluna</DialogTitle>
          <DialogDescription>Escolha a coluna de destino de {alvo.leadNome}. Nada é enviado no WhatsApp.</DialogDescription>
        </DialogHeader>
        {aviso ? (
          <p role="status" className="text-[12.5px] text-foreground" data-testid="crm-mover-aviso">
            {aviso}
          </p>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="crm-mover-coluna">Coluna de destino</Label>
          {carregando ? <SkeletonLinhas linhas={1} /> : null}
          {erro !== null ? (
            <EstadoErro mensagem={erro} onTentar={() => setTentativa((numero) => numero + 1)} testidTentar="crm-tentar-colunas" />
          ) : null}
          {!carregando && erro === null && colunas.length === 0 ? (
            <p className="text-[12.5px] text-muted-foreground">Este projeto ainda não tem colunas.</p>
          ) : null}
          {!carregando && erro === null && colunas.length > 0 ? (
            <Select value={escolhida} onValueChange={setEscolhida}>
              <SelectTrigger id="crm-mover-coluna" data-testid="crm-mover-coluna">
                <SelectValue placeholder="Escolha a coluna" />
              </SelectTrigger>
              <SelectContent>
                {colunas.map((item) => {
                  const atual = item.id === alvo.colunaId;
                  return (
                    <SelectItem key={item.id} value={item.id} disabled={atual}>
                      {atual ? `${item.nome} (atual)` : item.nome}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          ) : null}
        </div>
        <DialogFooter>
          <Button variante="secundario" onClick={onFechar}>
            Cancelar
          </Button>
          <Button variante="primario" disabled={!podeContinuar} onClick={continuar} data-testid="crm-mover-continuar">
            Continuar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
