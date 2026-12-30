// Um ficheiro da marca: a imagem ou a letra a sério, o formato, o uso e a licença.
import { useEffect, useRef, useState } from "react";
import { Botao } from "../base/componentes";
import { amostra, lerErro, type Erro } from "./api";
import type { Copiar } from "./FichaDaMarca";
import { useTextos } from "./Marcas";
import { abreNoNavegador, data, licenca, tamanho, vistaDe, type EstadoDaLicenca, type Ficheiro, type Vista as Mostrar } from "./dados";

const COR_DA_LICENCA: Record<EstadoDaLicenca, string> = { passou: "mc-aviso-mau", falta: "mc-aviso-mau", a_acabar: "mc-aviso", sem_data: "mc-aviso", valida: "chip-ok" };

export function CartaoDoFicheiro({ ficheiro: f, frase, marcado, marcar, descarregar, aDescarregar, copiar }: {
  ficheiro: Ficheiro; frase: string; marcado: boolean; marcar: (sim: boolean) => void; descarregar: () => void; aDescarregar: boolean; copiar: Copiar;
}) {
  const { t, lingua } = useTextos();
  const nome = f.nome.trim() || t("mc.sem_nome");
  const comFormato = `${nome} ${f.formato}`;
  const lic = licenca(f);
  return (
    <li className={`mc-ficheiro ${marcado ? "marcado" : ""} ${vistaDe(f) === "letra" ? "letra" : ""}`}>
      <Vista id={f.id} formato={f.formato} vista={vistaDe(f)} nome={nome} frase={frase} />
      {f.no_drive && <input type="checkbox" className="mc-marcar" checked={marcado} aria-label={t("mc.seleccionar", { nome: comFormato })} onChange={(e) => marcar(e.target.checked)} />}
      <div className="mc-dados">
        <b title={nome}>{nome}</b>
        {f.uso?.trim() && <span className="mut pequeno">{f.uso}</span>}
        <span className="mc-etiquetas">
          <span className="chip">{f.formato === "?" ? "—" : f.formato}</span>
          {f.tamanho !== null && <span className="mut pequeno">{tamanho(f.tamanho, lingua)}</span>}
        </span>
        {lic && <span className={`chip mc-licenca ${COR_DA_LICENCA[lic]}`}>{t(`mc.lic.${lic}`, { data: f.licenca_valida_ate ? data(f.licenca_valida_ate, lingua) : "" })}</span>}
        {f.licenca_nota?.trim() && <span className="mut pequeno">{f.licenca_nota}</span>}
        {!f.no_drive && <span className="mut pequeno">{t("mc.so_ligacao")}</span>}
        <span className="mc-botoes">
          {f.no_drive && <Botao onClick={descarregar} disabled={aDescarregar} aria-label={t("mc.descarregar_nome", { nome: comFormato })}>{t("mc.descarregar")}</Botao>}
          {f.no_drive && <a className="botao botao-fantasma" href={f.no_drive} target="_blank" rel="noreferrer" aria-label={`${t("mc.ver_no_drive")}: ${comFormato}`}>{t("mc.ver_no_drive")}</a>}
          {f.ligacao && <Botao variante="fantasma" onClick={() => copiar(f.ligacao!, t("mc.a_ligacao"))} aria-label={`${t("mc.copiar_ligacao")}: ${nome}`}>{t("mc.copiar_ligacao")}</Botao>}
          {f.licenca_url && (abreNoNavegador(f.licenca_url)
            ? <a className="botao botao-fantasma" href={f.licenca_url} target="_blank" rel="noreferrer">{t("mc.ver_licenca")}</a>
            : <Botao variante="fantasma" onClick={() => copiar(f.licenca_url!, t("mc.a_ligacao"))} aria-label={`${t("mc.lic.copiar")}: ${nome}`}>{t("mc.lic.copiar")}</Botao>)}
        </span>
      </div>
    </li>
  );
}

type Mostra = { tipo: "espera" } | { tipo: "imagem"; url: string } | { tipo: "letra"; familia: string } | { tipo: "falhou"; erro: Erro };
/** Falhas que se resolvem tentando outra vez. */
const PASSAGEIRAS = ["sem_rede", "drive", "limite_do_drive"];

/** Só pede o ficheiro ao Drive quando o cartão está quase à vista. */
export function Vista({ id, formato, vista, nome, frase = "", ler = amostra, dizer: outra }: {
  id: string; formato: string; vista: Mostrar; nome: string; frase?: string;
  /** A Biblioteca lê as imagens dela, e diz alguns erros de outra maneira. */
  ler?: (id: string) => Promise<Uint8Array>; dizer?: (e: Erro) => string;
}) {
  const { t, erro } = useTextos();
  const dizer = outra ?? erro;
  const sitio = useRef<HTMLDivElement>(null);
  const [mostra, mudar] = useState<Mostra>({ tipo: "espera" });
  const [vez, setVez] = useState(0);

  useEffect(() => {
    if (vista === "nada" || !sitio.current) return;
    mudar({ tipo: "espera" });
    let vivo = true;
    let largar = () => {};
    const ver = new IntersectionObserver((e) => {
      if (!e.some((x) => x.isIntersecting)) return;
      ver.disconnect();
      ler(id).then(async (bytes) => {
        if (!vivo) return;
        if (vista === "imagem") {
          // O navegador reconhece os outros formatos pelos bytes; o SVG tem de se dizer. De um muito grande vem a miniatura, que é PNG ou JPG.
          const url = URL.createObjectURL(new Blob([bytes as BlobPart], formato === "SVG" && bytes[0] !== 0x89 && !(bytes[0] === 0xff && bytes[1] === 0xd8) ? { type: "image/svg+xml" } : {}));
          largar = () => URL.revokeObjectURL(url);
          mudar({ tipo: "imagem", url });
          return;
        }
        const familia = `mc-${id}`;
        const letra = await new FontFace(familia, bytes.buffer as ArrayBuffer).load().catch(() => { throw { codigo: "letra_estragada", detalhe: "" }; });
        if (!vivo) return;
        document.fonts.add(letra);
        largar = () => void document.fonts.delete(letra);
        mudar({ tipo: "letra", familia });
      }).catch((e) => vivo && mudar({ tipo: "falhou", erro: lerErro(e) }));
    }, { rootMargin: "300px" });
    ver.observe(sitio.current);
    return () => {
      vivo = false;
      ver.disconnect();
      largar();
    };
  }, [id, formato, vista, vez, ler]);

  const estragado = (c: string) => (c === "letra_estragada" ? t("mc.letra_estragada") : c === "imagem_estragada" ? t("mc.imagem_estragada") : c === "sem_miniatura" ? t("mc.sem_miniatura") : null);
  return (
    <div ref={sitio} className={`mc-vista ${mostra.tipo}`} aria-busy={vista !== "nada" && mostra.tipo === "espera"}>
      {vista === "nada" ? (
        <span className="mc-sem-vista">{formato === "?" ? t("mc.sem_miniatura") : formato}</span>
      ) : mostra.tipo === "espera" ? (
        <span className="mut pequeno">{t("mc.a_mostrar")}</span>
      ) : mostra.tipo === "imagem" ? (
        <img src={mostra.url} alt={nome} onError={() => mudar({ tipo: "falhou", erro: { codigo: "imagem_estragada", detalhe: "" } })} />
      ) : mostra.tipo === "letra" ? (
        <span className="mc-amostra" style={{ fontFamily: `"${mostra.familia}"` }}>
          <span>{frase}</span>
          <span className="mc-abc">AÁÃÇ aáãç &amp; 1234567890 €</span>
        </span>
      ) : (
        <span className="mc-sem-vista pequeno">
          {estragado(mostra.erro.codigo) ?? dizer(mostra.erro)}
          {PASSAGEIRAS.includes(mostra.erro.codigo) && <Botao onClick={() => setVez(vez + 1)}>{t("mc.tentar")}</Botao>}
        </span>
      )}
    </div>
  );
}
