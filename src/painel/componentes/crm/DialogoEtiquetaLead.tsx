import { useEffect, useRef, useState } from 'react';
import { LIMITE_CATEGORIA } from '../../../core/crm';
import { cn } from '../../lib/utils';
import { resultadoSeguro } from '../../ponte';
import { EstadoErro } from '../Estados';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { CampoTexto } from '../CampoTexto';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { SkeletonLinhas } from './EstadosCrm';
import type { AlvoLead } from './modelo-crm';

type ModoEtiqueta = 'adicionar' | 'remover';

const MODOS: { valor: ModoEtiqueta; rotulo: string }[] = [
  { valor: 'adicionar', rotulo: 'Adicionar' },
  { valor: 'remover', rotulo: 'Remover' },
];

/** Categorias prontas para um clique. O Nexus cria a etiqueta sozinho na primeira vez que ela é usada. */
const CATEGORIAS_RAPIDAS = ['Cliente', 'Potencial cliente'];

interface PropsDialogoEtiquetaLead {
  contaId: string;
  alvo: AlvoLead;
  onFechar(): void;
  onRevisar(etiqueta: string, remover: boolean, nova: boolean): void;
}

/**
 * Etiquetas que podem ser escolhidas: as que faltam no lead (adicionar) ou as que ele já tem (remover).
 * Sem a lista do lead (pedido do menu), mostra todas as etiquetas do projeto.
 */
function opcoesDeEtiqueta(modo: ModoEtiqueta, doProjeto: string[], doLead: string[] | null): string[] {
  const doProjetoLimpo = Array.from(
    new Set(doProjeto.map((etiqueta) => etiqueta.trim()).filter((etiqueta) => etiqueta !== '')),
  );
  if (doLead === null) return doProjetoLimpo;
  if (modo === 'remover') return Array.from(new Set(doLead));
  return doProjetoLimpo.filter((etiqueta) => !doLead.includes(etiqueta));
}

/** Frase que explica por que não há etiqueta para escolher. null quando há opções. */
function avisoSemOpcoes(modo: ModoEtiqueta, totalProjeto: number, opcoes: string[]): string | null {
  if (opcoes.length > 0) return null;
  if (totalProjeto === 0) return 'Este projeto ainda não tem etiquetas.';
  if (modo === 'remover') return 'Este lead não tem etiquetas para remover.';
  return 'Este lead já tem todas as etiquetas do projeto.';
}

/** Escolha de etiqueta para adicionar ou remover. Não grava nada: leva a escolha para a ConfirmarAcao. */
export function DialogoEtiquetaLead({ contaId, alvo, onFechar, onRevisar }: PropsDialogoEtiquetaLead) {
  const [doProjeto, setDoProjeto] = useState<string[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [modo, setModo] = useState<ModoEtiqueta>('adicionar');
  const [escolhida, setEscolhida] = useState('');
  const [nova, setNova] = useState('');
  const avancandoRef = useRef(false);

  useEffect(() => {
    let cancelado = false;
    setCarregando(true);
    setErro(null);
    void resultadoSeguro(window.arthenaZap.crm.etiquetas(contaId)).then((resultado) => {
      if (cancelado) return;
      setCarregando(false);
      if (resultado.ok) setDoProjeto(resultado.dados);
      else setErro(resultado.erro);
    });
    return () => {
      cancelado = true;
    };
  }, [contaId, tentativa]);

  const opcoes = opcoesDeEtiqueta(modo, doProjeto, alvo.etiquetas);
  const aviso = carregando || erro !== null || modo === 'adicionar' ? null : avisoSemOpcoes(modo, doProjeto.length, opcoes);
  const novaLimpa = modo === 'adicionar' ? nova.trim().replace(/\s+/g, ' ') : '';
  const etiquetaFinal = novaLimpa !== '' ? novaLimpa : escolhida;
  const podeContinuar = novaLimpa !== '' || (escolhida !== '' && opcoes.includes(escolhida));
  const rapidas = CATEGORIAS_RAPIDAS.filter(
    (categoria) => !(alvo.etiquetas ?? []).some((existente) => existente.toLowerCase() === categoria.toLowerCase()),
  );

  function trocarModo(proximo: ModoEtiqueta): void {
    setModo(proximo);
    setEscolhida('');
    setNova('');
  }

  function continuar(): void {
    if (!podeContinuar) return;
    avancandoRef.current = true;
    onRevisar(etiquetaFinal, modo === 'remover', novaLimpa !== '');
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
          <DialogTitle>Adicionar ou remover etiqueta</DialogTitle>
          <DialogDescription>Escolha ou crie a categoria de {alvo.leadNome} (cliente, potencial cliente…). Nada é enviado no WhatsApp.</DialogDescription>
        </DialogHeader>
        <div role="group" aria-label="O que fazer com a etiqueta" className="grid grid-cols-2 gap-1 rounded-[var(--radius)] bg-secondary p-1">
          {MODOS.map(({ valor, rotulo }) => (
            <button
              key={valor}
              type="button"
              aria-pressed={modo === valor}
              data-testid={`crm-etiqueta-${valor}`}
              onClick={() => trocarModo(valor)}
              className={cn(
                'h-8 cursor-pointer rounded-[10px] text-[12.5px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                modo === valor
                  ? 'bg-card text-foreground shadow-[0_6px_14px_-8px_rgba(0,0,0,0.7)] ring-1 ring-inset ring-border'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="crm-etiqueta-escolhida">Etiqueta</Label>
          {carregando ? <SkeletonLinhas linhas={1} /> : null}
          {erro !== null ? (
            <EstadoErro mensagem={erro} onTentar={() => setTentativa((numero) => numero + 1)} testidTentar="crm-tentar-etiquetas" />
          ) : null}
          {aviso !== null ? <p className="text-[12.5px] text-muted-foreground">{aviso}</p> : null}
          {modo === 'adicionar' && rapidas.length > 0 ? (
            <div className="flex flex-wrap gap-1.5" data-testid="crm-categorias-rapidas">
              {rapidas.map((categoria) => (
                <button
                  key={categoria}
                  type="button"
                  data-testid={`crm-categoria-${categoria.toLowerCase().replace(/\s+/g, '-')}`}
                  aria-pressed={novaLimpa.toLowerCase() === categoria.toLowerCase()}
                  onClick={() => setNova(categoria)}
                  className={cn(
                    'h-8 cursor-pointer rounded-full border px-3 text-[12.5px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                    novaLimpa.toLowerCase() === categoria.toLowerCase()
                      ? 'border-primary bg-primary/15 text-foreground'
                      : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  {categoria}
                </button>
              ))}
            </div>
          ) : null}
          {!carregando && erro === null && aviso === null && opcoes.length > 0 ? (
            <Select value={escolhida} onValueChange={setEscolhida}>
              <SelectTrigger id="crm-etiqueta-escolhida" data-testid="crm-etiqueta-escolhida">
                <SelectValue placeholder="Escolha a etiqueta" />
              </SelectTrigger>
              <SelectContent>
                {opcoes.map((etiqueta) => (
                  <SelectItem key={etiqueta} value={etiqueta}>
                    {etiqueta}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
        {modo === 'adicionar' ? (
          <CampoTexto
            id="crm-categoria-nova"
            data-testid="crm-categoria-nova"
            rotulo="Nova categoria"
            placeholder="Ex.: Cliente VIP"
            valor={nova}
            maxLength={LIMITE_CATEGORIA}
            onChange={(texto) => {
              setNova(texto);
              if (texto.trim() !== '') setEscolhida('');
            }}
          />
        ) : null}
        <DialogFooter>
          <Button variante="secundario" onClick={onFechar}>
            Cancelar
          </Button>
          <Button variante="primario" disabled={!podeContinuar} onClick={continuar} data-testid="crm-etiqueta-continuar">
            Continuar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
