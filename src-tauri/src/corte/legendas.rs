//! Legendas da marca: blocos de poucas palavras, a palavra que está a ser dita em destaque.
//! Geram-se da transcrição levada para o tempo da linha do tempo, e queimam-se no vídeo com o filtro `ass`
//! do ffmpeg (libass, que vem na build LGPL).

use std::fmt::Write as _;

use crate::projecto::{BlocoLegenda, EstiloLegendas, Palavra, Projecto, TipoFaixa};

/// Palavras da transcrição postas no tempo da linha do tempo (só as que caem dentro dos clips de «Vídeo 1»).
pub fn palavras_na_linha_do_tempo(p: &Projecto) -> Vec<Palavra> {
    let mut v = Vec::new();
    let Some(v1) = p.linha_do_tempo.faixas.iter().find(|f| f.tipo == TipoFaixa::Video) else { return v };
    for c in &v1.clips {
        let Some(t) = p.corte.transcricoes.iter().find(|t| t.bruto_id == c.bruto_id) else { continue };
        for w in &t.palavras {
            // Entra se o meio da palavra estiver dentro do clip.
            let meio = (w.inicio_ms + w.fim_ms) / 2;
            if meio < c.entrada_ms || meio >= c.saida_ms {
                continue;
            }
            let para_ltd = |ms: i64| c.posicao_ms + ((ms.clamp(c.entrada_ms, c.saida_ms) - c.entrada_ms) as f64 / c.velocidade).round() as i64;
            v.push(Palavra { texto: w.texto.clone(), inicio_ms: para_ltd(w.inicio_ms), fim_ms: para_ltd(w.fim_ms), confianca: w.confianca });
        }
    }
    v.sort_by_key(|w| w.inicio_ms);
    v
}

/// Inícios de legenda propostos pelo Claude, levados para o tempo da linha do tempo.
pub fn quebras_na_linha_do_tempo(p: &Projecto) -> std::collections::HashSet<i64> {
    let mut v = std::collections::HashSet::new();
    let Some(v1) = p.linha_do_tempo.faixas.iter().find(|f| f.tipo == TipoFaixa::Video) else { return v };
    for c in &v1.clips {
        let Some(t) = p.corte.transcricoes.iter().find(|t| t.bruto_id == c.bruto_id) else { continue };
        let Some(cl) = &t.claude else { continue };
        for &ms in &cl.inicios_legenda_ms {
            if ms >= c.entrada_ms && ms < c.saida_ms {
                v.insert(c.posicao_ms + ((ms - c.entrada_ms) as f64 / c.velocidade).round() as i64);
            }
        }
    }
    v
}

/// Agrupa em blocos de até `max_palavras`, partindo em pontuação final ou silêncio > 400 ms — ou, quando o Claude
/// propôs onde começa cada legenda (`quebras`, tempos na linha do tempo), aí (com `max_palavras` como tecto).
pub fn blocos(palavras: &[Palavra], estilo: &EstiloLegendas, quebras: &std::collections::HashSet<i64>) -> Vec<BlocoLegenda> {
    let max = estilo.max_palavras.max(1) as usize;
    let mut v: Vec<BlocoLegenda> = Vec::new();
    let mut actual: Vec<Palavra> = Vec::new();
    let fechar = |actual: &mut Vec<Palavra>, v: &mut Vec<BlocoLegenda>| {
        if actual.is_empty() {
            return;
        }
        v.push(BlocoLegenda {
            inicio_ms: actual[0].inicio_ms,
            fim_ms: actual.last().unwrap().fim_ms,
            texto: actual.iter().map(|w| w.texto.as_str()).collect::<Vec<_>>().join(" "),
            palavras: std::mem::take(actual),
        });
    };
    for w in palavras {
        if let Some(u) = actual.last() {
            let pausa = w.inicio_ms - u.fim_ms > 400;
            let fim_frase = u.texto.ends_with(['.', '?', '!', '…']);
            let partir = if quebras.is_empty() { pausa || fim_frase } else { quebras.contains(&w.inicio_ms) || pausa };
            if actual.len() >= max || partir {
                fechar(&mut actual, &mut v);
            }
        }
        actual.push(w.clone());
    }
    fechar(&mut actual, &mut v);
    // Cada bloco fica no ecrã até ao seguinte começar (no máximo +500 ms), para não piscar.
    for i in 0..v.len() {
        let limite = v.get(i + 1).map(|n| n.inicio_ms).unwrap_or(i64::MAX);
        v[i].fim_ms = (v[i].fim_ms + 500).min(limite).max(v[i].fim_ms.min(limite));
    }
    v
}

/// «#E60F7D» → «&H007D0FE6» (ASS: alfa, azul, verde, vermelho).
pub fn cor_ass(hex: &str) -> String {
    let h = hex.trim_start_matches('#');
    if h.len() != 6 || !h.chars().all(|c| c.is_ascii_hexdigit()) {
        return "&H00FFFFFF".into();
    }
    format!("&H00{}{}{}", &h[4..6], &h[2..4], &h[0..2]).to_uppercase()
}

fn tempo_ass(ms: i64) -> String {
    let cs = ms.max(0) / 10;
    format!("{}:{:02}:{:02}.{:02}", cs / 360_000, (cs / 6000) % 60, (cs / 100) % 60, cs % 100)
}

fn escapar(t: &str) -> String {
    t.replace('\\', "\\\\").replace('{', "(").replace('}', ")").replace('\n', " ")
}

/// Ficheiro ASS: um evento por palavra dita (o bloco inteiro, com essa palavra na cor de destaque e um pouco maior).
pub fn ass(blocos: &[BlocoLegenda], estilo: &EstiloLegendas, largura: u32, altura: u32) -> String {
    let mut s = String::new();
    let margem_v = (altura as f64 * estilo.margem_fundo_pct / 100.0).round() as i64;
    let contorno = (estilo.tamanho_px as f64 / 12.0).round().max(2.0);
    let _ = write!(
        s,
        "[Script Info]\nScriptType: v4.00+\nPlayResX: {largura}\nPlayResY: {altura}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n\
         [V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n\
         Style: Marca,{letra},{tam},{cor},{cor},{cont},&H00000000,-1,0,0,0,100,100,0,0,1,{contorno},0,2,{mh},{mh},{margem_v},1\n\n\
         [Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n",
        letra = estilo.letra,
        tam = estilo.tamanho_px,
        cor = cor_ass(&estilo.cor),
        cont = cor_ass(&estilo.cor_contorno),
        mh = (largura as f64 * 0.08).round() as i64,
    );
    let destaque = cor_ass(&estilo.cor_destaque);
    let texto_de = |w: &Palavra| {
        let t = escapar(&w.texto);
        if estilo.maiusculas { t.to_uppercase() } else { t }
    };
    for b in blocos {
        if b.palavras.is_empty() {
            let _ = writeln!(s, "Dialogue: 0,{},{},Marca,,0,0,0,,{}", tempo_ass(b.inicio_ms), tempo_ass(b.fim_ms), escapar(&b.texto));
            continue;
        }
        for (i, w) in b.palavras.iter().enumerate() {
            let inicio = if i == 0 { b.inicio_ms } else { w.inicio_ms };
            let fim = b.palavras.get(i + 1).map(|n| n.inicio_ms).unwrap_or(b.fim_ms);
            if fim <= inicio {
                continue;
            }
            let linha: Vec<String> = b
                .palavras
                .iter()
                .enumerate()
                .map(|(j, o)| {
                    if j == i {
                        format!("{{\\c{destaque}\\fscx112\\fscy112}}{}{{\\r}}", texto_de(o))
                    } else {
                        texto_de(o)
                    }
                })
                .collect();
            let _ = writeln!(s, "Dialogue: 0,{},{},Marca,,0,0,0,,{}", tempo_ass(inicio), tempo_ass(fim), linha.join(" "));
        }
    }
    s
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{novo, Bruto, Clip, Media, Original, Transcricao};

    fn w(t: &str, i: i64, f: i64) -> Palavra {
        Palavra { texto: t.into(), inicio_ms: i, fim_ms: f, confianca: None }
    }

    #[test]
    fn quebras_do_claude_mandam() {
        let e = EstiloLegendas { max_palavras: 5, ..Default::default() };
        let p = vec![w("o", 0, 100), w("erro", 120, 300), w("que", 320, 400), w("estraga.", 420, 700), w("a", 720, 760)];
        let q: std::collections::HashSet<i64> = [320].into_iter().collect();
        let textos: Vec<String> = blocos(&p, &e, &q).into_iter().map(|b| b.texto).collect();
        assert_eq!(textos, vec!["o erro", "que estraga. a"]);
    }

    #[test]
    fn cores_em_ass() {
        assert_eq!(cor_ass("#E60F7D"), "&H007D0FE6");
        assert_eq!(cor_ass("lixo"), "&H00FFFFFF");
        assert_eq!(tempo_ass(3_723_450), "1:02:03.45");
    }

    #[test]
    fn blocos_partem_em_pontuacao_pausa_e_tamanho() {
        let e = EstiloLegendas { max_palavras: 3, ..Default::default() };
        let p = vec![w("O", 0, 100), w("erro", 120, 300), w("que", 320, 400), w("estraga", 420, 700), w("a", 720, 760),
                     w("unha.", 780, 1000), w("Primeiro", 2000, 2300)];
        let b = blocos(&p, &e, &Default::default());
        let textos: Vec<&str> = b.iter().map(|x| x.texto.as_str()).collect();
        assert_eq!(textos, vec!["O erro que", "estraga a unha.", "Primeiro"]);
        // O primeiro fica até o segundo começar; o segundo ganha 500 ms.
        assert_eq!(b[0].fim_ms, 420);
        assert_eq!(b[1].fim_ms, 1500);
    }

    #[test]
    fn ass_destaca_a_palavra_dita() {
        let e = EstiloLegendas::default();
        let b = blocos(&[w("olá", 0, 300), w("Davi", 320, 600)], &e, &Default::default());
        let s = ass(&b, &e, 1080, 1920);
        assert!(s.contains("Style: Marca,Montserrat,64,&H00FFFFFF"));
        assert!(s.contains("{\\c&H007D0FE6\\fscx112\\fscy112}OLÁ{\\r} DAVI"));
        assert!(s.contains("OLÁ {\\c&H007D0FE6\\fscx112\\fscy112}DAVI{\\r}"));
        assert_eq!(s.matches("Dialogue:").count(), 2);
    }

    #[test]
    fn palavras_seguem_os_clips() {
        let mut p = novo("x", None);
        p.brutos.push(Bruto {
            id: "b".into(), nome: "b".into(),
            original: Original { caminho: "b".into(), disco: None, tamanho_bytes: 0, modificado_em: None },
            comprimido: None, media: Media { duracao_ms: 10_000, ..Default::default() }, claquete: None,
        });
        p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), motor: "t".into(), lingua: None,
            palavras: vec![w("um", 1000, 1400), w("cortado", 3000, 3500), w("dois", 6000, 6400)], silencios_ms: vec![], claude: None });
        p.linha_do_tempo.faixas[0].clips = vec![
            Clip { id: "c1".into(), bruto_id: "b".into(), entrada_ms: 500, saida_ms: 2000, posicao_ms: 0, velocidade: 1.0 },
            Clip { id: "c2".into(), bruto_id: "b".into(), entrada_ms: 5500, saida_ms: 7000, posicao_ms: 1500, velocidade: 1.0 },
        ];
        let v = palavras_na_linha_do_tempo(&p);
        assert_eq!(v.iter().map(|x| x.texto.as_str()).collect::<Vec<_>>(), vec!["um", "dois"]);
        assert_eq!((v[0].inicio_ms, v[1].inicio_ms), (500, 2000));
    }
}
