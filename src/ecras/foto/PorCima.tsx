// O que se desenha por cima da imagem: pegas, linhas de encaixe, guias, grelha, caminhos, pontos e o rasto do gesto. Tudo em
// coordenadas do ecrã (`px` multiplica pela aproximação); nada disto sai na imagem.
import type { ReactNode } from "react";
import { CATALOGO, type Ferramenta } from "./catalogo";
import { desenho, type Caminho } from "./caminhos";
import { aplicar, CANTOS, cantos, meioDe, meioDoLado, PEGAS, type Matriz, type Pega, type Ponto, type Quadro } from "./geometria";
import { cantosDoRecorte, type Mesa } from "./mesa";
import type { Documento, Limites } from "./tipos";

/** O que se desenha enquanto o gesto dura. */
export interface Vivo {
  matriz?: Matriz;
  caixa?: Limites | null;
  /** Um rasto de pincel (`grosso`) ou o contorno de um laço. */
  pontos?: number[][];
  grosso?: boolean;
  de?: Ponto;
  ate?: Ponto;
  forma?: "rect" | "elipse" | "linha" | "caminho";
  desenho?: string;
  /** Quanto se arrastou o contorno da selecção. */
  desvio?: Ponto;
  x?: number[];
  y?: number[];
}
const DIRECCAO: Record<Pega, string> = { ce: "nwse", bd: "nwse", cd: "nesw", be: "nesw", c: "ns", b: "ns", e: "ew", d: "ew" };

export function PorCima({ doc, mesa, zoom, vivo, caixa, ferramenta, cursor, ponta, origem, rascunho, caminho, nos, pontosMedidos, contados }: {
  doc: Documento; mesa: Mesa; zoom: number; vivo: Vivo | null; caixa: Limites | null; ferramenta: Ferramenta; cursor: Ponto | null; ponta: number;
  origem: Ponto | null; rascunho: Ponto[]; caminho: Caminho | null; nos: [number, number][]; pontosMedidos: Ponto[]; contados: Ponto[];
}) {
  const { largura, altura } = doc;
  const px = (v: number) => v * zoom;
  const pts = (l: number[][]) => l.map(([x, y]) => `${px(x)},${px(y)}`).join(" ");
  const pega = (k: Pega, [x, y]: Ponto, lado = 6) => <rect key={k} data-pega={k} className="foto-pega" style={{ cursor: `${DIRECCAO[k]}-resize` }} x={px(x) - lado} y={px(y) - lado} width={lado * 2} height={lado * 2} rx={3} />;
  const quadro = (q: Quadro, dentro: boolean, rodar: boolean) => {
    const meio = meioDoLado(q, "c");
    const c = meioDe(q);
    const d = Math.hypot(px(meio[0] - c[0]), px(meio[1] - c[1])) || 1;
    const [ux, uy] = [px(meio[0] - c[0]) / d, px(meio[1] - c[1]) / d];
    return (
      <>
        <polygon points={pts(q)} data-pega={dentro ? "dentro" : undefined} className={`foto-caixa ${dentro ? "foto-dentro" : ""}`} />
        {rodar && <circle data-pega="rodar" className="foto-pega pega-rodar" cx={px(meio[0]) + ux * 24} cy={px(meio[1]) + uy * 24} r={7} />}
        {PEGAS.map((k) => pega(k, meioDoLado(q, k)))}
      </>
    );
  };
  const mostrada = vivo?.matriz ? vivo.caixa : caixa;
  const t = mesa.transformar;
  const espera = mesa.recorte || mesa.perspectiva || t;
  const cruz = ([x, y]: Ponto, r = 7) => `M${px(x) - r} ${px(y)}h${r * 2}M${px(x)} ${px(y) - r}v${r * 2}`;

  const pinos = mesa.accao?.valores.pins as { dst: Ponto }[] | undefined;
  let sobre: ReactNode = null;
  if (mesa.recorte) {
    const q = cantosDoRecorte(mesa.recorte);
    const [x, y, l, a] = mesa.recorte.caixa;
    const g = mesa.valores.recortar?.grelha ?? "tercos";
    const em = (v: number[]) => v.map((k) => `M${px(x + l * k)} ${px(y)}v${px(a)}M${px(x)} ${px(y + a * k)}h${px(l)}`).join("");
    const linhas = g === "tercos" ? em([1 / 3, 2 / 3]) : g === "grelha" ? em(Array.from({ length: 9 }, (_, i) => (i + 1) / 10)) : g === "ouro" ? em([0.382, 0.618]) : g === "diagonais" ? `M${px(x)} ${px(y)}l${px(l)} ${px(a)}M${px(x + l)} ${px(y)}l${-px(l)} ${px(a)}` : "";
    sobre = (
      <>
        <path className="foto-sombra" fillRule="evenodd" d={`M-9999-9999H${px(largura) + 9999}V${px(altura) + 9999}H-9999Z M${pts(q).replaceAll(" ", "L")}Z`} />
        <g transform={`rotate(${mesa.recorte.angulo} ${px(x + l / 2)} ${px(y + a / 2)})`}><path className="foto-tercos" d={linhas} /></g>
        {quadro(q, true, true)}
      </>
    );
  } else if (mesa.perspectiva) {
    sobre = <><polygon points={pts(mesa.perspectiva)} data-pega="dentro" className="foto-caixa foto-dentro" />{CANTOS.map((k, i) => pega(k, mesa.perspectiva![i], 7))}</>;
  } else if (t?.malha) {
    const m = t.malha;
    const curva = (a: number, b: number, c: number, d: number) => `M${pts([m[a]])}C${pts([m[b], m[c], m[d]])}`;
    sobre = (
      <>
        <path className="foto-caixa" d={[0, 1, 2, 3].map((i) => curva(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 3) + curva(i, i + 4, i + 8, i + 12)).join("")} />
        {m.map(([x, y], i) => <circle key={i} data-malha={i} className="foto-pega foto-no" cx={px(x)} cy={px(y)} r={(i % 4) % 3 === 0 && Math.floor(i / 4) % 3 === 0 ? 6 : 4.5} />)}
      </>
    );
  } else if (pinos) {
    sobre = pinos.map(({ dst }, i) => <circle key={i} data-pino={i} className="foto-pega foto-pino" cx={px(dst[0])} cy={px(dst[1])} r={6.5} />);
  } else if (t) sobre = quadro(t.quadro, true, true);

  const linhaDoCaminho = caminho && desenho(caminho, zoom);
  return (
    <svg className="foto-por-cima" width={px(largura)} height={px(altura)} aria-hidden="true">
      {mesa.grelha && <path className="foto-grelha" d={[...Array.from({ length: Math.floor(largura / mesa.passoDaGrelha) }, (_, i) => `M${px((i + 1) * mesa.passoDaGrelha)} 0V${px(altura)}`), ...Array.from({ length: Math.floor(altura / mesa.passoDaGrelha) }, (_, i) => `M0 ${px((i + 1) * mesa.passoDaGrelha)}H${px(largura)}`)].join("")} />}
      {mesa.guias && <path className="foto-guia" d={[...doc.guias.v.map((x) => `M${px(x)}-9999V${px(altura) + 9999}`), ...doc.guias.h.map((y) => `M-9999 ${px(y)}H${px(largura) + 9999}`)].join("")} />}
      {doc.simetria && ["pincel", "lapis", "borracha"].includes(ferramenta) && <path className="foto-guia" d={(doc.simetria.mode !== "horizontal" ? `M${px(doc.simetria.center[0])} 0V${px(altura)}` : "") + (doc.simetria.mode !== "vertical" ? `M0 ${px(doc.simetria.center[1])}H${px(largura)}` : "")} />}
      {doc.camadas.filter((c) => c.prancheta && c.visivel).map((c) => <text key={c.id} className="foto-nome-prancheta" x={px(c.prancheta![0])} y={px(c.prancheta![1]) - 6}>{c.nome}</text>)}

      {mostrada && !espera && (
        <>
          <polygon points={CANTOS.map((k) => aplicar(vivo?.matriz ?? [1, 0, 0, 1, 0, 0], cantos(mostrada)[k]).map(px).join(",")).join(" ")} className="foto-caixa" />
          {!vivo && PEGAS.map((k) => pega(k, cantos(mostrada)[k]))}
          {!vivo && <circle data-pega="rodar" className="foto-pega pega-rodar" cx={px(mostrada[0] + mostrada[2] / 2)} cy={px(mostrada[1]) - 24} r={7} />}
        </>
      )}
      {sobre}
      {(vivo?.x?.length || vivo?.y?.length) ? <path className="foto-meio" d={[...(vivo.x ?? []).map((x) => `M${px(x)} 0V${px(altura)}`), ...(vivo.y ?? []).map((y) => `M0 ${px(y)}H${px(largura)}`)].join("")} /> : null}

      {linhaDoCaminho && <><path className="foto-tracado-fora" d={linhaDoCaminho} /><path className="foto-tracado" d={linhaDoCaminho} /></>}
      {caminho?.subpaths.map((s, i) => s.knots.map((k, j) => {
        const sim = nos.some(([a, b]) => a === i && b === j);
        return (
          <g key={`${i}.${j}`}>
            {sim && (["in", "out"] as const).map((l) => (k[l][0] !== k.anchor[0] || k[l][1] !== k.anchor[1]) && <g key={l}><line className="foto-manipulo" x1={px(k.anchor[0])} y1={px(k.anchor[1])} x2={px(k[l][0])} y2={px(k[l][1])} /><circle className="foto-pega foto-no" cx={px(k[l][0])} cy={px(k[l][1])} r={4} /></g>)}
            <rect className={`foto-ancora ${sim ? "escolhida" : ""}`} x={px(k.anchor[0]) - 4} y={px(k.anchor[1]) - 4} width={8} height={8} />
          </g>
        );
      }))}
      {rascunho.length > 0 && <><polyline className="foto-laco" points={pts(cursor ? [...rascunho, cursor] : rascunho)} />{rascunho.length > 2 && <circle className="foto-pega" cx={px(rascunho[0][0])} cy={px(rascunho[0][1])} r={5} />}</>}

      {vivo?.pontos && (vivo.grosso
        ? <polyline points={pts(vivo.pontos.length > 1 ? vivo.pontos : [vivo.pontos[0], vivo.pontos[0]])} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={Math.max(2, px(ponta))} stroke={CATALOGO[ferramenta].cor && !doc.alvoMascara ? mesa.frente : "#808088"} opacity={0.45} />
        : <polyline points={pts(vivo.pontos)} className="foto-laco" />)}
      {vivo?.forma === "caminho" && vivo.caixa && <path className="foto-laco" d={vivo.desenho} />}
      {vivo?.forma === "rect" && vivo.caixa && <rect className="foto-laco" x={px(vivo.caixa[0])} y={px(vivo.caixa[1])} width={px(vivo.caixa[2])} height={px(vivo.caixa[3])} />}
      {vivo?.forma === "elipse" && vivo.caixa && <ellipse className="foto-laco" cx={px(vivo.caixa[0] + vivo.caixa[2] / 2)} cy={px(vivo.caixa[1] + vivo.caixa[3] / 2)} rx={px(vivo.caixa[2] / 2)} ry={px(vivo.caixa[3] / 2)} />}
      {vivo?.forma === "linha" && vivo.de && vivo.ate && <line className="foto-laco" x1={px(vivo.de[0])} y1={px(vivo.de[1])} x2={px(vivo.ate[0])} y2={px(vivo.ate[1])} />}

      {doc.regua && ferramenta === "regua" && !vivo && <path className="foto-regua" d={`M${pts([doc.regua.start])}L${pts([doc.regua.end])}${cruz(doc.regua.start, 5)}${cruz(doc.regua.end, 5)}`} />}
      {pontosMedidos.map((p, i) => <g key={i}><path className="foto-regua" d={cruz(p)} /><text className="foto-numero" x={px(p[0]) + 8} y={px(p[1]) - 6}>{i + 1}</text></g>)}
      {contados.map((p, i) => <g key={i}><circle className="foto-contado" cx={px(p[0])} cy={px(p[1])} r={3} /><text className="foto-numero" x={px(p[0]) + 6} y={px(p[1]) - 5}>{i + 1}</text></g>)}
      {origem && <path className="foto-regua" d={cruz(origem, 9)} />}
      {cursor && ponta > 0 && (
        <>
          <circle cx={px(cursor[0])} cy={px(cursor[1])} r={Math.max(1.5, px(ponta) / 2)} className="foto-ponta-fora" />
          <circle cx={px(cursor[0])} cy={px(cursor[1])} r={Math.max(1.5, px(ponta) / 2)} className="foto-ponta" />
        </>
      )}
    </svg>
  );
}
