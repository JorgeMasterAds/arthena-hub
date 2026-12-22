import { useEffect, useRef, useState } from 'react';
import type { ModeloNota } from '../../../core/tipos';
import { resultadoSeguro } from '../../ponte';
import { CampoTexto } from '../CampoTexto';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { LIMITE_TEXTO_NOTA_CRM, LIMITE_TITULO_NOTA_CRM } from './formatar-crm';
import type { AlvoLead } from './modelo-crm';

interface PropsDialogoNotaLead {
  alvo: AlvoLead;
  onFechar(): void;
  onRevisar(texto: string, titulo: string | null): void;
}

/** Texto e título opcional da nota. A validação aparece ao continuar; a gravação só vem depois da confirmação. */
export function DialogoNotaLead({ alvo, onFechar, onRevisar }: PropsDialogoNotaLead) {
  const [texto, setTexto] = useState('');
  const [titulo, setTitulo] = useState('');
  const [tentou, setTentou] = useState(false);
  const avancandoRef = useRef(false);

  const [modelos, setModelos] = useState<ModeloNota[]>([]);
  const textoLimpo = texto.trim();
  const erroTexto = tentou && textoLimpo === '' ? 'Escreva o texto da nota antes de continuar.' : null;

  // Os modelos de nota são atalhos: escolher um preenche o texto e o título. Nada é gravado aqui.
  useEffect(() => {
    let cancelado = false;
    void resultadoSeguro(window.arthenaZap.modelosNota.listar()).then((resultado) => {
      if (!cancelado && resultado.ok) setModelos(resultado.dados);
    });
    return () => {
      cancelado = true;
    };
  }, []);

  function continuar(): void {
    setTentou(true);
    if (textoLimpo === '') return;
    const tituloLimpo = titulo.trim();
    avancandoRef.current = true;
    onRevisar(textoLimpo, tituloLimpo === '' ? null : tituloLimpo);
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
          if (avancandoRef.current) evento.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Escrever nota no CRM</DialogTitle>
          <DialogDescription>A nota fica registrada no lead {alvo.leadNome}. Nada é enviado no WhatsApp.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {modelos.length > 0 ? (
            <div className="flex flex-col gap-1.5" data-testid="crm-nota-modelos">
              <span className="text-[12.5px] text-muted-foreground">Modelos de nota</span>
              <div className="flex flex-wrap gap-1.5">
                {modelos.map((modelo) => (
                  <button
                    key={modelo.id}
                    type="button"
                    onClick={() => {
                      setTexto(modelo.texto);
                      setTitulo(modelo.titulo);
                    }}
                    className="h-7 cursor-pointer rounded-full border border-border px-3 text-[12px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {modelo.titulo}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <CampoTexto
            id="crm-nota-texto"
            data-testid="crm-nota-texto"
            rotulo="Texto da nota"
            multilinha
            placeholder="Escreva a observação sobre este lead"
            maxLength={LIMITE_TEXTO_NOTA_CRM}
            valor={texto}
            onChange={setTexto}
            erro={erroTexto}
          />
          <CampoTexto
            id="crm-nota-titulo"
            data-testid="crm-nota-titulo"
            rotulo="Título (opcional)"
            placeholder="Ex.: Retorno sobre o preço"
            maxLength={LIMITE_TITULO_NOTA_CRM}
            valor={titulo}
            onChange={setTitulo}
          />
        </div>
        <DialogFooter>
          <Button variante="secundario" onClick={onFechar}>
            Cancelar
          </Button>
          <Button variante="primario" onClick={continuar} data-testid="crm-nota-continuar">
            Continuar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
