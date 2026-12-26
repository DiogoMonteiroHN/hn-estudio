//! Que imagem se vê em cada plano, quando há várias câmaras (`projecto/camaras.rs`). As mesmas contas estão no ecrã
//! (`src/ecras/camaras/camaras.ts`): mudar aqui obriga a mudar lá.

pub mod comandos;
pub mod propor;
pub mod som;

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::projecto::camaras::{Camara, Ficheiro, Gravacao};
use crate::projecto::{novo_id, Bruto, Clip, Projecto};

/// Folga nas pontas de um ficheiro: um plano que acabe com ele não o perde por um arredondamento.
pub const FOLGA_MS: f64 = 20.0;

fn bruto<'a>(p: &'a Projecto, id: &str) -> Option<&'a Bruto> {
    p.brutos.iter().find(|b| b.id == id)
}

/// Tem imagem? Um gravador de som não tem.
pub fn tem_imagem(b: &Bruto) -> bool {
    b.media.largura.is_some() || b.media.codec_video.is_some() || b.media.audio.is_none()
}

/// Só som, e sabe-se que é: o ficheiro foi lido e não trazia imagem.
pub fn de_som(b: &Bruto) -> bool {
    let e = b.nome.rsplit('.').next().unwrap_or("").to_lowercase();
    !tem_imagem(b) && ["wav", "mp3", "m4a", "aac", "flac", "ogg", "aif", "aiff"].contains(&e.as_str())
}

/// A gravação (confirmada), a câmara e o ficheiro de um bruto.
pub fn de<'a>(p: &'a Projecto, bruto_id: &str) -> Option<(&'a Gravacao, &'a Camara, &'a Ficheiro)> {
    p.gravacoes.iter().filter(|g| g.confirmada).find_map(|g| {
        g.camaras.iter().find_map(|c| c.ficheiros.iter().find(|f| f.bruto_id == bruto_id && f.serve()).map(|f| (g, c, f)))
    })
}

/// Os brutos que não dão som ao vídeo: não se transcrevem, não se cortam e não entram na linha do tempo por si.
pub fn calados(p: &Projecto) -> HashSet<String> {
    p.gravacoes
        .iter()
        .filter(|g| g.confirmada && g.camaras.iter().any(|c| c.id == g.som && c.ficheiros.iter().any(Ficheiro::serve)))
        .flat_map(|g| g.camaras.iter().filter(|c| c.id != g.som).flat_map(|c| &c.ficheiros).map(|f| f.bruto_id.clone()))
        .collect()
}

/// O que uma câmara tem para mostrar num plano.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Vista {
    pub camara: String,
    pub nome: String,
    /// O ficheiro dela e o trecho dele. `null` = a câmara não estava a gravar em todo o plano: não se pode escolher.
    pub imagem: Option<Trecho>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Trecho {
    pub bruto_id: String,
    pub entrada_ms: i64,
    pub saida_ms: i64,
}

fn trecho(p: &Projecto, som: &Ficheiro, camara: &Camara, c: &Clip) -> Option<Trecho> {
    let (de, ate) = (som.na_aula(c.entrada_ms as f64), som.na_aula(c.saida_ms as f64));
    camara.ficheiros.iter().filter(|f| f.serve()).find_map(|f| {
        let b = bruto(p, &f.bruto_id).filter(|b| tem_imagem(b))?;
        let (e, s, dura) = (f.no_ficheiro(de), f.no_ficheiro(ate), b.media.duracao_ms);
        if e < -FOLGA_MS || s > dura as f64 + FOLGA_MS {
            return None;
        }
        let e = (e.round() as i64).clamp(0, dura - 1);
        Some(Trecho { bruto_id: f.bruto_id.clone(), entrada_ms: e, saida_ms: (s.round() as i64).clamp(e + 1, dura.max(e + 1)) })
    })
}

/// Todas as câmaras deste plano, pela ordem da gravação (é a das teclas 1, 2, 3). Vazio = o plano não é de várias câmaras.
pub fn vistas(p: &Projecto, c: &Clip) -> Vec<Vista> {
    let Some((g, _, som)) = de(p, &c.bruto_id) else { return vec![] };
    g.camaras
        .iter()
        .filter(|x| x.ficheiros.iter().any(|f| bruto(p, &f.bruto_id).is_some_and(tem_imagem)))
        .map(|x| Vista { camara: x.id.clone(), nome: x.nome.clone(), imagem: trecho(p, som, x, c) })
        .collect()
}

/// A câmara que se vê mesmo: a escolhida; se não estava a gravar, a do som; se essa não tem imagem, a primeira que tenha.
pub fn vista(p: &Projecto, c: &Clip) -> Option<Vista> {
    let (_, do_som, _) = de(p, &c.bruto_id)?;
    let v: Vec<Vista> = vistas(p, c).into_iter().filter(|v| v.imagem.is_some()).collect();
    let que = |id: &str| v.iter().find(|x| x.camara == id).cloned();
    c.camara.as_deref().and_then(que).or_else(|| que(&do_som.id)).or_else(|| v.first().cloned())
}

/// O mesmo plano, a apontar para o ficheiro de que se lê a IMAGEM: o mesmo `id`, a mesma posição e a mesma duração. A
/// velocidade leva o desvio dos relógios, para a imagem não fugir do som num plano comprido. O som lê-se sempre do plano original.
pub fn imagem(p: &Projecto, c: &Clip) -> Clip {
    // O que está por cima de quem fala ganha à câmara, com a cor do ficheiro que se vê.
    if let Some(x) = c.por_cima.as_ref().filter(|x| bruto(p, &x.bruto_id).is_some()) {
        let cor = c.cor.or_else(|| de(p, &x.bruto_id).and_then(|d| d.1.cor));
        return Clip { cor, bruto_id: x.bruto_id.clone(), entrada_ms: x.inicio_ms, saida_ms: x.inicio_ms + c.duracao_ms(), velocidade: 1.0, ..c.clone() };
    }
    let Some(v) = vista(p, c) else { return c.clone() };
    let Some(t) = v.imagem else { return c.clone() };
    // A cor posta à mão num plano ganha à da câmara.
    let cor = c.cor.or_else(|| p.gravacoes.iter().flat_map(|g| &g.camaras).find(|x| x.id == v.camara).and_then(|x| x.cor));
    if t.bruto_id == c.bruto_id {
        return Clip { cor, ..c.clone() };
    }
    let dura = (c.saida_ms - c.entrada_ms).max(1) as f64;
    Clip { velocidade: c.velocidade * (t.saida_ms - t.entrada_ms) as f64 / dura, bruto_id: t.bruto_id, entrada_ms: t.entrada_ms, saida_ms: t.saida_ms, cor, ..c.clone() }
}

/// A linha do tempo como se VÊ: os mesmos planos, cada um a apontar para o ficheiro da câmara dele, ou do que está por cima.
pub fn imagens(p: &Projecto) -> Vec<Clip> {
    imagens_de(p, &crate::corte::exportar::clips_de_video(p))
}

/// O mesmo para estes `clips` seguidos. Um plano por cima que atravessa um corte da fala são dois clips e uma imagem só: marca-se que a
/// do segundo é a continuação da do primeiro, para o corte não repetir nem saltar um fotograma (no visor, `continuaDe` em `visorTempo.ts`).
pub fn imagens_de(p: &Projecto, clips: &[Clip]) -> Vec<Clip> {
    let mut v: Vec<Clip> = clips.iter().map(|c| imagem(p, c)).collect();
    for i in 1..v.len() {
        let seguido = v[i - 1].por_cima.is_some() && v[i - 1].bruto_id == v[i].bruto_id && v[i - 1].saida_ms == v[i].entrada_ms;
        if let Some(x) = &mut v[i].por_cima {
            x.continua = seguido;
        }
    }
    v
}

/// Estes `vistos` (`imagens_de`), com o trecho todo em cada lado de um plano por cima que atravessa cortes: o que se escolhe pela imagem
/// tem de dar o mesmo nos lados todos (no visor, `imagensSeguidas` em `camaras.ts`).
pub fn inteiros(mut vistos: Vec<Clip>) -> Vec<Clip> {
    let mut de = 0;
    for i in 0..vistos.len() {
        if !vistos[i].continua() {
            de = i;
        }
        let (entrada_ms, saida_ms) = (vistos[de].entrada_ms, vistos[i].saida_ms);
        for v in &mut vistos[de..=i] {
            (v.entrada_ms, v.saida_ms) = (entrada_ms, saida_ms);
        }
    }
    vistos
}

/// Uma troca pedida: neste trecho do som, vê-se esta câmara.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Troca {
    /// O bruto do som e o trecho dele (o que está em `Clip::bruto_id`).
    pub bruto_id: String,
    pub inicio_ms: i64,
    pub fim_ms: i64,
    pub camara: String,
}

/// Um pedaço que sobra de uma troca nunca é mais curto do que isto: junta-se à troca.
pub const MINIMO_MS: i64 = 400;

/// Os planos com as trocas feitas: partem-se nas pontas de cada uma e mudam de câmara. O tempo e o som não mexem. Onde a
/// câmara pedida não gravava, fica como estava. O primeiro pedaço guarda o `id` do plano; `novos` diz de que plano vem
/// cada `id` novo (para lhe copiar a cor, a luz e os efeitos).
pub fn trocar(p: &Projecto, clips: &[Clip], trocas: &[Troca]) -> (Vec<Clip>, Vec<(String, String)>) {
    let (mut sai, mut novos) = (Vec::new(), Vec::new());
    for c in clips {
        let mut partes = vec![c.clone()];
        for t in trocas.iter().filter(|t| t.bruto_id == c.bruto_id && t.inicio_ms < c.saida_ms && t.fim_ms > c.entrada_ms) {
            partes = partes
                .into_iter()
                .flat_map(|x| {
                    let perto = |ms: i64, ponta: i64| if (ms - ponta).abs() < MINIMO_MS { ponta } else { ms };
                    let i = perto(t.inicio_ms.clamp(x.entrada_ms, x.saida_ms), x.entrada_ms);
                    let f = perto(t.fim_ms.clamp(x.entrada_ms, x.saida_ms), x.saida_ms);
                    if f - i < MINIMO_MS.min(x.saida_ms - x.entrada_ms) {
                        return vec![x];
                    }
                    let meio = Clip { camara: Some(t.camara.clone()), ..x.com_trecho(i, f) };
                    if !vistas(p, &meio).iter().any(|v| v.camara == t.camara && v.imagem.is_some()) {
                        return vec![x];
                    }
                    [(x.entrada_ms, i, x.camara.clone()), (i, f, meio.camara), (f, x.saida_ms, x.camara.clone())]
                        .into_iter()
                        .filter(|(a, b, _)| b > a)
                        .map(|(a, b, camara)| Clip { camara, ..x.com_trecho(a, b) })
                        .collect()
                })
                .collect();
        }
        // Pedaços seguidos da mesma câmara voltam a ser um só.
        let mut juntas: Vec<Clip> = Vec::new();
        for x in partes {
            match juntas.last_mut() {
                Some(u) if u.segue_se(&x) => u.saida_ms = x.saida_ms,
                _ => juntas.push(x),
            }
        }
        let mut posicao = c.posicao_ms;
        for (n, mut x) in juntas.into_iter().enumerate() {
            if n > 0 {
                x.id = novo_id();
                novos.push((x.id.clone(), c.id.clone()));
            }
            x.posicao_ms = posicao;
            posicao += x.duracao_ms();
            sai.push(x);
        }
    }
    (sai, novos)
}

/// O projecto com as trocas feitas: a cor avançada, a luz e os efeitos de um plano partido vão com os dois pedaços, e um som
/// preso a ele fica no pedaço onde toca. Passa a contar como editado à mão, para nenhuma decisão de corte o desfazer.
pub fn com_trocas(p: &Projecto, trocas: &[Troca]) -> Projecto {
    let mut q = p.clone();
    let antes = crate::corte::exportar::clips_de_video(p);
    let (clips, novos) = trocar(p, &antes, trocas);
    if clips == antes {
        return q;
    }
    for (novo, pai) in &novos {
        let efeitos = q.imagem.clips.iter().find(|x| &x.clip_id == pai).cloned();
        q.imagem.clips.extend(efeitos.map(|x| crate::projecto::imagem::ImagemDoClip { clip_id: novo.clone(), ..x }));
        if let Some(c) = clips.iter().find(|c| &c.id == novo) {
            for s in q.sons.iter_mut().filter(|s| &s.clip_id == pai && (c.entrada_ms..c.saida_ms).contains(&s.no_bruto_ms)) {
                s.clip_id = novo.clone();
            }
        }
    }
    if let Some(f) = q.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == crate::projecto::TipoFaixa::Video && !f.mudo) {
        f.clips = clips;
    }
    q.linha_do_tempo.editada_a_mao = true;
    q
}

#[tauri::command]
pub fn camaras_trocar(projecto: Projecto, trocas: Vec<Troca>) -> Projecto {
    com_trocas(&projecto, &trocas)
}

#[cfg(test)]
#[path = "testes.rs"]
pub(crate) mod testes;

#[cfg(test)]
mod ensaio;
