import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';

export interface DialogoConectarProps {
  aberto: boolean;
  titulo: string;
  descricao: string;
  onFechar(): void;
  children: ReactNode;
}

/** Diálogo que abriga o formulário de uma integração. Tem rolagem própria para caber em janelas baixas. */
export function DialogoConectar({ aberto, titulo, descricao, onFechar, children }: DialogoConectarProps) {
  return (
    <Dialog
      open={aberto}
      onOpenChange={(proximo) => {
        if (!proximo) onFechar();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-32px)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{descricao}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
