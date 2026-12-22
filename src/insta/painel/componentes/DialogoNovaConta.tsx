import { useState } from 'react';
import type { FormEvent } from 'react';
import { LIMITE_NOME_CONTA, validarNomeConta } from '../../../core/contas';
import type { ContaInsta, EstadoInsta } from '../../nucleo/tipos';
import { avisar } from '../../../painel/lib/avisos';
import { CampoTexto } from '../../../painel/componentes/CampoTexto';
import { Button } from '../../../painel/componentes/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../../painel/componentes/ui/dialog';
import { resultadoSeguro } from '../ponte';
import { AvatarConta } from './AvatarConta';

const NOME_BASE_CONTA = 'Instagram';

export interface DialogoNovaContaProps {
  aberto: boolean;
  /** Contas já conectadas: o nome sugerido segue a lista. */
  contas: ContaInsta[];
  onFechar: () => void;
  /** Recebe o estado do painel com a conta nova, já ativa. */
  onConectada: (estado: EstadoInsta) => void;
}

/**
 * Diálogo de conta nova do Instagram: nome (opcional) e foto (opcional). Cancelar não cria nada; a conta só
 * existe depois do botão Conectar conta. Depois, o usuário entra na conta na área ao lado.
 */
export function DialogoNovaConta({ aberto, contas, onFechar, onConectada }: DialogoNovaContaProps) {
  const [criando, setCriando] = useState(false);

  return (
    <Dialog
      open={aberto}
      onOpenChange={(proximo) => {
        // Enquanto grava, Esc e o X não fecham o diálogo.
        if (!proximo && !criando) onFechar();
      }}
    >
      <DialogContent>
        {aberto ? (
          <FormularioNovaConta
            contas={contas}
            criando={criando}
            onCriando={setCriando}
            onFechar={onFechar}
            onConectada={onConectada}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface FormularioNovaContaProps {
  contas: ContaInsta[];
  criando: boolean;
  onCriando: (valor: boolean) => void;
  onFechar: () => void;
  onConectada: (estado: EstadoInsta) => void;
}

/** Os campos do diálogo. Monta a cada abertura, então começa sempre com os campos vazios. */
function FormularioNovaConta({ contas, criando, onCriando, onFechar, onConectada }: FormularioNovaContaProps) {
  const nomeSugerido = nomeSugeridoParaConta(contas);
  const [nome, setNome] = useState('');
  const [foto, setFoto] = useState<string | null>(null);
  const [escolhendoFoto, setEscolhendoFoto] = useState(false);
  const [erroNome, setErroNome] = useState<string | null>(null);

  async function escolherFoto() {
    setEscolhendoFoto(true);
    const escolha = await resultadoSeguro(window.arthenaInsta.contas.escolherArquivoFoto());
    setEscolhendoFoto(false);
    if (!escolha.ok) {
      avisar('erro', escolha.erro);
      return;
    }
    // Cancelar o seletor não muda a foto que já estava escolhida.
    if (escolha.dados !== null) setFoto(escolha.dados);
  }

  async function conectar(evento: FormEvent) {
    evento.preventDefault();
    if (criando || escolhendoFoto) return;
    // Nome em branco vale o nome sugerido (Instagram, Instagram 2...).
    const validacao = validarNomeConta(nome.trim() === '' ? nomeSugerido : nome);
    if (!validacao.ok) {
      setErroNome(validacao.erro);
      return;
    }
    onCriando(true);
    const r = await resultadoSeguro(
      window.arthenaInsta.contas.criar({ nome: validacao.nome, fotoPersonalizada: foto ?? undefined }),
    );
    onCriando(false);
    if (r.ok) {
      onConectada(r.dados);
      onFechar();
      avisar('sucesso', 'Conta conectada. Entre na sua conta do Instagram na área ao lado.');
      return;
    }
    if (r.codigo === 'NOME_INVALIDO') setErroNome(r.erro);
    else avisar('erro', r.erro);
  }

  return (
    <form onSubmit={(evento) => void conectar(evento)} className="flex flex-col gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>Conectar conta do Instagram</DialogTitle>
        <DialogDescription>
          Cada conta tem a própria sessão, separada das outras. Depois de conectar, entre na sua conta na área ao lado.
        </DialogDescription>
      </DialogHeader>

      <CampoTexto
        id="nova-conta-nome"
        data-testid="campo-nome-nova-conta"
        rotulo="Nome da conta (opcional)"
        valor={nome}
        placeholder={nomeSugerido}
        maxLength={LIMITE_NOME_CONTA}
        erro={erroNome}
        autoFocus
        desabilitado={criando}
        onChange={(valor) => {
          setNome(valor);
          setErroNome(null);
        }}
      />

      <div className="flex items-center gap-3">
        <AvatarConta
          nome={nome.trim() === '' ? nomeSugerido : nome}
          foto={foto}
          className="size-14 text-[18px]"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            variante="secundario"
            carregando={escolhendoFoto}
            disabled={criando}
            onClick={() => void escolherFoto()}
            data-testid="escolher-foto-nova-conta"
          >
            Escolher foto (opcional)
          </Button>
          {foto !== null ? (
            <Button
              variante="fantasma"
              disabled={criando || escolhendoFoto}
              onClick={() => setFoto(null)}
              data-testid="remover-foto-nova-conta"
            >
              Remover foto
            </Button>
          ) : null}
        </div>
      </div>

      <DialogFooter>
        <Button variante="secundario" disabled={criando} onClick={onFechar} data-testid="cancelar-nova-conta">
          Cancelar
        </Button>
        <Button type="submit" variante="primario" carregando={criando} data-testid="confirmar-nova-conta">
          {criando ? 'Conectando…' : 'Conectar conta'}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Nome sugerido para a conta nova: Instagram, depois Instagram 2, Instagram 3, sem repetir. */
function nomeSugeridoParaConta(contas: ContaInsta[]): string {
  const emUso = new Set(contas.map((conta) => conta.nome.trim().toLowerCase()));
  if (!emUso.has(NOME_BASE_CONTA.toLowerCase())) return NOME_BASE_CONTA;
  let numero = 2;
  while (emUso.has(`${NOME_BASE_CONTA} ${numero}`.toLowerCase())) numero += 1;
  return `${NOME_BASE_CONTA} ${numero}`;
}
