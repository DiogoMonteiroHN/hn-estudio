//! Legendas da marca: blocos de poucas palavras, a palavra que está a ser dita em destaque.
//! Geram-se da transcrição levada para o tempo da linha do tempo, e queimam-se no vídeo com o filtro `ass`
//! do ffmpeg (libass, que vem na build LGPL).

use std::fmt::Write as _;

use crate::projecto::{BlocoLegenda, Clip, EstiloLegendas, Palavra, Projecto, TipoFaixa};

/// De onde vem uma palavra da linha do tempo: o bruto, o início nele e o que o motor ouviu.
#[derive(Debug, Clone, serde::Serialize, PartialEq)]
pub struct Origem {
    pub bruto_id: String,
    pub inicio_ms: i64,
    pub ouvido: String,
}

/// Os clips de «Vídeo 1» como se exportam e se vêem: por ordem e sem buracos. Tirar um bruto do projecto deixava as
/// posições gravadas com um buraco no sítio dele, e as legendas saíam atrasadas esse tempo todo. Onde só entra ou sai um plano por cima de
/// quem fala, o que se ouve não se parte: é um só, senão a palavra a meio ficava cortada.
fn clips_encostados(p: &Projecto) -> Vec<Clip> {
    falas_juntas(p).into_iter().map(|x| x.0).collect()
}
/// Cada um com os nomes dos que o fazem na linha do tempo.
fn falas_juntas(p: &Projecto) -> Vec<(Clip, Vec<String>)> {
    let mut v = p.linha_do_tempo.faixas.iter().find(|f| f.tipo == TipoFaixa::Video).map(|f| f.clips.clone()).unwrap_or_default();
    v.sort_by_key(|c| c.posicao_ms);
    let mut posicao = 0;
    for c in &mut v {
        c.posicao_ms = posicao;
        posicao += c.duracao_ms();
    }
    let mut juntos: Vec<(Clip, Vec<String>)> = Vec::with_capacity(v.len());
    let mut ultimo: Option<Clip> = None;
    for c in v {
        match juntos.last_mut().filter(|_| ultimo.as_ref().is_some_and(|u| u.so_tapa(&c) && u.velocidade == c.velocidade)) {
            Some((todo, nomes)) => {
                todo.saida_ms = c.saida_ms;
                nomes.push(c.id.clone());
            }
            None => juntos.push((c.clone(), vec![c.id.clone()])),
        }
        ultimo = Some(c);
    }
    juntos
}

/// Com esta parte do ficheiro a ser falada, é uma explicação, e não conversa de quem filma.
const E_A_VOZ: f64 = 0.25;
/// Ou com isto dito de seguida: num bruto de mãos com um minuto, dezoito segundos de explicação são menos do que aquela parte.
const DE_SEGUIDA_MS: i64 = 6000;
const DE_SEGUIDA_PALAVRAS: usize = 15;
/// Uma pausa maior do que isto parte a fala em duas.
const PAUSA_MS: i64 = 1000;

/// Alguém explica alguma coisa neste ficheiro. O mesmo em `ia/voz.ts` (`explica`).
pub fn explica(p: &Projecto, bruto_id: &str) -> bool {
    let palavras: Vec<&Palavra> = p.corte.transcricoes.iter().filter(|t| t.bruto_id == bruto_id).flat_map(|t| &t.palavras).collect();
    let falado: i64 = palavras.iter().map(|w| w.fim_ms - w.inicio_ms).sum();
    let dura = p.brutos.iter().find(|b| b.id == bruto_id).map_or(0, |b| b.media.duracao_ms);
    let seguidas = palavras.chunk_by(|a, b| b.inicio_ms - a.fim_ms <= PAUSA_MS);
    falado as f64 >= E_A_VOZ * dura.max(1) as f64 || seguidas.into_iter().any(|v| v.len() >= DE_SEGUIDA_PALAVRAS && v[v.len() - 1].fim_ms - v[0].inicio_ms >= DE_SEGUIDA_MS)
}

/// A conversa de quem filma, ou de quem passa, não é a voz do vídeo: não se legenda nem baixa a música. Só num objectivo que também se faz sem
/// voz (numa técnica ou num testemunho, tudo o que se diz conta), num ficheiro que a IA percebeu que só mostra coisas e em que ninguém explica
/// nada, num plano em que ela não viu ninguém a falar. Se alguém escreveu lá uma legenda, ou disse que é para se ouvir, é porque a quer. O mesmo em `ia/voz.ts`.
pub fn conversa_de_fundo(p: &Projecto, bruto_id: &str, de: i64, ate: i64) -> bool {
    let ficha = crate::ia::objectivo::do_projecto(p);
    let so_mostra = |b: &crate::projecto::ia::ComoFoiFilmado| b.bruto_id == bruto_id && matches!(b.como.as_str(), "maos" | "produto" | "ambiente");
    (ficha.publicidade.is_some() || ficha.sem_voz.is_some())
        && p.ia.percebido.as_ref().is_some_and(|x| x.brutos.iter().any(so_mostra))
        && !explica(p, bruto_id)
        && !p.ia.planos.iter().any(|x| x.bruto_id == bruto_id && x.papel == "fala" && x.inicio_ms < ate && x.fim_ms > de)
        && !p.legendas.textos.iter().any(|x| x.bruto_id == bruto_id && (de..ate).contains(&x.inicio_ms))
}

/// Os planos que se calam na exportação: com música, a conversa de quem filma ouvia-se por baixo dela como um erro. Sem música fica tudo, que o
/// som da câmara é o único que há. O mesmo em `ia/voz.ts` (`calados`).
pub fn calados(p: &Projecto) -> std::collections::BTreeSet<String> {
    if super::musica::musica_do_projecto(p).is_none() {
        return Default::default();
    }
    let dita = |c: &Clip| p.corte.transcricoes.iter().filter(|t| t.bruto_id == c.bruto_id).flat_map(|t| &t.palavras).any(|w| w.inicio_ms < c.saida_ms && w.fim_ms > c.entrada_ms);
    // Decide-se pela fala inteira, e calam-se os planos todos que a fazem, que é um a um que se exportam.
    falas_juntas(p).into_iter().filter(|(c, _)| dita(c) && conversa_de_fundo(p, &c.bruto_id, c.entrada_ms, c.saida_ms)).flat_map(|x| x.1).collect()
}

/// Palavras da transcrição postas no tempo da linha do tempo (só as que caem dentro dos clips de «Vídeo 1»).
fn com_origem(p: &Projecto) -> Vec<(Palavra, Origem)> {
    let mut v = Vec::new();
    for c in &clips_encostados(p) {
        let Some(t) = p.corte.transcricoes.iter().find(|t| t.bruto_id == c.bruto_id) else { continue };
        if conversa_de_fundo(p, &c.bruto_id, c.entrada_ms, c.saida_ms) {
            continue;
        }
        for w in &t.palavras {
            // Entra se o meio da palavra estiver dentro do clip.
            let meio = (w.inicio_ms + w.fim_ms) / 2;
            if meio < c.entrada_ms || meio >= c.saida_ms {
                continue;
            }
            let para_ltd = |ms: i64| c.posicao_ms + ((ms.clamp(c.entrada_ms, c.saida_ms) - c.entrada_ms) as f64 / c.velocidade).round() as i64;
            v.push((
                Palavra { texto: w.texto.clone(), inicio_ms: para_ltd(w.inicio_ms), fim_ms: para_ltd(w.fim_ms), confianca: w.confianca },
                Origem { bruto_id: c.bruto_id.clone(), inicio_ms: w.inicio_ms, ouvido: w.texto.clone() },
            ));
        }
    }
    v.sort_by_key(|(w, _)| w.inicio_ms);
    v
}

/// As palavras como foram ditas (para medir a voz e baixar a música debaixo dela).
pub fn palavras_na_linha_do_tempo(p: &Projecto) -> Vec<Palavra> {
    com_origem(p).into_iter().map(|(w, _)| w).collect()
}

/// As palavras como se escrevem nas legendas: com o que o Davi corrigiu à mão, nos mesmos tempos. As que ele apagou não
/// entram, nem os «hum» que ficaram no som (os que ele escrever à mão, sim). A `Origem` de cada uma vem na mesma ordem.
/// Com as legendas desligadas não há nenhuma: no visor, na exportação e nas outras línguas.
pub fn palavras_das_legendas(p: &Projecto) -> (Vec<Palavra>, Vec<Origem>) {
    if !p.legendas.estilo.ligadas {
        return Default::default();
    }
    let ditas = com_origem(p);
    let hum: Vec<bool> = (0..ditas.len()).map(|k| super::sugerir::hesita(&ditas[k].0.texto, ditas.get(k + 1).map(|x| x.0.texto.as_str()))).collect();
    ditas
        .into_iter()
        .zip(hum)
        .filter_map(|((mut w, o), hum)| {
            match p.legendas.textos.iter().find(|c| c.bruto_id == o.bruto_id && c.inicio_ms == o.inicio_ms) {
                // Igual ao que se ouviu não foi escrito à mão: é «Era para se ouvir», que guarda tudo o que se disse.
                Some(c) if !(hum && c.texto == c.ouvido) => w.texto = c.texto.trim().to_string(),
                _ if hum => return None,
                _ => {}
            }
            Some((w, o))
        })
        .filter(|(w, _)| !w.texto.is_empty())
        .unzip()
}

/// Inícios de legenda propostos pelo Claude, levados para o tempo da linha do tempo.
pub fn quebras_na_linha_do_tempo(p: &Projecto) -> std::collections::HashSet<i64> {
    let mut v = std::collections::HashSet::new();
    // Uma vez por bruto: numa aula são centenas de clips do mesmo.
    let mut inicios: std::collections::HashMap<&str, Vec<i64>> = Default::default();
    for t in &p.corte.transcricoes {
        let Some(cl) = &t.claude else { continue };
        let hum = |k: usize| super::sugerir::hesita(&t.palavras[k].texto, t.palavras.get(k + 1).map(|w| w.texto.as_str()));
        // Uma legenda que começava num «hum» começa na palavra a seguir.
        let na_palavra = |ms: &i64| (t.palavras.partition_point(|w| w.inicio_ms < *ms)..t.palavras.len()).find(|k| !hum(*k)).map_or(*ms, |k| t.palavras[k].inicio_ms);
        inicios.insert(&t.bruto_id, cl.inicios_legenda_ms.iter().map(na_palavra).collect());
    }
    for c in &clips_encostados(p) {
        for &ms in inicios.get(c.bruto_id.as_str()).into_iter().flatten() {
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
    // Regra da casa: blocos de 2 a 4 palavras. Uma palavra sozinha junta-se ao bloco vizinho (o anterior se a fala
    // é seguida, senão o seguinte), desde que não passe do máximo.
    let mut i = 0;
    while i < v.len() {
        if v[i].palavras.len() == 1 && v.len() > 1 {
            let pode_antes = i > 0 && v[i - 1].palavras.len() < max && v[i].inicio_ms - v[i - 1].fim_ms <= 400;
            let pode_depois = i + 1 < v.len() && v[i + 1].palavras.len() < max && v[i + 1].inicio_ms - v[i].fim_ms <= 400;
            if pode_antes || pode_depois {
                let (a, b) = if pode_antes { (i - 1, i) } else { (i, i + 1) };
                let segundo = v.remove(b);
                let primeiro = &mut v[a];
                primeiro.fim_ms = segundo.fim_ms;
                primeiro.texto = format!("{} {}", primeiro.texto, segundo.texto);
                primeiro.palavras.extend(segundo.palavras);
                i = a;
                continue;
            }
        }
        i += 1;
    }
    // Cada bloco fica no ecrã até ao seguinte começar (no máximo +500 ms), para não piscar.
    for i in 0..v.len() {
        let limite = v.get(i + 1).map(|n| n.inicio_ms).unwrap_or(i64::MAX);
        v[i].fim_ms = (v[i].fim_ms + 500).min(limite).max(v[i].fim_ms.min(limite));
    }
    v
}

/// Verificação palavra a palavra das legendas contra a transcrição (na linha do tempo): nada acrescentado, nenhuma
/// palavra dita sem legenda, e cada palavra dentro do tempo do bloco dela. Devolve as diferenças em frases (vazio = ok).
pub fn verificar(palavras: &[Palavra], blocos: &[BlocoLegenda]) -> Vec<String> {
    let mut d = Vec::new();
    let nas_legendas: Vec<&Palavra> = blocos.iter().flat_map(|b| b.palavras.iter()).collect();
    let (mut i, mut j) = (0usize, 0usize);
    while i < palavras.len() || j < nas_legendas.len() {
        match (palavras.get(i), nas_legendas.get(j)) {
            (Some(a), Some(b)) if a.texto == b.texto && a.inicio_ms == b.inicio_ms => {
                i += 1;
                j += 1;
            }
            (Some(a), Some(b)) if b.inicio_ms > a.inicio_ms => {
                d.push(format!("aos {}: «{}» é dita e não tem legenda", relogio(a.inicio_ms), a.texto));
                i += 1;
            }
            (Some(a), None) => {
                d.push(format!("aos {}: «{}» é dita e não tem legenda", relogio(a.inicio_ms), a.texto));
                i += 1;
            }
            (_, Some(b)) => {
                d.push(format!("aos {}: a legenda tem «{}», que não está na transcrição", relogio(b.inicio_ms), b.texto));
                j += 1;
            }
            (None, None) => break,
        }
    }
    for b in blocos {
        if let Some(w) = b.palavras.iter().find(|w| w.inicio_ms < b.inicio_ms || w.inicio_ms > b.fim_ms) {
            d.push(format!("aos {}: «{}» aparece fora do tempo da legenda", relogio(w.inicio_ms), w.texto));
        }
    }
    d
}

fn relogio(ms: i64) -> String {
    let s = ms.max(0) / 1000;
    format!("{}:{:02}", s / 60, s % 60)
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
        // 12% de cada lado: fora da coluna dos botões das redes (≈ 11% da largura à direita, F4 zonaSegura.ts).
        mh = (largura as f64 * 0.12).round() as i64,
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
    use crate::projecto::{novo, Bruto, Media, Original, Transcricao};

    fn w(t: &str, i: i64, f: i64) -> Palavra {
        Palavra { texto: t.into(), inicio_ms: i, fim_ms: f, confianca: None }
    }

    #[test]
    fn palavra_sozinha_junta_se_ao_vizinho_e_verificacao_passa() {
        let e = EstiloLegendas::default();
        // Depois do corte as pausas ficam em ~0,2 s: «Olá.» (fim de frase) junta-se ao bloco seguinte.
        let p = vec![w("Olá.", 0, 300), w("Hoje", 500, 700), w("vamos", 720, 900), w("limar", 920, 1200)];
        let b = blocos(&p, &e, &Default::default());
        let textos: Vec<&str> = b.iter().map(|x| x.texto.as_str()).collect();
        assert_eq!(textos, vec!["Olá. Hoje vamos limar"]);
        assert!(verificar(&p, &b).is_empty());
    }

    #[test]
    fn verificacao_apanha_buracos_e_palavras_a_mais() {
        let e = EstiloLegendas::default();
        let p = vec![w("o", 0, 100), w("erro", 120, 300), w("que", 320, 400)];
        let mut b = blocos(&p, &e, &Default::default());
        b[0].palavras.remove(1); // «erro» sem legenda
        b[0].palavras.push(w("extra", 380, 400));
        let d = verificar(&p, &b);
        assert!(d.iter().any(|x| x.contains("«erro» é dita e não tem legenda")), "{d:?}");
        assert!(d.iter().any(|x| x.contains("«extra»")), "{d:?}");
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
            original: Original { caminho: "b".into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, media: Media { duracao_ms: 10_000, ..Default::default() }, claquete: None,
        ruido_da_sala: None,
        });
        p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), motor: "t".into(), feita_em: String::new(), lingua: None,
            palavras: vec![w("um", 1000, 1400), w("cortado", 3000, 3500), w("dois", 6000, 6400)], silencios_ms: vec![], claude: None });
        p.linha_do_tempo.faixas[0].clips = vec![
            Clip { id: "c1".into(), bruto_id: "b".into(), entrada_ms: 500, saida_ms: 2000, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None },
            Clip { id: "c2".into(), bruto_id: "b".into(), entrada_ms: 5500, saida_ms: 7000, posicao_ms: 1500, velocidade: 1.0, cor: None, camara: None, por_cima: None },
        ];
        let v = palavras_na_linha_do_tempo(&p);
        assert_eq!(v.iter().map(|x| x.texto.as_str()).collect::<Vec<_>>(), vec!["um", "dois"]);
        assert_eq!((v[0].inicio_ms, v[1].inicio_ms), (500, 2000));
        // Desligadas, não há legendas; o que se diz continua a contar para a música e para os cortes.
        assert_eq!(palavras_das_legendas(&p).0.len(), 2);
        p.legendas.estilo.ligadas = false;
        assert!(palavras_das_legendas(&p).0.is_empty());
        assert_eq!(palavras_na_linha_do_tempo(&p), v);
    }

    /// O plano por cima entra aos 13,6 s, a meio de «agora», e sai aos 15 s, a meio de «seca»: para as legendas não há corte nenhum.
    #[test]
    fn um_plano_por_cima_nao_parte_as_palavras() {
        use crate::projecto::{AnaliseClaude, PorCima};
        let mut p = novo("x", None);
        let claude = AnaliseClaude { inicios_legenda_ms: vec![13_400, 14_800], ..Default::default() };
        p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), motor: "t".into(), claude: Some(claude),
            palavras: vec![w("e", 13_000, 13_300), w("agora", 13_400, 13_800), w("seca", 14_800, 15_250), w("bem", 15_300, 15_600)], ..Default::default() });
        let clip = |id: &str, e, s| Clip { id: id.into(), bruto_id: "b".into(), entrada_ms: e, saida_ms: s, posicao_ms: e - 10_000, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        p.linha_do_tempo.faixas[0].clips = vec![clip("c", 10_000, 20_000)];
        let inteira = (palavras_na_linha_do_tempo(&p), quebras_na_linha_do_tempo(&p));
        let de_cima = PorCima { bruto_id: "d".into(), inicio_ms: 0, plano: "c".into(), cor: None, continua: false };
        p.linha_do_tempo.faixas[0].clips = vec![clip("c", 10_000, 13_600), Clip { por_cima: Some(de_cima), ..clip("x-p1", 13_600, 15_000) }, clip("x-d", 15_000, 20_000)];
        assert_eq!((palavras_na_linha_do_tempo(&p), quebras_na_linha_do_tempo(&p)), inteira);
    }

    #[test]
    fn correccoes_a_mao_mudam_o_texto_e_nao_os_tempos() {
        let mut p = novo("x", None);
        p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), motor: "t".into(),
            palavras: vec![w("o", 1000, 1200), w("jel", 1200, 1500), w("hum", 1500, 1700), w("seca", 1700, 2000)], ..Default::default() });
        let clip = |id: &str, e, s, pos| Clip { id: id.into(), bruto_id: "b".into(), entrada_ms: e, saida_ms: s, posicao_ms: pos, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        p.linha_do_tempo.faixas[0].clips = vec![clip("c", 1000, 2000, 0)];
        let ditas = palavras_na_linha_do_tempo(&p);
        let corrigir = |i, ouvido: &str, texto: &str| crate::projecto::TextoCorrigido { bruto_id: "b".into(), inicio_ms: i, ouvido: ouvido.into(), texto: texto.into() };
        p.legendas.textos = vec![corrigir(1200, "jel", "gel UV"), corrigir(1500, "hum", "")];
        let (v, o) = palavras_das_legendas(&p);
        assert_eq!(v.iter().map(|x| (x.texto.as_str(), x.inicio_ms, x.fim_ms)).collect::<Vec<_>>(), [("o", 0, 200), ("gel UV", 200, 500), ("seca", 700, 1000)]);
        assert_eq!((o[1].inicio_ms, o[1].ouvido.as_str()), (1200, "jel"));
        let b = blocos(&v, &p.legendas.estilo, &Default::default());
        assert!(verificar(&v, &b).is_empty() && b[0].texto.contains("gel UV"));
        // Um «hum» que ficou no som não se escreve, sem ninguém o apagar; e a legenda que começava nele começa na palavra a seguir.
        let mut q = p.clone();
        q.legendas.textos.pop();
        assert_eq!(palavras_das_legendas(&q).0, v);
        q.corte.transcricoes[0].claude = Some(crate::projecto::AnaliseClaude { inicios_legenda_ms: vec![1000, 1500], ..Default::default() });
        assert_eq!(quebras_na_linha_do_tempo(&q), [0, 700].into());
        q.legendas.textos.push(corrigir(1500, "hum", "hum"));
        assert!(!palavras_das_legendas(&q).0.iter().any(|w| w.texto == "hum"), "«Era para se ouvir» guarda tudo como se ouviu");
        q.legendas.textos.pop();
        q.legendas.textos.push(corrigir(1500, "hum", "Hum…"));
        assert_eq!(palavras_das_legendas(&q).0.len(), 4, "escrito à mão, fica");
        // A música continua a ver a palavra apagada: foi dita na mesma.
        assert_eq!(palavras_na_linha_do_tempo(&p), ditas);
        // Dividir e trocar a ordem leva a correcção atrás.
        p.linha_do_tempo.faixas[0].clips = vec![clip("c2", 1700, 2000, 0), clip("c1", 1000, 1700, 300)];
        assert_eq!(palavras_das_legendas(&p).0.iter().map(|x| x.texto.as_str()).collect::<Vec<_>>(), ["seca", "o", "gel UV"]);
    }

    /// Tirou-se o primeiro bruto: o clip que ficou guarda a posição antiga, mas no vídeo passa a começar aos 0 s.
    #[test]
    fn a_conversa_de_quem_filma_nao_se_legenda() {
        let mut p = novo("x", None);
        p.brutos.push(crate::projecto::Bruto {
            id: "b".into(), nome: String::new(), comprimido: None, claquete: None, ruido_da_sala: None,
            original: crate::projecto::Original { caminho: String::new(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            media: crate::projecto::Media { duracao_ms: 20_000, ..Default::default() },
        });
        p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), motor: "t".into(), palavras: vec![w("espera", 500, 900), w("aí", 900, 1200)], ..Default::default() });
        p.linha_do_tempo.faixas[0].clips = vec![Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 5000, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
        let ditas = |p: &Projecto| palavras_na_linha_do_tempo(p).len();
        p.objectivo.codigo = "evento".into();
        assert_eq!(ditas(&p), 2, "sem a IA dizer como foi filmado, fica como sempre foi");
        let como = |x: &str| Some(crate::projecto::ia::Percebido { brutos: vec![crate::projecto::ia::ComoFoiFilmado { bruto_id: "b".into(), como: x.into(), na_mao: false }], ..Default::default() });
        p.ia.percebido = como("ambiente");
        assert_eq!(ditas(&p), 0);
        assert!(calados(&p).is_empty(), "sem música, o som da câmara é o único que há");
        let musica = serde_json::from_value(serde_json::json!({ "caminho": "m.wav", "nome": "m.wav", "duracao_ms": 9000 })).unwrap();
        crate::corte::musica::definir(&mut p, Some(musica));
        assert!(calados(&p).contains("c"));
        // Com um plano por cima a meio, a mesma fala são três clips: calam-se os três, que é um a um que se exportam.
        let mut tapada = p.clone();
        let c = tapada.linha_do_tempo.faixas[0].clips[0].clone();
        let de_cima = crate::projecto::PorCima { bruto_id: "mesa".into(), inicio_ms: 0, plano: "c".into(), cor: None, continua: false };
        tapada.linha_do_tempo.faixas[0].clips = vec![
            c.com_trecho(0, 1000),
            Clip { id: "x-p1".into(), posicao_ms: 1000, por_cima: Some(de_cima), ..c.com_trecho(1000, 3000) },
            Clip { id: "x-d".into(), posicao_ms: 3000, ..c.com_trecho(3000, 5000) },
        ];
        assert_eq!(calados(&tapada).into_iter().collect::<Vec<_>>(), ["c", "x-d", "x-p1"]);
        // Alguém fala para quem vê no princípio dela: a fala é toda para se ouvir, também debaixo do plano por cima.
        tapada.ia.planos.push(crate::projecto::ia::PlanoVisto { bruto_id: "b".into(), papel: "fala".into(), inicio_ms: 0, fim_ms: 900, ..Default::default() });
        assert_eq!((ditas(&tapada), calados(&tapada).len()), (2, 0));
        for (codigo, x) in [("evento", "conversa"), ("tecnica", "maos"), ("testemunho", "ambiente")] {
            (p.objectivo.codigo, p.ia.percebido) = (codigo.into(), como(x));
            assert_eq!((ditas(&p), calados(&p).len()), (2, 0), "{codigo} {x}");
        }
        (p.objectivo.codigo, p.ia.percebido) = ("evento".into(), como("ambiente"));
        let mut q = p.clone();
        q.corte.transcricoes[0].palavras.push(w("explica", 6000, 12_000));
        assert_eq!(ditas(&q), 2, "fala-se em mais de um quarto do ficheiro");
        // Sete segundos seguidos a explicar, num ficheiro de um minuto; e as mesmas palavras espalhadas por ele.
        let ditas_de = |passo: i64| {
            let mut q = p.clone();
            q.brutos[0].media.duracao_ms = 60_000;
            q.linha_do_tempo.faixas[0].clips[0].saida_ms = 60_000;
            q.corte.transcricoes[0].palavras = (0..18).map(|k| w("então", 1000 + k * passo, 1300 + k * passo)).collect();
            (ditas(&q), calados(&q).len())
        };
        assert_eq!((ditas_de(400), ditas_de(3000)), ((18, 0), (0, 1)));
        p.legendas.textos.push(crate::projecto::TextoCorrigido { bruto_id: "b".into(), inicio_ms: 900, ouvido: "aí".into(), texto: "aqui".into() });
        assert_eq!(ditas(&p), 2, "quem a corrigiu, quer lê-la");
    }

    #[test]
    fn um_buraco_nas_posicoes_nao_atrasa_as_legendas() {
        let mut p = novo("x", None);
        p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), motor: "t".into(), palavras: vec![w("olá", 500, 900)], ..Default::default() });
        p.linha_do_tempo.faixas[0].clips = vec![Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 5000, posicao_ms: 4000, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
        assert_eq!(palavras_na_linha_do_tempo(&p)[0].inicio_ms, 500);
    }

    /// Quanto diferem as legendas por regras das que a IA partiu, no mesmo texto: `HN_PROJECTO=<ficheiro .hnestudio> cargo test --lib
    /// compara_legendas -- --ignored --nocapture`. O projecto tem dados da casa: fica fora do git.
    #[test]
    #[ignore = "precisa de um projecto já lido pela IA, em HN_PROJECTO"]
    fn compara_legendas() {
        let p = crate::projecto::abrir(std::path::Path::new(&std::env::var("HN_PROJECTO").expect("HN_PROJECTO"))).unwrap();
        let (palavras, quebras) = (palavras_das_legendas(&p).0, quebras_na_linha_do_tempo(&p));
        let por_regras = super::super::compacto::inicios_de_legenda(&palavras).into_iter().map(|i| palavras[i as usize].inicio_ms).collect();
        let (ia, regras) = (blocos(&palavras, &p.legendas.estilo, &quebras), blocos(&palavras, &p.legendas.estilo, &por_regras));
        let comeca = |v: &[BlocoLegenda]| v.iter().map(|b| b.inicio_ms).collect::<std::collections::BTreeSet<_>>();
        let iguais = comeca(&ia).intersection(&comeca(&regras)).count();
        println!("IA {} legendas, regras {}; {iguais} começam no mesmo sítio", ia.len(), regras.len());
        for (a, b) in ia.iter().zip(&regras).take(40) {
            println!("{:<40} | {}", a.texto, b.texto);
        }
    }
}
