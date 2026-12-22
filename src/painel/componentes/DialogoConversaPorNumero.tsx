import { useState } from 'react';
import type { FormEvent } from 'react';
import { montarLinkConversa } from '../../core/abrir-conversa';
import { plataformaDaConta } from '../../core/contas';
import type { Conta, ContaId } from '../../core/tipos';
import { avisar } from '../lib/avisos';
import { resultadoSeguro } from '../ponte';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Textarea } from './ui/textarea';

export interface DialogoConversaPorNumeroProps {
  aberto: boolean;
  contas: Conta[];
  contaAtivaId: ContaId | null;
  onFechar: () => void;
}

/** A conversa por número só existe no WhatsApp: Instagram e Telegram ficam de fora. Conta sem plataforma válida é do WhatsApp (contas antigas). */
function contasDoWhatsapp(contas: Conta[]): Conta[] {
  return contas.filter((conta) => plataformaDaConta(conta) === 'whatsapp');
}

/**
 * Diálogo "Nova conversa por número": escolhe a conta do WhatsApp, digita o número com DDD e, se quiser, a mensagem.
 * O processo principal abre a conversa com o texto na caixa. Nada é enviado daqui.
 */
export function DialogoConversaPorNumero({ aberto, contas, contaAtivaId, onFechar }: DialogoConversaPorNumeroProps) {
  const [abrindo, setAbrindo] = useState(false);

  return (
    <Dialog
      open={aberto}
      onOpenChange={(proximo) => {
        if (!proximo && !abrindo) onFechar();
      }}
    >
      <DialogContent>
        {aberto ? (
          <FormularioConversaPorNumero
            contas={contasDoWhatsapp(contas)}
            contaAtivaId={contaAtivaId}
            abrindo={abrindo}
            onAbrindo={setAbrindo}
            onFechar={onFechar}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface FormularioConversaPorNumeroProps {
  contas: Conta[];
  contaAtivaId: ContaId | null;
  abrindo: boolean;
  onAbrindo: (valor: boolean) => void;
  onFechar: () => void;
}

function FormularioConversaPorNumero({ contas, contaAtivaId, abrindo, onAbrindo, onFechar }: FormularioConversaPorNumeroProps) {
  // Começa pela conta ativa quando ela é do WhatsApp; senão, pela primeira do WhatsApp.
  const [contaId, setContaId] = useState<ContaId>(
    () => contas.find((conta) => conta.id === contaAtivaId)?.id ?? contas[0]?.id ?? '',
  );
  const [numero, setNumero] = useState('');
  const [texto, setTexto] = useState('');
  // O erro do número aparece quando o usuário sai do campo ou tenta abrir; depois acompanha a digitação.
  const [mostrarErroNumero, setMostrarErroNumero] = useState(false);
  const [erroDoApp, setErroDoApp] = useState<string | null>(null);

  const validacao = montarLinkConversa({ numero, texto });
  const erroNumero = mostrarErroNumero && !validacao.ok ? validacao.erro : null;
  const semContaWhatsapp = contas.length === 0;

  async function abrir(evento: FormEvent) {
    evento.preventDefault();
    if (abrindo) return;
    setMostrarErroNumero(true);
    setErroDoApp(null);
    if (!validacao.ok || contaId === '') return;
    onAbrindo(true);
    const r = await resultadoSeguro(window.arthenaZap.conversas.abrirPorNumero({ contaId, numero, texto }));
    onAbrindo(false);
    if (r.ok) {
      onFechar();
      avisar(
        'sucesso',
        texto.trim() === ''
          ? 'Conversa aberta no WhatsApp.'
          : 'Conversa aberta. A mensagem está na caixa: confira e aperte Enter para enviar.',
      );
      return;
    }
    setErroDoApp(r.erro);
  }

  return (
    <form onSubmit={(evento) => void abrir(evento)} className="flex flex-col gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>Nova conversa por número</DialogTitle>
        <DialogDescription>
          Abre o WhatsApp da conta direto na conversa com o número. Quem envia a mensagem é você.
        </DialogDescription>
      </DialogHeader>

      {semContaWhatsapp ? (
        <p role="status" className="text-[12.5px] leading-snug text-muted-foreground">
          Conecte um número do WhatsApp para abrir uma conversa.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="conversa-conta">Conta</Label>
            <Select value={contaId} onValueChange={setContaId} disabled={abrindo}>
              <SelectTrigger id="conversa-conta" data-testid="conversa-conta">
                <SelectValue placeholder="Escolha a conta" />
              </SelectTrigger>
              <SelectContent>
                {contas.map((conta) => (
                  <SelectItem key={conta.id} value={conta.id}>
                    {conta.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="conversa-numero">Número com DDD</Label>
            <Input
              id="conversa-numero"
              data-testid="conversa-numero"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              spellCheck={false}
              placeholder="(11) 99999-0000"
              value={numero}
              disabled={abrindo}
              autoFocus
              aria-invalid={erroNumero ? true : undefined}
              aria-describedby={erroNumero ? 'conversa-numero-erro' : undefined}
              onChange={(evento) => {
                setNumero(evento.target.value);
                setErroDoApp(null);
              }}
              onBlur={() => {
                if (numero.trim() !== '') setMostrarErroNumero(true);
              }}
            />
            {erroNumero ? (
              <span
                id="conversa-numero-erro"
                role="alert"
                data-testid="conversa-numero-erro"
                className="text-[12px] leading-snug text-destructive"
              >
                {erroNumero}
              </span>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="conversa-texto">Mensagem (opcional)</Label>
            <Textarea
              id="conversa-texto"
              data-testid="conversa-texto"
              rows={3}
              placeholder="Se preencher, o texto já fica escrito na caixa do WhatsApp"
              value={texto}
              disabled={abrindo}
              onChange={(evento) => {
                setTexto(evento.target.value);
                setErroDoApp(null);
              }}
            />
          </div>
        </>
      )}

      {erroDoApp ? (
        <p
          role="alert"
          data-testid="conversa-erro"
          className="rounded-[var(--radius)] border border-border bg-destructive/8 px-3 py-2.5 text-[12.5px] text-destructive"
        >
          {erroDoApp}
        </p>
      ) : null}

      <DialogFooter>
        <Button variante="secundario" disabled={abrindo} onClick={onFechar} data-testid="cancelar-conversa-numero">
          Cancelar
        </Button>
        <Button
          type="submit"
          variante="primario"
          carregando={abrindo}
          disabled={semContaWhatsapp}
          data-testid="confirmar-conversa-numero"
        >
          {abrindo ? 'Abrindo…' : 'Abrir conversa'}
        </Button>
      </DialogFooter>
    </form>
  );
}
