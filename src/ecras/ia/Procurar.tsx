// Separador Plano: procurar um plano em todos os brutos que a IA já viu, desta ou de outras peças, e pô-lo no vídeo.
import { useEffect, useRef, useState } from "react";
import { Botao } from "../base/componentes";
import { brutosImportar, duracao } from "../corte/api";
import { clipsDeVideo } from "../corte/edicao";
import { cadenciaAoImportar } from "../corte/cadencia";
import { duracaoDoLugar, naoSeTroca } from "../corte/noMesmoSitio";
import { alterarProjecto, type TrechoDoBruto } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { taparEAcertar, trocarEAcertar } from "./acertarPlano";
import { iaProcurar, type Achado, type Procura } from "./api";
import { comPlanoNoVideo, jaNoProjecto, trechoBom } from "./juntar";
import { aPartirDe, quantoSeTapa } from "./OutroPlano";
import { notas } from "./planos";
import { Foto } from "./VerBrutos";
import { seOuveFalar } from "./voz";
import "./ia.css";

/** O bocado deste plano achado que enche o lugar: ao meio do que presta. */
function aMeio(a: Achado, bruto_id: string, dura: number): TrechoDoBruto {
  const t = trechoBom(a.plano);
  const inicio_ms = Math.round(Math.max(a.plano.inicio_ms, Math.min(a.plano.fim_ms - dura, (t.inicio_ms + t.fim_ms - dura) / 2)));
  return { bruto_id, inicio_ms, fim_ms: inicio_ms + Math.round(dura) };
}

export function ProcurarPlanos(m: NoMontar) {
  const { projecto, caminho, edicao, clip } = m;
  const [texto, setTexto] = useState("");
  const [r, setR] = useState<(Procura & { de: string }) | null>(null);
  const [aJuntar, setAJuntar] = useState<string | null>(null);
  const [dito, setDito] = useState<{ mau: boolean; texto: string } | null>(null);
  const vistos = projecto.ia.planos.length;
  // Onde o cursor está quando o bruto acaba de entrar, e não quando se carregou.
  const cursor = useRef(clip);
  cursor.current = clip;

  useEffect(() => {
    let vivo = true;
    const espera = setTimeout(() => {
      iaProcurar(texto).then((x) => vivo && setR({ ...x, de: texto })).catch((e) => vivo && setDito({ mau: true, texto: String(e) }));
    }, texto ? 250 : 0);
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [texto, vistos]);

  if (!r || (r.brutos === 0 && !texto)) return null; // ainda não há onde procurar
  // Por cima de quem fala não é preciso encher o lugar todo.
  const chega = clip && clipsDeVideo(projecto).some((c) => c.id === clip.id) && !naoSeTroca(projecto, clip) ? Math.min(duracaoDoLugar(projecto, clip.id), seOuveFalar(projecto, clip) ? quantoSeTapa(projecto)[0] : Infinity) : 0;

  /** `troca`: no lugar deste plano, com a mesma duração; senão, a seguir a ele. */
  const juntar = async (a: Achado, troca: boolean) => {
    setAJuntar(a.plano.id);
    setDito(null);
    try {
      let bruto = jaNoProjecto(projecto, a.bruto);
      if (!bruto) {
        const [i] = await brutosImportar([a.bruto.original.caminho], projecto.peca.id_hub);
        if (!i?.bruto) throw new Error(i?.erro ?? "o vídeo não se leu");
        const novo = i.bruto;
        const depois = await alterarProjecto(caminho, projecto.id, (p) => (jaNoProjecto(p, novo) ? p : cadenciaAoImportar({ ...p, brutos: [...p.brutos, novo] })));
        bruto = depois ? jaNoProjecto(depois, novo) : undefined;
        if (!bruto) throw new Error("o projecto aberto já é outro");
      }
      const { id, nome } = bruto;
      if (clipsDeVideo(projecto).length === 0) {
        setDito({ mau: false, texto: `«${nome}» está nos brutos da peça. O plano entra quando o vídeo for montado.` });
        return;
      }
      const este = clipsDeVideo(projecto).find((c) => c.id === cursor.current?.id);
      if (troca && este) {
        const lugar = duracaoDoLugar(projecto, este.id);
        const avisos = seOuveFalar(projecto, este)
          ? await taparEAcertar(m, este.id, aPartirDe(projecto, este), aMeio(a, id, Math.min(lugar, quantoSeTapa(projecto)[1], a.plano.fim_ms - a.plano.inicio_ms)), a.plano.descricao)
          : await trocarEAcertar(m, este.id, aMeio(a, id, lugar));
        if (!avisos) throw new Error("ele já não está no vídeo, ou o outro é curto demais");
        setDito({ mau: false, texto: ["Troquei a imagem. «Desfazer» volta atrás.", ...avisos].join(" ") });
        return;
      }
      await edicao.editar("Juntar um plano", (p) => comPlanoNoVideo(p, id, trechoBom(a.plano), cursor.current?.id ?? null, crypto.randomUUID()));
      setDito({ mau: false, texto: "Ficou a seguir ao plano onde estavas. «Desfazer» tira-o." });
    } catch (e) {
      setDito({ mau: true, texto: `Não juntei o plano: ${e instanceof Error ? e.message : String(e)}.` });
    } finally {
      setAJuntar(null);
    }
  };

  return (
    <section className="cartao corte-pilha" aria-label="Procurar um plano">
      <div className="corte-pilha-curta">
        <h2>Procurar um plano</h2>
        <span className="mut pequeno">Nos {r.brutos === 1 ? "planos do bruto que a IA já viu" : `${r.brutos} brutos que a IA já viu`}, de todas as peças. Não custa nada.</span>
      </div>
      <div className="corte-campo">
        <input type="search" aria-label="O que procuras" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ex.: pétala de perto" />
      </div>
      {texto.trim().length > 1 && r.de === texto && r.achados.length === 0 && <p className="mut pequeno" role="status">Não há nenhum plano com isso. Tenta uma palavra só.</p>}
      {r.achados.length > 0 && (
        <ul className="ia-planos">
          {r.achados.map((a) => {
            const t = trechoBom(a.plano);
            const nesta = jaNoProjecto(projecto, a.bruto);
            const falta = !nesta && !a.existe;
            return (
              <li key={`${a.bruto.id} ${a.plano.id}`} className="ia-plano ia-achado">
                <Foto b={a.bruto} ms={Math.round((t.inicio_ms + t.fim_ms) / 2)} />
                <span className="corte-pilha-curta">
                  <span className="ia-descricao">{a.plano.descricao}</span>
                  <span className="mut pequeno">{a.bruto.nome}, {duracao(t.inicio_ms)} a {duracao(t.fim_ms)}{nesta ? " · desta peça" : ""}</span>
                  {notas(a.plano).map((n) => <span key={n.texto} className={`ia-nota ${n.tipo}`}>{n.texto}</span>)}
                  {falta ? (
                    <span className="ia-nota aviso">{a.bruto.original.disco ? `Liga o disco «${a.bruto.original.disco}» para o usares` : "O ficheiro já não está onde estava"}</span>
                  ) : (
                    <span><Botao disabled={aJuntar !== null} onClick={() => void juntar(a, false)}>{aJuntar === a.plano.id ? "A pôr…" : "Pôr no vídeo"}</Botao>{" "}
                      {chega > 0 && a.plano.fim_ms - a.plano.inicio_ms >= chega && <Botao disabled={aJuntar !== null} title="No sítio onde está o cursor. O vídeo dura o mesmo, e a voz de quem fala fica" onClick={() => void juntar(a, true)}>Trocar por este</Botao>}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {r.mais > 0 && <p className="mut pequeno">E mais {r.mais}. Junta outra palavra para veres menos.</p>}
      {dito && <p className={dito.mau ? "corte-erro" : "mut pequeno"} role={dito.mau ? "alert" : "status"}>{dito.texto}</p>}
    </section>
  );
}
