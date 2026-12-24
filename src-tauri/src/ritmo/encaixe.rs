//! Encaixar os cortes nas batidas. Cálculo puro: recebe o projecto e devolve os clips.
//!
//! Só se mexe nas pontas dos planos (onde começam e acabam no bruto), nunca na ordem. Cada ponta anda por dentro do
//! silêncio: **nenhuma palavra se corta a meio, nem volta a aparecer uma que tinha saído**. Se assim não chega a uma
//! batida, o corte fica pela frase.
//!
//! O que se mudou fica em `Ritmo::acertos`: com outra música parte-se dos cortes de origem, e não dos já mexidos.

use serde::Serialize;

use crate::ia::por_cima;
use crate::imagem::textura::NA_MUSICA_MS;
use crate::projecto::ritmo::{Acerto, QuemManda};
use crate::projecto::{Bruto, Clip, Faixa, Projecto, TipoFaixa};

/// Ficam sempre (ms) entre a fala e o corte.
const FOLGA_DA_FALA: i64 = 60;
/// Um plano não fica mais curto do que isto por causa da música.
const PLANO_MINIMO: i64 = 400;
/// Nem, num vídeo de publicidade, com menos do que esta parte do que se escolheu para ele.
const PARTE_MINIMA: f64 = 0.6;
/// Silêncio que se aceita a mais entre duas falas. Mais do que isto ouve-se como uma pausa.
const SILENCIO_ENTRE_FALAS: i64 = 350;
/// Um corte a menos disto de uma batida está na batida (meia imagem a 30 por segundo).
pub const NA_BATIDA: i64 = 17;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Encaixe {
    pub clips: Vec<Clip>,
    pub acertos: Vec<Acerto>,
    /// Quantos cortes esta escolha queria na batida, e quantos lá estão.
    pub pedidos: usize,
    pub na_batida: usize,
    /// Porque é que os outros ficaram onde estavam, em frases para o Davi.
    pub ficaram: Vec<String>,
}

/// Trechos do bruto (ms) que não se podem cortar nem deixar entrar.
pub(super) struct Protegido {
    fala: Vec<(i64, i64)>,
    /// Desfocado ou a preparar a filmagem: não se corta aqui por causa disto, mas não se deixa entrar mais.
    maus: Vec<(i64, i64)>,
    /// O bruto tem som e ainda não foi ouvido: não se sabe onde há fala.
    pub(super) por_ouvir: bool,
}

pub(super) fn protegido(p: &Projecto, b: &Bruto) -> Protegido {
    let maus = p.ia.planos.iter().filter(|x| x.bruto_id == b.id).flat_map(|x| x.a_evitar()).collect();
    let Some(t) = p.corte.transcricoes.iter().find(|t| t.bruto_id == b.id) else {
        return Protegido { fala: vec![], maus, por_ouvir: b.media.audio.is_some() };
    };
    let palavras: Vec<(i64, i64)> = t.palavras.iter().filter(|w| w.texto.chars().any(char::is_alphanumeric)).map(|w| (w.inicio_ms, w.fim_ms)).collect();
    let mut fala = palavras.clone();
    // Onde há palavras, tudo o que não é silêncio conta como fala: os tempos do whisper falham, os do som não.
    if !palavras.is_empty() && !t.silencios_ms.is_empty() {
        let mut silencios = t.silencios_ms.clone();
        silencios.sort_unstable();
        let mut de = 0;
        for [i, f] in silencios {
            if i > de {
                fala.push((de, i));
            }
            de = de.max(f);
        }
        if de < b.media.duracao_ms {
            fala.push((de, b.media.duracao_ms));
        }
    }
    fala.sort_unstable();
    Protegido { fala, maus, por_ouvir: false }
}

/// Fala-se que chegue para ser a voz do vídeo, e não um «adorei, obrigada»: a mesma medida com que se escolhe o molde (`ia/publicidade.rs`).
fn ha_uma_voz(p: &Projecto, clips: &[Clip], fala: &[bool]) -> bool {
    use crate::ia::publicidade::{VOZ_MS, VOZ_PALAVRAS};
    let falados: Vec<&Clip> = clips.iter().zip(fala).filter(|(_, f)| **f).map(|(c, _)| c).collect();
    let dela = |c: &Clip| {
        let palavras = p.corte.transcricoes.iter().filter(|t| t.bruto_id == c.bruto_id).flat_map(|t| &t.palavras);
        palavras.filter(|w| w.inicio_ms < c.saida_ms && w.fim_ms > c.entrada_ms).count()
    };
    falados.iter().map(|c| c.duracao_ms()).sum::<i64>() >= VOZ_MS && falados.iter().map(|c| dela(c)).sum::<usize>() >= VOZ_PALAVRAS
}

/// O que não se pode cortar neste plano. A conversa de quem filma não se ouve no vídeo: não prende os cortes.
fn do_plano(p: &Projecto, b: &Bruto, c: &Clip) -> Protegido {
    let mut x = protegido(p, b);
    if crate::corte::legendas::conversa_de_fundo(p, &c.bruto_id, c.entrada_ms, c.saida_ms) {
        x.fala.clear();
    }
    x
}

impl Protegido {
    pub(super) fn tem_fala(&self, de: i64, ate: i64) -> bool {
        self.fala.iter().any(|(i, f)| *i < ate && *f > de)
    }
    /// Até onde pode andar uma ponta que está em `x`, para trás e para a frente, sem tocar em fala.
    pub(super) fn folga(&self, x: i64) -> (i64, i64) {
        if self.fala.iter().any(|(i, f)| *i < x && x < *f) {
            return (x, x); // já está em cima de fala (corte feito à mão): não se mexe
        }
        let antes = self.fala.iter().filter(|(_, f)| *f <= x).map(|(_, f)| (f + FOLGA_DA_FALA).min(x)).max().unwrap_or(i64::MIN);
        let depois = self.fala.iter().filter(|(i, _)| *i >= x).map(|(i, _)| (i - FOLGA_DA_FALA).max(x)).min().unwrap_or(i64::MAX);
        (antes, depois)
    }
}

/// Quanto (ms do bruto) cada ponta de um plano pode andar: a de saída para trás/para a frente, a de entrada idem.
#[derive(Debug, Clone, Copy)]
pub(super) struct Margem {
    saida: (i64, i64),
    entrada: (i64, i64),
}

pub(super) fn margem(clips: &[Clip], i: usize, b: &Bruto, pr: &Protegido) -> Margem {
    let c = &clips[i];
    if pr.por_ouvir {
        return Margem { saida: (c.saida_ms, c.saida_ms), entrada: (c.entrada_ms, c.entrada_ms) };
    }
    let outros = || clips.iter().enumerate().filter(|(k, x)| *k != i && x.bruto_id == c.bruto_id).map(|(_, x)| x);
    // Não se repete o que já se vê noutro plano, nem se entra no desfocado.
    let tecto = outros().filter(|x| x.entrada_ms >= c.saida_ms).map(|x| x.entrada_ms)
        .chain(pr.maus.iter().filter(|(_, f)| *f > c.saida_ms).map(|(i, _)| (*i).max(c.saida_ms)))
        .chain([b.media.duracao_ms.max(c.saida_ms)]).min().unwrap_or(c.saida_ms);
    let chao = outros().filter(|x| x.saida_ms <= c.entrada_ms).map(|x| x.saida_ms)
        .chain(pr.maus.iter().filter(|(i, _)| *i < c.entrada_ms).map(|(_, f)| (*f).min(c.entrada_ms)))
        .chain([0]).max().unwrap_or(c.entrada_ms);
    let (sa, sd) = pr.folga(c.saida_ms);
    let (ea, ed) = pr.folga(c.entrada_ms);
    Margem { saida: (sa.max(c.entrada_ms), sd.min(tecto)), entrada: (ea.max(chao), ed.min(c.saida_ms)) }
}

/// O clip com mais `falta` ms na linha do tempo (ou menos), se couber: primeiro na ponta da saída, depois na da entrada.
pub(super) fn com_duracao(c: &Clip, m: &Margem, falta: i64) -> Option<Clip> {
    let nova = c.duracao_ms() + falta;
    if nova < PLANO_MINIMO.min(c.duracao_ms()) {
        return None;
    }
    let no_bruto = (nova as f64 * c.velocidade).round() as i64 - (c.saida_ms - c.entrada_ms);
    let saida = (c.saida_ms + no_bruto).clamp(m.saida.0.min(c.saida_ms), m.saida.1.max(c.saida_ms));
    let resto = no_bruto - (saida - c.saida_ms);
    let entrada = c.entrada_ms - resto;
    let cabe = resto == 0 || (m.entrada.0..=m.entrada.1).contains(&entrada);
    (cabe && saida > entrada).then(|| c.com_trecho(entrada, saida))
}

fn e_continuacao(a: &Clip, b: &Clip) -> bool {
    a.bruto_id == b.bruto_id && a.saida_ms == b.entrada_ms && a.velocidade == b.velocidade
}

/// As batidas na linha do tempo (ms), com a marca das fortes. Vazio sem música ou com as batidas de outra música.
pub fn batidas_na_linha(p: &Projecto) -> Vec<(i64, bool)> {
    let musica = p.linha_do_tempo.faixas.iter().filter(|f| f.tipo == TipoFaixa::Audio).find_map(|f: &Faixa| f.musica.as_ref());
    let Some(m) = musica.filter(|m| p.ritmo.ficheiro.as_deref() == Some(m.caminho.as_str())) else { return vec![] };
    let inicio = m.inicio_no_ficheiro_ms.max(0);
    p.ritmo.batidas_ms.iter().filter(|b| **b >= inicio).map(|b| (b - inicio, p.ritmo.fortes_ms.contains(b))).collect()
}

pub(super) fn clips_por_ordem(p: &Projecto) -> Vec<Clip> {
    let mut v = p.linha_do_tempo.faixas.iter().find(|f| f.tipo == TipoFaixa::Video).map(|f| f.clips.clone()).unwrap_or_default();
    v.sort_by_key(|c| c.posicao_ms);
    v
}

/// Os cortes como eram antes da música. Um plano que alguém mudou depois fica como está agora.
fn de_origem(p: &Projecto) -> Vec<Clip> {
    let mut clips = clips_por_ordem(p);
    for c in &mut clips {
        if let Some(a) = p.ritmo.acertos.iter().find(|a| a.clip_id == c.id && a.depois == [c.entrada_ms, c.saida_ms]) {
            [c.entrada_ms, c.saida_ms] = a.antes;
        }
    }
    clips
}

pub(super) fn encostar(clips: &mut [Clip]) {
    let mut posicao = 0;
    for c in clips {
        c.posicao_ms = posicao;
        posicao += c.duracao_ms();
    }
}

/// Encaixa os cortes conforme quem manda. `a_pedido` = o Davi carregou no botão; sem isso, uma linha do tempo que ele
/// já editou à mão fica como está. Os planos trancados não se tocam nunca. Com `encaixar` desligado, volta à origem.
///
/// Num vídeo de publicidade os planos são curtos de propósito, e cada corte vai para a batida mais perto do sítio onde estava: um compasso
/// inteiro por plano punha 1,6 s em 2,4 s, e um vídeo de 14 s em 19.
pub fn encaixar(p: &Projecto, a_pedido: bool) -> Encaixe {
    encaixar_ao_pe(p, a_pedido, None)
}

/// `alvos`: onde se quer cada corte de um vídeo de planos curtos (ms); sem eles, onde a montagem o pôs.
pub(super) fn encaixar_ao_pe(p: &Projecto, a_pedido: bool, alvos: Option<&[i64]>) -> Encaixe {
    if p.linha_do_tempo.editada_a_mao && !a_pedido {
        let ficaram = vec!["Editaste os cortes à mão, por isso não lhes mexi.".into()];
        return Encaixe { clips: clips_por_ordem(p), acertos: p.ritmo.acertos.clone(), pedidos: 0, na_batida: 0, ficaram };
    }
    // Quem vai às batidas é a fala; o que está por cima dela volta a pôr-se no fim.
    let (q, tirados) = por_cima::levantado(p);
    let e = encaixar_quem_fala(&q, alvos);
    Encaixe { clips: por_cima::pousar(e.clips, &tirados, &clips_por_ordem(p)), ..e }
}

fn encaixar_quem_fala(p: &Projecto, alvos: Option<&[i64]>) -> Encaixe {
    let mut clips = de_origem(p);
    let origem = clips.clone();
    let batidas = if p.ritmo.encaixar { batidas_na_linha(p) } else { vec![] };
    let trancados: Vec<&str> = p.ia.decisoes.iter().filter(|d| d.trancada).flat_map(|d| d.clip_ids.iter().map(String::as_str)).collect();
    // Trancado depois de encaixado: fica como o Davi o viu.
    for (c, agora) in clips.iter_mut().zip(clips_por_ordem(p)) {
        if trancados.contains(&c.id.as_str()) {
            *c = agora;
        }
    }
    let n = clips.len();
    let protegidos: Vec<Option<(&Bruto, Protegido)>> =
        clips.iter().map(|c| p.brutos.iter().find(|b| b.id == c.bruto_id).map(|b| (b, do_plano(p, b, c)))).collect();
    let fala: Vec<bool> = clips.iter().zip(&protegidos).map(|(c, x)| x.as_ref().is_some_and(|(_, x)| x.por_ouvir || x.tem_fala(c.entrada_ms, c.saida_ms))).collect();
    let (mut pedidos, mut na_batida, mut por_fala, mut por_trancar, mut por_material) = (0, 0, 0, 0, 0);
    // Os que se montam sem voz têm planos de um a três segundos, com as durações do molde (`ia/publicidade.rs`): um compasso inteiro por plano
    // desfazia-as. Num evento, 20 s de vídeo passavam a 40.
    let ficha = crate::ia::objectivo::do_projecto(p);
    let de_curtos = ficha.publicidade.is_some() || (ficha.sem_voz.is_some() && !ha_uma_voz(p, &clips, &fala));
    let (mut posicao, mut na_montagem) = (0, 0);
    for i in 0..n {
        let fim = posicao + clips[i].duracao_ms();
        na_montagem += origem[i].duracao_ms();
        let curto = de_curtos && !fala[i];
        // Contado do princípio, e não do corte de antes: os acertos não se somam uns aos outros.
        let alvo = if curto { alvos.and_then(|v| v.get(i).copied()).unwrap_or(na_montagem) } else { fim };
        let desde = if curto { posicao + (origem[i].duracao_ms() as f64 * PARTE_MINIMA) as i64 } else { posicao };
        let ultimo = i + 1 == n;
        let quer = !batidas.is_empty()
            && match p.ritmo.manda {
                QuemManda::Voz => ultimo,
                QuemManda::Misto => i == 0 || ultimo || !fala[i],
                QuemManda::Musica => true,
            };
        if quer {
            pedidos += 1;
            let seguinte = clips.get(i + 1).cloned();
            let trancado = |c: &Clip| trancados.contains(&c.id.as_str());
            // Dois pedaços seguidos do mesmo plano: o corte anda por dentro dele e nada se perde, nem a fala.
            let continua = seguinte.as_ref().filter(|s| e_continuacao(&clips[i], s) && !trancado(s)).cloned();
            let entre_falas = fala[i] && !ultimo && fala[i + 1];
            let candidato = |t: i64| -> Option<(Clip, Option<Clip>)> {
                let falta = t - fim;
                if falta == 0 {
                    return Some((clips[i].clone(), None));
                }
                if trancado(&clips[i]) {
                    return None;
                }
                if p.ia.abertura(&clips[i].id).and_then(|d| d.abre.as_ref()).is_some_and(|x| !(NA_MUSICA_MS..=x.trecho.fim_ms - x.trecho.inicio_ms).contains(&(t - posicao))) {
                    return None;
                }
                if let Some(s) = &continua {
                    let no_bruto = (falta as f64 * s.velocidade).round() as i64;
                    let ponto = clips[i].saida_ms + no_bruto;
                    let minimo = (PLANO_MINIMO as f64 * s.velocidade) as i64;
                    return (ponto - clips[i].entrada_ms >= minimo && s.saida_ms - ponto >= minimo)
                        .then(|| (Clip { saida_ms: ponto, ..clips[i].clone() }, Some(Clip { entrada_ms: ponto, ..s.clone() })));
                }
                if entre_falas && falta > SILENCIO_ENTRE_FALAS {
                    return None;
                }
                let (b, pr) = protegidos[i].as_ref()?;
                com_duracao(&clips[i], &margem(&clips, i, b, pr), falta).map(|c| (c, None))
            };
            // A batida forte mais perto a que se chega (até um compasso); senão, qualquer batida até meio compasso.
            let compasso = {
                let f: Vec<i64> = batidas.iter().filter(|b| b.1).map(|b| b.0).collect();
                if f.len() > 1 { (f[f.len() - 1] - f[0]) / (f.len() as i64 - 1) } else { 2000 }
            };
            let perto = |so_fortes: bool, ate: i64| {
                let mut v: Vec<i64> = batidas.iter().filter(|b| (b.1 || !so_fortes) && b.0 > desde && (b.0 - alvo).abs() <= ate).map(|b| b.0).collect();
                v.sort_by_key(|b| (b - alvo).abs());
                v.into_iter().find_map(&candidato)
            };
            let achado = if curto { perto(false, compasso / 2) } else { perto(true, compasso).or_else(|| perto(false, compasso / 2)) };
            match achado {
                Some((c, s)) => {
                    clips[i] = c;
                    if let Some(s) = s {
                        clips[i + 1] = s;
                    }
                    na_batida += 1;
                }
                None if trancado(&clips[i]) => por_trancar += 1,
                None if fala[i] => por_fala += 1,
                None => por_material += 1,
            }
        }
        posicao += clips[i].duracao_ms();
    }
    encostar(&mut clips);
    let mut acertos = Vec::new();
    for (c, o) in clips.iter().zip(&origem) {
        let (antes, depois) = ([o.entrada_ms, o.saida_ms], [c.entrada_ms, c.saida_ms]);
        if antes != depois {
            acertos.push(Acerto { clip_id: c.id.clone(), antes, depois });
        }
    }
    let frase = |n: usize, um: &str, varios: &str| (n > 0).then(|| if n == 1 { format!("1 corte {um}") } else { format!("{n} cortes {varios}") });
    let ficaram = [
        frase(por_fala, "ficou pela frase, para não cortar uma palavra.", "ficaram pela frase, para não cortar palavras."),
        frase(por_trancar, "ficou como estava: o plano está trancado.", "ficaram como estavam: os planos estão trancados."),
        frase(por_material, "não chega à batida: o plano filmado acaba antes.", "não chegam à batida: os planos filmados acabam antes."),
    ];
    Encaixe { clips, acertos, pedidos, na_batida, ficaram: ficaram.into_iter().flatten().collect() }
}

/// Clips acabados de montar do zero: levam a cor e os efeitos da receita da peça e vão para as batidas. Quem monta sem
/// ecrã (montar em lote) chama isto a seguir a `sugerir::montar_linha_do_tempo`.
pub fn acabar(p: &mut Projecto) -> Encaixe {
    super::receitas::vestir_novos(p);
    p.ritmo.acertos.clear();
    let e = encaixar(p, false);
    if let Some(f) = p.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video) {
        f.clips = e.clips.clone();
    }
    p.ritmo.acertos = e.acertos.clone();
    e
}

#[tauri::command]
pub fn ritmo_acabar(mut projecto: Projecto) -> Projecto {
    acabar(&mut projecto);
    projecto
}

/// Para o ecrã: os clips encaixados e o que se fez.
#[tauri::command]
pub fn ritmo_encaixar(projecto: Projecto, a_pedido: bool) -> Encaixe {
    encaixar(&projecto, a_pedido)
}

#[cfg(test)]
#[path = "encaixe_testes.rs"]
mod testes;
