//! O que se pede por palavras e não é dos planos: a música, o que está escrito no vídeo, as legendas, trocar um plano e a capa. A IA escolhe de
//! listas numeradas; aqui confirma-se cada escolha e diz-se o que não se fez. Quem as põe no vídeo é o ecrã (`src/ecras/ia/outras.ts`), com o
//! que os botões já usam e num só passo do «Desfazer».

use serde::{Deserialize, Serialize};

use super::montar::{curto, em_comum, seg};
use super::pedir::{Accao, Mesa, NoCursor, Resposta, Tipo, Troca};
use super::perceber::{escrito, marcado, Recebido};
use super::ver::etiqueta;
use crate::corte::{exportar::clips_de_video, legendas, musica::musica_do_projecto};
use crate::projecto::ia::TrechoDoBruto;
use crate::projecto::Projecto;
use crate::ritmo::biblioteca::{self, Item, NoEcra};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Que {
    Musica,
    VolumeDaMusica,
    Texto,
    Legendas,
    TamanhoDasLegendas,
    TrocarPlano,
    Capa,
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
pub struct Outra {
    pub que: Que,
    /// O número na lista das músicas, dos textos ou dos pedaços; 0 onde não se usa.
    pub numero: u32,
    /// `trocar_plano`: o pedaço de fora que entra; 0 = o editor escolhe. Nos outros, 0.
    pub outro: u32,
    /// `texto`: o que passa a dizer; vazio = tirar. Nos outros, vazio.
    pub texto: String,
    /// O valor novo; 0 onde não se usa.
    pub valor: f64,
}

/// A resposta da IA a um pedido.
#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
pub struct Pedida {
    /// O que se diz ao Davi: o que mudou e porquê, em uma ou duas frases.
    pub resposta: String,
    pub accoes: Vec<Accao>,
    pub outras: Vec<Outra>,
}

macro_rules! outras {
    () => {
        "E as que mudam o resto do vídeo, em `outras` (o que não se usa fica a 0 ou vazio):\n\
- `musica`: `numero` da lista das músicas; 0 = tirar a música.\n\
- `volume_da_musica`: `valor` é o volume novo, em dB em relação à voz, de -30 a 0. 3 dB já se notam.\n\
- `texto`: `numero` da lista dos textos, e em `texto` o que passa a dizer; vazio = tirar.\n\
- `legendas`: `valor` 1 = pôr, 0 = tirar.\n\
- `tamanho_das_legendas`: `valor` é o tamanho novo da letra, em px, de 24 a 160. 10 já se notam.\n\
- `trocar_plano`: `numero` é o pedaço que sai e `outro` o que entra, dos que estão de fora e sem fala; 0 = o editor escolhe o melhor. Vai \
sozinho: não se junta a mais nenhuma mudança.\n\
- `capa`: não muda nada; leva-o ao separador Capa.\n"
    };
}
pub(super) use outras;

macro_rules! regras {
    () => {
        "- Trocar um plano por outro é `trocar_plano`, e não tirar um e repor outro. Qual entrou di-lo o editor.\n\
- Não ouviste as músicas. Se ele não disser qual quer, escolhes pelo nome, pela duração e pelas batidas, e dizes isso. Se a lista está vazia, \
diz-lhe que junte uma no separador Som.\n\
- Um texto por cima do vídeo tem até umas 50 letras, a não ser que ele o dite; o que ele ditou escreve-se tal e qual. Nunca ponhas uma \
qualidade, uma duração, um preço ou um número que ninguém disse. No cartão do fim e nos nomes, só o que ele ditou ou o que se ouve.\n"
    };
}
pub(super) use regras;

const MUSICAS: usize = 30;
const LETRAS: usize = 90;
/// A segunda linha do cartão do fim.
const LETRAS_2: usize = 60;

struct Escrito {
    /// `abertura`, `nome`, `fecho`, `fecho_2` ou o `id` da peça.
    onde: String,
    /// Como se lhe chama numa frase.
    chama: &'static str,
    o_que_e: &'static str,
    quando: Option<i64>,
    /// Está no vídeo. Um cartão do fim pode ter só o logótipo.
    ha: bool,
    texto: String,
}

/// O cartão do fim inteiro. Só se tira: o que diz muda-se linha a linha.
const CARTAO: &str = "cartao";

/// O que há no vídeo além dos planos, e as músicas que ele pode ter.
pub struct Resto {
    musicas: Vec<Item>,
    textos: Vec<Escrito>,
}

/// Palavras que estão em qualquer pedido de música: não dizem de qual se fala.
const DE_QUALQUER_UMA: [&str; 20] = ["a", "o", "as", "os", "e", "de", "da", "do", "das", "dos", "em", "na", "no", "um", "uma", "mais", "com", "musica", "fundo", "som"];

/// O pedido fala desta música: duas palavras seguidas do nome dela, ou o nome, se for uma só.
fn nomeada(pedido: &str, nome: &str) -> bool {
    let palavras = |t: &str| etiqueta(&t.replace(|c: char| !c.is_alphanumeric(), " "));
    let nome = palavras(nome.rsplit_once('.').map_or(nome, |x| x.0));
    let v: Vec<&str> = nome.split(' ').collect();
    let pedido = format!(" {} ", palavras(pedido));
    v.windows(v.len().min(2)).filter(|w| w.iter().any(|x| !DE_QUALQUER_UMA.contains(x))).map(|w| w.join(" ")).any(|w| w.len() >= 4 && w.chars().any(char::is_alphabetic) && pedido.contains(&format!(" {w} ")))
}

impl Resto {
    /// Das músicas, só as que têm a licença escrita, como quando é o editor a escolher. Uma sem licença só entra se ele a pedir pelo nome.
    pub fn de(p: &Projecto, guardadas: Vec<NoEcra>, pedido: &str) -> Resto {
        let posta = musica_do_projecto(p).map(|m| m.caminho.as_str());
        let mut musicas: Vec<Item> = guardadas
            .into_iter()
            .filter(|x| x.existe && x.item.tipo == biblioteca::Tipo::Musica && !x.item.por_perguntar && Some(x.item.caminho.as_str()) != posta)
            .map(|x| x.item)
            .filter(|x| com_licenca(x) || nomeada(pedido, &x.nome))
            .collect();
        musicas.sort_by_key(|x| !nomeada(pedido, &x.nome));
        musicas.truncate(MUSICAS);

        let m = &p.motion;
        let tem_titulo = m.abertura.ligado && !m.abertura.texto.is_empty();
        let titulo = if tem_titulo { m.abertura.texto.clone() } else { String::new() };
        let mut textos = vec![Escrito { onde: "abertura".into(), chama: "o título", o_que_e: "título do princípio", quando: Some(m.abertura.inicio_ms), ha: tem_titulo, texto: titulo }];
        if m.nome.ligado {
            textos.push(Escrito { onde: "nome".into(), chama: "o nome", o_que_e: "nome de quem fala", quando: Some(m.nome.inicio_ms), ha: true, texto: m.nome.texto.clone() });
        }
        let total = clips_de_video(p).iter().map(|c| c.duracao_ms()).sum();
        for (x, inicio, _) in crate::motion::pecas(p, total) {
            let (chama, o_que_e) = match x.tipo.as_str() {
                "nome" => ("o nome", "nome de quem fala"),
                "capitulo" => ("o capítulo", "nome de capítulo"),
                "passo" => ("o passo", "nome de um passo"),
                _ => ("a frase", "frase por cima do vídeo"),
            };
            textos.push(Escrito { onde: x.id.clone(), chama, o_que_e, quando: Some(inicio), ha: true, texto: x.elemento.texto.clone() });
        }
        for (onde, o_que_e, t) in [("fecho", "cartão do fim, primeira linha", &m.fecho.texto), ("fecho_2", "cartão do fim, segunda linha", &m.fecho.texto_2)] {
            textos.push(Escrito { onde: onde.into(), chama: "o cartão do fim", o_que_e, quando: None, ha: m.fecho.ligado, texto: if m.fecho.ligado { t.clone() } else { String::new() } });
        }
        if m.fecho.ligado {
            let texto = [&m.fecho.texto, &m.fecho.texto_2].into_iter().filter(|t| !t.is_empty()).cloned().collect::<Vec<_>>().join(" · ");
            textos.push(Escrito { onde: CARTAO.into(), chama: "o cartão do fim", o_que_e: "cartão do fim inteiro (só para o tirar)", quando: None, ha: true, texto });
        }
        Resto { musicas, textos }
    }

    pub(super) fn em_texto(&self, p: &Projecto) -> String {
        let mut s = String::from("\nO resto do vídeo agora:\n");
        s.push_str(&match musica_do_projecto(p) {
            Some(m) => format!("Música: «{}», a {} dB da voz{}.\n", curto(&m.nome, 60), m.volume_db, if em_mudo(p) { ", em mudo" } else { "" }),
            None => "Música: nenhuma.\n".into(),
        });
        s.push_str(if self.musicas.is_empty() { "Outras músicas: nenhuma.\n" } else { "Outras músicas (número | nome | duração | batidas por minuto):\n" });
        for (i, x) in self.musicas.iter().enumerate() {
            let bpm = x.contagem.as_ref().and_then(|c| c.bpm).map_or("?".into(), |b| format!("{b:.0}"));
            s.push_str(&format!("{} | {} | {} | {bpm}{}{}\n", i + 1, curto(&x.nome, 60), seg(x.duracao_ms), if com_licenca(x) { "" } else { " | sem licença escrita" }, if x.feito_com_ia { " | feita com IA" } else { "" }));
        }
        s.push_str("Textos (número | qual | quando aparece | o que diz):\n");
        for (i, x) in self.textos.iter().enumerate() {
            let diz = match (x.ha, x.texto.is_empty()) {
                (false, _) => "não tem".into(),
                (_, true) => "nada (só o logótipo)".into(),
                _ => format!("«{}»", curto(&x.texto, 120)),
            };
            s.push_str(&format!("{} | {} | {} | {diz}\n", i + 1, x.o_que_e, x.quando.map_or("no fim".into(), seg)));
        }
        let e = &p.legendas.estilo;
        s.push_str(&format!("Legendas: {}, com a letra a {} px.\n", if e.ligadas { "ligadas" } else { "desligadas" }, e.tamanho_px));
        s.push_str(if p.capa.as_ref().is_some_and(|c| c.imagem.is_some()) { "Capa: feita.\n" } else { "Capa: por fazer.\n" });
        s
    }
}

fn em_mudo(p: &Projecto) -> bool {
    p.linha_do_tempo.faixas.iter().any(|f| f.musica.is_some() && f.mudo)
}
fn com_licenca(x: &Item) -> bool {
    x.licenca.as_ref().is_some_and(|l| !l.trim().is_empty())
}

/// Uma mudança confirmada, para o ecrã a fazer.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "que", rename_all = "snake_case")]
pub enum Pronta {
    /// `None`: tirar a música.
    Musica { caminho: Option<String> },
    VolumeDaMusica { volume_db: f64 },
    /// Vazio: tirar.
    Texto { onde: String, texto: String },
    Legendas { ligadas: bool },
    TamanhoDasLegendas { tamanho_px: u32 },
    /// Sem `entra`, o ecrã escolhe o primeiro dos que servem (`trocar.rs`).
    TrocarPlano { clip_id: String, entra: Option<Entra> },
    Capa,
}
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Entra {
    pub trecho: TrechoDoBruto,
    pub melhor_ms: i64,
    pub viu: String,
}
impl Pronta {
    fn no_mesmo_sitio(&self, x: &Pronta) -> bool {
        match (self, x) {
            (Pronta::Texto { onde: a, .. }, Pronta::Texto { onde: b, .. }) => a == b,
            _ => std::mem::discriminant(self) == std::mem::discriminant(x),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Feito {
    /// O projecto com o que mudou nos planos, na cor e na voz; `null` = nada.
    pub projecto: Option<Projecto>,
    pub outras: Vec<Pronta>,
    pub resposta: String,
    /// O que não se fez, que também está na `resposta`: numa troca de plano, quem responde é o ecrã.
    pub faltou: String,
}

const CAPA: &str = "A capa escolhe-se no separador Capa, com o vídeo já exportado.";
const LICENCA: &str = "Essa música não tem licença escrita: confirma-a antes de publicar.";

/// Faz tudo o que a IA respondeu. Se alguma coisa não se fez, a frase dela deixa de servir, e diz-se uma a uma.
pub fn tudo(p: &Projecto, m: &Mesa, resto: &Resto, r: &Pedida, pedido: &str, cursor: Option<&NoCursor>, antes: &[Troca]) -> Feito {
    let pedidos: Vec<&str> = std::iter::once(pedido).chain(antes.iter().map(|t| t.pedido.as_str())).collect();
    let (mut prontas, mut fez, mut faltou, mut avisos): (Vec<Pronta>, Vec<(Pronta, String)>, Vec<String>, Vec<&str>) = Default::default();
    let troca_so = r.accoes.is_empty() && r.outras.iter().all(|x| x.que == Que::TrocarPlano);
    // A música antes do volume, que é para a que fica.
    let (musica, resto_delas): (Vec<&Outra>, Vec<&Outra>) = r.outras.iter().partition(|x| x.que == Que::Musica);
    for x in musica.into_iter().chain(resto_delas) {
        let feita = match x.que {
            Que::TrocarPlano if !troca_so => Err("Trocar um plano pede-se à parte: escreve-me só isso a seguir.".into()),
            Que::TrocarPlano if prontas.iter().any(|y| matches!(y, Pronta::TrocarPlano { .. })) => Err("Troca-se um plano de cada vez: pede o outro a seguir.".into()),
            _ => uma(p, m, resto, x, &pedidos, cursor, prontas.iter().any(|y| matches!(y, Pronta::Musica { caminho: Some(_) }))),
        };
        match feita {
            Ok((y, frase)) => {
                prontas.retain(|z| !z.no_mesmo_sitio(&y));
                fez.retain(|z| !z.0.no_mesmo_sitio(&y));
                fez.push((y.clone(), frase));
                prontas.push(y);
            }
            Err(e) if faltou.contains(&e) => {}
            Err(e) => faltou.push(e),
        }
    }
    if prontas.iter().any(|x| matches!(x, Pronta::Musica { caminho: Some(c) } if resto.musicas.iter().any(|m| m.caminho == *c && !com_licenca(m)))) {
        avisos.push(LICENCA);
    }
    if prontas.contains(&Pronta::Legendas { ligadas: true }) && legendas::palavras_na_linha_do_tempo(p).is_empty() {
        avisos.push("Neste vídeo ainda não há nada dito para legendar.");
    }

    // Na lista das escolhas, esta só desfaz os planos: não pode dizer que levou também a música.
    let nos_planos = Resposta { resposta: if r.outras.is_empty() { r.resposta.clone() } else { "Mudei o que pediste nos planos.".into() }, accoes: r.accoes.clone() };
    let (projecto, dos_planos) = super::pedir::nos_planos(p, m, &nos_planos, pedido);
    let planos_por_fazer = projecto.is_none() && !r.accoes.is_empty();
    let muda = projecto.is_some() || prontas.iter().any(|x| *x != Pronta::Capa);
    let mut frases: Vec<String> = Vec::new();
    if !muda && prontas.contains(&Pronta::Capa) && !planos_por_fazer {
        frases.push(CAPA.into());
    } else if !muda && (planos_por_fazer || !r.outras.is_empty()) {
        frases.push("Não mudei nada.".into());
    } else if planos_por_fazer || !faltou.is_empty() {
        if projecto.is_some() {
            frases.push(o_que_mudou(&r.accoes));
        }
        frases.extend(fez.iter().filter(|x| x.0 != Pronta::Capa).map(|x| x.1.clone()));
        if planos_por_fazer {
            frases.push("Nos planos não mexi.".into());
        }
    } else {
        frases.push(r.resposta.trim().into());
    }
    let resposta = format!("{}{dos_planos} {} {}", frases.join(" "), faltou.join(" "), avisos.join(" "));
    Feito { projecto, outras: prontas, resposta: resposta.split_whitespace().collect::<Vec<_>>().join(" "), faltou: faltou.join(" ") }
}

fn o_que_mudou(v: &[Accao]) -> String {
    let ha = |f: fn(&Tipo) -> bool| v.iter().any(|a| f(&a.tipo));
    let mut s = Vec::new();
    if ha(|t| matches!(t, Tipo::Tirar | Tipo::Encurtar | Tipo::Repor | Tipo::Mover)) {
        s.push("os planos");
    }
    if ha(|t| matches!(t, Tipo::Luz | Tipo::Temperatura | Tipo::Saturacao)) {
        s.push("a cor");
    }
    if ha(|t| matches!(t, Tipo::LimparRuido | Tipo::RealcarVoz | Tipo::VolumeDaVoz)) {
        s.push("o som da voz");
    }
    format!("Mudei {}.", s.join(" e "))
}

const NAO_PERCEBI: &str = "Uma das mudanças não se fez: não percebi qual era.";

/// Confirma uma. `Err` é o que se diz por não se ter feito.
fn uma(p: &Projecto, m: &Mesa, resto: &Resto, x: &Outra, pedidos: &[&str], cursor: Option<&NoCursor>, nova: bool) -> Result<(Pronta, String), String> {
    let valor = |de: f64, ate: f64| if x.valor.is_finite() { Ok(x.valor.clamp(de, ate)) } else { Err(NAO_PERCEBI.to_string()) };
    let musica = musica_do_projecto(p);
    match x.que {
        Que::Musica if x.numero == 0 => musica.map(|_| (Pronta::Musica { caminho: None }, "Tirei a música.".into())).ok_or("Este vídeo não tem música.".into()),
        Que::Musica => {
            let y = resto.musicas.get(x.numero as usize - 1).ok_or(NAO_PERCEBI)?;
            Ok((Pronta::Musica { caminho: Some(y.caminho.clone()) }, format!("Pus a música «{}».", y.nome.rsplit_once('.').map_or(y.nome.as_str(), |n| n.0))))
        }
        Que::VolumeDaMusica => {
            let volume_db = (valor(-30.0, 0.0)? * 2.0).round() / 2.0;
            // Pode ser o volume de uma que se está a pôr agora.
            let Some(m) = musica else {
                return if nova { Ok((Pronta::VolumeDaMusica { volume_db }, String::new())) } else { Err("Este vídeo não tem música.".into()) };
            };
            if volume_db == m.volume_db && !nova && !em_mudo(p) {
                return Err("A música já estava nesse volume.".into());
            }
            Ok((Pronta::VolumeDaMusica { volume_db }, if volume_db < m.volume_db { "Baixei a música.".into() } else { "Subi a música.".into() }))
        }
        Que::Texto => texto(p, resto.textos.get((x.numero as usize).wrapping_sub(1)).ok_or(NAO_PERCEBI)?, &x.texto, pedidos),
        Que::Legendas => {
            let ligadas = valor(0.0, 1.0)? >= 0.5;
            if ligadas == p.legendas.estilo.ligadas {
                return Err(if ligadas { "As legendas já estavam no vídeo." } else { "O vídeo já estava sem legendas." }.into());
            }
            Ok((Pronta::Legendas { ligadas }, if ligadas { "Voltei a pôr as legendas." } else { "Tirei as legendas. A fala continua igual." }.into()))
        }
        Que::TamanhoDasLegendas => {
            let tamanho_px = valor(24.0, 160.0)?.round() as u32;
            let era = p.legendas.estilo.tamanho_px;
            if tamanho_px == era {
                return Err("As legendas já tinham esse tamanho.".into());
            }
            Ok((Pronta::TamanhoDasLegendas { tamanho_px }, if tamanho_px > era { "Aumentei as legendas." } else { "Diminuí as legendas." }.into()))
        }
        Que::TrocarPlano => trocar(p, m, x, cursor),
        Que::Capa => Ok((Pronta::Capa, CAPA.into())),
    }
}

/// O que está entre aspas num pedido.
fn entre_aspas(t: &str) -> Vec<&str> {
    let mut v = Vec::new();
    for (abre, fecha) in [('«', '»'), ('“', '”'), ('"', '"')] {
        let mut resto = t;
        while let Some((_, depois)) = resto.split_once(abre) {
            let Some((dentro, mais)) = depois.split_once(fecha) else { break };
            v.push(dentro);
            resto = mais;
        }
    }
    v
}

/// Foi ele que o ditou, tal e qual: entre aspas, ou três palavras seguidas ou mais. Uma palavra solta de um pedido («um título melhor», «encurta
/// para 15 segundos») não é prova de nada.
fn ditou(pedidos: &[&str], t: &str) -> bool {
    let limpo = etiqueta(&t.replace('*', ""));
    pedidos.iter().any(|x| entre_aspas(x).iter().any(|q| etiqueta(q) == limpo) || (limpo.split(' ').count() >= 3 && Recebido::novo(x).tem(&limpo)))
}

fn texto(p: &Projecto, onde: &Escrito, novo: &str, pedidos: &[&str]) -> Result<(Pronta, String), String> {
    let chama = onde.chama;
    let do_cartao = onde.onde.starts_with("fecho");
    let limite = if onde.onde == "fecho_2" { LETRAS_2 } else { LETRAS };
    let t = escrito(novo, usize::MAX);
    let t = if onde.onde == "abertura" { marcado(&t) } else { t.replace('*', "") };
    let pronta = |t: String| Pronta::Texto { onde: onde.onde.clone(), texto: t };
    if t.is_empty() && do_cartao && onde.ha {
        let outra = if onde.onde == "fecho" { &p.motion.fecho.texto_2 } else { &p.motion.fecho.texto };
        // Um cartão sem nada escrito é só o logótipo: tirar-lhe uma linha é tirá-lo.
        return match (onde.texto.is_empty(), outra.is_empty()) {
            (true, false) => Err("Essa linha do cartão do fim já não dizia nada.".into()),
            (false, false) => Ok((pronta(t), format!("Tirei «{}» do cartão do fim.", onde.texto))),
            _ => Ok((pronta(t), format!("Tirei {chama}."))),
        };
    }
    if onde.onde == CARTAO && !t.is_empty() {
        return Err("Não mudei o cartão do fim: diz-me que linha queres mudar.".into());
    }
    if t.is_empty() {
        return if !onde.ha { Err(format!("Não tirei {chama}: este vídeo não o tem.")) } else { Ok((pronta(t), format!("Tirei {chama}."))) };
    }
    if t.chars().count() > limite {
        return Err(format!("Não mudei {chama}: tem de ter até {limite} letras."));
    }
    if t == onde.texto {
        return Err(format!("Não mudei {chama}: já dizia isso."));
    }
    let dito = p.corte.transcricoes.iter().flat_map(|t| &t.palavras).map(|w| w.texto.trim()).collect::<Vec<_>>().join(" ");
    let publicacao = p.ia.percebido.as_ref().map(|x| x.publicacao.as_str()).unwrap_or_default();
    // O que já lá está escrito também conta: foi alguém que o escreveu, ou já se conferiu.
    let recebido = Recebido::novo(&format!("{} . {dito} . {publicacao} . {} . {} . {}", p.peca.titulo, onde.texto, p.motion.fecho.texto, p.motion.fecho.texto_2));
    let seguido = |t: &str| recebido.tem(t) || pedidos.iter().any(|x| Recebido::novo(x).tem(t));
    let certo = if do_cartao {
        // Uma data com o local de outra turma leva gente ao sítio errado.
        t.split(['·', '\n']).filter(|l| !etiqueta(l).is_empty()).all(seguido)
    } else if chama == "o nome" {
        seguido(&t)
    } else {
        !recebido.inventa(&t) || ditou(pedidos, &t)
    };
    if !certo {
        return Err(format!("Não mudei {chama}: dizia «{t}», e isso ninguém o disse. Se é verdade, escreve-o entre aspas no pedido."));
    }
    let frase = format!("{} {chama}: «{}».", if onde.texto.is_empty() { "Pus" } else { "Mudei" }, t.replace('*', ""));
    Ok((pronta(t), frase))
}

fn trocar(p: &Projecto, m: &Mesa, x: &Outra, cursor: Option<&NoCursor>) -> Result<(Pronta, String), String> {
    let item = |n: u32| (n as usize).checked_sub(1).and_then(|i| m.itens.get(i));
    let sai = item(x.numero).ok_or("Não percebi que plano querias trocar.")?;
    let n = sai.clip.ok_or("Esse plano já não está no vídeo.")?;
    if sai.trancado {
        return Err("Esse plano está trancado: destranca-o primeiro.".into());
    }
    // Na mesa os planos estão por levantar: à frente dele pode estar o que tapa quem fala.
    let tapado = cursor.filter(|c| c.tapado && m.clip_de(c) == Some(n));
    let (c, t) = (&m.clips[n], tapado.map_or((sai.pedaco.inicio_ms, sai.pedaco.fim_ms), |c| (c.entrada_ms, c.saida_ms)));
    let clips = clips_de_video(p);
    let servem = || clips.iter().filter(|y| y.bruto_id == c.bruto_id && y.por_cima.is_some() == tapado.is_some());
    let quanto = |y: &crate::projecto::Clip| em_comum((y.entrada_ms, y.saida_ms), t);
    let clip = servem().filter(|y| y.id == c.id && quanto(y) > 0).max_by_key(|y| quanto(y)).or_else(|| servem().filter(|y| quanto(y) > 0).max_by_key(|y| quanto(y)));
    let clip_id = clip.ok_or("Nesse sítio vê-se outro plano por cima: troca-o no separador Plano.")?.id.clone();
    let entra = if x.outro == 0 {
        None
    } else {
        let y = item(x.outro).ok_or("Não percebi que plano querias pôr.")?;
        if y.clip.is_some() {
            return Err("O plano que querias pôr já está no vídeo.".into());
        }
        if !y.pedaco.ouve.is_empty() {
            return Err("No plano que querias pôr ouve-se falar, e a fala vinha com ele.".into());
        }
        let trecho = y.pedaco.trecho();
        let melhor_ms = y.pedaco.melhores().first().copied().unwrap_or((trecho.inicio_ms + trecho.fim_ms) / 2);
        Some(Entra { melhor_ms, viu: y.pedaco.planos.first().map(|z| z.descricao.clone()).unwrap_or_default(), trecho })
    };
    Ok((Pronta::TrocarPlano { clip_id, entra }, "Troquei o plano.".into()))
}

#[cfg(test)]
#[path = "outras_testes.rs"]
mod testes;
