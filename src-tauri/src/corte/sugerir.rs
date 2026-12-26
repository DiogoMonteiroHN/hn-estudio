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
    /// Tira os «hum» de quem procura a palavra (`hesitacoes`).
    #[serde(default)]
    pub tira_hesitacoes: bool,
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
            tira_hesitacoes: false,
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

/// O silêncio que começa até aqui (ms) é o do início do ficheiro; o que acaba a menos de `TOLERANCIA_FIM_MS` do fim é o
/// do fim (a duração do som e a do vídeo raramente batem certo, e há sempre um clique ao parar a câmara).
const TOLERANCIA_INICIO_MS: i64 = 50;
const TOLERANCIA_FIM_MS: i64 = 250;

/// Os tempos das palavras deste motor servem para decidir cortes? Os do Scribe sim; os do whisper não.
fn tempos_fiaveis(motor: &str) -> bool {
    motor.starts_with("ElevenLabs Scribe")
}

/// Pausas a partir dos silêncios do SOM (preferido: os tempos das palavras do whisper são imprecisos).
/// Fica `margem` de respiração de cada lado; no início corta-se até `margem` antes da fala; no fim fica `fecho`.
/// Sem palavras não há pausas: um plano de pormenor sem fala não é um silêncio para tirar. Com `tempos_fiaveis`, um
/// «silêncio» com uma palavra lá dentro é fala baixa e não se corta.
pub fn pausas_do_som(bruto_id: &str, duracao_ms: i64, silencios: &[[i64; 2]], palavras: &[Palavra], tempos_fiaveis: bool, a: &Afinacao) -> Vec<Sugestao> {
    let mut v = Vec::new();
    if palavras.is_empty() {
        return v;
    }
    for &[i, f] in silencios {
        let no_inicio = i <= TOLERANCIA_INICIO_MS;
        let no_fim = duracao_ms > 0 && f >= duracao_ms - TOLERANCIA_FIM_MS;
        let ci = if no_inicio { 0 } else if no_fim { i + a.fecho_ms } else { i + a.margem_ms };
        let cf = if no_fim { duracao_ms } else { f - a.margem_ms };
        if cf - ci < a.corte_minimo_ms || f - i <= a.pausa_minima_ms {
            continue;
        }
        let com_fala = |w: &Palavra| (ci..cf).contains(&((w.inicio_ms + w.fim_ms) / 2));
        if tempos_fiaveis && palavras.iter().any(com_fala) {
            continue;
        }
        let onde = if no_inicio { "no início".to_string() } else if no_fim { "no fim".to_string() } else { format!("aos {}", relogio(i)) };
        v.push(sugestao(TipoSugestao::Pausa, bruto_id, ci, cf, format!("pausa de {} {onde}", segundos(f - i))));
    }
    v
}

/// Um som de quem procura a palavra, e não uma palavra: «hum», «hmm», «ãh», «ahn», «éé», «eh». Nunca «um», «há», «é», «ah» nem «ahã», que querem
/// dizer alguma coisa, nem «mm» ou «5mm», que são milímetros, nem com um ponto de interrogação, que é uma pergunta.
pub fn e_hesitacao(texto: &str) -> bool {
    if texto.contains(['?', '-', '&']) || texto.contains(char::is_numeric) {
        return false;
    }
    let letras: String = texto.to_lowercase().chars().filter(|c| c.is_alphabetic()).collect();
    // As letras sem as repetidas: «Hmmm…» é «hm».
    let mut som = String::new();
    letras.chars().for_each(|c| if !som.ends_with(c) { som.push(c) });
    let quantas = letras.chars().count();
    let compridas = quantas > som.chars().count();
    matches!(som.as_str(), "hum" | "hm" | "uh" | "uhm" | "hã" | "ãh" | "ã" | "ahn" | "han" | "ehm" | "eh" | "éh") || (compridas && matches!(som.as_str(), "é" | "um")) || (som == "m" && quantas > 2)
}

/// O mesmo, sabendo a palavra a seguir: em «eh pá» o «eh» não é uma hesitação.
pub fn hesita(texto: &str, a_seguir: Option<&str>) -> bool {
    e_hesitacao(texto) && !(normalizar(texto) == "eh" && a_seguir.is_some_and(|w| matches!(normalizar(w).as_str(), "pa" | "la")))
}
fn quais_hesitam(palavras: &[Palavra]) -> Vec<bool> {
    palavras.iter().enumerate().map(|(k, w)| hesita(&w.texto, palavras.get(k + 1).map(|w| w.texto.as_str()))).collect()
}

/// Encostado a uma palavra, o «hum» não se tira: levava um bocado dela.
const ENCOSTADO_MS: i64 = 50;
/// A folga à volta do «hum», e quanto o corte entra na pausa ao lado, para não ficar um resto entre os dois.
const FOLGA_DO_HUM_MS: i64 = 30;

/// Os «hum» a tirar. Para quem ouve, são silêncio: contam como uma pausa entre as duas palavras de verdade, e saem com a mesma régua. Só com os
/// tempos do Scribe; os do whisper falham por mais do que dura um «hum».
pub fn hesitacoes(bruto_id: &str, palavras: &[Palavra], a: &Afinacao) -> Vec<Sugestao> {
    let mut v: Vec<Sugestao> = Vec::new();
    let hum = quais_hesitam(palavras);
    let mut k = 0;
    while k < palavras.len() {
        if !hum[k] {
            k += 1;
            continue;
        }
        let ate = (k..palavras.len()).find(|&x| !hum[x]).unwrap_or(palavras.len());
        let (de, fim) = (palavras[k].inicio_ms, palavras[ate - 1].fim_ms);
        let antes = k.checked_sub(1).map(|x| palavras[x].fim_ms);
        let depois = palavras.get(ate).map(|w| w.inicio_ms);
        let dito = palavras[k..ate].iter().map(|w| w.texto.trim().trim_matches(['.', ',', '…'])).collect::<Vec<_>>().join(" ");
        k = ate;
        // Depois da última palavra não se mexe: é aí que a pessoa fecha a boca, e o vídeo precisa disso para acabar.
        let Some(depois) = depois else { break };
        let encostado = antes.is_some_and(|x| de - x < ENCOSTADO_MS) || depois - fim < ENCOSTADO_MS;
        if encostado || depois - antes.unwrap_or(de) < a.pausa_minima_ms {
            continue;
        }
        // Do lado de uma pausa, que se tira ela própria (ou fica, se nela se vê trabalho), só se entra um pouco; senão, fica o respiro de sempre.
        let entra = |espaco: i64| if espaco >= a.pausa_minima_ms { a.margem_ms + 2 * FOLGA_DO_HUM_MS } else { (espaco - a.margem_ms).max(FOLGA_DO_HUM_MS) };
        let (inicio, fim) = ((de - antes.map_or(a.margem_ms, |x| entra(de - x))).max(0), fim + entra(depois - fim));
        // Entre dois «hum» não fica uma palavra solta: era um plano que passa num instante.
        if v.last().is_some_and(|u| inicio - u.fim_ms < a.plano_minimo_ms) {
            continue;
        }
        v.push(sugestao(TipoSugestao::Hesitacao, bruto_id, inicio, fim, format!("«{dito}» aos {}", relogio(de))));
    }
    v
}

/// Os silêncios partidos pelos «hum» que saem: cada lado é uma pausa por si, e quem quiser o «hum» de volta não tem uma pausa por cima dele a tirá-lo.
fn partidos_pelos_hum(silencios: &[[i64; 2]], palavras: &[Palavra], tirados: &[Sugestao]) -> Vec<[i64; 2]> {
    let sai = |w: &Palavra| tirados.iter().any(|s| w.inicio_ms >= s.inicio_ms && w.fim_ms <= s.fim_ms);
    let hums: Vec<&Palavra> = palavras.iter().zip(quais_hesitam(palavras)).filter(|(w, hum)| *hum && sai(w)).map(|x| x.0).collect();
    let mut v = Vec::new();
    for &[i, f] in silencios {
        let mut de = i;
        for w in hums.iter().filter(|w| (i..f).contains(&((w.inicio_ms + w.fim_ms) / 2))) {
            v.push([de, w.inicio_ms]);
            de = w.fim_ms;
        }
        v.push([de, f]);
    }
    v.retain(|[i, f]| f > i);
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

pub(crate) fn termina_frase(texto: &str) -> bool {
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
    sugerir_sem(p, a, &Default::default())
}

/// Num vídeo curto tirado de uma gravação, o que está antes e depois do trecho sai sempre, por pouco que seja: a imagem ainda é da frase do lado,
/// e uma pausa pequena de mais para se tirar deixava-a lá.
fn sem_o_que_se_cortou_a_mais(mut pausas: Vec<Sugestao>, bruto_id: &str, dura: i64, [de, ate]: [i64; 2]) -> Vec<Sugestao> {
    if ate <= de {
        return pausas;
    }
    let comeca = pausas.iter().filter(|s| s.inicio_ms <= 0).map(|s| s.fim_ms).max().unwrap_or(0).max(de);
    let acaba = pausas.iter().filter(|s| s.fim_ms >= dura).map(|s| s.inicio_ms).min().unwrap_or(dura).min(ate);
    pausas.retain(|s| s.inicio_ms > 0 && s.fim_ms < dura);
    for (i, f, porque) in [(0, comeca, "antes do trecho escolhido"), (acaba, dura, "depois do trecho escolhido")] {
        if f > i {
            pausas.push(sugestao(TipoSugestao::Pausa, bruto_id, i, f, porque.into()));
        }
    }
    pausas
}

/// `ja_vistos`: os brutos em que não se perguntam «hum» novos. Nem as pausas que só existem por o «hum» partir o silêncio.
fn sugerir_sem(p: &Projecto, a: &Afinacao, ja_vistos: &std::collections::BTreeSet<&str>) -> Vec<Sugestao> {
    // Os planos por decidir são perguntas da IA (`ia::montar`): não saem daqui, por isso também não se refazem aqui.
    let mut v: Vec<Sugestao> =
        p.corte.sugestoes.iter().filter(|s| s.estado != EstadoSugestao::Pendente || s.tipo == TipoSugestao::Plano).cloned().collect();
    // A mesma sugestão: o mesmo trecho, ou quase (≥ 80% em comum) — analisar de novo mexe os tempos uns milissegundos.
    let ja_decidida = |n: &Sugestao, v: &[Sugestao]| {
        v.iter().filter(|s| s.bruto_id == n.bruto_id && s.tipo == n.tipo).any(|s| {
            let comum = s.fim_ms.min(n.fim_ms) - s.inicio_ms.max(n.inicio_ms);
            let uniao = s.fim_ms.max(n.fim_ms) - s.inicio_ms.min(n.inicio_ms);
            // Uma pausa ou um «hum» dentro de outro já decidido é o mesmo: o respiro que se deixa muda com o objectivo do vídeo.
            let menor = (s.fim_ms - s.inicio_ms).min(n.fim_ms - n.inicio_ms);
            comum * 10 >= uniao * 8 || (n.tipo != TipoSugestao::TakeRepetido && menor > 0 && comum * 10 >= menor * 8)
        })
    };
    // Duas câmaras a dizer o mesmo não são dois takes.
    let calados = crate::camaras::calados(p);
    v.retain(|s| !calados.contains(&s.bruto_id));
    let com_som: Vec<Bruto> = p.brutos.iter().filter(|b| !calados.contains(&b.id)).cloned().collect();
    let mut novas = takes_entre_brutos(&com_som);
    for t in p.corte.transcricoes.iter().filter(|t| !calados.contains(&t.bruto_id)) {
        let Some(b) = p.brutos.iter().find(|b| b.id == t.bruto_id) else { continue };
        let takes: Vec<Sugestao> = match &t.claude {
            // O Claude leu a transcrição: os takes são os dele.
            Some(c) => c.takes.iter().map(|x| sugestao(TipoSugestao::TakeRepetido, &b.id, x.inicio_ms, x.fim_ms, x.motivo.clone())).collect(),
            None => takes_repetidos(&b.id, &t.palavras, a),
        };
        let fiaveis = tempos_fiaveis(&t.motor);
        let mut hums = if fiaveis && a.tira_hesitacoes { hesitacoes(&b.id, &t.palavras, a) } else { vec![] };
        // A conversa de quem filma não é a voz do vídeo: aí o plano corta-se pelo que se vê.
        hums.retain(|s| !super::legendas::conversa_de_fundo(p, &b.id, s.inicio_ms, s.fim_ms) && (!ja_vistos.contains(b.id.as_str()) || ja_decidida(s, &v)));
        let dura = t.palavras.iter().map(|w| w.fim_ms).max().unwrap_or(0).max(b.media.duracao_ms);
        let pausas = loop {
            let pausas = if t.silencios_ms.is_empty() {
                pausas(&b.id, b.media.duracao_ms, &t.palavras, a)
            } else {
                pausas_do_som(&b.id, b.media.duracao_ms, &partidos_pelos_hum(&t.silencios_ms, &t.palavras, &hums), &t.palavras, fiaveis, a)
            };
            // Um «hum» que deixasse um bocadinho entre ele e o corte ao lado fica: para não haver esse plano-relâmpago, a montagem trazia
            // de volta a pausa inteira.
            let cortes: Vec<(i64, i64)> = takes.iter().chain(&pausas).chain(&hums).map(|s| (s.inicio_ms, s.fim_ms)).collect();
            let fica = intervalos_brutos(dura, &cortes);
            let curto = |x: Option<&(i64, i64)>| x.is_some_and(|(i, f)| f - i < a.plano_minimo_ms);
            let antes = hums.len();
            hums.retain(|s| !curto(fica.iter().rev().find(|x| x.1 <= s.inicio_ms)) && !curto(fica.iter().find(|x| x.0 >= s.fim_ms)));
            if hums.len() == antes {
                break pausas;
            }
        };
        let pausas = match p.origem.as_ref().filter(|o| o.bruto_id == b.id) {
            Some(o) => sem_o_que_se_cortou_a_mais(pausas, &b.id, b.media.duracao_ms, o.ouve_se_ms),
            None => pausas,
        };
        novas.extend(takes.into_iter().chain(hums).chain(pausas));
    }
    for n in novas {
        if !ja_decidida(&n, &v) {
            v.push(n);
        }
    }
    v
}

/// O mesmo, para depois de uma análise. Num vídeo já montado, os «hum» dos brutos que já lá estão não se perguntam: apareciam cortes por decidir
/// num vídeo acabado, e sem os decidir não se exportava. «Montar outra vez» trata deles.
pub fn por_decidir(p: &Projecto, a: &Afinacao) -> Vec<Sugestao> {
    if !p.linha_do_tempo.editada_a_mao && !p.ia.decisoes.iter().any(|d| d.area == "corte") {
        return sugerir(p, a);
    }
    // Também os que ficaram todos de fora, ou que só se vêem por cima de outro: já se decidiu o que se faz com eles.
    let clips = super::exportar::clips_de_video(p);
    let na_linha = clips.iter().flat_map(|c| [Some(c.bruto_id.as_str()), c.por_cima.as_ref().map(|x| x.bruto_id.as_str())]).flatten();
    let decididos = p.corte.sugestoes.iter().filter(|s| s.estado != EstadoSugestao::Pendente).map(|s| s.bruto_id.as_str());
    // Um que se juntou depois, e já se perguntou por ele, continua à espera de resposta.
    let a_espera = |b: &str| p.corte.sugestoes.iter().any(|s| s.bruto_id == b && s.tipo == TipoSugestao::Hesitacao && s.estado == EstadoSugestao::Pendente);
    sugerir_sem(p, a, &na_linha.chain(decididos).filter(|b| !a_espera(b)).collect())
}

/// Ordem dos brutos na linha do tempo: primeiro os que têm claquete (cena, plano, take), depois os outros pela ordem
/// de importação. A chave é uma só para todos, para a ordem ser total (misturar dois critérios dava ordens erradas).
pub(crate) fn ordem(brutos: &[Bruto]) -> Vec<&Bruto> {
    let mut v: Vec<&Bruto> = brutos.iter().collect();
    // `sort_by_key` é estável: em empate fica a ordem de importação.
    v.sort_by_key(|b| match &b.claquete {
        Some(q) => (
            0,
            q.cena.as_deref().and_then(|c| c.parse::<u32>().ok()).unwrap_or(u32::MAX),
            q.plano.as_deref().and_then(|c| c.parse::<u32>().ok()).unwrap_or(0),
            q.take.unwrap_or(0),
        ),
        None => (1, 0, 0, 0),
    });
    v
}

/// Intervalos que ficam de `[0, duracao)` depois de tirar as `pausas` e os `takes`. Um pedaço com menos de
/// `plano_minimo_ms` cola-se ao vizinho mais próximo (o corte entre os dois é desfeito), para não haver
/// planos-relâmpago. Só cortes de PAUSA se desfazem: colar por cima de um take traria de volta a tentativa falhada
/// que o Davi mandou tirar. Entre dois takes, o pedaço curto fica como está.
pub fn intervalos_que_ficam(duracao_ms: i64, pausas: &[(i64, i64)], takes: &[(i64, i64)], plano_minimo_ms: i64) -> Vec<(i64, i64)> {
    let todos: Vec<(i64, i64)> = pausas.iter().chain(takes).copied().collect();
    let mut fica = intervalos_brutos(duracao_ms, &todos);
    // Tamanho do corte entre `fica[x]` e `fica[x + 1]`, se se puder desfazer.
    let corte = |fica: &[(i64, i64)], x: usize| {
        let (i, f) = (fica[x].1, fica[x + 1].0);
        (!takes.iter().any(|&(ti, tf)| ti < f && tf > i)).then_some(f - i)
    };
    let mut k = 0;
    while k < fica.len() {
        if fica[k].1 - fica[k].0 >= plano_minimo_ms {
            k += 1;
            continue;
        }
        // Vizinho com o corte mais pequeno pelo meio (o que menos muda o ritmo).
        let esquerda = if k > 0 { corte(&fica, k - 1) } else { None };
        let direita = if k + 1 < fica.len() { corte(&fica, k) } else { None };
        let a = match (esquerda, direita) {
            (Some(e), Some(d)) => if e <= d { k - 1 } else { k },
            (Some(_), None) => k - 1,
            (None, Some(_)) => k,
            (None, None) => {
                k += 1;
                continue;
            }
        };
        fica[a].1 = fica[a + 1].1;
        fica.remove(a + 1);
        k = a; // o pedaço colado pode ainda ser curto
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
    // De uma aula com várias câmaras, só entra o que dá o som.
    let calados = crate::camaras::calados(p);
    let com_texto: std::collections::HashSet<&str> = p.corte.transcricoes.iter().map(|t| t.bruto_id.as_str()).filter(|id| !calados.contains(*id)).collect();
    let mut clips = Vec::new();
    let mut posicao = 0;
    for b in ordem(&p.brutos) {
        if !com_texto.contains(b.id.as_str()) {
            continue;
        }
        let aceites = |tipo: TipoSugestao| -> Vec<(i64, i64)> {
            p.corte
                .sugestoes
                .iter()
                .filter(|s| s.bruto_id == b.id && s.estado == EstadoSugestao::Aceite && s.tipo == tipo)
                .map(|s| (s.inicio_ms, s.fim_ms))
                .collect()
        };
        let (pausas, mut takes) = (aceites(TipoSugestao::Pausa), aceites(TipoSugestao::TakeRepetido));
        takes.extend(aceites(TipoSugestao::Plano)); // o que a IA deixou de fora também não se cola ao vizinho
        takes.extend(aceites(TipoSugestao::Hesitacao)); // nem um «hum» volta para dar corpo a um pedaço curto
        for (i, f) in intervalos_que_ficam(b.media.duracao_ms, &pausas, &takes, a.plano_minimo_ms) {
            clips.push(Clip { id: crate::projecto::novo_id(), bruto_id: b.id.clone(), entrada_ms: i, saida_ms: f, posicao_ms: posicao, velocidade: 1.0, cor: None, camara: None, por_cima: None });
            posicao += f - i;
        }
    }
    let mut clips = crate::ia::ordem::ordenar(clips, p.ia.ordem());
    // O pormenor que abre o vídeo não conta para mais nada: não é um dos planos escolhidos, e o de onde sai fica com o que era dele.
    let abre = p.ia.abre().filter(|x| !clips.is_empty() && com_texto.contains(x.trecho.bruto_id.as_str()));
    let v1 = ltd.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video).unwrap();
    // O que estava por cima de quem fala volta a pôr-se em `por_cima::montada`: aqui só contam os planos dele.
    v1.clips.sort_by_key(|c| c.posicao_ms);
    v1.clips = crate::ia::por_cima::levantar(&v1.clips, |_| true).0;
    // A cor que se deu a um trecho fica com ele: cada clip novo herda a do antigo com que mais coincide. E o nome (id)
    // também: é por ele que se sabe que planos estão trancados, têm efeitos ou foram acertados com a música.
    let mut dados = std::collections::HashSet::new();
    for c in &mut clips {
        let em_comum = |x: &&Clip| x.saida_ms.min(c.saida_ms) - x.entrada_ms.max(c.entrada_ms);
        let antigo = v1.clips.iter().filter(|x| x.bruto_id == c.bruto_id && em_comum(x) > 0 && p.ia.abertura(&x.id).is_none()).max_by_key(em_comum);
        c.cor = antigo.and_then(|x| x.cor);
        c.camara = antigo.and_then(|x| x.camara.clone());
        if let Some(id) = antigo.map(|x| &x.id).filter(|id| dados.insert((*id).clone())) {
            c.id = id.clone();
        }
    }
    if let Some(x) = abre {
        let t = &x.trecho;
        let cor = v1.clips.iter().find(|c| c.id == x.clip_id).or_else(|| clips.iter().find(|c| c.bruto_id == t.bruto_id && c.entrada_ms < t.fim_ms && c.saida_ms > t.inicio_ms)).and_then(|c| c.cor);
        let saida_ms = p.brutos.iter().find(|b| b.id == t.bruto_id).map_or(t.fim_ms, |b| t.fim_ms.min(b.media.duracao_ms));
        clips.iter_mut().for_each(|c| c.posicao_ms += saida_ms - t.inicio_ms);
        clips.insert(0, Clip { id: x.clip_id.clone(), bruto_id: t.bruto_id.clone(), entrada_ms: t.inicio_ms, saida_ms, posicao_ms: 0, velocidade: 1.0, cor, camara: None, por_cima: None });
    }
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

    /// O respiro à volta das pausas depende do objectivo: mudar de objectivo não volta a perguntar pelas já decididas.
    #[test]
    fn uma_pausa_decidida_nao_volta_com_outro_respiro() {
        let mut p = projecto_com(bruto("b", 10_000, None), falar("um |1000 dois"), vec![], "ElevenLabs Scribe v2");
        let curto = Afinacao::default();
        let largo = Afinacao { pausa_minima_ms: 900, margem_ms: 250, ..curto };
        p.corte.sugestoes = sugerir(&p, &curto);
        p.corte.sugestoes.iter_mut().for_each(|s| s.estado = EstadoSugestao::Aceite);
        let antes = p.corte.sugestoes.len();
        assert!(antes > 0);
        assert_eq!(sugerir(&p, &largo).len(), antes, "{:?}", sugerir(&p, &largo));
    }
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
            original: Original { caminho: id.into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None,
            media: Media { duracao_ms: dur, ..Default::default() },
            claquete: q.map(|(c, t)| Claquete { cena: Some(c.into()), take: Some(t), plano: Some("1".into()) }),
            ruido_da_sala: None,
        }
    }

    fn projecto_com(b: Bruto, palavras: Vec<Palavra>, silencios_ms: Vec<[i64; 2]>, motor: &str) -> Projecto {
        let mut p = novo("x", None);
        p.corte.transcricoes = vec![Transcricao { bruto_id: b.id.clone(), motor: motor.into(), feita_em: String::new(), lingua: None, palavras, silencios_ms, claude: None }];
        p.brutos = vec![b];
        p
    }

    /// Defeito 1: com claquete nuns brutos e noutros não, o comparador não era uma ordem total.
    #[test]
    fn ordem_com_e_sem_claquete() {
        let bs = vec![bruto("cena2", 1, Some(("2", 1))), bruto("sem1", 1, None), bruto("cena1", 1, Some(("1", 1))), bruto("sem2", 1, None)];
        let ids: Vec<&str> = ordem(&bs).iter().map(|b| b.id.as_str()).collect();
        assert_eq!(ids, vec!["cena1", "cena2", "sem1", "sem2"]);
        // Muitos brutos misturados: o sort do Rust pode dar panic quando a ordem não é total.
        let muitos: Vec<Bruto> = (0..60).map(|i| {
            let cena = (60 - i).to_string();
            bruto(&i.to_string(), 1, if i % 3 == 0 { None } else { Some((cena.as_str(), 1)) })
        }).collect();
        assert_eq!(ordem(&muitos).len(), 60);
    }

    #[test]
    fn so_os_sons_de_quem_procura_a_palavra_sao_hesitacoes() {
        for x in ["hum", "Hum,", "Hummm…", "hmm", "Mmm.", "hã", "ãh", "ahn", "éé", "Ééé…", "ehh", "umm", "uhm"] {
            assert!(e_hesitacao(x), "{x}");
        }
        for x in ["um", "Um", "uma", "há", "é", "É.", "ah", "Ah!", "oh", "a", "e", "ou", "em", "eu", "Hum?", "hã?", "hum-hum", "ahã", "unha", "humor", "mm2x", "mm", "5mm", "1,5mm.", "H&M", "1", "…"] {
            assert!(!e_hesitacao(x), "{x}");
        }
        assert!(!hesita("Eh", Some("pá,")) && hesita("eh", Some("hoje")) && hesita("eh", None));
    }

    #[test]
    fn o_hum_sai_com_o_silencio_a_volta_e_as_palavras_ficam_inteiras() {
        let a = Afinacao { tira_hesitacoes: true, ..Default::default() };
        // «Hoje vamos», 0,1 s, «hum», 0,2 s, «hmm», 0,3 s, «limar a unha»; e no fim um «hum» encostado à palavra seguinte.
        let v = falar("Hoje vamos |80 hum, |180 hmm |280 limar a unha com calma e |80 hum sem pressa hum");
        let s = hesitacoes("b", &v, &a);
        assert_eq!(s.len(), 1, "{s:?}");
        let (vamos, limar) = (&v[1], &v[4]);
        assert_eq!((s[0].tipo, s[0].motivo.as_str()), (TipoSugestao::Hesitacao, "«hum hmm» aos 0:01"));
        assert!(s[0].inicio_ms >= vamos.fim_ms && s[0].inicio_ms < v[2].inicio_ms && s[0].fim_ms > v[3].fim_ms && s[0].fim_ms <= limar.inicio_ms - 100, "{s:?}");
        // Numa aula só sai quando a paragem é comprida.
        assert!(hesitacoes("b", &v, &Afinacao { pausa_minima_ms: 1500, margem_ms: 250, ..a }).is_empty());
        // Entre dois «hum» não fica uma palavra solta.
        assert_eq!(hesitacoes("b", &falar("Bem |100 hum |100 então |100 hum |100 vamos lá"), &a).len(), 1);
        assert!(hesitacoes("b", &falar("hum"), &a).is_empty());
    }

    #[test]
    fn com_o_hum_entre_duas_pausas_a_linha_do_tempo_fica_sem_ele() {
        // As palavras duram 0,3 s; o som cala-se 0,6 s antes do «hum» e 0,7 s depois.
        let v = falar("Hoje vamos mostrar como se lima |600 hum |700 a unha com muita calma e sem pressa nenhuma");
        let hum = v.iter().position(|w| w.texto == "hum").unwrap();
        let silencios = vec![[v[hum - 1].fim_ms, v[hum].inicio_ms], [v[hum].fim_ms, v[hum + 1].inicio_ms]];
        let mut p = projecto_com(bruto("b", 9_000, None), v.clone(), silencios, "ElevenLabs Scribe v2");
        let fica = |p: &mut Projecto, a: &Afinacao| {
            p.corte.sugestoes = sugerir(p, a);
            p.corte.sugestoes.iter_mut().for_each(|s| s.estado = EstadoSugestao::Aceite);
            montar_linha_do_tempo(p, a).faixas[0].clips.iter().map(|c| (c.entrada_ms, c.saida_ms)).collect::<Vec<_>>()
        };
        let sem = fica(&mut p, &Afinacao::default());
        assert!(sem.iter().any(|(i, f)| *i < v[hum].inicio_ms && *f > v[hum].fim_ms), "sem isto, o «hum» colava-se a uma das frases: {sem:?}");
        let com = fica(&mut p, &Afinacao { tira_hesitacoes: true, ..Default::default() });
        assert_eq!(com.len(), 2, "um corte só: {com:?}");
        assert_eq!((com[0].1, com[1].0), (v[hum - 1].fim_ms + 100, v[hum + 1].inicio_ms - 100), "{com:?}");
        // Com os tempos do whisper não se arrisca.
        p.corte.transcricoes[0].motor = "whisper".into();
        p.corte.sugestoes.clear();
        assert!(sugerir(&p, &Afinacao { tira_hesitacoes: true, ..Default::default() }).iter().all(|s| s.tipo == TipoSugestao::Pausa));
    }

    fn w(texto: &str, inicio_ms: i64, fim_ms: i64) -> Palavra {
        Palavra { texto: texto.into(), inicio_ms, fim_ms, confianca: None }
    }
    /// As sugestões todas aceites, e os pedaços que ficam.
    fn tudo_aceite(p: &mut Projecto, a: &Afinacao) -> Vec<(i64, i64)> {
        p.corte.sugestoes = sugerir(p, a);
        p.corte.sugestoes.iter_mut().filter(|s| s.estado == EstadoSugestao::Pendente).for_each(|s| s.estado = EstadoSugestao::Aceite);
        montar_linha_do_tempo(p, a).faixas[0].clips.iter().map(|c| (c.entrada_ms, c.saida_ms)).collect()
    }

    /// «Então,» sozinho entre 8 s calados e um «hum»: tirar o «hum» trazia os 8 s de volta.
    #[test]
    fn um_hum_nao_traz_de_volta_a_pausa_ao_lado() {
        let mut v = vec![w("isto", 7000, 8000), w("assim.", 8000, 9000), w("Então,", 17_000, 17_450), w("hum,", 17_600, 17_950)];
        v.extend((0..6).map(|k| w("agora", 18_100 + k * 400, 18_450 + k * 400)));
        let mut p = projecto_com(bruto("b", 21_000, None), v, vec![[0, 7000], [9000, 17_000]], "ElevenLabs Scribe v2");
        let a = Afinacao { tira_hesitacoes: true, ..Default::default() };
        assert_eq!(tudo_aceite(&mut p, &a), [(6900, 9100), (16_900, 21_000)]);
        // Com a frase mais comprida, sai como os outros.
        p.corte.transcricoes[0].palavras[2].fim_ms = 17_450 + 900;
        p.corte.transcricoes[0].palavras[3..].iter_mut().for_each(|w| (w.inicio_ms, w.fim_ms) = (w.inicio_ms + 900, w.fim_ms + 900));
        p.corte.sugestoes.clear();
        assert_eq!(tudo_aceite(&mut p, &a).len(), 3);
    }

    /// Um «hum» dito baixinho está dentro de um só silêncio. Quem o recusa fica com ele, e com as pausas dos lados tiradas.
    #[test]
    fn um_hum_recusado_volta_mesmo_se_foi_dito_baixinho() {
        let v = vec![w("aqui", 0, 1400), w("hum", 2000, 2300), w("vamos", 3000, 5000)];
        let mut p = projecto_com(bruto("b", 5000, None), v, vec![[1450, 2950]], "ElevenLabs Scribe v2");
        let a = Afinacao { tira_hesitacoes: true, ..Default::default() };
        assert_eq!(tudo_aceite(&mut p, &a), [(0, 1550), (2850, 5000)]);
        p.corte.sugestoes.iter_mut().filter(|s| s.tipo == TipoSugestao::Hesitacao).for_each(|s| s.estado = EstadoSugestao::Recusada);
        let ouve_se = |v: Vec<(i64, i64)>| v.iter().any(|(i, f)| *i <= 2000 && *f >= 2300);
        assert!(ouve_se(montar_linha_do_tempo(&p, &a).faixas[0].clips.iter().map(|c| (c.entrada_ms, c.saida_ms)).collect()));
        // Nem montando outra vez, nem com o respiro de outro objectivo.
        for a in [a.clone(), Afinacao { margem_ms: 250, pausa_minima_ms: 500, ..a }] {
            assert!(ouve_se(tudo_aceite(&mut p.clone(), &a)));
        }
    }

    /// Um vídeo feito antes de se tirarem os «hum»: juntar um bruto e analisar não abre cortes no que já estava acabado.
    #[test]
    fn num_video_ja_montado_so_se_perguntam_os_hum_dos_brutos_novos() {
        let fala = || vec![w("aqui", 0, 1400), w("hum", 1700, 2000), w("vamos", 2300, 5000)];
        let mut p = projecto_com(bruto("b", 5000, None), fala(), vec![], "ElevenLabs Scribe v2");
        let a = Afinacao { tira_hesitacoes: true, ..Default::default() };
        p.linha_do_tempo = montar_linha_do_tempo(&p, &a);
        p.brutos.push(bruto("novo", 5000, None));
        p.corte.transcricoes.push(crate::projecto::Transcricao { bruto_id: "novo".into(), ..p.corte.transcricoes[0].clone() });
        let de = |v: Vec<Sugestao>| v.into_iter().filter(|s| s.tipo == TipoSugestao::Hesitacao).map(|s| s.bruto_id).collect::<Vec<_>>();
        assert_eq!(de(por_decidir(&p, &a)), ["b", "novo"]);
        p.linha_do_tempo.editada_a_mao = true;
        assert_eq!((de(por_decidir(&p, &a)), de(sugerir(&p, &a)).len()), (vec!["novo".to_string()], 2));
        // Nem as pausas dos lados de um «hum» dito baixinho: sem se perguntar por ele, o silêncio não se parte.
        p.corte.transcricoes[0].silencios_ms = vec![[1450, 2250]];
        let do_antigo = |v: Vec<Sugestao>| v.into_iter().filter(|s| s.bruto_id == "b").count();
        assert_eq!(do_antigo(por_decidir(&p, &a)), do_antigo(sugerir(&p, &Afinacao { tira_hesitacoes: false, ..a.clone() })));
        assert!(do_antigo(por_decidir(&p, &a)) < do_antigo(sugerir(&p, &a)));
        // Os que já se perguntaram, e ainda não têm resposta, não se perdem numa análise de outro bruto.
        let mut q = p.clone();
        q.corte.sugestoes = sugerir(&p, &a).into_iter().filter(|s| s.bruto_id == "b").collect();
        assert_eq!(de(por_decidir(&q, &a)), ["b", "novo"]);
        // Nem de um que ficou todo de fora do vídeo.
        p.linha_do_tempo.faixas[0].clips.clear();
        p.corte.sugestoes = vec![Sugestao { estado: EstadoSugestao::Aceite, ..sugestao(TipoSugestao::Plano, "b", 0, 5000, String::new()) }];
        assert_eq!(de(por_decidir(&p, &a)), ["novo"]);
    }

    /// Sem isto, cada decisão dava ids novos a todos os planos, e perdia-se o que estava trancado e os efeitos de cada um.
    #[test]
    fn montar_outra_vez_mantem_os_ids_dos_planos() {
        let mut p = projecto_com(bruto("b", 10_000, None), falar("uma frase inteira"), vec![], "ElevenLabs Scribe v1");
        p.linha_do_tempo = montar_linha_do_tempo(&p, &Afinacao::default());
        let antes = p.linha_do_tempo.faixas[0].clips.clone();
        assert_eq!(antes.len(), 1);
        p.corte.sugestoes = vec![Sugestao { estado: EstadoSugestao::Aceite, ..sugestao(TipoSugestao::Pausa, "b", 6000, 8000, String::new()) }];
        let depois = montar_linha_do_tempo(&p, &Afinacao::default()).faixas[0].clips.clone();
        assert_eq!((depois.len(), &depois[0].id), (2, &antes[0].id));
        assert_ne!(depois[1].id, antes[0].id);
        p.linha_do_tempo.faixas[0].clips = depois.clone();
        assert_eq!(montar_linha_do_tempo(&p, &Afinacao::default()).faixas[0].clips, depois);
    }

    /// Defeito 7: um bruto sem fala (plano de pormenor) não é uma pausa gigante.
    #[test]
    fn bruto_sem_palavras_nao_tem_pausas() {
        let p = projecto_com(bruto("b", 8000, None), vec![], vec![[0, 8000]], "ElevenLabs Scribe v1");
        assert!(sugerir(&p, &Afinacao::default()).is_empty());
    }

    /// Defeito 8: o silêncio que quase toca no início ou no fim do ficheiro é o do início ou o do fim.
    #[test]
    fn silencio_quase_no_inicio_e_quase_no_fim() {
        let p = projecto_com(bruto("b", 10_000, None), falar("uma frase inteira"), vec![[30, 900], [5000, 9850]], "ElevenLabs Scribe v1");
        let v: Vec<(i64, i64)> = sugerir(&p, &Afinacao::default()).iter().map(|x| (x.inicio_ms, x.fim_ms)).collect();
        // No início corta desde o zero; no fim fica o fecho de 0,5 s e corta até ao fim do ficheiro.
        assert_eq!(v, vec![(0, 800), (5500, 10_000)]);
    }

    /// Defeito 9: colar um pedaço curto ao vizinho não pode trazer de volta um take que o Davi mandou tirar.
    #[test]
    fn colar_pedacos_nao_desfaz_um_take_aceite() {
        let mut p = projecto_com(bruto("b", 10_000, None), falar("x"), vec![], "t");
        let mut take = sugestao(TipoSugestao::TakeRepetido, "b", 3000, 3400, "take".into());
        let mut pausa = sugestao(TipoSugestao::Pausa, "b", 4000, 6000, "pausa".into());
        take.estado = EstadoSugestao::Aceite;
        pausa.estado = EstadoSugestao::Aceite;
        p.corte.sugestoes = vec![take, pausa];
        // Fica [3400, 4000] (0,6 s): o corte mais pequeno ao lado é o do take, mas só o da pausa se pode desfazer.
        let l = montar_linha_do_tempo(&p, &Afinacao::default());
        let v: Vec<(i64, i64)> = l.faixas[0].clips.iter().map(|c| (c.entrada_ms, c.saida_ms)).collect();
        assert_eq!(v, vec![(0, 3000), (3400, 10_000)]);
    }

    #[test]
    fn analisar_de_novo_nao_repete_o_que_ja_foi_decidido() {
        let a = Afinacao::default();
        let mut p = projecto_com(bruto("b", 0, None), falar("um |1500 dois"), vec![[1300, 2800]], "whisper");
        p.corte.sugestoes = sugerir(&p, &a);
        assert_eq!(p.corte.sugestoes.len(), 1);
        p.corte.sugestoes[0].estado = EstadoSugestao::Recusada;
        p.corte.transcricoes[0].silencios_ms = vec![[1320, 2790]]; // outra análise, tempos quase iguais
        let v = sugerir(&p, &a);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].estado, EstadoSugestao::Recusada);
    }

    /// Defeito 10: com tempos fiáveis, um «silêncio» com uma palavra lá dentro é fala baixa.
    #[test]
    fn com_o_scribe_nao_corta_por_cima_de_uma_palavra() {
        let baixinho = || vec![
            Palavra { texto: "alto".into(), inicio_ms: 1000, fim_ms: 1400, confianca: None },
            Palavra { texto: "baixinho".into(), inicio_ms: 2000, fim_ms: 2400, confianca: None },
            Palavra { texto: "alto".into(), inicio_ms: 3000, fim_ms: 3400, confianca: None },
        ];
        let com = |motor| sugerir(&projecto_com(bruto("b", 0, None), baixinho(), vec![[1450, 2950]], motor), &Afinacao::default()).len();
        assert_eq!(com("ElevenLabs Scribe v1"), 0);
        // Os tempos do whisper são imprecisos: aí manda o som.
        assert_eq!(com("whisper.cpp ggml-small"), 1);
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
        let s = pausas_do_som("b", 10_000, &[[0, 1200], [3000, 3500], [5000, 6500], [9000, 10_000]], &falar("x"), false, &a);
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
        assert_eq!(intervalos_que_ficam(10_000, &[(0, 1000), (4000, 5000), (4500, 6000)], &[], 1000), vec![(1000, 4000), (6000, 10_000)]);
        assert_eq!(intervalos_que_ficam(1000, &[(0, 1000)], &[], 1000), vec![]);
        assert_eq!(intervalos_que_ficam(1000, &[], &[], 1000), vec![(0, 1000)]);
    }

    #[test]
    fn planos_curtos_colam_ao_vizinho() {
        // Fica (0,3000), (3500,4000) [0,5 s] e (6000,9000): o pedaço curto cola ao da esquerda (corte de 0,5 s < 2 s).
        assert_eq!(intervalos_que_ficam(9000, &[(3000, 3500), (4000, 6000)], &[], 1000), vec![(0, 4000), (6000, 9000)]);
        // Sem limite, ficam três.
        assert_eq!(intervalos_que_ficam(9000, &[(3000, 3500), (4000, 6000)], &[], 0).len(), 3);
    }

    #[test]
    fn monta_linha_do_tempo_so_com_aceites_e_mantem_decisoes() {
        let mut p = novo("x", None);
        p.brutos = vec![bruto("b2", 6000, Some(("2", 1))), bruto("b1", 6000, Some(("1", 1)))];
        p.corte.transcricoes = vec![
            Transcricao { bruto_id: "b1".into(), motor: "t".into(), feita_em: String::new(), lingua: None, palavras: falar("O erro que |1500 estraga a unha."), silencios_ms: vec![], claude: None },
            Transcricao { bruto_id: "b2".into(), motor: "t".into(), feita_em: String::new(), lingua: None, palavras: falar("Primeiro a lima."), silencios_ms: vec![], claude: None },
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
