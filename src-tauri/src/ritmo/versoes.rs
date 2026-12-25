//! Do mesmo projecto saem vários vídeos: outro início e as legendas noutra língua. O resto é igual.
//!
//! Uma versão é o projecto com o início trocado e as legendas já escritas; exporta-se como outro qualquer.
//! - **Início:** se o primeiro plano não tem fala, o plano escolhido toma o lugar dele, com a mesma duração, e tudo o que
//!   vem depois fica onde estava (também em relação à música). Se tem fala, entra antes dele, para não se perder nada, e
//!   dura um número certo de compassos. Numa aula ou num testemunho entra sempre antes: não se perde nem se troca nada.
//! - **Língua:** só mudam as legendas e os textos por cima do vídeo. A voz continua em português.

use serde::Serialize;

use super::encaixe::{batidas_na_linha, clips_por_ordem, com_duracao, encostar, margem, protegido};
use super::traduzir;
use crate::corte::legendas;
use crate::projecto::ritmo::{FraseTraduzida, Traducao};
use crate::projecto::{BlocoLegenda, Clip, Projecto, TipoFaixa};

/// Um início posto antes do vídeo não passa disto, se não tiver fala.
const INICIO_MAXIMO_MS: i64 = 3000;
const INICIO_MINIMO_MS: i64 = 800;
pub const PORTUGUES: &str = "pt";

fn margem_do_clip(p: &Projecto, clips: &[Clip], i: usize) -> Option<(super::encaixe::Margem, bool)> {
    let b = p.brutos.iter().find(|b| b.id == clips[i].bruto_id)?;
    let pr = protegido(p, b);
    let fala = pr.por_ouvir || pr.tem_fala(clips[i].entrada_ms, clips[i].saida_ms);
    Some((margem(clips, i, b, &pr), fala))
}

/// O projecto a começar por outro plano, e se tomou o lugar do primeiro (senão, entrou antes dele).
pub fn com_abertura(p: &Projecto, clip_id: &str) -> Result<(Projecto, bool), String> {
    let mut clips = clips_por_ordem(p);
    encostar(&mut clips);
    let i = clips.iter().position(|c| c.id == clip_id).ok_or("o plano desta abertura já não está na linha do tempo")?;
    if i == 0 {
        return Err("este já é o primeiro plano do vídeo".into());
    }
    if clips[i].por_cima.is_some() {
        return Err("este plano está por cima de quem fala, e sem a fala à volta não serve de início".into());
    }
    let sem_bruto = "um dos planos é de um bruto que já não está no projecto";
    let (m, fala) = margem_do_clip(p, &clips, i).ok_or(sem_bruto)?;
    let troca = !margem_do_clip(p, &clips, 0).ok_or(sem_bruto)?.1 && !crate::ia::objectivo::do_projecto(p).ordem_fixa;
    let escolhido = clips[i].clone();
    let dura = escolhido.duracao_ms();
    let alvos: Vec<i64> = if troca {
        vec![clips[0].duracao_ms()]
    } else {
        let perto_de = if fala { dura } else { dura.min(INICIO_MAXIMO_MS) };
        let batidas = batidas_na_linha(p);
        // Um número certo de compassos (senão, de batidas) deixa os cortes que vêm a seguir nas batidas onde estavam.
        let passo = |v: Vec<i64>| (v.len() > 1).then(|| (v[v.len() - 1] - v[0]) as f64 / (v.len() - 1) as f64);
        let compasso = passo(batidas.iter().filter(|b| b.1).map(|b| b.0).collect());
        let batida = passo(batidas.iter().map(|b| b.0).collect());
        let mut alvos = Vec::new();
        for x in [compasso, batida].into_iter().flatten().filter(|x| *x >= 1.0) {
            let mut v: Vec<i64> = (1..64).map(|k| (x * f64::from(k)).round() as i64).filter(|d| *d >= INICIO_MINIMO_MS && *d <= perto_de.max(INICIO_MAXIMO_MS)).collect();
            v.sort_by_key(|d| (d - perto_de).abs());
            alvos.extend(v);
        }
        alvos.push(perto_de);
        alvos
    };
    let novo = alvos.iter().find_map(|a| com_duracao(&escolhido, &m, a - dura)).unwrap_or(escolhido.clone());
    let novo = Clip { id: format!("abertura-{clip_id}"), ..novo };
    let antes: i64 = if troca { clips.remove(0).duracao_ms() } else { 0 };
    let desvio = novo.duracao_ms() - antes;
    clips.insert(0, novo.clone());
    encostar(&mut clips);

    let mut q = p.clone();
    if let Some(f) = q.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video) {
        f.clips = clips;
    }
    // Os efeitos do plano vão com ele, e o nome em baixo continua em cima de quem fala.
    let efeitos = q.imagem.clips.iter().find(|x| x.clip_id == clip_id).cloned();
    q.imagem.clips.extend(efeitos.map(|x| crate::projecto::imagem::ImagemDoClip { clip_id: novo.id.clone(), ..x }));
    q.motion.nome.inicio_ms = (q.motion.nome.inicio_ms + desvio).max(0);
    q.legendas.blocos.clear();
    // Com outro tamanho, a música que a montagem acertou já não acabava com o vídeo.
    if q.ritmo.inicio_por.as_deref() == Some(super::entrada::PELA_MONTAGEM) && !super::momentos::publicidade(&q) {
        if let (Some(c), Some(m)) = (super::entrada::outra_vez(&q), crate::corte::musica::musica_do_projecto(&q).cloned()) {
            crate::corte::musica::definir(&mut q, Some(crate::projecto::Musica { inicio_no_ficheiro_ms: c.inicio_ms, entrada_ms: c.entrada_ms, saida_ms: c.saida_ms, ..m }));
        }
    }
    Ok((q, troca))
}

/// As legendas que saem neste projecto, cada uma com a chave da primeira palavra dela.
fn legendas_com_chave(p: &Projecto) -> Vec<(String, BlocoLegenda)> {
    let (palavras, origens) = legendas::palavras_das_legendas(p);
    let mut k = 0;
    legendas::blocos(&palavras, &p.legendas.estilo, &legendas::quebras_na_linha_do_tempo(p))
        .into_iter()
        .map(|b| {
            let o = &origens[k];
            k += b.palavras.len();
            (format!("legenda|{}|{}", o.bruto_id, o.inicio_ms), b)
        })
        .collect()
}

/// Os textos por cima do vídeo que se traduzem. O nome da pessoa não.
fn textos_do_motion(p: &mut Projecto) -> Vec<(String, &mut crate::projecto::ElementoMotion)> {
    let m = &mut p.motion;
    let abertura = m.abertura.ligado;
    let nome = m.nome.ligado;
    let fecho = m.fecho.ligado;
    [("abertura", &mut m.abertura, abertura), ("nome", &mut m.nome, nome), ("fecho", &mut m.fecho, fecho)]
        .into_iter()
        .filter(|x| x.2)
        .map(|(qual, e, _)| (qual.to_string(), e))
        // Os capítulos, os passos e os nomes, cada um pelo seu `id`.
        .chain(m.pecas.iter_mut().filter(|x| x.elemento.ligado).map(|x| (format!("{}-{}", if x.tipo == "nome" { "nome" } else { "peca" }, x.id), &mut x.elemento)))
        .collect()
}

fn nome_de_pessoa(qual: &str, campo: &str) -> bool {
    qual.starts_with("nome") && campo == "texto"
}

/// O que é preciso traduzir para este projecto e para todos os inícios dele, por ordem e sem repetir.
pub fn a_traduzir(p: &Projecto) -> Vec<(String, String)> {
    let mut v: Vec<(String, String)> = Vec::new();
    for (qual, e) in textos_do_motion(&mut p.clone()) {
        let campos = [("texto", &e.texto), ("texto_2", &e.texto_2)];
        for (campo, texto) in campos.into_iter().filter(|(c, t)| !t.trim().is_empty() && !nome_de_pessoa(&qual, c)) {
            v.push((format!("motion|{qual}|{campo}"), texto.trim().to_string()));
        }
    }
    let inicios = p.ritmo.versoes.aberturas.iter().filter_map(|a| com_abertura(p, a).ok()).map(|(q, _)| q);
    for q in std::iter::once(p.clone()).chain(inicios) {
        for (chave, b) in legendas_com_chave(&q) {
            if !v.iter().any(|(c, t)| *c == chave && *t == b.texto) {
                v.push((chave, b.texto));
            }
        }
    }
    v
}

fn traducao<'a>(p: &'a Projecto, lingua: &str) -> Option<&'a Traducao> {
    p.ritmo.versoes.traducoes.iter().find(|t| t.lingua == lingua)
}
fn frase<'a>(t: &'a Traducao, chave: &str, original: &str) -> Option<&'a str> {
    t.frases.iter().find(|f| f.chave == chave && f.original == original).map(|f| f.texto.trim()).filter(|t| !t.is_empty())
}

/// O projecto com as legendas e os textos noutra língua. Os textos por cima do vídeo ficam por desenhar (`desenho` a
/// `null`): é o ecrã que os desenha.
pub fn com_lingua(p: &Projecto, lingua: &str) -> Result<Projecto, String> {
    if lingua == PORTUGUES {
        return Ok(p.clone());
    }
    let t = traducao(p, lingua).ok_or("ainda não foi traduzido")?;
    let mut q = p.clone();
    let mut faltam = 0;
    q.legendas.blocos = legendas_com_chave(p)
        .into_iter()
        .filter_map(|(chave, b)| {
            let Some(texto) = frase(t, &chave, &b.texto) else {
                faltam += 1;
                return None;
            };
            let texto = if p.legendas.estilo.maiusculas { texto.to_uppercase() } else { texto.to_string() };
            // Sem palavra a palavra: a ordem das palavras muda de língua para língua, e a que se destacava não era a dita.
            Some(BlocoLegenda { texto, palavras: vec![], ..b })
        })
        .collect();
    for (qual, e) in textos_do_motion(&mut q) {
        for (campo, texto) in [("texto", &mut e.texto), ("texto_2", &mut e.texto_2)] {
            if texto.trim().is_empty() || nome_de_pessoa(&qual, campo) {
                continue;
            }
            match frase(t, &format!("motion|{qual}|{campo}"), texto.trim()) {
                Some(novo) if novo != texto.trim() => {
                    *texto = novo.to_string();
                    e.desenho = None;
                    e.imagem = None;
                }
                Some(_) => {}
                None => faltam += 1,
            }
        }
    }
    match faltam {
        0 => Ok(q),
        1 => Err("falta traduzir 1 frase".into()),
        n => Err(format!("faltam traduzir {n} frases")),
    }
}

/// Uma versão a exportar.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Versao {
    /// Id do clip do início; `null` = o vídeo como está.
    pub abertura: Option<String>,
    pub lingua: String,
    pub duracao_ms: i64,
    /// O início toma o lugar do primeiro plano (`true`) ou entra antes dele (`false`); `null` no vídeo como está.
    pub troca: Option<bool>,
    /// O que impede de a exportar.
    pub falta: Option<String>,
    /// Noutra língua e ainda sem ninguém que a fale a ter lido.
    pub por_ler: bool,
}

fn versao(p: &Projecto, abertura: Option<&str>, lingua: &str) -> Result<(Projecto, Option<bool>), String> {
    let (q, troca) = match abertura {
        Some(a) => com_abertura(p, a).map(|(q, t)| (q, Some(t)))?,
        None => (p.clone(), None),
    };
    com_lingua(&q, lingua).map(|q| (q, troca))
}

/// Todas as versões pedidas, a começar pelo vídeo como está, em português.
pub fn planear(p: &Projecto) -> Vec<Versao> {
    let v = &p.ritmo.versoes;
    let inicios: Vec<Option<&str>> = std::iter::once(None).chain(v.aberturas.iter().map(|a| Some(a.as_str()))).collect();
    let linguas: Vec<&str> = std::iter::once(PORTUGUES).chain(v.linguas.iter().map(String::as_str)).collect();
    let mut r = Vec::new();
    for abertura in inicios {
        let so_inicio = abertura.map(|a| com_abertura(p, a));
        let troca = so_inicio.as_ref().and_then(|x| x.as_ref().ok()).map(|x| x.1);
        let q = so_inicio.and_then(Result::ok).map_or_else(|| p.clone(), |x| x.0);
        for lingua in &linguas {
            r.push(Versao {
                abertura: abertura.map(String::from),
                lingua: lingua.to_string(),
                duracao_ms: clips_por_ordem(&q).iter().map(Clip::duracao_ms).sum::<i64>() + crate::motion::fecho_ms(p),
                troca,
                falta: versao(p, abertura, lingua).err(),
                por_ler: *lingua != PORTUGUES && traducao(p, lingua).is_none_or(|t| t.lida_por.is_none()),
            });
        }
    }
    r
}

#[tauri::command]
pub fn versoes_planear(projecto: Projecto) -> Vec<Versao> {
    planear(&projecto)
}

/// O projecto de uma versão, para a exportar.
#[tauri::command]
pub fn versoes_projecto(projecto: Projecto, abertura: Option<String>, lingua: String) -> Result<Projecto, String> {
    versao(&projecto, abertura.as_deref(), &lingua).map(|x| x.0)
}

#[derive(Debug, Clone, Serialize)]
pub struct Traduzido {
    pub traducao: Traducao,
    /// Frases que se mandaram agora (0 = já estava tudo).
    pub novas: usize,
    pub dolares: f64,
}

/// Traduz o que falta (ou tudo, com `de_novo`). O que já estava, e o que alguém corrigiu, fica.
#[tauri::command]
pub async fn versoes_traduzir(app: tauri::AppHandle, projecto: Projecto, lingua: String, de_novo: bool) -> Result<Traduzido, String> {
    let todas = a_traduzir(&projecto);
    let guardada = traducao(&projecto, &lingua).cloned().unwrap_or(Traducao { lingua: lingua.clone(), ..Default::default() });
    let faltam: Vec<(String, String)> = todas.iter().filter(|(c, o)| de_novo || frase(&guardada, c, o).is_none()).cloned().collect();
    if faltam.is_empty() {
        return Ok(Traduzido { traducao: guardada, novas: 0, dolares: 0.0 });
    }
    let cliente = crate::ia::ligacao::cliente(&app, crate::hub::ia::Operacao::Texto).await?;
    let (textos, dolares) = traduzir::traduzir(&cliente, &projecto.objectivo, &lingua, &todas, &faltam).await?;
    Ok(Traduzido { novas: faltam.len(), traducao: juntar(guardada, &todas, faltam, textos), dolares })
}

/// A tradução com as frases novas, pela ordem do vídeo e sem as que já não existem. Fica por ler.
fn juntar(guardada: Traducao, todas: &[(String, String)], faltam: Vec<(String, String)>, textos: Vec<String>) -> Traducao {
    let novas: Vec<FraseTraduzida> = faltam.into_iter().zip(textos).map(|((chave, original), texto)| FraseTraduzida { chave, original, texto }).collect();
    let e = |f: &&FraseTraduzida, c: &str, o: &str| f.chave == c && f.original == o;
    let frases = todas.iter().filter_map(|(c, o)| novas.iter().find(|f| e(f, c, o)).or_else(|| guardada.frases.iter().find(|f| e(f, c, o))).cloned()).collect();
    Traducao { lingua: guardada.lingua, frases, lida_por: None }
}

#[cfg(test)]
#[path = "versoes_testes.rs"]
mod testes;
