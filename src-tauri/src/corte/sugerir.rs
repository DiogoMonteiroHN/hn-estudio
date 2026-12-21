//! Primeiro corte automático a partir da transcrição com tempos: sugere tirar **pausas** e **takes repetidos**,
//! e monta a linha do tempo com as sugestões ACEITES. Nada é cortado sem o Davi aceitar (regra 3 do plano).
//!
//! Tudo aqui é cálculo puro (sem ficheiros nem ffmpeg), para se poder testar.

use crate::projecto::{
    Bruto, Clip, EstadoSugestao, LinhaDoTempo, Palavra, Projecto, Sugestao, TipoFaixa, TipoSugestao, Transcricao,
};

/// Afinação do primeiro corte. Os valores por omissão são um ponto de partida, a ajustar com brutos reais do Davi.
#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize)]
pub struct Afinacao {
    /// Silêncio a partir do qual se sugere tirar (ms). Regra da casa: sai toda a pausa acima de 0,25 s.
    pub pausa_minima_ms: i64,
    /// Respiração que fica de cada lado do corte (ms). Entre frases fica 2 × margem = 0,2 s de respiro.
    pub margem_ms: i64,
    /// Corte mínimo que vale a pena (ms): tirar menos do que 2 imagens só acrescenta um salto sem ganhar tempo.
    pub corte_minimo_ms: i64,
    /// No fim do ficheiro, fica a última palavra inteira mais isto (ms), com a pessoa em cena.
    pub fecho_ms: i64,
    /// Pedaços que ficam com menos do que isto (ms) colam-se ao vizinho (não se corta à volta deles).
    pub plano_minimo_ms: i64,
    /// Silêncio que separa frases (para procurar takes repetidos).
    pub separador_frases_ms: i64,
    /// Semelhança mínima (0–1) para dizer que uma frase é uma tentativa falhada da seguinte.
    pub semelhanca_take: f64,
}

impl Default for Afinacao {
    fn default() -> Self {
        // Porquê estes números (21/12/2026, regras de edição da casa):
        // - pausas > 0,25 s saem e o respiro entre frases fica ~0,2 s ⇒ margem de 100 ms de cada lado;
        // - uma pausa de 0,25–0,28 s só perderia < 80 ms (menos de 2 imagens a 25/30 fps): não se corta, porque
        //   um salto de imagem por 50 ms é pior do que a pausa — por isso `corte_minimo_ms` = 80;
        // - fecho de 0,5 s depois da última palavra, para nunca comer a última sílaba e a pessoa ficar em cena;
        // - planos de menos de 1 s colam-se ao vizinho.
        // ⚠️ Margens a confirmar com brutos reais do Davi (o silencedetect pode marcar o fim de uma sílaba fraca
        // como silêncio; a margem de 100 ms é o que a protege).
        Afinacao {
            pausa_minima_ms: 250,
            margem_ms: 100,
            corte_minimo_ms: 80,
            fecho_ms: 500,
            plano_minimo_ms: 1000,
            separador_frases_ms: 500,
            semelhanca_take: 0.6,
        }
    }
}

fn sugestao(tipo: TipoSugestao, bruto_id: &str, inicio_ms: i64, fim_ms: i64, motivo: String) -> Sugestao {
    Sugestao {
        id: crate::projecto::novo_id(),
        tipo,
        bruto_id: bruto_id.to_string(),
        inicio_ms,
        fim_ms,
        motivo,
        estado: EstadoSugestao::Pendente,
    }
}

/// «1,4 s»
pub fn segundos(ms: i64) -> String {
    format!("{:.1} s", ms as f64 / 1000.0).replace('.', ",")
}

/// «0:12»
pub fn relogio(ms: i64) -> String {
    let s = ms.max(0) / 1000;
    format!("{}:{:02}", s / 60, s % 60)
}

/// Pausas: o silêncio antes da primeira palavra, entre palavras e depois da última.
pub fn pausas(bruto_id: &str, duracao_ms: i64, palavras: &[Palavra], a: &Afinacao) -> Vec<Sugestao> {
    let mut v = Vec::new();
    if palavras.is_empty() {
        return v;
    }
    let mut empurrar = |inicio: i64, fim: i64, onde: &str| {
        let (i, f) = (inicio, fim);
        if f - i >= a.corte_minimo_ms {
            let motivo = format!("pausa de {} {onde}", segundos(f - i));
            v.push(sugestao(TipoSugestao::Pausa, bruto_id, i, f, motivo));
        }
    };
    // Início: corta até `margem` antes da primeira palavra.
    let primeira = palavras[0].inicio_ms;
    empurrar(0, (primeira - a.margem_ms).max(0), "no início");
    for par in palavras.windows(2) {
        let (fim, inicio) = (par[0].fim_ms, par[1].inicio_ms);
        if inicio - fim >= a.pausa_minima_ms {
            empurrar(fim + a.margem_ms, inicio - a.margem_ms, &format!("aos {}", relogio(fim)));
        }
    }
    let ultima = palavras.last().unwrap().fim_ms;
    if duracao_ms > 0 {
        empurrar((ultima + a.fecho_ms).min(duracao_ms), duracao_ms, "no fim");
    }
    v
}

/// Pausas a partir dos silêncios do SOM (preferido: os tempos das palavras do whisper são imprecisos).
/// Fica `margem` de respiração de cada lado; no início corta-se até `margem` antes da fala; no fim fica `fecho`.
pub fn pausas_do_som(bruto_id: &str, duracao_ms: i64, silencios: &[[i64; 2]], a: &Afinacao) -> Vec<Sugestao> {
    let mut v = Vec::new();
    for &[i, f] in silencios {
        let no_inicio = i <= 0;
        let no_fim = duracao_ms > 0 && f >= duracao_ms;
        let ci = if no_inicio { 0 } else if no_fim { i + a.fecho_ms } else { i + a.margem_ms };
        let cf = if no_fim { duracao_ms } else { f - a.margem_ms };
        if cf - ci < a.corte_minimo_ms {
            continue;
        }
        if f - i <= a.pausa_minima_ms {
            continue;
        }
        let onde = if no_inicio { "no início".to_string() } else if no_fim { "no fim".to_string() } else { format!("aos {}", relogio(i)) };
        v.push(sugestao(TipoSugestao::Pausa, bruto_id, ci, cf, format!("pausa de {} {onde}", segundos(f - i))));
    }
    v
}

/// Uma frase: palavras seguidas sem silêncio grande no meio.
#[derive(Debug, Clone)]
pub struct Frase {
    pub inicio_ms: i64,
    pub fim_ms: i64,
    pub palavras: Vec<String>,
    pub texto: String,
}

/// Minúsculas, sem acentos nem pontuação — para comparar o que foi dito.
pub fn normalizar(p: &str) -> String {
    p.chars()
        .flat_map(|c| c.to_lowercase())
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            c => c,
        })
        .filter(|c| c.is_alphanumeric())
        .collect()
}

fn termina_frase(texto: &str) -> bool {
    let t = texto.trim_end();
    t.ends_with('.') || t.ends_with('?') || t.ends_with('!') || t.ends_with('…')
}

pub fn frases(palavras: &[Palavra], a: &Afinacao) -> Vec<Frase> {
    let mut v: Vec<Frase> = Vec::new();
    let mut actual: Option<Frase> = None;
    let mut fim_anterior = i64::MIN;
    let mut acabou = false;
    for p in palavras {
        let norm = normalizar(&p.texto);
        let nova = actual.is_none() || acabou || p.inicio_ms - fim_anterior >= a.separador_frases_ms;
        if nova {
            if let Some(f) = actual.take() {
                v.push(f);
            }
            actual = Some(Frase { inicio_ms: p.inicio_ms, fim_ms: p.fim_ms, palavras: vec![], texto: String::new() });
        }
        let f = actual.as_mut().unwrap();
        f.fim_ms = p.fim_ms;
        if !f.texto.is_empty() {
            f.texto.push(' ');
        }
        f.texto.push_str(p.texto.trim());
        if !norm.is_empty() {
            f.palavras.push(norm);
        }
        fim_anterior = p.fim_ms;
        acabou = termina_frase(&p.texto);
    }
    if let Some(f) = actual {
        v.push(f);
    }
    v.retain(|f| !f.palavras.is_empty());
    v
}

/// Maior subsequência comum (em palavras).
fn lcs(a: &[String], b: &[String]) -> usize {
    let mut linha = vec![0usize; b.len() + 1];
    for x in a {
        let mut diag = 0;
        for (j, y) in b.iter().enumerate() {
            let guardado = linha[j + 1];
            linha[j + 1] = if x == y { diag + 1 } else { linha[j + 1].max(linha[j]) };
            diag = guardado;
        }
    }
    linha[b.len()]
}

/// Quanto da frase `a` volta a aparecer, pela mesma ordem, no começo da frase `b` (0–1).
/// Compara `a` com as primeiras `len(a)+2` palavras de `b`: uma tentativa falhada é o começo do take bom.
pub fn semelhanca(a: &[String], b: &[String]) -> f64 {
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    let inicio_b = &b[..b.len().min(a.len() + 2)];
    lcs(a, inicio_b) as f64 / a.len() as f64
}

/// Takes repetidos dentro de um bruto. Regra por omissão (a mesma que se pede ao Claude): **fica a última tentativa
/// COMPLETA** de cada frase. Uma cadeia de frases seguidas que dizem a mesma coisa (uma é o começo da outra, nos dois
/// sentidos) é uma série de tentativas; fica a última que tenha pelo menos 80% das palavras da mais longa, e saem as
/// outras — as de antes e as incompletas de depois.
pub fn takes_repetidos(bruto_id: &str, palavras: &[Palavra], a: &Afinacao) -> Vec<Sugestao> {
    let fs = frases(palavras, a);
    let repete = |x: &Frase, y: &Frase| {
        (x.palavras.len() >= 2 && semelhanca(&x.palavras, &y.palavras) >= a.semelhanca_take)
            || (y.palavras.len() >= 2 && semelhanca(&y.palavras, &x.palavras) >= a.semelhanca_take)
    };
    let resumo = |f: &Frase| {
        let r: String = f.texto.chars().take(40).collect();
        format!("{r}{}", if f.texto.chars().count() > 40 { "…" } else { "" })
    };
    let mut v = Vec::new();
    let mut i = 0;
    while i + 1 < fs.len() {
        let mut j = i;
        while j + 1 < fs.len() && repete(&fs[j], &fs[j + 1]) {
            j += 1;
        }
        if j == i {
            i += 1;
            continue;
        }
        let maior = fs[i..=j].iter().map(|f| f.palavras.len()).max().unwrap_or(0);
        let k = (i..=j).rev().find(|&x| fs[x].palavras.len() * 10 >= maior * 8).unwrap_or(j);
        if k > i {
            let tiradas = k - i;
            let motivo = format!(
                "take repetido: «{}» volta a ser dito aos {}; fica a última tentativa completa{}",
                resumo(&fs[i]),
                relogio(fs[k].inicio_ms),
                if tiradas > 1 { format!(" ({tiradas} tentativas tiradas)") } else { String::new() },
            );
            v.push(sugestao(TipoSugestao::TakeRepetido, bruto_id, (fs[i].inicio_ms - a.margem_ms).max(0), fs[k].inicio_ms - a.margem_ms, motivo));
        }
        if k < j {
            let fim = fs.get(j + 1).map(|f| f.inicio_ms - a.margem_ms).unwrap_or(fs[j].fim_ms + a.margem_ms);
            let motivo = format!("tentativa incompleta depois do take bom: «{}»; fica a de antes, completa", resumo(&fs[k + 1]));
            v.push(sugestao(TipoSugestao::TakeRepetido, bruto_id, fs[k + 1].inicio_ms - a.margem_ms, fim, motivo));
        }
        i = j + 1;
    }
    v
}

/// Takes repetidos ENTRE brutos: vários ficheiros com a mesma cena e plano na claquete → fica o take mais alto.
pub fn takes_entre_brutos(brutos: &[Bruto]) -> Vec<Sugestao> {
    let mut v = Vec::new();
    for b in brutos {
        let Some(q) = &b.claquete else { continue };
        let (Some(cena), Some(take)) = (&q.cena, q.take) else { continue };
        let melhor = brutos
            .iter()
            .filter_map(|o| {
                let oq = o.claquete.as_ref()?;
                (oq.cena.as_ref() == Some(cena) && oq.plano == q.plano).then_some(oq.take?)
            })
            .max()
            .unwrap_or(take);
        if take < melhor && b.media.duracao_ms > 0 {
            let motivo = format!("take {take} da cena {cena}: há o take {melhor}; fica o último");
            v.push(sugestao(TipoSugestao::TakeRepetido, &b.id, 0, b.media.duracao_ms, motivo));
        }
    }
    v
}

/// Todas as sugestões do projecto, a partir das transcrições. Substitui as pendentes; as que o Davi já aceitou ou
/// recusou mantêm-se (não se lhe pergunta duas vezes a mesma coisa).
pub fn sugerir(p: &Projecto, a: &Afinacao) -> Vec<Sugestao> {
    let mut v: Vec<Sugestao> = p.corte.sugestoes.iter().filter(|s| s.estado != EstadoSugestao::Pendente).cloned().collect();
    let ja_decidida = |n: &Sugestao, v: &[Sugestao]| {
        v.iter().any(|s| s.bruto_id == n.bruto_id && s.tipo == n.tipo && s.inicio_ms == n.inicio_ms && s.fim_ms == n.fim_ms)
    };
    let mut novas = takes_entre_brutos(&p.brutos);
    for t in &p.corte.transcricoes {
        let Some(b) = p.brutos.iter().find(|b| b.id == t.bruto_id) else { continue };
        match &t.claude {
            // O Claude leu a transcrição: os takes são os dele.
            Some(c) => novas.extend(c.takes.iter().map(|x| {
                sugestao(TipoSugestao::TakeRepetido, &b.id, x.inicio_ms, x.fim_ms, x.motivo.clone())
            })),
            None => novas.extend(takes_repetidos(&b.id, &t.palavras, a)),
        }
        if t.silencios_ms.is_empty() {
            novas.extend(pausas(&b.id, b.media.duracao_ms, &t.palavras, a));
        } else {
            novas.extend(pausas_do_som(&b.id, b.media.duracao_ms, &t.silencios_ms, a));
        }
    }
    for n in novas {
        if !ja_decidida(&n, &v) {
            v.push(n);
        }
    }
    v
}

/// Ordem dos brutos na linha do tempo: pela claquete (cena, plano, take) quando há, senão pela ordem de importação.
fn ordem(brutos: &[Bruto]) -> Vec<&Bruto> {
    let mut v: Vec<(usize, &Bruto)> = brutos.iter().enumerate().collect();
    v.sort_by(|(ia, a), (ib, b)| {
        let chave = |x: &Bruto| {
            x.claquete.as_ref().map(|q| {
                (
                    q.cena.as_deref().and_then(|c| c.parse::<u32>().ok()).unwrap_or(u32::MAX),
                    q.plano.as_deref().and_then(|c| c.parse::<u32>().ok()).unwrap_or(0),
                    q.take.unwrap_or(0),
                )
            })
        };
        match (chave(a), chave(b)) {
            (Some(ka), Some(kb)) => ka.cmp(&kb).then(ia.cmp(ib)),
            _ => ia.cmp(ib),
        }
    });
    v.into_iter().map(|(_, b)| b).collect()
}

/// Intervalos que ficam de `[0, duracao)` depois de tirar os cortes. Um pedaço com menos de `plano_minimo_ms`
/// cola-se ao vizinho mais próximo (o corte entre os dois é desfeito), para não haver planos-relâmpago.
pub fn intervalos_que_ficam(duracao_ms: i64, cortes: &[(i64, i64)], plano_minimo_ms: i64) -> Vec<(i64, i64)> {
    let mut fica = intervalos_brutos(duracao_ms, cortes);
    loop {
        if fica.len() < 2 {
            break;
        }
        let Some(k) = fica.iter().position(|(i, f)| f - i < plano_minimo_ms) else { break };
        // Vizinho com o corte mais pequeno pelo meio (o que menos muda o ritmo).
        let esquerda = (k > 0).then(|| fica[k].0 - fica[k - 1].1);
        let direita = (k + 1 < fica.len()).then(|| fica[k + 1].0 - fica[k].1);
        let com = match (esquerda, direita) {
            (Some(e), Some(d)) => if e <= d { k - 1 } else { k + 1 },
            (Some(_), None) => k - 1,
            _ => k + 1,
        };
        let (a, b) = (k.min(com), k.max(com));
        fica[a] = (fica[a].0, fica[b].1);
        fica.remove(b);
    }
    fica
}

fn intervalos_brutos(duracao_ms: i64, cortes: &[(i64, i64)]) -> Vec<(i64, i64)> {
    let mut cs: Vec<(i64, i64)> = cortes.iter().map(|&(i, f)| (i.max(0), f.min(duracao_ms))).filter(|(i, f)| f > i).collect();
    cs.sort();
    let mut fica = Vec::new();
    let mut pos = 0;
    for (i, f) in cs {
        if i > pos {
            fica.push((pos, i));
        }
        pos = pos.max(f);
    }
    if pos < duracao_ms {
        fica.push((pos, duracao_ms));
    }
    // Pedaços com menos de 2 imagens não servem para nada.
    fica.retain(|(i, f)| f - i >= 80);
    fica
}

/// Monta a faixa «Vídeo 1» com os brutos que têm transcrição, tirando os trechos das sugestões ACEITES.
/// O som da voz vai com o vídeo de cada clip. As outras faixas ficam como estão.
pub fn montar_linha_do_tempo(p: &Projecto, a: &Afinacao) -> LinhaDoTempo {
    let mut ltd = p.linha_do_tempo.clone();
    if !ltd.faixas.iter().any(|f| f.tipo == TipoFaixa::Video) {
        ltd = LinhaDoTempo::default();
    }
    let com_texto: std::collections::HashSet<&str> = p.corte.transcricoes.iter().map(|t| t.bruto_id.as_str()).collect();
    let mut clips = Vec::new();
    let mut posicao = 0;
    for b in ordem(&p.brutos) {
        if !com_texto.contains(b.id.as_str()) {
            continue;
        }
        let cortes: Vec<(i64, i64)> = p
            .corte
            .sugestoes
            .iter()
            .filter(|s| s.bruto_id == b.id && s.estado == EstadoSugestao::Aceite)
            .map(|s| (s.inicio_ms, s.fim_ms))
            .collect();
        for (i, f) in intervalos_que_ficam(b.media.duracao_ms, &cortes, a.plano_minimo_ms) {
            clips.push(Clip { id: crate::projecto::novo_id(), bruto_id: b.id.clone(), entrada_ms: i, saida_ms: f, posicao_ms: posicao, velocidade: 1.0 });
            posicao += f - i;
        }
    }
    let v1 = ltd.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video).unwrap();
    v1.clips = clips;
    ltd
}

/// Texto da transcrição de um bruto (para mostrar).
pub fn texto(t: &Transcricao) -> String {
    t.palavras.iter().map(|p| p.texto.trim()).collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{novo, Claquete, Media, Original};

    /// Palavras a partir de texto: cada palavra dura 300 ms; «|N» antes de uma palavra mete N ms de silêncio.
    fn falar(texto: &str) -> Vec<Palavra> {
        let mut t = 1000;
        let mut v = Vec::new();
        for tok in texto.split_whitespace() {
            if let Some(n) = tok.strip_prefix('|') {
                t += n.parse::<i64>().unwrap();
                continue;
            }
            v.push(Palavra { texto: tok.into(), inicio_ms: t, fim_ms: t + 300, confianca: None });
            t += 320;
        }
        v
    }

    fn bruto(id: &str, dur: i64, q: Option<(&str, u32)>) -> Bruto {
        Bruto {
            id: id.into(),
            nome: id.into(),
            original: Original { caminho: id.into(), disco: None, tamanho_bytes: 0, modificado_em: None },
            comprimido: None,
            media: Media { duracao_ms: dur, ..Default::default() },
            claquete: q.map(|(c, t)| Claquete { cena: Some(c.into()), take: Some(t), plano: Some("1".into()) }),
            ruido_da_sala: None,
        }
    }

    #[test]
    fn pausas_no_inicio_no_meio_e_no_fim() {
        let a = Afinacao::default();
        let p = falar("O erro que |1500 estraga a unha.");
        let s = pausas("b", 6000, &p, &a);
        // Início: corta até 100 ms antes da 1.ª palavra (1000 − 100).
        assert_eq!((s[0].inicio_ms, s[0].fim_ms), (0, 900));
        // Meio: «que» acaba em 1940, «estraga» começa em 1000+3*320+1500 = 3460: ficam 100 ms de cada lado
        // (respiro de 0,2 s) ⇒ corta 2040 → 3360.
        assert_eq!((s[1].inicio_ms, s[1].fim_ms), (2040, 3360));
        assert!(s[1].motivo.starts_with("pausa de 1,3 s"), "{}", s[1].motivo);
        // Fim: a última palavra acaba em 4400; fica inteira mais 0,5 s ⇒ corta 4900 → 6000.
        assert_eq!((s[2].inicio_ms, s[2].fim_ms), (4900, 6000));
        assert_eq!(s.len(), 3);
    }

    #[test]
    fn pausa_ate_0_25_s_fica_e_acima_sai() {
        // 180+20 = 200 ms entre palavras: fica.
        let s = pausas("b", 0, &falar("um |180 dois"), &Afinacao::default());
        assert!(s.iter().all(|x| x.motivo.contains("início")));
        // 300+20 = 320 ms: sai, ficando 0,2 s de respiro.
        let s = pausas("b", 0, &falar("um |300 dois"), &Afinacao::default());
        let meio: Vec<_> = s.iter().filter(|x| x.motivo.contains("aos")).collect();
        assert_eq!(meio.len(), 1);
        assert_eq!(meio[0].fim_ms - meio[0].inicio_ms, 120);
    }

    #[test]
    fn pausas_pelo_som() {
        let a = Afinacao::default();
        let s = pausas_do_som("b", 10_000, &[[0, 1200], [3000, 3500], [5000, 6500], [9000, 10_000]], &a);
        let v: Vec<(i64, i64)> = s.iter().map(|x| (x.inicio_ms, x.fim_ms)).collect();
        // [3000,3500] (0,5 s) também sai: ficam 0,2 s. No fim ficam 0,5 s depois da fala.
        assert_eq!(v, vec![(0, 1100), (3100, 3400), (5100, 6400), (9500, 10_000)]);
        assert!(s[2].motivo.contains("aos 0:05"));
    }

    #[test]
    fn take_falhado_e_repetido() {
        let a = Afinacao::default();
        let p = falar("O erro que estraga, |900 o erro que estraga a unha é a lima. |800 Primeiro a lima.");
        let fs = frases(&p, &a);
        assert_eq!(fs.len(), 3);
        let s = takes_repetidos("b", &p, &a);
        assert_eq!(s.len(), 1);
        assert_eq!(s[0].inicio_ms, fs[0].inicio_ms - 100);
        assert_eq!(s[0].fim_ms, fs[1].inicio_ms - 100);
        assert!(s[0].motivo.contains("fica a última tentativa completa"));
    }

    #[test]
    fn tres_tentativas_tiram_duas() {
        let a = Afinacao::default();
        let p = falar("hoje vamos falar |900 hoje vamos falar de |900 hoje vamos falar de gel");
        let s = takes_repetidos("b", &p, &a);
        assert_eq!(s.len(), 1);
        assert!(s[0].motivo.contains("2 tentativas"));
        let fs = frases(&p, &a);
        assert_eq!(s[0].fim_ms, fs[2].inicio_ms - 100);
    }

    #[test]
    fn ultima_tentativa_incompleta_nao_ganha() {
        let a = Afinacao::default();
        let p = falar("hoje vamos falar de gel |900 hoje vamos |900 Depois a lima.");
        let fs = frases(&p, &a);
        assert_eq!(fs.len(), 3);
        let s = takes_repetidos("b", &p, &a);
        // Fica a 1.ª (completa); sai a 2.ª (incompleta), até ao começo da frase seguinte.
        assert_eq!(s.len(), 1);
        assert_eq!((s[0].inicio_ms, s[0].fim_ms), (fs[1].inicio_ms - 100, fs[2].inicio_ms - 100));
        assert!(s[0].motivo.contains("incompleta"));
    }

    #[test]
    fn frases_diferentes_nao_sao_takes() {
        let p = falar("Primeiro a lima. |900 Depois o gel.");
        assert!(takes_repetidos("b", &p, &Afinacao::default()).is_empty());
    }

    #[test]
    fn normaliza_acentos() {
        assert_eq!(normalizar("Unhã,"), "unha");
        assert_eq!(normalizar("Ç"), "c");
    }

    #[test]
    fn takes_pela_claquete() {
        let bs = vec![bruto("t1", 5000, Some(("3", 1))), bruto("t2", 5000, Some(("3", 2))), bruto("x", 5000, Some(("4", 1)))];
        let s = takes_entre_brutos(&bs);
        assert_eq!(s.len(), 1);
        assert_eq!(s[0].bruto_id, "t1");
    }

    #[test]
    fn intervalos() {
        assert_eq!(intervalos_que_ficam(10_000, &[(0, 1000), (4000, 5000), (4500, 6000)], 1000), vec![(1000, 4000), (6000, 10_000)]);
        assert_eq!(intervalos_que_ficam(1000, &[(0, 1000)], 1000), vec![]);
        assert_eq!(intervalos_que_ficam(1000, &[], 1000), vec![(0, 1000)]);
    }

    #[test]
    fn planos_curtos_colam_ao_vizinho() {
        // Fica (0,3000), (3500,4000) [0,5 s] e (6000,9000): o pedaço curto cola ao da esquerda (corte de 0,5 s < 2 s).
        assert_eq!(intervalos_que_ficam(9000, &[(3000, 3500), (4000, 6000)], 1000), vec![(0, 4000), (6000, 9000)]);
        // Sem limite, ficam três.
        assert_eq!(intervalos_que_ficam(9000, &[(3000, 3500), (4000, 6000)], 0).len(), 3);
    }

    #[test]
    fn monta_linha_do_tempo_so_com_aceites_e_mantem_decisoes() {
        let mut p = novo("x", None);
        p.brutos = vec![bruto("b2", 6000, Some(("2", 1))), bruto("b1", 6000, Some(("1", 1)))];
        p.corte.transcricoes = vec![
            Transcricao { bruto_id: "b1".into(), motor: "t".into(), lingua: None, palavras: falar("O erro que |1500 estraga a unha."), silencios_ms: vec![], claude: None },
            Transcricao { bruto_id: "b2".into(), motor: "t".into(), lingua: None, palavras: falar("Primeiro a lima."), silencios_ms: vec![], claude: None },
        ];
        let a = Afinacao::default();
        p.corte.sugestoes = sugerir(&p, &a);
        assert!(p.corte.sugestoes.iter().all(|s| s.estado == EstadoSugestao::Pendente));
        // Sem nada aceite, cada bruto entra inteiro, pela ordem da claquete (b1 antes de b2).
        let l = montar_linha_do_tempo(&p, &a);
        let v1 = &l.faixas[0].clips;
        assert_eq!(v1.len(), 2);
        assert_eq!(v1[0].bruto_id, "b1");
        assert_eq!((v1[1].posicao_ms, v1[1].entrada_ms), (6000, 0));
        // Aceitar a pausa do meio de b1 parte-o em dois.
        let meio = p.corte.sugestoes.iter().position(|s| s.bruto_id == "b1" && s.motivo.contains("aos")).unwrap();
        p.corte.sugestoes[meio].estado = EstadoSugestao::Aceite;
        let l = montar_linha_do_tempo(&p, &a);
        let v1 = &l.faixas[0].clips;
        assert_eq!(v1.len(), 3);
        assert_eq!((v1[0].entrada_ms, v1[0].saida_ms), (0, 2040));
        assert_eq!((v1[1].entrada_ms, v1[1].posicao_ms), (3360, 2040));
        // Sugerir outra vez não desfaz a decisão do Davi nem a duplica.
        let de_novo = sugerir(&p, &a);
        assert_eq!(de_novo.iter().filter(|s| s.estado == EstadoSugestao::Aceite).count(), 1);
        assert_eq!(de_novo.len(), p.corte.sugestoes.len());
        // E o projecto continua válido.
        p.linha_do_tempo = l;
        crate::projecto::validar(&p).unwrap();
    }
}
