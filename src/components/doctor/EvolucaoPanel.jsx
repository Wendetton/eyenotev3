import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  MODELO, CAMPOS, lerCampos, trocarCampo, camposDoModelo, camposAlterados, textoRefracao, aplicarRefracao,
  organizarGrau, pareceGrau, camposParaIA, aplicarMudancas, partesDoTexto, evolucaoEmHtml, aplicarMedicacao,
} from '../../utils/evolucao';

// Janela da evolução, sobre o seletor de graus. Abre só no aparelho em que foi clicada.
// O texto fica apenas nesta aba (sessionStorage): o banco do Eyenote é aberto, e história
// clínica não pode passar por ele. Usar com key={patient.id}.

const chave = (docId, patientId) => `evolucao:${docId}:${patientId}`;
function lerRascunho(k) {
  try {
    const r = JSON.parse(sessionStorage.getItem(k));
    if (typeof r?.texto === 'string') return { confirmados: [], rx: '', med: '', ...r };
  } catch {}
  return null;
}
export const temRascunho = (docId, patientId) => typeof window !== 'undefined' && !!lerRascunho(chave(docId, patientId));

const LETRA = 'whitespace-pre-wrap break-words px-4 py-2.5 text-base leading-[1.35] font-sans';

// `medicacao` é o texto da medicação prescrita nesta consulta (janela "Medicação"), já pronto para a conduta.
export default function EvolucaoPanel({ docId, patient, documentData, medicacao = '', onClose }) {
  const k = chave(docId, patient.id);
  const [d, setD] = useState(() => lerRascunho(k) || { texto: MODELO, confirmados: [], rx: '', med: '' });
  const [nota, setNota] = useState(null); // { t, ruim, desfazer }
  const [estado, setEstado] = useState(''); // IA: '', 'pronta', 'senha', 'desligada', 'erro'
  const [motivo, setMotivo] = useState('');
  const [entrada, setEntrada] = useState('');
  const [pensando, setPensando] = useState(false);
  const area = useRef(null);
  const cursor = useRef(null); // posição a restaurar depois de mudar o texto por fora
  const naLinhaOculos = useRef(false);
  const grauVisto = useRef('');
  const historico = useRef([]);
  const vivo = useRef(true);
  const atual = useRef(d);
  atual.current = d;

  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  useEffect(() => { try { sessionStorage.setItem(k, JSON.stringify(d)); } catch {} }, [k, d]);
  useLayoutEffect(() => {
    if (cursor.current == null || !area.current) return;
    if (document.activeElement === area.current) area.current.setSelectionRange(cursor.current, cursor.current);
    cursor.current = null;
  }, [d.texto]);

  // Muda o texto por fora da digitação, mantendo o cursor no mesmo ponto do texto.
  const mudar = (texto, extra = {}) => {
    const velho = atual.current.texto;
    if (area.current && texto !== velho) {
      const pos = area.current.selectionStart;
      let i = 0;
      while (i < velho.length && velho[i] === texto[i]) i++;
      cursor.current = pos <= i ? pos : Math.max(i, pos + texto.length - velho.length);
    }
    atual.current = { ...atual.current, texto, ...extra };
    setD(atual.current);
  };
  const desfazerPara = (antes) => () => { mudar(antes.texto, { confirmados: antes.confirmados, rx: antes.rx, med: antes.med }); setNota(null); };

  // O grau do seletor entra sozinho na conduta e acompanha qualquer mudança.
  const rx = useMemo(() => textoRefracao(documentData), [documentData]);
  useEffect(() => {
    const { texto, rx: anterior } = atual.current;
    if (anterior === rx) return;
    const r = aplicarRefracao(texto, anterior, rx);
    mudar(r.texto, { rx });
    if (!r.ok) setNota({ t: 'O grau mudou no EyeNote, mas você editou esse trecho da conduta. Confira o grau.', ruim: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rx]);

  // A medicação impressa também entra sozinha na conduta; reimprimir atualiza o trecho.
  useEffect(() => {
    const { texto, med: anterior } = atual.current;
    if (anterior === medicacao) return;
    const r = aplicarMedicacao(texto, anterior, medicacao);
    mudar(r.texto, { med: medicacao });
    setNota(r.ok
      ? { t: 'Medicação prescrita adicionada à conduta.' }
      : { t: 'Imprimi nova medicação, mas você editou esse trecho da conduta. Pus no fim: confira se algo ficou repetido.', ruim: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [medicacao]);

  /* ---------- Óculos em uso ---------- */
  const conferirOculos = () => {
    const antes = atual.current;
    const valor = lerCampos(antes.texto).oc?.valor;
    if (!valor || valor === grauVisto.current || !pareceGrau(valor)) return;
    grauVisto.current = valor;
    const g = organizarGrau(valor);
    if (!g) {
      // Texto livre ("OD -1 só para longe") fica como o médico escreveu.
      if (!/[A-ZÀ-Ú]{3,}/i.test(valor)) setNota({ t: 'Não entendi o grau dos óculos. Exemplo: -125 -075 180 / -1 -050 170 ad 2', ruim: true });
      return;
    }
    if (g.avisos.length) return setNota({ t: `Confira os óculos: ${g.avisos.join('; ')}.`, ruim: true });
    if (g.texto === valor) return;
    grauVisto.current = g.texto;
    mudar(trocarCampo(antes.texto, 'oc', g.texto));
    setNota({ t: 'Organizei o grau dos óculos.', desfazer: () => { grauVisto.current = valor; desfazerPara(antes)(); } });
  };
  const aoMoverCursor = () => {
    const c = lerCampos(atual.current.texto).oc;
    const pos = area.current.selectionStart;
    const { texto } = atual.current;
    const dentro = !!c && pos >= texto.lastIndexOf('\n', c.ini - 1) + 1 && pos <= (texto.indexOf('\n', c.fim) + 1 || texto.length + 1) - 1;
    if (naLinhaOculos.current && !dentro) conferirOculos();
    naLinhaOculos.current = dentro;
  };
  const aoDigitar = (e) => {
    const texto = e.target.value;
    const { confirmados } = atual.current;
    const novos = camposAlterados(atual.current.texto, texto);
    atual.current = { ...atual.current, texto, confirmados: [...new Set([...confirmados, ...novos])] };
    setD(atual.current);
    if (!pensando) setNota(null);
  };

  /* ---------- IA ---------- */
  const chamar = async (corpo) => {
    const r = await fetch('/api/evolucao', corpo && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (vivo.current && j.estado) { setEstado(j.estado); setMotivo(j.motivo || ''); }
    if (!r.ok) throw new Error(j.erro || 'Não consegui responder agora. Tente de novo.');
    return j;
  };
  useEffect(() => { chamar().catch(() => vivo.current && setEstado('erro')); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const enviar = async (e) => {
    e.preventDefault();
    const pedido = entrada.trim();
    if (!pedido || pensando) return;
    setPensando(true);
    try {
      if (estado === 'senha') {
        await chamar({ senha: pedido });
        if (vivo.current) { setEntrada(''); setNota(null); }
        return;
      }
      conferirOculos();
      setNota({ t: 'Pensando…' });
      const antes = atual.current;
      const campos = camposParaIA(antes.texto, antes.rx);
      const r = await chamar({ pedido, campos, historico: historico.current });
      if (!vivo.current) return;
      const base = atual.current;
      const m = aplicarMudancas(base.texto, campos, r.mudancas, base.rx);
      if (m.aplicados.length) mudar(m.texto, { confirmados: [...new Set([...base.confirmados, ...m.aplicados])] });
      const oc = lerCampos(atual.current.texto).oc?.valor;
      if (m.aplicados.includes('oc')) grauVisto.current = oc;
      historico.current = [...historico.current, { pedido, resposta: r.resposta.slice(0, 2000) }].slice(-4);
      setEntrada('');
      const pulados = m.pulados.length ? ` Não mexi em ${m.pulados.map((id) => CAMPOS[id][0]).join(', ')}, que mudou enquanto eu pensava.` : '';
      setNota({ t: `${r.resposta || 'Pronto.'}${pulados}`, desfazer: m.aplicados.length ? desfazerPara(base) : null });
    } catch (err) {
      if (vivo.current) setNota({ t: err instanceof TypeError ? 'Sem conexão. Seu texto não mudou.' : err.message, ruim: true });
    } finally {
      if (vivo.current) setPensando(false);
    }
  };

  /* ---------- Copiar ---------- */
  const copiar = async () => {
    conferirOculos();
    try {
      const texto = atual.current.texto.trim();
      try {
        // Com negrito nos rótulos, para onde aceitar formatação; texto comum para o resto.
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([evolucaoEmHtml(texto)], { type: 'text/html' }),
          'text/plain': new Blob([texto], { type: 'text/plain' }),
        })]);
      } catch {
        await navigator.clipboard.writeText(texto);
      }
      setNota({ t: 'Copiado. No ProDoctor, clique na evolução e aperte Ctrl+V.' });
    } catch {
      area.current?.focus(); area.current?.select();
      setNota({ t: 'O navegador não deixou copiar. O texto está selecionado: aperte Ctrl+C.', ruim: true });
    }
  };
  const recomecar = () => {
    const antes = atual.current;
    mudar(aplicarMedicacao(aplicarRefracao(MODELO, '', rx).texto, '', medicacao).texto, { confirmados: [], rx, med: medicacao });
    grauVisto.current = '';
    historico.current = [];
    setNota({ t: 'Voltou ao modelo.', desfazer: desfazerPara(antes) });
  };

  /* ---------- Tela ---------- */
  const doModelo = camposDoModelo(d.texto, d.confirmados);
  // Rótulos em negrito de contorno (não muda a largura das letras, então o cursor não desalinha);
  // valores que ainda são do modelo, em cinza.
  const trechos = useMemo(() => partesDoTexto(d.texto).map((p, n) => (
    <span
      key={n}
      className={doModelo.includes(p.id) ? 'text-gray-500' : undefined}
      style={p.negrito ? { WebkitTextStroke: '0.55px currentColor' } : undefined}
    >{p.t}</span>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  )), [d.texto, d.confirmados]);

  return (
    <section aria-label="Evolução" className="absolute inset-x-0 top-0 z-30 flex flex-col max-h-[calc(100dvh-7rem)] bg-white rounded-lg shadow-2xl border border-gray-200 border-t-4 border-t-blue-600">
      <div className="flex items-center justify-between gap-3 pl-4 border-b border-gray-200">
        <h2 className="text-base font-semibold text-gray-800 truncate">Evolução de {patient.name}</h2>
        <div className="flex items-center shrink-0">
          <button type="button" onClick={recomecar} className="min-h-[44px] px-3 text-sm text-gray-600 hover:text-gray-900">Voltar ao modelo</button>
          <button type="button" onClick={onClose} aria-label="Fechar evolução" className="min-h-[44px] min-w-[44px] text-2xl leading-none text-gray-500 hover:text-gray-900">×</button>
        </div>
      </div>

      {/* O texto colorido fica atrás e dá a altura; a caixa de digitação, transparente, vai por cima.
          A janela cresce com o texto e só rola se ele não couber na tela. */}
      <div className="min-h-0 overflow-y-auto focus-within:ring-2 focus-within:ring-inset focus-within:ring-blue-300">
        <div className="relative">
          <div aria-hidden="true" className={`min-h-[18rem] text-gray-900 ${LETRA}`}>{trechos}{'\n'}</div>
          <textarea
            ref={area}
            aria-label="Texto da evolução"
            value={d.texto}
            onChange={aoDigitar}
            onSelect={aoMoverCursor}
            onBlur={() => { if (naLinhaOculos.current) { naLinhaOculos.current = false; conferirOculos(); } }}
            spellCheck={false}
            autoCapitalize="characters"
            className={`absolute inset-0 block w-full h-full resize-none overflow-hidden bg-transparent text-transparent caret-gray-900 border-0 focus:outline-none ${LETRA}`}
          />
        </div>
      </div>

      <p role="status" className={`shrink-0 px-4 pb-1.5 max-h-24 overflow-y-auto text-sm ${nota?.ruim ? 'text-red-700 font-medium' : 'text-gray-600'}`}>
        {nota ? nota.t : estado === 'desligada' ? `A IA ainda não foi ligada. ${motivo}` : estado === 'erro' ? 'Sem conexão com a IA. Você pode digitar normalmente.' : ''}
        {nota?.desfazer && <button type="button" onClick={nota.desfazer} className="ml-2 font-semibold text-blue-700">Desfazer</button>}
      </p>

      <div className="shrink-0 flex items-center gap-2 border-t border-gray-200 pl-4 pr-2 py-1.5">
        {estado === 'pronta' || estado === 'senha' ? (
          <form onSubmit={enviar} className="flex flex-1 min-w-0 items-center">
            <input
              key={estado}
              type={estado === 'senha' ? 'password' : 'text'}
              autoComplete={estado === 'senha' ? 'current-password' : 'off'}
              value={entrada}
              onChange={(e) => setEntrada(e.target.value)}
              maxLength={4000}
              aria-label={estado === 'senha' ? 'Senha da IA' : 'Pedir à IA'}
              placeholder={estado === 'senha' ? 'Senha para usar a IA' : 'Peça à IA: retorno em 6 meses…'}
              className="flex-1 min-w-0 min-h-[44px] bg-transparent text-base text-gray-900 placeholder-gray-500 focus:outline-none"
            />
            <button type="submit" disabled={pensando || !entrada.trim()} className="min-h-[44px] px-3 font-semibold text-blue-700 disabled:text-gray-400">
              {estado === 'senha' ? 'Entrar' : 'Pedir'}
            </button>
          </form>
        ) : <span className="flex-1" />}
        <button type="button" onClick={copiar} className="shrink-0 min-h-[44px] px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-semibold">Copiar evolução</button>
      </div>
    </section>
  );
}
