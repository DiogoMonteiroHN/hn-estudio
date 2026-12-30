// O aviso do texto que não cabe na caixa. O motor esconde as linhas a mais sem dizer nada: sem isto, a imagem saía com
// palavras a menos. Aparece antes de exportar ou entregar, na Foto e no Vetor.
import { useLingua } from "../../lingua/lingua";

/** `textos`: o que está escrito em cada caixa onde não cabe. */
export function TextoAMais({ textos, aceite, onAceitar }: { textos: string[]; aceite: boolean; onAceitar: (v: boolean) => void }) {
  const { t } = useLingua();
  if (!textos.length) return null;
  const curto = (s: string) => {
    const l = s.replace(/\s+/g, " ").trim();
    return l.length > 60 ? `${l.slice(0, 59)}…` : l;
  };
  return (
    <div className="texto-a-mais" role="alert">
      <b>{t(textos.length === 1 ? "tam.titulo" : "tam.titulo_n", { n: textos.length })}</b>
      <ul>{textos.slice(0, 4).map((s, i) => <li key={i}>«{curto(s)}»</li>)}{textos.length > 4 && <li>+{textos.length - 4}</li>}</ul>
      <p className="sem-espaco">{t("tam.sobre")}</p>
      <label><input type="checkbox" checked={aceite} onChange={(e) => onAceitar(e.target.checked)} /> {t("tam.aceitar")}</label>
    </div>
  );
}
