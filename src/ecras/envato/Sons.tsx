// Envato · Os efeitos e as vozes que já estão no vídeo: volume, sítio e tirar. Só aparece quando há algum.
import { Botao, Cartao } from "../base/componentes";
import { duracao } from "../corte/api";
import { Regua } from "../corte/Musica";
import type { SomSolto } from "../corte/projecto";
import { cursorDoVisor, moverCursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { nomeDaOrigem, semExtensao } from "../ritmo/ritmo";
import { ondeCai, ondeToca } from "./entrar";
import "./envato.css";

export function EfeitosEVozes({ projecto, alterar, edicao, clip }: NoMontar) {
  const sons = projecto.sons ?? [];
  if (sons.length === 0) return null;
  const mudar = (id: string, m: Partial<SomSolto>) => (p: typeof projecto) => ({ ...p, sons: p.sons.map((s) => (s.id === id ? { ...s, ...m } : s)) });
  const porNoCursor = (s: SomSolto) => {
    const c = cursorDoVisor();
    const onde = ondeCai(projecto, c?.projecto_id === projecto.id ? c.t_ms : null, clip, s.duracao_ms);
    if (onde) void edicao.editar(`Mudar de sítio: ${semExtensao(s.nome)}`, mudar(s.id, onde));
  };
  return (
    <Cartao titulo="Efeitos e vozes" contagem={sons.length}>
      <ul className="envato-itens">
        {sons.map((s) => {
          const onde = ondeToca(projecto, s);
          const nome = semExtensao(s.nome);
          return (
            <li key={s.id} className="envato-item">
              <div className="corte-pilha-curta cresce">
                <span className="corte-nome" title={s.caminho}>{nome}</span>
                <span className="mut pequeno">
                  {[s.tipo === "voz" ? "Voz" : "Efeito", duracao(s.duracao_ms), nomeDaOrigem(s.origem), s.feito_com_ia && "feito com IA"].filter(Boolean).join(" · ")}
                </span>
                <span className="mut pequeno">{s.licenca ? `Licença ${s.licenca}${s.certificado ? ", com certificado" : ""}` : "Sem licença escrita"}</span>
              </div>
              {onde === null && <p className="corte-aviso">O plano onde estava saiu do vídeo: não toca. Põe-no noutro sítio.</p>}
              <Regua rotulo="Volume" valor={s.volume_db} min={-20} max={6} passo={1} texto={(v) => (v === 0 ? "como está" : `${Math.abs(v)} dB ${v > 0 ? "mais alto" : "mais baixo"}`)} onMudar={(volume_db) => alterar(mudar(s.id, { volume_db }))} />
              <div className="corte-linha">
                {onde !== null && <Botao title="Leva o vídeo até aqui" onClick={() => moverCursorDoVisor(onde)}>Aos {duracao(onde)}</Botao>}
                <Botao title="Passa a tocar onde está o cursor do vídeo" onClick={() => porNoCursor(s)}>Pôr no cursor</Botao>
                <Botao variante="fantasma" aria-label={`Tirar ${nome}`} onClick={() => void edicao.editar(`Tirar: ${nome}`, (p) => ({ ...p, sons: p.sons.filter((x) => x.id !== s.id) }))}>Tirar</Botao>
              </div>
            </li>
          );
        })}
      </ul>
    </Cartao>
  );
}
