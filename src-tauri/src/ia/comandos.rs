//! Comandos do Tauri para ver os brutos. Dois passos: `ia_preparar` (no computador, grátis) divide e mede; `ia_ver` (pago)
//! mostra à IA o que falta ver. O ecrã junta os planos ao projecto e mostra o custo antes e depois.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{Emitter, Manager};

use super::guardado::{self, Guardado, Plano};
use super::ver::{AVer, Fotograma};
use super::{acabado, aprender, aula, camara, conferir, curtos, custo, enquadrar, espectador, ligacao, medir, montar, objectivo, outras, passagens, pedir, perceber, planos, propostas, publicidade, recortar, saltos, ver};
use crate::corte::comandos::{ouvido, pasta_guardadas, Motor, Ouvido};
use crate::corte::{claude, copias, ferramentas, pesado};
use crate::hub::ia::Operacao;
use crate::projecto::ia::{PlanoVisto, TrechoDoBruto};
use crate::projecto::{Bruto, Palavra, Projecto};

/// Como está um bruto, para o ecrã.
#[derive(Debug, Clone, Serialize)]
pub struct EstadoDoBruto {
    pub bruto_id: String,
    /// Já se dividiu em planos (o custo é uma conta e não um palpite).
    pub preparado: bool,
    pub por_ver: usize,
    /// Quanto custa ver o que falta, em dólares.
    pub custo: f64,
    /// Planos vistos com outro objectivo, e quanto custa voltar a vê-los para este. Nunca é preciso: só se o Davi quiser.
    pub rever: usize,
    pub custo_de_rever: f64,
    /// Visto antes de a IA dar uma nota a cada imagem: vale a pena ver outra vez.
    pub antigo: bool,
    /// Visto sem as regras de agora deste objectivo (`regras_de_ver` na ficha). Só se vê outra vez se se pedir.
    pub regras_antigas: bool,
    /// Quanto já se gastou com este bruto, em todas as peças.
    pub gasto: f64,
    pub planos: Vec<PlanoVisto>,
    /// O maior trecho seguido que não está preto nem desfocado; `null` se ainda não se mediu.
    pub maior_bom_ms: Option<i64>,
}

/// O maior trecho seguido que se aproveita, segundo as medidas e, se já viu, a IA.
fn maior_bom_ms(planos: &[Plano]) -> i64 {
    let (mut maior, mut inicio, mut fim) = (0, 0, 0);
    let mut maus: Vec<(i64, i64)> = Vec::new();
    for x in planos.iter().map(|x| &x.plano) {
        fim = fim.max(x.fim_ms);
        if x.papel == "descartar" || x.assunto_desfocado {
            maus.push((x.inicio_ms, x.fim_ms));
        } else {
            maus.extend(x.maus());
        }
    }
    maus.sort_unstable();
    for (i, f) in maus.into_iter().chain([(fim, fim)]) {
        maior = maior.max(i - inicio);
        inicio = inicio.max(f);
    }
    maior
}

#[derive(Debug, Clone, Serialize)]
struct Progresso {
    bruto_id: String,
    texto: String,
    fraccao: f64,
}

fn avisar(app: &tauri::AppHandle, bruto_id: &str, texto: &str, fraccao: f64) {
    let _ = app.emit("ia-progresso", Progresso { bruto_id: bruto_id.into(), texto: texto.into(), fraccao });
}

pub fn pasta(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("vistos"))
}

static CANCELAR: AtomicBool = AtomicBool::new(false);

/// Os brutos que se estão a preparar ou a ver: dois cliques não pagam o mesmo duas vezes.
static OCUPADOS: Mutex<Option<HashSet<String>>> = Mutex::new(None);
struct Ocupado(String);
impl Ocupado {
    fn novo(id: &str) -> Result<Self, String> {
        let mut o = OCUPADOS.lock().unwrap();
        let o = o.get_or_insert_default();
        if o.is_empty() {
            CANCELAR.store(false, Ordering::Relaxed);
        }
        if !o.insert(id.to_string()) {
            return Err("a IA já está a ver este bruto".into());
        }
        Ok(Ocupado(id.to_string()))
    }
}
impl Drop for Ocupado {
    fn drop(&mut self) {
        if let Some(o) = OCUPADOS.lock().unwrap().as_mut() {
            o.remove(&self.0);
        }
    }
}

fn bruto<'a>(p: &'a Projecto, id: &str) -> Result<&'a Bruto, String> {
    p.brutos.iter().find(|b| b.id == id).ok_or_else(|| "esse bruto já não está no projecto".to_string())
}

/// As palavras de um bruto; `None` se ainda não se ouviu.
fn palavras<'a>(p: &'a Projecto, id: &str) -> Option<&'a [Palavra]> {
    p.corte.transcricoes.iter().find(|t| t.bruto_id == id).map(|t| t.palavras.as_slice())
}

/// Medidas da imagem que se manda (lado maior `ver::LADO`, números pares).
fn medidas_da_imagem(l: u32, a: u32) -> (u32, u32) {
    medidas_com_lado(ver::LADO, l, a)
}

fn medidas_com_lado(lado: u32, l: u32, a: u32) -> (u32, u32) {
    let f = (f64::from(lado) / f64::from(l.max(a))).min(1.0);
    let par = |x: u32| ((f64::from(x) * f / 2.0).round() as u32 * 2).max(2);
    (par(l), par(a))
}

/// Visto antes de cada imagem levar uma nota. Num bruto comprido mostra-se uma imagem ou duas por plano: vê-lo outra vez
/// custava muito e dizia pouco.
fn antigo(g: &Guardado, b: &Bruto) -> bool {
    g.antigo() && b.media.duracao_ms < planos::COMPRIDO_MS
}

fn estado(p: &Projecto, b: &Bruto, g: Option<&Guardado>) -> EstadoDoBruto {
    if !crate::camaras::tem_imagem(b) {
        // Um gravador de som: não há nada para ver.
        return EstadoDoBruto { bruto_id: b.id.clone(), preparado: true, por_ver: 0, custo: 0.0, rever: 0, custo_de_rever: 0.0, antigo: false, regras_antigas: false, gasto: 0.0, planos: vec![], maior_bom_ms: None };
    }
    let deitada = b.media.rotacao.rem_euclid(180) == 90;
    let (l, a) = (b.media.largura.unwrap_or(1920), b.media.altura.unwrap_or(1080));
    let (l, a) = medidas_da_imagem(if deitada { a } else { l }, if deitada { l } else { a });
    let por_imagem = custo::da_imagem(l, a);
    let Some(g) = g else {
        // Já visto noutro computador: o projecto traz os planos e não há nada a pagar.
        let do_projecto: Vec<PlanoVisto> = p.ia.planos.iter().filter(|x| x.bruto_id == b.id && !x.papel.is_empty()).cloned().collect();
        if !do_projecto.is_empty() {
            return EstadoDoBruto { bruto_id: b.id.clone(), preparado: true, por_ver: 0, custo: 0.0, rever: 0, custo_de_rever: 0.0, antigo: false, regras_antigas: false, gasto: 0.0, planos: do_projecto, maior_bom_ms: None };
        }
        // Um palpite pela duração, até se dividir em planos.
        let segundos = (b.media.duracao_ms.max(1000) / 1000) as usize;
        let n = segundos.div_ceil(8).min(60);
        let imagens = segundos.div_ceil(2).clamp(1, n * 5);
        return EstadoDoBruto { bruto_id: b.id.clone(), preparado: false, por_ver: n, custo: custo::estimar(n, imagens, por_imagem, segundos * 12), rever: 0, custo_de_rever: 0.0, antigo: false, regras_antigas: false, gasto: 0.0, planos: vec![], maior_bom_ms: None };
    };
    let antigo = antigo(g, b);
    let conta = |falta: &[&Plano], imagens: usize| {
        let letras: usize = palavras(p, &b.id).map_or(0, |ws| {
            ws.iter().filter(|w| falta.iter().any(|f| w.inicio_ms >= f.plano.inicio_ms && w.inicio_ms < f.plano.fim_ms)).map(|w| w.texto.len() + 1).sum()
        });
        custo::estimar(falta.len(), imagens, por_imagem, letras)
    };
    let falta: Vec<&Plano> = g.planos.iter().filter(|x| x.por_ver()).collect();
    let ficha = objectivo::do_projecto(p);
    let rever: Vec<&Plano> = g.planos.iter().filter(|x| if antigo { x.visto() && !x.fotogramas_ms.is_empty() } else { x.visto_para_outro(ficha) }).collect();
    let imagens = |v: &[&Plano]| v.iter().map(|x| x.fotogramas_ms.len()).sum::<usize>();
    // Um bruto antigo volta a dividir-se, já com as imagens que hoje se mostram.
    let de_novo = |v: &[&Plano]| {
        if antigo { v.iter().map(|x| planos::quantos(x.plano.fim_ms - x.plano.inicio_ms) as usize).sum() } else { imagens(v) }
    };
    EstadoDoBruto {
        bruto_id: b.id.clone(),
        preparado: true,
        por_ver: falta.len(),
        custo: conta(&falta, imagens(&falta)),
        rever: rever.len(),
        custo_de_rever: conta(&rever, de_novo(&rever)),
        antigo: antigo && !rever.is_empty(),
        regras_antigas: !antigo && ficha.regras_de_ver > 0 && !rever.is_empty(),
        gasto: g.gasto.dolares,
        planos: g.planos.iter().filter(|x| x.visto()).map(|x| PlanoVisto { bruto_id: b.id.clone(), ..x.plano.clone() }).collect(),
        maior_bom_ms: Some(maior_bom_ms(&g.planos)),
    }
}

/// Um projecto que não se grava, só com estes vídeos: para os conferir em Filmar, antes de haver projecto da peça. O que se
/// vir assim já não se paga quando eles entrarem no projecto. Devolve também os que não se conseguiram ler.
#[tauri::command]
pub async fn ia_conferir(caminhos: Vec<String>) -> Result<(Projecto, Vec<(String, String)>), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut p = crate::projecto::novo("Conferir", None);
        let mut erros = Vec::new();
        for i in crate::corte::importar::importar(&caminhos) {
            match i.bruto {
                Some(b) => p.brutos.push(b),
                None => erros.push((i.caminho, i.erro.unwrap_or_default())),
            }
        }
        (p, erros)
    })
    .await
    .map_err(|e| e.to_string())
}

/// O que já se sabe de cada bruto do projecto, sem fazer nada de novo.
#[tauri::command]
pub async fn ia_estado(app: tauri::AppHandle, projecto: Projecto) -> Result<Vec<EstadoDoBruto>, String> {
    let pasta = pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        projecto.brutos.iter().map(|b| estado(&projecto, b, guardado::do_bruto(&pasta, b).as_ref())).collect()
    })
    .await
    .map_err(|e| e.to_string())
}

/// Divide e mede um bruto, sem IA. Se já estava feito (nesta ou noutra peça), devolve o que há.
fn preparar(pasta: &Path, cache: &Path, b: &Bruto, ouvido: Option<&[Palavra]>, progresso: &dyn Fn(&str, f64)) -> Result<Guardado, String> {
    if let Some(g) = guardado::do_bruto(pasta, b) {
        return Ok(g);
    }
    let g = dividir(cache, b, ouvido, progresso)?;
    guardado::guardar(pasta, &g)?;
    Ok(g)
}

/// Mede e divide de novo, sem guardar.
fn dividir(cache: &Path, b: &Bruto, ouvido: Option<&[Palavra]>, progresso: &dyn Fn(&str, f64)) -> Result<Guardado, String> {
    let fonte = crate::corte::arquivo::fonte(b)?.caminho();
    let copia = copias::fazer(cache, b, &|f| progresso("A preparar a imagem neste computador", f * 0.7))?;
    let vez = pesado::vez("Procura de planos", &b.nome, pesado::Peso::Normal, Some(&CANCELAR)).ok_or(medir::CANCELADO)?;
    let m = medir::medir(Path::new(&copia.caminho), b.media.duracao_ms, &CANCELAR, &|f| {
        vez.andar(f);
        progresso("A procurar planos e desfoques neste computador", 0.7 + f * 0.3)
    })?;
    drop(vez);
    let divididos = planos::dividir(&b.id, &m, ouvido.unwrap_or_default());
    let iguais = planos::iguais(&m, &divididos);
    let planos = divididos
        .iter()
        .zip(iguais)
        .map(|(p, igual)| Plano {
            fotogramas_ms: if p.papel.is_empty() && igual.is_none() { planos::fotogramas(&m, p) } else { vec![] },
            plano: p.clone(),
            visto_para: String::new(),
            regras: 0,
            igual_a: igual.map(|i| divididos[i].id.clone()).unwrap_or_default(),
        })
        .collect();
    Ok(Guardado::novo(guardado::chave(&fonte)?, b, planos))
}

#[tauri::command]
pub async fn ia_preparar(app: tauri::AppHandle, projecto: Projecto, bruto_id: String) -> Result<EstadoDoBruto, String> {
    let _eu = Ocupado::novo(&bruto_id)?;
    let (pasta, cache) = (pasta(&app)?, copias::pasta(&app)?);
    tauri::async_runtime::spawn_blocking(move || {
        let b = bruto(&projecto, &bruto_id)?;
        if !crate::camaras::tem_imagem(b) {
            return Ok(estado(&projecto, b, None));
        }
        let g = preparar(&pasta, &cache, b, palavras(&projecto, &bruto_id), &|t, f| avisar(&app, &bruto_id, t, f))?;
        Ok(estado(&projecto, b, Some(&g)))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Um fotograma em JPEG.
fn tirar(video: &Path, ms: i64, (l, a): (u32, u32)) -> Result<Fotograma, String> {
    let saida = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-nostdin", "-ss", &format!("{:.3}", ms as f64 / 1000.0), "-i"])
        .arg(video)
        .args(["-map", "0:v:0", "-frames:v", "1", "-vf", &format!("scale={l}:{a}:flags=area"), "-c:v", "mjpeg", "-q:v", "3"])
        .args(["-pix_fmt", "yuvj420p", "-f", "image2pipe", "pipe:1"])
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if !saida.status.success() || saida.stdout.is_empty() {
        return Err(format!("não consegui tirar o fotograma aos {:.1} s", ms as f64 / 1000.0));
    }
    Ok(Fotograma { ms, largura: l, altura: a, jpeg: saida.stdout })
}

#[derive(Debug, Serialize)]
pub struct ResultadoDeVer {
    pub estado: EstadoDoBruto,
    /// O que custou agora, em dólares.
    pub custou: f64,
    pub aviso: Option<String>,
}

/// Mostra à IA os planos por ver de um bruto já preparado, um grupo de cada vez, guardando cada um logo que chega.
async fn ver_o_que_falta<F: std::future::Future<Output = Result<anthropic::Client, String>>>(
    pasta: &Path,
    copia: &Path,
    p: &Projecto,
    b: &Bruto,
    mut g: Guardado,
    falta: Vec<usize>,
    cliente: &(impl Fn() -> F + Sync),
    progresso: &(dyn Fn(f64) + Sync),
) -> Result<(Guardado, custo::Gasto, Option<String>), String> {
    let ouvido = palavras(p, &b.id);
    let ficha = objectivo::do_projecto(p);
    let mut agora = custo::Gasto::default();
    let (l, a) = medir::medidas_do_video(copia)?;
    let medidas = medidas_da_imagem(l, a);
    let g_planos: Vec<Vec<i64>> = g.planos.iter().map(|x| x.fotogramas_ms.clone()).collect();
    let tirar_as_de = |grupo: &[usize]| {
        let (copia, tarefa) = (copia.to_path_buf(), grupo.iter().map(|&i| g_planos[i].clone()).collect::<Vec<Vec<i64>>>());
        tauri::async_runtime::spawn_blocking(move || {
            let _vez = pesado::vez("Fotogramas para a IA", "", pesado::Peso::Urgente, None);
            tarefa.iter().map(|x| x.iter().map(|&ms| tirar(&copia, ms, medidas)).collect::<Result<Vec<_>, _>>()).collect::<Result<Vec<_>, String>>()
        })
    };
    // Enquanto a IA vê um grupo, tiram-se os fotogramas do seguinte.
    let grupos: Vec<&[usize]> = falta.chunks(ver::POR_PEDIDO).collect();
    let mut seguintes = grupos.first().map(|g| tirar_as_de(g));
    for (k, grupo) in grupos.iter().enumerate() {
        let parou = |porque: &str| Some(format!("{porque} O que já foi visto ficou guardado; falta ver {} planos.", falta.len() - k * ver::POR_PEDIDO));
        if CANCELAR.load(Ordering::Relaxed) {
            return Ok((g, agora, parou("Parado.")));
        }
        progresso((k * ver::POR_PEDIDO) as f64 / falta.len() as f64);
        let do_grupo: Vec<Plano> = grupo.iter().map(|&i| g.planos[i].clone()).collect();
        let fotos = seguintes.take().ok_or("faltam os fotogramas")?.await.map_err(|e| e.to_string())??;
        seguintes = grupos.get(k + 1).map(|g| tirar_as_de(g));
        let a_ver: Vec<AVer> = do_grupo
            .iter()
            .zip(fotos)
            .map(|(x, fotogramas)| AVer { plano: &x.plano, fotogramas, ouve: ver::ouve(ouvido, x.plano.inicio_ms, x.plano.fim_ms) })
            .collect();
        let antes = grupo[0].checked_sub(1).map(|i| g.planos[i].plano.descricao.clone()).filter(|d| !d.is_empty());
        let resposta = ligacao::com_segunda_vez(|| async { ver::ver(&cliente().await?, &b.nome, &a_ver, antes.as_deref(), p.peca.marca.as_deref(), &p.objectivo).await }).await;
        let r = match resposta {
            Ok(r) => r,
            Err(e) if k == 0 => return Err(e),
            Err(e) => return Ok((g, agora, parou(&format!("{e}.")))),
        };
        for v in r.planos {
            if let Some(x) = g.planos.iter_mut().find(|x| x.plano.id == v.id) {
                x.plano = v;
                (x.visto_para, x.regras) = (ficha.codigo.clone(), ficha.regras_de_ver);
                let id = x.plano.id.clone();
                g.repetir(&id);
            }
        }
        agora.mais(&r.gasto);
        g.gasto.mais(&r.gasto);
        g.visto_em = crate::projecto::agora();
        guardado::guardar(pasta, &g)?;
        if let Some(f) = r.falha {
            // Não se insiste sozinho: cada tentativa paga-se.
            return Ok((g, agora, Some(format!("{}. Podes pedir outra vez o que falta.", maiuscula(&f)))));
        }
    }
    Ok((g, agora, None))
}

fn maiuscula(t: &str) -> String {
    let mut c = t.chars();
    c.next().map(|p| p.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

/// Os planos a mostrar à IA: os que ela nunca viu ou, com `rever`, também os que viu com outro objectivo ou com regras antigas.
fn a_mostrar(g: &Guardado, ficha: &objectivo::Ficha, rever: bool) -> Vec<usize> {
    (0..g.planos.len()).filter(|&i| g.planos[i].por_ver() || (rever && g.planos[i].visto_para_outro(ficha))).collect()
}

#[tauri::command]
pub async fn ia_ver(app: tauri::AppHandle, projecto: Projecto, bruto_id: String, rever: bool) -> Result<ResultadoDeVer, String> {
    let _eu = Ocupado::novo(&bruto_id)?;
    if !crate::camaras::tem_imagem(bruto(&projecto, &bruto_id)?) {
        return Ok(ResultadoDeVer { estado: estado(&projecto, bruto(&projecto, &bruto_id)?, None), custou: 0.0, aviso: None });
    }
    ligacao::cliente(&app, Operacao::Ver).await?; // sem IA, nem vale a pena preparar a imagem
    let (pasta, cache) = (pasta(&app)?, copias::pasta(&app)?);
    let b = bruto(&projecto, &bruto_id)?.clone();
    let (g, copia, falta) = {
        let (app, b, projecto, pasta) = (app.clone(), b.clone(), projecto.clone(), pasta.clone());
        tauri::async_runtime::spawn_blocking(move || {
            let anda = |t: &str, f| avisar(&app, &b.id, t, f);
            let mut g = preparar(&pasta, &cache, &b, palavras(&projecto, &b.id), &anda)?;
            if antigo(&g, &b) {
                // Só se guarda por cima do que lá está quando a IA responder: até lá, o que já se pagou não se perde.
                let gasto = g.gasto;
                g = dividir(&cache, &b, palavras(&projecto, &b.id), &anda)?;
                g.gasto = gasto;
            }
            // Visto e pago: a cópia só faz falta se houver planos por ver.
            let falta = a_mostrar(&g, objectivo::do_projecto(&projecto), rever);
            let copia = if !falta.is_empty() { PathBuf::from(copias::fazer(&cache, &b, &|f| avisar(&app, &b.id, "A preparar a imagem neste computador", f))?.caminho) } else { PathBuf::new() };
            Ok::<_, String>((g, copia, falta))
        })
        .await
        .map_err(|e| e.to_string())??
    };
    if falta.is_empty() {
        return Ok(ResultadoDeVer { estado: estado(&projecto, &b, Some(&g)), custou: 0.0, aviso: None });
    }
    let cliente = || ligacao::cliente(&app, Operacao::Ver);
    let (g, gasto, aviso) = ver_o_que_falta(&pasta, &copia, &projecto, &b, g, falta, &cliente, &|f| avisar(&app, &b.id, "À espera da IA, que está a ver os planos", f)).await?;
    Ok(ResultadoDeVer { estado: estado(&projecto, &b, Some(&g)), custou: gasto.dolares, aviso })
}

// ───────────────────────── Perceber para que é o vídeo ─────────────────────────

#[derive(Debug, Serialize)]
pub struct ResultadoDePerceber {
    pub percebido: crate::projecto::ia::Percebido,
    /// Zero se já se sabia.
    pub custou: f64,
}

/// Para que é o vídeo e como foi filmado, por uma vista de olhos a todos os brutos. PAGA-SE uma vez: com o mesmo material e os mesmos textos
/// devolve o que o projecto já tem.
#[tauri::command]
pub async fn ia_perceber(app: tauri::AppHandle, projecto: Projecto) -> Result<ResultadoDePerceber, String> {
    let _eu = Ocupado::novo(&format!("perceber {}", projecto.id)).map_err(|_| "a IA já está a olhar para estes vídeos".to_string())?;
    // O que se escreveu no Hub ajuda, mas não é preciso.
    let escrito = match &projecto.peca.id_hub {
        Some(id) => crate::hub::fila::escrito_na_peca(&app.state::<crate::hub::ClienteDoHub>(), id).await.unwrap_or_default(),
        None => Default::default(),
    };
    if let Some(x) = projecto.ia.percebido.clone().filter(|x| x.base == perceber::base(&projecto, &escrito)) {
        return Ok(ResultadoDePerceber { percebido: x, custou: 0.0 });
    }
    let mostrar = perceber::a_mostrar(&projecto);
    if mostrar.is_empty() {
        return Err("não há vídeos com imagem para ver".into());
    }
    ligacao::cliente(&app, Operacao::Ver).await?; // sem IA, nem vale a pena preparar a imagem
    let cache = copias::pasta(&app)?;
    let tarefa: Vec<(Bruto, Vec<i64>)> = mostrar.iter().map(|(b, m)| ((*b).clone(), m.clone())).collect();
    let (para_avisar, id) = (app.clone(), projecto.id.clone());
    let fotos = tauri::async_runtime::spawn_blocking(move || {
        let anda = |f| avisar(&para_avisar, &id, "A preparar a imagem neste computador", f);
        let mut tirar_de = Vec::new();
        for (k, (b, momentos)) in tarefa.iter().enumerate() {
            let copia = PathBuf::from(copias::fazer(&cache, b, &|f| anda((k as f64 + f) / tarefa.len() as f64))?.caminho);
            let (l, a) = medir::medidas_do_video(&copia)?;
            tirar_de.extend(momentos.iter().map(|&ms| (copia.clone(), ms, medidas_com_lado(perceber::LADO, l, a))));
        }
        let _vez = pesado::vez("Fotogramas para a IA", "", pesado::Peso::Urgente, None);
        em_quatro(&tirar_de, |(v, ms, m)| tirar(v, *ms, *m))
    })
    .await
    .map_err(|e| e.to_string())??;
    avisar(&app, &projecto.id, "A IA está a perceber para que é o vídeo", 0.9);
    let (r, gasto) = ligacao::com_segunda_vez(|| async { perceber::perguntar(&ligacao::cliente(&app, Operacao::Ver).await?, &projecto, &escrito, &mostrar, &fotos).await }).await?;
    let r = r.map_err(|e| format!("{e} (custou {:.2} $)", gasto.dolares))?;
    Ok(ResultadoDePerceber { percebido: perceber::aplicar(&projecto, &escrito, &mostrar, &r), custou: gasto.dolares })
}

// ───────────────────────── Montar ─────────────────────────

#[derive(Debug, Serialize)]
pub struct ResultadoDeMontar {
    #[serde(flatten)]
    pub montado: montar::Montado,
    /// Visto de perto e mal filmado: o ecrã junta-o ao que se sabe dos planos.
    pub mal_filmado: Vec<TrechoDoBruto>,
    pub custou: f64,
    /// Falso quando se montou só com as regras do corte.
    pub com_ia: bool,
    /// Nada do que se escolheu estava bem filmado e entrou o menos mau: o vídeo não pode aparecer como pronto.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub menos_mau: Option<acabado::MenosMau>,
}

/// Quanto custa pedir a montagem à IA, em dólares.
#[tauri::command]
pub async fn ia_montar_custo(projecto: Projecto) -> Result<f64, String> {
    tauri::async_runtime::spawn_blocking(move || custo_de_montar(&projecto))
    .await
    .map_err(|e| e.to_string())
}

#[derive(Debug, Serialize)]
pub struct Reler {
    /// Quantos textos a IA leu com as regras de outro objectivo.
    pub quantos: usize,
    pub custo: f64,
}

/// O texto lido para outro objectivo, e quanto custa lê-lo outra vez. Não lê nada.
#[tauri::command]
pub fn ia_reler_custo(projecto: Projecto) -> Reler {
    let v: Vec<usize> = projecto.corte.transcricoes.iter().filter(|t| objectivo::lido_para_outro(&projecto, t)).map(|t| t.palavras.len()).collect();
    let compacta = objectivo::do_projecto(&projecto).por_partes;
    Reler { quantos: v.len(), custo: v.into_iter().map(|n| if compacta { custo::estimar_leitura_compacta(n) } else { custo::estimar_leitura(n) }).sum() }
}

/// Uma aula com pedaços a mais para um pedido só.
fn por_partes(p: &Projecto, v: &[montar::Pedaco]) -> bool {
    objectivo::do_projecto(p).por_partes && v.len() > aula::PEDACOS_POR_PARTE
}

fn custo_de_montar(p: &Projecto) -> f64 {
    let a = objectivo::afinacao(p);
    let limpo = montar::sem_o_que_a_ia_pode_refazer(p, &a);
    let v = montar::pedacos(&limpo, &a);
    let montar =
        if por_partes(&limpo, &v) { aula::custo(&limpo, &v) } else { custo::estimar_texto(montar::pedido(&limpo, &v, None).len(), v.len()) + conferir::custo(&limpo, &v) };
    // Do projecto como está: o que se soma aqui é o que `contas` depois tira.
    montar + custo_de_acabar(v.len()) + custo_de_ver_no_fim(p)
}

/// Ver o vídeo depois de acabado, e confirmar o que se corrigir. Só nos objectivos que o pedem (`ver_no_fim`).
fn custo_de_ver_no_fim(p: &Projecto) -> f64 {
    if objectivo::do_projecto(p).ver_no_fim { acabado::custo(p, &[], true) } else { 0.0 }
}

/// As transições e os movimentos, que se escolhem logo a seguir à montagem (`src/ecras/ia/acabarOVideo.ts`): ainda não há planos,
/// conta-se pelos pedaços que podem lá ficar. ⚠️ Por acertar com a primeira montagem paga.
fn custo_de_acabar(pedacos: usize) -> f64 {
    if pedacos < 2 { 0.0 } else { custo::estimar_texto(2400 + 300 * pedacos.min(60), 8) }
}

/// O que custa preparar o que falta, passo a passo, em dólares. O que já está feito vale zero.
#[derive(Debug, Default, Serialize)]
pub struct CustoTotal {
    pub ouvir: f64,
    /// A vista de olhos a tudo, para perceber para que é o vídeo.
    pub perceber: f64,
    pub ler: f64,
    pub ver: f64,
    /// Com o que se paga até ao vídeo acabado, a não ser `ver_no_fim`.
    pub montar: f64,
    /// A IA a ver o vídeo já acabado.
    pub ver_no_fim: f64,
    pub total: f64,
    /// Fora do total: ver outra vez os brutos vistos antes das regras de agora, e quantos são. Só se faz se se pedir.
    pub rever: f64,
    pub por_rever: usize,
    /// Fora do total: o que custa ver no fim se, depois de se perceber para que é o vídeo, for um dos que se vêem (`objectivos.json`).
    pub se_vir_no_fim: f64,
    /// O que ainda se pode gastar hoje, de todos; `null` se não se sabe.
    pub resta_hoje: Option<f64>,
    /// Algum destes vídeos já se ouviu ou viu neste computador: isto demora menos do que com vídeos novos.
    pub ja_guardado: bool,
}

/// `transcricoes`: a pasta onde está o que já se ouviu e leu neste computador. `motor`: com qual se vai ouvir o que falta.
fn contas(projecto: Projecto, pasta: &Path, transcricoes: &Path, motor: Motor) -> CustoTotal {
    // Com brutos novos paga-se outra vez. Se o que mudou foi o que está escrito no Hub também, mas isso aqui não se sabe: são cêntimos.
    let mut c = CustoTotal { perceber: if perceber::ja_se_percebeu(&projecto) { 0.0 } else { perceber::custo(&projecto) }, ..Default::default() };
    let compacta = objectivo::do_projecto(&projecto).por_partes;
    // Lê-se com as regras do objectivo: se ele ainda pode mudar, não se sabe se o que já se leu vai servir.
    let decidido = projecto.objectivo.por == "davi" || c.perceber == 0.0;
    // Todas as câmaras se vêem, mas só uma se ouve.
    let calados = crate::camaras::calados(&projecto);
    for b in &projecto.brutos {
        let conteudo = guardado::conteudo(b).ok();
        let e = estado(&projecto, b, guardado::com_conteudo(pasta, b, conteudo.as_ref()).as_ref());
        c.ver += e.custo + if e.antigo { e.custo_de_rever } else { 0.0 };
        c.ja_guardado |= !e.planos.is_empty();
        if e.regras_antigas {
            c.rever += e.custo_de_rever;
            c.por_rever += 1;
        }
        if calados.contains(&b.id) {
            continue;
        }
        let t = projecto.corte.transcricoes.iter().find(|t| t.bruto_id == b.id);
        if b.media.audio.is_none() || t.is_some_and(|t| t.claude.is_some()) {
            continue;
        }
        let palavras = match t {
            Some(t) => Some(t.palavras.clone()),
            None if motor == Motor::Scribe => conteudo.and_then(|(_, k)| ouvido(transcricoes, &k).ler::<Ouvido>()).map(|x| x.0),
            // O whisper não custa nada, mas ouve sempre: as palavras dele podem não ser as que já se leram.
            None => None,
        };
        c.ja_guardado |= palavras.is_some();
        if palavras.is_none() && motor == Motor::Scribe {
            c.ouvir += custo::transcrever(b.media.duracao_ms);
        }
        if decidido && palavras.as_ref().is_some_and(|v| claude::leitura(transcricoes, v, &projecto.objectivo).ler::<claude::Resposta>().is_some()) {
            continue;
        }
        let quantas = palavras.map_or((b.media.duracao_ms / 1000) as usize * 140 / 60, |v| v.len());
        c.ler += if compacta { custo::estimar_leitura_compacta(quantas) } else { custo::estimar_leitura(quantas) };
    }
    c.montar = if projecto.corte.transcricoes.is_empty() {
        let ms = projecto.brutos.iter().filter(|b| !calados.contains(&b.id)).map(|b| b.media.duracao_ms).sum::<i64>();
        let segundos = (ms / 1000) as usize;
        // Um pedaço por cada ~4,5 s, e as partes da aula.
        let pedacos = segundos * 2 / 9;
        (1..=pedacos.div_ceil(aula::PEDACOS_POR_PARTE)).map(|_| custo::estimar_texto(pedacos.min(aula::PEDACOS_POR_PARTE) * 90, 40)).sum::<f64>()
            + conferir::custo_pela_duracao(&projecto, ms)
            + custo_de_acabar(pedacos)
    } else {
        custo_de_montar(&projecto) - custo_de_ver_no_fim(&projecto)
    };
    c.ver_no_fim = custo_de_ver_no_fim(&projecto);
    if c.ver_no_fim == 0.0 && (c.ver > 0.0 || c.perceber > 0.0) && projecto.objectivo.por != "davi" {
        let mut outro = projecto;
        outro.objectivo.codigo = "tecnica".into();
        c.se_vir_no_fim = custo_de_ver_no_fim(&outro);
    }
    c.total = c.ouvir + c.perceber + c.ler + c.ver + c.montar + c.ver_no_fim;
    c
}

/// O que ainda se pode gastar hoje, de todos; `None` se não se sabe.
async fn resta_hoje(app: &tauri::AppHandle) -> Option<f64> {
    let hub = app.state::<crate::hub::ClienteDoHub>();
    if !hub.tem_sessao().await {
        return None;
    }
    crate::hub::ia::estado(&hub).await.ok().map(|e| (e.tecto_dolares_dia - e.gasto_hoje).max(0.0))
}

/// A conta toda antes de começar. O que ainda não se ouviu é um palpite pela duração.
#[tauri::command]
pub async fn ia_custo_total(app: tauri::AppHandle, projecto: Projecto, motor: Motor) -> Result<CustoTotal, String> {
    let (vistos, transcricoes) = (pasta(&app)?, pasta_guardadas(&app)?);
    let mut c = tauri::async_runtime::spawn_blocking(move || contas(projecto, &vistos, &transcricoes, motor)).await.map_err(|e| e.to_string())?;
    c.resta_hoje = resta_hoje(&app).await;
    Ok(c)
}

/// A IA não respondeu à montagem: monta-se só com as regras do corte, com este aviso. Com o limite do dia gasto pára-se: amanhã ela monta-o,
/// e um vídeo feito já pelas regras saía pior sem ninguém o ter pedido.
fn so_com_as_regras(e: &str) -> Result<String, String> {
    let e = maiuscula(e.trim_end_matches('.'));
    if ligacao::acabou_o_dia(&e) { Err(format!("{e}.")) } else { Ok(format!("Montei só com as regras do corte. {e}.")) }
}

/// A primeira montagem, ou outra: devolve os cortes e as escolhas, que o ecrã junta ao projecto. `duracao_s` é a faixa do
/// destino. Sem chave, sem rede ou com recusa da IA, monta-se com as regras do corte e diz-se porquê. Com o limite do dia gasto não se monta.
#[tauri::command]
pub async fn ia_montar(app: tauri::AppHandle, projecto: Projecto, duracao_s: Option<(u32, u32)>, com_ia: bool) -> Result<ResultadoDeMontar, String> {
    let _eu = Ocupado::novo(&format!("montar {}", projecto.id)).map_err(|_| "a IA já está a montar esta peça".to_string())?;
    if projecto.linha_do_tempo.editada_a_mao {
        return Err("Já mexeste nos cortes à mão, e a IA não os refaz.".into());
    }
    let a = objectivo::afinacao(&projecto);
    let p = montar::sem_o_que_a_ia_pode_refazer(&projecto, &a);
    let v = montar::pedacos(&p, &a);
    if v.is_empty() {
        return Err("Ainda não há nada para montar: faz antes o primeiro corte, para os brutos serem ouvidos.".into());
    }
    let (mut gasto, mut aviso) = (custo::Gasto::default(), None);
    // A resposta da IA, acertada ao que já se aprendeu com o Davi.
    let regras = aprender::regras(&app, &objectivo::do_projecto(&projecto).codigo);
    let fechar = |m: montar::Montagem, com_ia: bool| {
        let mut montado = montar::aplicar(&p, &v, &m, com_ia)?;
        aprender::depois(&p, &mut montado, &regras, &a);
        Ok::<_, String>(montado)
    };
    // Uma aula não se encurta para caber no destino.
    let duracao_s = publicidade::duracao_s(&p, &v, duracao_s.filter(|_| !objectivo::do_projecto(&projecto).sem_limite));
    if com_ia {
        let resposta = match ligacao::cliente(&app, Operacao::Montar).await {
            Err(e) => Err(e),
            Ok(_) if por_partes(&p, &v) => {
                let raiz = app.path().app_data_dir().map_err(|e| e.to_string())?.join("montagens");
                let (para_avisar, id) = (app.clone(), projecto.id.clone());
                let r = aula::montar(
                    &p,
                    &v,
                    &raiz,
                    |k, de| avisar(&para_avisar, &id, &format!("A IA está a montar a aula: parte {} de {de}", k + 1), k as f64 / de as f64),
                    // Cada parte pede o seu cliente: a sessão do Hub dura menos do que uma aula.
                    |texto| async { aula::pedir_parte(&ligacao::cliente(&app, Operacao::Montar).await?, &p.objectivo, texto).await },
                )
                .await;
                // Meia aula montada pela IA e o resto pelas regras enganava: diz-se, e o que está pago fica guardado.
                let (m, g) = r.map_err(|e| format!("{e}."))?;
                gasto = g;
                Ok(m)
            }
            Ok(_) => ligacao::com_segunda_vez(|| async { montar::pedir(&ligacao::cliente(&app, Operacao::Montar).await?, &p.objectivo, montar::pedido(&p, &v, duracao_s)).await }).await.and_then(|(r, g)| {
                gasto = g;
                r
            }),
        };
        let (mut por_conferir, mut mal_filmado, mut falta_filmar, mut menos_mau) = (None, vec![], None, None);
        let resposta = match resposta {
            Ok(mut m) => {
                aprender::antes(&mut m, &v, &regras);
                montar::pela_melhor_imagem(&v, &mut m);
                let de_perto = conferir_escolhidos(&app, &p, &v, m).await;
                gasto.mais(&de_perto.gasto);
                (por_conferir, mal_filmado, menos_mau) = (de_perto.aviso, de_perto.mal_filmado, de_perto.menos_mau);
                let mut m = de_perto.montagem;
                // Com nada bem filmado, «só há 1 cenário bem filmado» era mentira: o aviso já diz o que se passa.
                falta_filmar = publicidade::acertar(&p, &v, &mut m, &regras).filter(|_| menos_mau.is_none());
                Ok(m)
            }
            e => e,
        };
        match resposta.and_then(|m| fechar(m, true)) {
            Ok(mut montado) => {
                montado.avisos.extend(por_conferir.into_iter().chain(falta_filmar));
                return Ok(ResultadoDeMontar { montado, mal_filmado, custou: gasto.dolares, com_ia: true, menos_mau });
            }
            Err(e) => aviso = Some(so_com_as_regras(&e)?),
        }
    }
    let mut sem_ia = montar::sem_ia(&v);
    aprender::antes(&mut sem_ia, &v, &regras);
    let falta_filmar = publicidade::acertar(&p, &v, &mut sem_ia, &regras);
    let mut montado = fechar(sem_ia, false).map_err(|_| "Nenhum plano se aproveita: estão todos pretos ou desfocados.".to_string())?;
    montado.avisos.extend(aviso.into_iter().chain(falta_filmar));
    Ok(ResultadoDeMontar { montado, mal_filmado: vec![], custou: gasto.dolares, com_ia: false, menos_mau: None })
}

/// A montagem depois de se verem de perto os planos dela. Se não deu, é a mesma, e `aviso` di-lo.
struct DePerto {
    montagem: montar::Montagem,
    mal_filmado: Vec<TrechoDoBruto>,
    gasto: custo::Gasto,
    aviso: Option<String>,
    menos_mau: Option<acabado::MenosMau>,
}

/// Mostra à IA os planos que ela escolheu sem ver, e acerta a montagem.
async fn conferir_escolhidos(app: &tauri::AppHandle, p: &Projecto, v: &[montar::Pedaco], m: montar::Montagem) -> DePerto {
    let grupos = conferir::grupos(p, v, &m);
    let mut r = DePerto { montagem: m, mal_filmado: vec![], gasto: custo::Gasto::default(), aviso: None, menos_mau: None };
    if grupos.is_empty() {
        // Com várias câmaras confirmadas não se vêem. Num vídeo de produto, em que são só eles que contam, isso diz-se.
        let sozinhos = publicidade::regra_da(p, v, &r.montagem).is_some() && montar::escolhidos(v, &r.montagem).iter().any(|&i| !montar::reposto(p, &v[i]));
        r.aviso = sozinhos.then(|| "Não vi de perto os planos escolhidos. Confirma se algum mostra a filmagem a ser preparada.".into());
        return r;
    }
    let falhou = |e: &str| Some(format!("Não consegui ver de perto os planos escolhidos ({}). Confirma se algum mostra a filmagem a ser preparada.", e.trim_end_matches('.')));
    avisar(app, &p.id, "A IA vai ver de perto os planos que escolheu", 0.6);
    let fotos = match fotos_dos_escolhidos(app, p, v, &grupos).await {
        Ok(f) => f,
        Err(e) => {
            r.aviso = falhou(&e);
            return r;
        }
    };
    avisar(app, &p.id, "A IA está a ver de perto os planos que escolheu", 0.75);
    let pedidos = grupos.iter().zip(&fotos).map(|(g, f)| ligacao::com_segunda_vez(move || async move { conferir::olhar(&ligacao::cliente(app, Operacao::Ver).await?, &p.objectivo, v, g, f).await }));
    let mut respostas = Vec::new();
    for resposta in futures_util::future::join_all(pedidos).await {
        let resposta = resposta.and_then(|(x, g)| {
            r.gasto.mais(&g);
            x
        });
        respostas.push(resposta.map_err(|e| r.aviso = falhou(&e)).ok());
    }
    r.mal_filmado = conferir::mal_filmado(v, &grupos, &respostas);
    r.montagem.vozes = conferir::vozes(v, &grupos, &respostas);
    match conferir::aplicar(v, &r.montagem, &grupos, &respostas, publicidade::regra_da(p, v, &r.montagem).is_some()) {
        Some(m) => {
            let (antes, agora) = (conferir::dura(v, &r.montagem), conferir::dura(v, &m));
            if agora * 2 < antes && r.aviso.is_none() {
                r.aviso = Some(format!("Sem os planos que não serviam, o vídeo ficou com {} em vez de {}. Falta material bem filmado.", montar::seg(agora), montar::seg(antes)));
            }
            r.montagem = m;
        }
        None => nada_serve(p, v, &grupos, &respostas, &mut r),
    }
    r
}

/// A IA chumbou todos os que escolheu. Num anúncio entra só o menos mau, e o vídeo fica por decidir; nos outros a montagem fica como estava.
fn nada_serve(p: &Projecto, v: &[montar::Pedaco], grupos: &[conferir::Grupo], respostas: &[Option<conferir::Resposta>], r: &mut DePerto) {
    let menos_mau = acabado::menos_mau(v, &r.montagem, grupos, respostas).filter(|_| publicidade::regra_da(p, v, &r.montagem).is_some());
    r.aviso = Some(match menos_mau {
        Some((m, x)) => {
            (r.montagem, r.menos_mau) = (m, Some(x));
            "Vistos de perto, nenhum dos planos está bem filmado. Ficou só o menos mau: falta filmar outros."
        }
        None => "Vistos de perto, nenhum dos planos escolhidos está bem filmado. Deixei a montagem para veres, mas talvez falte filmar.",
    }.into());
}

/// As imagens de cada grupo, tiradas das cópias leves. Quatro de cada vez: são muitas, e pequenas.
async fn fotos_dos_escolhidos(app: &tauri::AppHandle, p: &Projecto, v: &[montar::Pedaco], grupos: &[conferir::Grupo]) -> Result<Vec<Vec<Fotograma>>, String> {
    let cache = copias::pasta(app)?;
    let pedidas: Vec<Vec<(String, i64)>> = grupos.iter().map(|g| g.imagens().into_iter().map(|(i, ms)| (v[i].bruto_id.clone(), ms)).collect()).collect();
    let (app, p) = (app.clone(), p.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let mut de: HashMap<&str, (PathBuf, (u32, u32))> = HashMap::new();
        for (id, _) in pedidas.iter().flatten() {
            if !de.contains_key(id.as_str()) {
                let copia = PathBuf::from(copias::fazer(&cache, bruto(&p, id)?, &|f| avisar(&app, &p.id, "A preparar a imagem neste computador", f))?.caminho);
                let (l, a) = medir::medidas_do_video(&copia)?;
                de.insert(id, (copia, medidas_com_lado(conferir::LADO, l, a)));
            }
        }
        let _vez = pesado::vez("Fotogramas para a IA", "", pesado::Peso::Urgente, None);
        pedidas.iter().map(|g| em_quatro(g, |(id, ms)| tirar(&de[id.as_str()].0, *ms, de[id.as_str()].1))).collect()
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Faz `f` a cada um, quatro ao mesmo tempo, e devolve pela mesma ordem.
fn em_quatro<T: Sync, R: Send>(v: &[T], f: impl Fn(&T) -> Result<R, String> + Sync) -> Result<Vec<R>, String> {
    let n = v.len().div_ceil(4).max(1);
    let f = &f;
    std::thread::scope(|s| {
        let partes: Vec<_> = v.chunks(n).map(|c| s.spawn(move || c.iter().map(f).collect::<Result<Vec<R>, String>>())).collect();
        let mut tudo = Vec::with_capacity(v.len());
        for x in partes {
            tudo.extend(x.join().map_err(|_| "não consegui tirar os fotogramas".to_string())??);
        }
        Ok(tudo)
    })
}

// ───────────────────────── Espectador crítico ─────────────────────────

#[derive(Debug, Serialize)]
pub struct ResultadoDoEspectador {
    pub critica: crate::projecto::ia::Critica,
    pub custou: f64,
}

/// Quantas imagens leva e quanto dura o vídeo montado.
fn para_o_espectador(p: &Projecto) -> Result<(Vec<i64>, i64), String> {
    let clips: Vec<i64> = p.linha_do_tempo.faixas.iter().filter(|f| f.tipo == crate::projecto::TipoFaixa::Video).flat_map(|f| &f.clips).map(|c| c.duracao_ms()).collect();
    let total = clips.iter().sum();
    match total {
        0 => Err("Ainda não há vídeo montado para ver.".into()),
        t if t > espectador::DURACAO_NO_MAXIMO_MS => Err("O espectador ainda só vê vídeos até 10 minutos.".into()),
        _ => Ok((espectador::momentos(&clips, total), total)),
    }
}

#[tauri::command]
pub async fn ia_espectador_custo(projecto: Projecto) -> Result<f64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (momentos, _) = para_o_espectador(&projecto)?;
        let (l, a) = medidas_da_imagem(projecto.destino.largura, projecto.destino.altura);
        let m = pedir::mesa(&projecto, &objectivo::afinacao(&projecto));
        Ok(custo::estimar(espectador::equivale_a(), momentos.len(), custo::da_imagem(l, a), espectador::texto(&projecto, &m).len()))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Exporta o vídeo para uma pasta temporária, tal como se vai publicar, com legendas e tudo, e tira dele o que se quiser. O vídeo apaga-se.
async fn do_montado<T: Send + 'static>(app: &tauri::AppHandle, p: &Projecto, tira: impl FnOnce(&Path) -> Result<T, String> + Send + 'static) -> Result<T, String> {
    let pasta = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("espectador").join(crate::projecto::novo_id());
    std::fs::create_dir_all(&pasta).map_err(|e| e.to_string())?;
    let video = pasta.join("montado.mp4");
    // Uma pergunta por responder («lê-se outra marca, tiro?») trava a entrega, e não a IA de ver o vídeo como está agora.
    let mut como_esta = p.clone();
    como_esta.corte.sugestoes.retain(|s| s.estado != crate::projecto::EstadoSugestao::Pendente);
    let feito = async {
        crate::corte::comandos::corte_exportar(app.clone(), como_esta, video.to_string_lossy().into_owned()).await?;
        tauri::async_runtime::spawn_blocking(move || tira(&video)).await.map_err(|e| e.to_string())?
    }
    .await;
    let _ = std::fs::remove_dir_all(&pasta);
    feito
}

/// Mostra à IA o vídeo como sai, e guarda o que ela diz. PAGA-SE.
#[tauri::command]
pub async fn ia_espectador(app: tauri::AppHandle, projecto: Projecto) -> Result<ResultadoDoEspectador, String> {
    let _eu = Ocupado::novo(&format!("espectador {}", projecto.id)).map_err(|_| "o espectador já está a ver este vídeo".to_string())?;
    let (momentos, total) = para_o_espectador(&projecto)?;
    ligacao::cliente(&app, Operacao::Ver).await?; // sem IA, nem vale a pena exportar
    let imagens = do_montado(&app, &projecto, move |v| {
        let (l, a) = medir::medidas_do_video(v)?;
        espectador::imagens(v, &momentos, |v, ms| tirar(v, ms, medidas_da_imagem(l, a)))
    })
    .await?;
    let m = pedir::mesa(&projecto, &objectivo::afinacao(&projecto));
    // A exportação pode ter demorado: a sessão do Hub pede-se agora.
    let (r, gasto) = ligacao::com_segunda_vez(|| async { espectador::perguntar(&ligacao::cliente(&app, Operacao::Ver).await?, &projecto.objectivo, espectador::texto(&projecto, &m), &imagens).await }).await?;
    let r = r.map_err(|e| format!("{} (custou {:.2} $).", maiuscula(&e), gasto.dolares))?;
    Ok(ResultadoDoEspectador { critica: espectador::fazer(&projecto, &m, r, total), custou: gasto.dolares })
}

/// Faz a correcção de um ponto da crítica. Sem IA nem custo; o ecrã junta-a num passo do «Desfazer».
#[tauri::command]
pub fn ia_espectador_corrigir(projecto: Projecto, ponto: String) -> pedir::Mudado {
    espectador::corrigir(&projecto, &ponto, &objectivo::afinacao(&projecto))
}

// ───────────────────────── O vídeo acabado, antes de se dizer «pronto» ─────────────────────────

#[derive(Debug, Serialize)]
pub struct ResultadoDoAcabado {
    pub defeitos: Vec<crate::projecto::ia::Defeito>,
    /// Os clips por que a IA não respondeu. Com a resposta toda estragada vem vazio: não vale a pena insistir sozinho.
    pub por_ver: Vec<String>,
    /// Porque é que não conta como visto, mesmo tendo custado: resposta estragada, ou planos por que a IA não respondeu.
    pub porque: Option<String>,
    pub custou: f64,
}

/// O que diz a resposta da IA. Só está visto se ela respondeu por todos os planos que se lhe pediram.
fn do_acabado(planos: &[acabado::NoVideo], r: Result<acabado::Resposta, String>, custou: f64) -> ResultadoDoAcabado {
    match r {
        Err(e) => ResultadoDoAcabado { defeitos: vec![], por_ver: vec![], porque: Some(maiuscula(e.trim_end_matches('.'))), custou },
        Ok(r) => {
            let (defeitos, por_ver) = acabado::defeitos(planos, &r);
            let porque = match por_ver.len() {
                0 => None,
                1 => Some("A IA não respondeu por 1 plano".to_string()),
                n => Some(format!("A IA não respondeu por {n} planos")),
            };
            ResultadoDoAcabado { defeitos, por_ver, porque, custou }
        }
    }
}

/// Quanto custa a IA ver agora o vídeo acabado, ou só os planos `so`, em dólares.
#[tauri::command]
pub async fn ia_ver_acabado_custo(projecto: Projecto, so: Vec<String>) -> Result<f64, String> {
    tauri::async_runtime::spawn_blocking(move || acabado::custo(&projecto, &so, false)).await.map_err(|e| e.to_string())
}

/// Mostra à IA o vídeo acabado, com perguntas fechadas. `so`: os clips que mudaram desde que ela viu o resto; vazio = todos. PAGA-SE. Um erro
/// é não se ter chegado a ver; se se pagou e não serviu, vem em `porque`.
#[tauri::command]
pub async fn ia_ver_acabado(app: tauri::AppHandle, projecto: Projecto, so: Vec<String>) -> Result<ResultadoDoAcabado, String> {
    let _eu = Ocupado::novo(&format!("acabado {}", projecto.id)).map_err(|_| "a IA já está a ver este vídeo".to_string())?;
    let mut planos = acabado::planos(&projecto, &so)?;
    ligacao::cliente(&app, Operacao::Ver).await?; // sem IA, nem vale a pena exportar
    avisar(&app, &projecto.id, "A fazer o vídeo para a IA o ver", 0.1);
    let p = projecto.clone();
    let (planos, fotos) = do_montado(&app, &projecto, move |v| {
        let (l, a) = medir::medidas_do_video(v)?;
        let _vez = pesado::vez("Fotogramas para a IA", "", pesado::Peso::Urgente, None);
        // Um salto fora do sítio é barato de encontrar aqui, e a IA só com três imagens de cada plano não o via.
        let m = medir::medir(v, 0, &CANCELAR, &|_| ())?;
        let soltas = acabado::soltas(&m, &p, &planos);
        acabado::com_soltas(&mut planos, &soltas);
        let fotos = em_quatro(&acabado::imagens(&planos), |&ms| tirar(v, ms, medidas_com_lado(conferir::LADO, l, a)))?;
        Ok((planos, fotos))
    })
    .await?;
    avisar(&app, &projecto.id, "A IA está a ver o vídeo acabado", 0.8);
    // A exportação pode ter demorado: a sessão do Hub pede-se agora.
    let (r, gasto) = ligacao::com_segunda_vez(|| async { acabado::olhar(&ligacao::cliente(&app, Operacao::Ver).await?, &projecto.objectivo, &planos, &fotos).await }).await?;
    Ok(do_acabado(&planos, r, gasto.dolares))
}

/// Corrige o que tem correcção certa. Sem IA nem custo; o ecrã junta-o num passo do «Desfazer».
#[tauri::command]
pub fn ia_corrigir_acabado(projecto: Projecto, defeitos: Vec<crate::projecto::ia::Defeito>) -> acabado::Corrigido {
    acabado::corrigir(&projecto, &defeitos, &objectivo::afinacao(&projecto))
}

#[derive(Debug, Serialize)]
pub struct ResultadoDasPropostas {
    #[serde(flatten)]
    pub feitas: propostas::Feitas,
    pub custou: f64,
}

/// Quanto custa pedir versões diferentes do mesmo material, em dólares.
#[tauri::command]
pub async fn ia_propostas_custo(projecto: Projecto) -> Result<f64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let a = objectivo::afinacao(&projecto);
        let p = montar::sem_o_que_a_ia_pode_refazer(&projecto, &a);
        let v = montar::pedacos(&p, &a);
        custo::estimar_texto(montar::pedido(&p, &v, None).len() + 1500, v.len() * objectivo::do_projecto(&p).versoes.len())
    })
    .await
    .map_err(|e| e.to_string())
}

/// Versões diferentes do mesmo material, num só pedido. Não muda o projecto: o ecrã guarda-as para se compararem.
#[tauri::command]
pub async fn ia_propostas(app: tauri::AppHandle, projecto: Projecto, duracao_s: Option<(u32, u32)>) -> Result<ResultadoDasPropostas, String> {
    let _eu = Ocupado::novo(&format!("montar {}", projecto.id)).map_err(|_| "a IA já está a montar esta peça".to_string())?;
    let a = objectivo::afinacao(&projecto);
    let p = montar::sem_o_que_a_ia_pode_refazer(&projecto, &a);
    let v = montar::pedacos(&p, &a);
    propostas::chega(&v)?;
    let duracao_s = publicidade::duracao_s(&p, &v, duracao_s.filter(|_| !objectivo::do_projecto(&p).sem_limite));
    let (r, gasto) = ligacao::com_segunda_vez(|| async { propostas::pedir(&ligacao::cliente(&app, Operacao::Montar).await?, &p.objectivo, montar::pedido(&p, &v, duracao_s)).await }).await?;
    // Uma resposta que não serve também se pagou: diz-se quanto.
    let regras = aprender::regras(&app, &objectivo::do_projecto(&p).codigo);
    let feitas = r.and_then(|r| propostas::fazer(&p, &v, r, &regras, &a)).map_err(|e| format!("{e} (custou {:.2} $)", gasto.dolares))?;
    Ok(ResultadoDasPropostas { feitas, custou: gasto.dolares })
}

// ───────────────────────── Vídeos curtos de uma gravação comprida ─────────────────────────

/// Quanto custa procurá-los, em dólares; `ouvir` conta o que falta transcrever.
#[tauri::command]
pub async fn ia_curtos_custo(app: tauri::AppHandle, projecto: Projecto) -> Result<curtos::Conta, String> {
    let transcricoes = pasta_guardadas(&app)?;
    let ja_ouvido = move |b: &Bruto| guardado::conteudo(b).is_ok_and(|(_, k)| ouvido(&transcricoes, &k).ler::<Ouvido>().is_some());
    tauri::async_runtime::spawn_blocking(move || curtos::conta(&projecto, ja_ouvido)).await.map_err(|e| e.to_string())
}

#[derive(Debug, Serialize)]
pub struct ResultadoDosCurtos {
    #[serde(flatten)]
    escolhidos: curtos::Escolhidos,
    custou: f64,
}

/// Lê o que se disse e propõe os vídeos curtos, do mais forte para o mais fraco. Não muda o projecto. PAGA-SE.
#[tauri::command]
pub async fn ia_curtos(app: tauri::AppHandle, projecto: Projecto) -> Result<ResultadoDosCurtos, String> {
    let _eu = Ocupado::novo(&format!("curtos {}", projecto.id)).map_err(|_| "a IA já está a escolher os vídeos curtos desta gravação".to_string())?;
    let v = curtos::linhas(&projecto);
    if v.is_empty() {
        return Err("não se ouve ninguém a falar nesta gravação".into());
    }
    let (r, gasto) = ligacao::com_segunda_vez(|| async { curtos::pedir(&ligacao::cliente(&app, Operacao::Montar).await?, curtos::pedido(&projecto, &v)).await }).await?;
    // Uma resposta que não serve também se pagou: diz-se quanto.
    let r = r.map_err(|e| format!("{e} (custou {:.2} $)", gasto.dolares))?;
    Ok(ResultadoDosCurtos { escolhidos: curtos::escolher(&projecto, &v, r), custou: gasto.dolares })
}

#[derive(Debug, Serialize)]
pub struct ContaDosCurtos {
    curtos: Vec<ContaDeUm>,
    /// Livre no disco onde ficam, e o que ainda se pode gastar hoje; `null` se não se sabe.
    livre: Option<u64>,
    resta_hoje: Option<f64>,
}
#[derive(Debug, Serialize)]
pub struct ContaDeUm {
    id: String,
    /// O que custa fazer o vídeo dele, em dólares, e o que ocupa.
    dolares: f64,
    bytes: u64,
    /// Porque já não se pode fazer; `null` = pode.
    erro: Option<String>,
}

/// O que custa e ocupa cada um, antes de se escolherem, e os que já não se podem fazer.
#[tauri::command]
pub async fn ia_curtos_conta(app: tauri::AppHandle, projecto: Projecto) -> Result<ContaDosCurtos, String> {
    let (vistos, transcricoes, no_disco) = (pasta(&app)?, pasta_guardadas(&app)?, crate::corte::excerto::pasta(&app)?);
    let (curtos, livre) = tauri::async_runtime::spawn_blocking(move || {
        let um = |c: &crate::projecto::ia::Curto| {
            let id = c.id.clone();
            match crate::corte::excerto::faz_de_conta(&projecto, &id).and_then(|q| Ok((q, crate::corte::excerto::ocupa(&projecto, &id)?))) {
                // Um vídeo curto nasce ouvido: o motor não conta.
                Ok((q, bytes)) => ContaDeUm { id, dolares: contas(q, &vistos, &transcricoes, Motor::Scribe).total, bytes, erro: None },
                Err(e) => ContaDeUm { id, dolares: 0.0, bytes: 0, erro: Some(e) },
            }
        };
        (projecto.ia.curtos.iter().map(um).collect(), crate::corte::espaco::livre(&no_disco))
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(ContaDosCurtos { curtos, livre, resta_hoje: resta_hoje(&app).await })
}

// ───────────────────────── Entre os planos ─────────────────────────

/// Quanto custa escolher as passagens, em dólares; zero = não há nada a perguntar.
#[tauri::command]
pub async fn ia_passagens_custo(projecto: Projecto) -> Result<f64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let m = passagens::material(&projecto, &objectivo::afinacao(&projecto));
        if passagens::ha_que_escolher(&m) { custo::estimar_texto(passagens::texto(&projecto, &m).len() + 2400, 8) } else { 0.0 }
    })
    .await
    .map_err(|e| e.to_string())
}

/// Escolhe as transições e diz o que falta entre os planos. Não grava nada: o ecrã junta-o num passo do «Desfazer». PAGA-SE.
#[tauri::command]
pub async fn ia_passagens(app: tauri::AppHandle, projecto: Projecto) -> Result<passagens::Feito, String> {
    let _eu = Ocupado::novo(&format!("passagens {}", projecto.id)).map_err(|_| "a IA já está a ver os cortes deste vídeo".to_string())?;
    let cache = copias::pasta(&app)?;
    let (p, m) = tauri::async_runtime::spawn_blocking(move || {
        let mut m = passagens::material(&projecto, &objectivo::afinacao(&projecto));
        if objectivo::do_projecto(&projecto).passagens.quais.iter().any(|q| q == "movimento") {
            // Só nas cópias que já existem: fazer uma agora demorava mais do que isto vale.
            passagens::medir_o_movimento(&mut m, &|b, de, ate| {
                let copia = copias::ja_feita(&cache, projecto.brutos.iter().find(|x| x.id == b)?)?;
                crate::imagem::seguir::movimento(&copia, de, ate)
            });
        }
        (projecto, m)
    })
    .await
    .map_err(|e| e.to_string())?;
    if !passagens::ha_que_escolher(&m) {
        return Ok(passagens::Feito { projecto: None, transicoes: 0, movimentos: 0, faltas: 0, custou: 0.0 });
    }
    let (r, gasto) = ligacao::com_segunda_vez(|| async { passagens::pedir(&ligacao::cliente(&app, Operacao::Montar).await?, &p.objectivo, passagens::texto(&p, &m), passagens::partes(&m)).await }).await?;
    let r = r.map_err(|e| format!("{e} (custou {:.2} $)", gasto.dolares))?;
    Ok(passagens::contar(passagens::aplicar(&p, &m, &r), gasto.dolares))
}

/// Põe a unha no mesmo sítio nos planos de perto de uma técnica. Faz-se aqui, com o que a IA já viu: não custa nada.
#[tauri::command]
pub async fn ia_enquadrar(projecto: Projecto) -> Result<enquadrar::Enquadramento, String> {
    tauri::async_runtime::spawn_blocking(move || enquadrar::escolher(&projecto)).await.map_err(|e| e.to_string())
}

/// Que parte se vê de cada plano que não tem a forma do vídeo. Faz-se aqui, com o que a IA já viu: não custa nada.
#[tauri::command]
pub async fn ia_recortar(projecto: Projecto) -> Result<Vec<recortar::RecorteDoClip>, String> {
    tauri::async_runtime::spawn_blocking(move || recortar::escolher(&projecto)).await.map_err(|e| e.to_string())
}

/// Disfarça os cortes a meio da fala de quem está sempre no mesmo sítio. Não custa nada.
#[tauri::command]
pub async fn ia_saltos(projecto: Projecto) -> Result<saltos::Saltos, String> {
    tauri::async_runtime::spawn_blocking(move || saltos::escolher(&projecto)).await.map_err(|e| e.to_string())
}

/// Quanto custa escolher as câmaras, em dólares; zero = não há nada a escolher.
#[tauri::command]
pub async fn ia_camaras_custo(projecto: Projecto) -> Result<f64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let m = camara::mesa(&projecto, &objectivo::afinacao(&projecto));
        if camara::ha_que_escolher(&m) { camara::custo(&projecto, &m) } else { 0.0 }
    })
    .await
    .map_err(|e| e.to_string())
}

/// Escolhe a câmara de cada momento. Não grava nada: o ecrã junta-o num passo do «Desfazer». PAGA-SE.
#[tauri::command]
pub async fn ia_camaras(app: tauri::AppHandle, projecto: Projecto) -> Result<camara::Feito, String> {
    let _eu = Ocupado::novo(&format!("camaras {}", projecto.id)).map_err(|_| "a IA já está a escolher as câmaras deste vídeo".to_string())?;
    let (p, m) = tauri::async_runtime::spawn_blocking(move || {
        let m = camara::mesa(&projecto, &objectivo::afinacao(&projecto));
        (projecto, m)
    })
    .await
    .map_err(|e| e.to_string())?;
    if !camara::ha_que_escolher(&m) {
        return Ok(camara::Feito { projecto: None, trocas: 0, custou: 0.0 });
    }
    let raiz = app.path().app_data_dir().map_err(|e| e.to_string())?.join("montagens");
    let (r, gasto) = camara::perguntar(
        &p,
        &m,
        &raiz,
        |k, de| if de > 1 { avisar(&app, &p.id, &format!("A IA está a escolher as câmaras: parte {} de {de}", k + 1), k as f64 / de as f64) },
        |texto| async { camara::pedir(&ligacao::cliente(&app, Operacao::Montar).await?, &p.objectivo, texto).await },
    )
    .await?;
    let q = tauri::async_runtime::spawn_blocking(move || camara::aplicar(&p, &objectivo::afinacao(&p), &r)).await.map_err(|e| e.to_string())?;
    Ok(camara::contar(q, gasto.dolares))
}

/// Desfaz uma escolha de câmara, ou volta a pô-la.
#[tauri::command(async)]
pub fn ia_camaras_desfazer(projecto: Projecto, id: String) -> Projecto {
    camara::desfazer(&projecto, &id)
}

#[derive(Debug, Serialize)]
pub struct ResultadoDoPedido {
    #[serde(flatten)]
    pub feito: outras::Feito,
    pub custou: f64,
}

/// Quanto custa um pedido por palavras, em dólares.
#[tauri::command]
pub async fn ia_pedir_custo(app: tauri::AppHandle, projecto: Projecto) -> Result<f64, String> {
    let musicas = crate::ritmo::biblioteca::biblioteca_ler(app).await.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        let m = pedir::mesa(&projecto, &objectivo::afinacao(&projecto));
        custo::estimar_texto(pedir::texto(&projecto, &m, &outras::Resto::de(&projecto, musicas, ""), "", None, &[]).len() + 2000, 10)
    })
    .await
    .map_err(|e| e.to_string())
}

/// Faz uma mudança pedida por palavras. Não grava nada: o ecrã junta-a ao projecto num só passo do «Desfazer».
#[tauri::command]
pub async fn ia_pedir(app: tauri::AppHandle, projecto: Projecto, pedido: String, cursor: Option<pedir::NoCursor>, antes: Vec<pedir::Troca>) -> Result<ResultadoDoPedido, String> {
    let _eu = Ocupado::novo(&format!("pedir {}", projecto.id)).map_err(|_| "a IA ainda está a fazer o pedido anterior".to_string())?;
    let m = pedir::mesa(&projecto, &objectivo::afinacao(&projecto));
    if m.clips.is_empty() {
        return Err("Ainda não há vídeo montado para mudar.".into());
    }
    let resto = outras::Resto::de(&projecto, crate::ritmo::biblioteca::biblioteca_ler(app.clone()).await.unwrap_or_default(), &pedido);
    let (r, gasto) = ligacao::com_segunda_vez(|| async { pedir::perguntar(&ligacao::cliente(&app, Operacao::Montar).await?, &projecto.objectivo, pedir::texto(&projecto, &m, &resto, &pedido, cursor.as_ref(), &antes)).await }).await?;
    let feito = match r {
        Ok(r) => outras::tudo(&projecto, &m, &resto, &r, &pedido, cursor.as_ref(), &antes),
        Err(e) => outras::Feito { projecto: None, outras: vec![], resposta: format!("Não mudei nada: {e}."), faltou: String::new() },
    };
    Ok(ResultadoDoPedido { feito, custou: gasto.dolares })
}

/// Tira o plano que o Davi tem à frente, sem IA nem custo.
#[tauri::command]
pub fn ia_tirar_plano(projecto: Projecto, cursor: pedir::NoCursor, pedido: String) -> pedir::Mudado {
    pedir::tirar_o_da_frente(&projecto, &objectivo::afinacao(&projecto), &cursor, &pedido)
}

/// Pára entre dois grupos de planos (o que já se pagou fica).
#[tauri::command]
pub fn ia_cancelar() {
    CANCELAR.store(true, Ordering::Relaxed);
}

/// Imagem pequena de um momento de um bruto, para a lista (`data:` para o ecrã). Só da cópia leve que já exista.
#[tauri::command]
pub async fn ia_imagem(app: tauri::AppHandle, bruto: Bruto, ms: i64) -> Result<Option<String>, String> {
    let cache = copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let Some(copia) = copias::ja_feita(&cache, &bruto) else { return Ok(None) };
        let (l, a) = medir::medidas_do_video(&copia)?;
        let f = 240.0 / f64::from(l.max(a));
        let par = |x: u32| ((f64::from(x) * f / 2.0).round() as u32 * 2).max(2);
        let foto = tirar(&copia, ms, (par(l), par(a)))?;
        Ok(Some(format!("data:image/jpeg;base64,{}", ver::base64(&foto.jpeg))))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod testes {
    use super::*;

    fn projecto_com(video: &Path) -> Projecto {
        let mut p = crate::projecto::novo("prova", None);
        p.brutos.push(crate::corte::importar::importar_um(video).unwrap());
        p
    }

    #[test]
    fn em_quatro_devolve_pela_ordem_e_para_no_erro() {
        let v: Vec<i64> = (0..10).collect();
        assert_eq!(em_quatro(&v, |x| Ok(x * 2)).unwrap(), (0..10).map(|x| x * 2).collect::<Vec<_>>());
        assert_eq!(em_quatro(&v, |&x| if x == 7 { Err("sete".to_string()) } else { Ok(x) }).unwrap_err(), "sete");
        assert!(em_quatro(&[] as &[i64], |x| Ok(*x)).unwrap().is_empty());
    }

    #[test]
    fn dois_pedidos_do_mesmo_bruto_nao_correm_ao_mesmo_tempo() {
        let um = Ocupado::novo("x").unwrap();
        assert!(Ocupado::novo("x").is_err());
        drop(um);
        assert!(Ocupado::novo("x").is_ok());
    }

    #[test]
    fn o_maior_trecho_que_se_aproveita() {
        let x = |i, f, papel: &str, mau: &[(i64, i64)]| Plano {
            plano: PlanoVisto {
                inicio_ms: i,
                fim_ms: f,
                papel: papel.into(),
                desfocado: mau.iter().map(|&(i, f)| crate::projecto::Trecho { inicio_ms: i, fim_ms: f }).collect(),
                ..Default::default()
            },
            fotogramas_ms: vec![], visto_para: String::new(), regras: 0, igual_a: String::new() };
        assert_eq!(maior_bom_ms(&[x(0, 5000, "", &[(1000, 2000)]), x(5000, 9000, "processo", &[])]), 7000);
        assert_eq!(maior_bom_ms(&[x(0, 5000, "", &[(0, 4500)]), x(5000, 9000, "descartar", &[])]), 500);
        assert_eq!(maior_bom_ms(&[x(0, 5000, "", &[(0, 5000)])]), 0);
        assert_eq!(maior_bom_ms(&[]), 0);
    }

    #[test]
    fn um_gravador_de_som_nao_tem_nada_para_ver() {
        let mut p = crate::projecto::novo("x", None);
        p.brutos = vec![crate::camaras::testes::bruto_de("g", 3_600_000, false), crate::camaras::testes::bruto_de("cara", 60_000, true)];
        let e = |i: usize| estado(&p, &p.brutos[i], None);
        assert!(e(0).preparado && e(0).por_ver == 0 && e(0).custo == 0.0);
        assert!(e(1).por_ver > 0);
    }

    /// O custo aparece antes de preparar (palpite) e depois (conta); o que já foi visto noutra peça não se paga.
    #[test]
    fn custo_antes_e_o_que_ja_se_viu_nao_se_paga_outra_vez() {
        let pasta = std::env::temp_dir().join(format!("hn-ver-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let v = pasta.join("C0001.mp4");
        let ok = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25", "-t", "6", "-pix_fmt", "yuv420p"])
            .arg(&v)
            .status();
        if !matches!(ok, Ok(s) if s.success()) {
            eprintln!("ffmpeg indisponível: teste ignorado");
            return;
        }
        let (vistos, cache) = (pasta.join("vistos"), pasta.join("copias"));
        let p = projecto_com(&v);
        let e = estado(&p, &p.brutos[0], None);
        assert!(!e.preparado && e.custo > 0.0);

        let mut g = preparar(&vistos, &cache, &p.brutos[0], None, &|_, _| {}).unwrap();
        let e = estado(&p, &p.brutos[0], Some(&g));
        assert!(e.preparado && e.por_ver == g.planos.len() && e.custo > 0.0 && e.planos.is_empty());
        let f = tirar(&v, g.planos[0].fotogramas_ms[0], medidas_da_imagem(640, 360)).unwrap();
        assert_eq!((f.largura, f.altura), (640, 360), "não se aumenta");
        assert!(f.jpeg.starts_with(&[0xff, 0xd8]));
        // Recusado pelo que outra peça tinha reservado: tenta outra vez, com um cliente novo.
        let vezes = std::sync::atomic::AtomicUsize::new(0);
        let cliente = || {
            let n = vezes.fetch_add(1, Ordering::SeqCst);
            std::future::ready(Err(if n == 0 { "Hoje já se gastou o limite da IA. Volta a haver amanhã." } else { "sem rede" }.to_string()))
        };
        let falhou = tauri::async_runtime::block_on(ver_o_que_falta(&vistos, &v, &p, &p.brutos[0], g.clone(), vec![0], &cliente, &|_| ()));
        assert_eq!((falhou.unwrap_err().as_str(), vezes.into_inner()), ("sem rede", 2));

        for x in &mut g.planos {
            x.plano.papel = "processo".into();
        }
        guardado::guardar(&vistos, &g).unwrap();
        // Outra peça, o mesmo vídeo: já vem visto, com o id do bruto desta peça.
        let outra = projecto_com(&v);
        let g = preparar(&vistos, &cache, &outra.brutos[0], None, &|_, _| {}).unwrap();
        let e = estado(&outra, &outra.brutos[0], Some(&g));
        assert_eq!((e.por_ver, e.custo), (0, 0.0));
        assert!(!e.planos.is_empty() && e.planos.iter().all(|x| x.bruto_id == outra.brutos[0].id) && !e.antigo);

        // Pago antes de se marcar a preparação da filmagem: serve, e diz-se quanto custa vê-lo outra vez.
        let mut velho = g.clone();
        (velho.receita, velho.gasto.dolares) = (1, 0.05);
        let e = estado(&outra, &outra.brutos[0], Some(&velho));
        assert!(e.antigo && e.rever > 0 && e.custo_de_rever > 0.0 && e.por_ver == 0 && !e.planos.is_empty());

        // Visto para produto antes das regras de agora: o custo de o ver outra vez diz-se à parte, e não entra no que se vai pagar.
        let mut produto = g.clone();
        produto.planos.iter_mut().for_each(|x| x.visto_para = "produto".into());
        let mut peca = outra.clone();
        peca.objectivo.codigo = "produto".into();
        let e = estado(&peca, &peca.brutos[0], Some(&produto));
        assert!(!e.antigo && e.regras_antigas && e.rever > 0 && e.custo_de_rever > 0.0 && (e.por_ver, e.custo) == (0, 0.0));
        let (so_o_que_falta, rever) = (a_mostrar(&produto, objectivo::ficha("produto"), false), a_mostrar(&produto, objectivo::ficha("produto"), true));
        assert!(so_o_que_falta.is_empty() && !rever.is_empty());
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// 28/12/2026: com o limite do dia gasto, montava-se só com as regras e no dia seguinte já não continuava.
    #[test]
    fn com_o_limite_do_dia_gasto_nao_se_monta_sem_a_ia() {
        let e = so_com_as_regras("Hoje já se gastou o limite da IA. Volta a haver amanhã").unwrap_err();
        assert_eq!(e, "Hoje já se gastou o limite da IA. Volta a haver amanhã.");
        assert!(ligacao::acabou_o_dia(&e), "o ecrã também o reconhece");
        assert_eq!(so_com_as_regras("a IA recusou montar isto.").unwrap(), "Montei só com as regras do corte. A IA recusou montar isto.");
    }

    /// A conta de uma segunda peça com os mesmos vídeos.
    #[test]
    fn o_que_ja_se_ouviu_vale_zero_e_a_leitura_so_quando_se_sabe_que_serve() {
        let pasta = std::env::temp_dir().join(format!("hn-conta-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let (vistos, transcricoes) = (pasta.join("vistos"), pasta.join("transcricoes"));
        let mut p = crate::projecto::novo("x", None);
        p.objectivo.codigo = "falar".into();
        for (id, bytes) in [("a", "um vídeo"), ("b", "outro vídeo")] {
            let f = pasta.join(id);
            std::fs::write(&f, bytes).unwrap();
            let mut b = crate::camaras::testes::bruto_de(id, 600_000, true);
            b.original.caminho = f.display().to_string();
            p.brutos.push(b);
        }
        let conta = |p: &Projecto| contas(p.clone(), &vistos, &transcricoes, Motor::Scribe);
        let nada = conta(&p);
        assert!((nada.ouvir - custo::transcrever(1_200_000)).abs() < 1e-9 && nada.ler > 0.0 && !nada.ja_guardado);

        // O «a» já se ouviu e leu noutra peça: 2 palavras, e não o palpite dos 10 minutos.
        let palavras: Vec<Palavra> = ["olá", "Davi"].iter().zip([0, 500]).map(|(t, i)| Palavra { texto: t.to_string(), inicio_ms: i, fim_ms: i + 300, confianca: None }).collect();
        let (_, k) = guardado::conteudo(&p.brutos[0]).unwrap();
        ouvido(&transcricoes, &k).guardar(&(&palavras, None::<String>, Vec::<(i64, i64)>::new()));
        claude::leitura(&transcricoes, &palavras, &p.objectivo).guardar(&claude::Resposta::default());
        let palpite = custo::estimar_leitura(1400);
        let c = conta(&p);
        assert!((c.ouvir - custo::transcrever(600_000)).abs() < 1e-9);
        assert!((c.ler - palpite - custo::estimar_leitura(2)).abs() < 1e-9, "o objectivo ainda pode mudar: conta-se");
        // Escolhido por uma pessoa, já não muda sozinho.
        p.objectivo.por = "davi".into();
        assert!((conta(&p).ler - palpite).abs() < 1e-9 && conta(&p).ja_guardado);
        // Com o whisper ouve-se outra vez, sem custo, e o que ele disser ainda ninguém leu.
        let c = contas(p.clone(), &vistos, &transcricoes, Motor::Whisper);
        assert!(c.ouvir == 0.0 && (c.ler - 2.0 * palpite).abs() < 1e-9 && !c.ja_guardado);
        // Para outro objectivo a leitura não serve; o que se ouviu serve sempre.
        p.objectivo.codigo = "produto".into();
        let c = conta(&p);
        assert!((c.ler - palpite - custo::estimar_leitura(2)).abs() < 1e-9 && (c.ouvir - custo::transcrever(600_000)).abs() < 1e-9);
        // Já nesta peça, por ler: vale o mesmo.
        p.objectivo.codigo = "falar".into();
        p.corte.transcricoes = ["a", "b"].iter().map(|id| crate::projecto::Transcricao { bruto_id: id.to_string(), palavras: palavras.clone(), ..Default::default() }).collect();
        assert_eq!((conta(&p).ouvir, conta(&p).ler), (0.0, 0.0));
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Pagou-se, mas não se sabe o que lá está: nunca aparece como visto.
    #[test]
    fn uma_resposta_estragada_ou_a_meio_nao_e_um_video_visto() {
        let p = acabado::testes::montada(&acabado::testes::material(4), &[1, 2, 3, 4], &[]);
        let planos = acabado::planos(&p, &[]).unwrap();
        let r = do_acabado(&planos, Err("a resposta da IA veio estragada (faltava uma chaveta).".into()), 0.04);
        assert_eq!((r.porque.as_deref(), r.custou, r.defeitos.len()), (Some("A resposta da IA veio estragada (faltava uma chaveta)"), 0.04, 0));
        let ate = |n: u32| Ok(acabado::Resposta { planos: (1..=n).map(|plano| acabado::Olhado { plano, ..Default::default() }).collect() });
        let r = do_acabado(&planos, ate(3), 0.04);
        assert_eq!((r.porque.as_deref(), r.por_ver.len()), (Some("A IA não respondeu por 1 plano"), 1));
        assert_eq!(do_acabado(&planos, ate(0), 0.04).porque.as_deref(), Some("A IA não respondeu por 4 planos"));
        assert_eq!(do_acabado(&planos, ate(4), 0.04).porque, None);
    }

    /// Dantes ficavam todos os planos que a própria IA chumbou, e o ecrã dizia que o vídeo estava pronto.
    #[test]
    fn se_ela_chumba_tudo_num_anuncio_fica_so_o_menos_mau_e_sabe_se() {
        let mut p = acabado::testes::material(4);
        let v = montar::pedacos(&p, &objectivo::afinacao(&p));
        let m = montar::Montagem { ordem: vec![1, 2, 3], ..Default::default() };
        let grupos = conferir::grupos(&p, &v, &m);
        let nada = grupos[0].planos.iter().map(|(i, _)| conferir::Olhado { plano: *i as u32 + 1, porque: "Está desfocado.".into(), ..Default::default() });
        let respostas = [Some(conferir::Resposta { planos: nada.collect() })];
        let como = |p: &Projecto| {
            let mut r = DePerto { montagem: m.clone(), mal_filmado: vec![], gasto: custo::Gasto::default(), aviso: None, menos_mau: None };
            nada_serve(p, &v, &grupos, &respostas, &mut r);
            r
        };
        let r = como(&p);
        assert_eq!((r.montagem.ordem.len(), r.menos_mau.unwrap().o_que.as_str()), (1, "Está desfocado"));
        assert!(r.aviso.unwrap().contains("Ficou só o menos mau"));
        // Noutro objectivo, fica como estava: a montagem toda, e o aviso.
        p.objectivo.codigo = "tecnica".into();
        let r = como(&p);
        assert!(r.montagem.ordem.len() == 3 && r.menos_mau.is_none() && r.aviso.unwrap().contains("Deixei a montagem"));
    }

    /// O que se paga pelo clique diz-se antes, com ver o vídeo no fim; e só nos objectivos que o pedem.
    #[test]
    fn ver_no_fim_entra_na_conta_so_quando_a_ficha_o_pede() {
        let mut p = acabado::testes::montada(&acabado::testes::material(8), &[1, 2, 3, 4, 5, 6], &[]);
        let fim = custo_de_ver_no_fim(&p);
        assert!(fim > 0.0 && fim < 0.15);
        let com = custo_de_montar(&p);
        assert!(com > fim);
        p.objectivo.codigo = "aula".into();
        assert_eq!(custo_de_ver_no_fim(&p), 0.0);
        // Uma aula tem horas de mais para se ver assim; e sem se saber para que é o vídeo, não há o que perguntar.
        let uma = |c: &str| objectivo::ficha(c).ver_no_fim;
        assert!(["produto", "tecnica", "falar", "testemunho", "humor", "evento", "promocao", "aviso"].into_iter().all(uma) && !uma("aula") && !uma(""));
    }

    /// A prova com um vídeo a sério, fora do git: `HN_VIDEO=<ficheiro> HN_SAIDA=<pasta> cargo test --lib prova_ver -- --ignored
    /// --nocapture`. Com `HN_PAGAR=sim` mostra-o mesmo à IA (chave em `ANTHROPIC_API_KEY`).
    #[tokio::test(flavor = "multi_thread")]
    #[ignore = "precisa de um vídeo em HN_VIDEO"]
    async fn prova_ver() {
        let var = |n: &str| std::env::var(n).ok().filter(|v| !v.is_empty());
        let video = PathBuf::from(var("HN_VIDEO").expect("HN_VIDEO"));
        let saida = PathBuf::from(var("HN_SAIDA").expect("HN_SAIDA"));
        let p = projecto_com(&video);
        let b = &p.brutos[0];
        let (vistos, cache) = (saida.join("vistos"), saida.join("copias"));
        let g = preparar(&vistos, &cache, b, None, &|_, _| {}).unwrap();
        let e = estado(&p, b, Some(&g));
        println!("PALPITE {:.3} CONTA {:.3} POR_VER {}", estado(&p, b, None).custo, e.custo, e.por_ver);
        let g = if var("HN_PAGAR").as_deref() == Some("sim") && g.por_ver() > 0 {
            let copia = copias::ja_feita(&cache, b).unwrap();
            let cliente = || async { anthropic::Client::from_env().map_err(|e| e.to_string()) };
            let falta = a_mostrar(&g, objectivo::do_projecto(&p), false);
            let (g, gasto, aviso) = ver_o_que_falta(&vistos, &copia, &p, b, g, falta, &cliente, &|f| println!("… {:.0}%", f * 100.0)).await.unwrap();
            println!("GASTO {gasto:?} AVISO {aviso:?}");
            g
        } else {
            g
        };
        std::fs::write(saida.join(format!("{}.json", b.nome)), serde_json::to_string_pretty(&g).unwrap()).unwrap();
    }

    /// Quanto demora e pesa tudo o que se faz no computador a um bruto comprido, sem IA (docs/aulas-longas.md):
    /// `HN_VIDEO=<ficheiro> HN_SAIDA=<pasta> cargo test --release --lib mede_um_bruto_comprido -- --ignored --nocapture`.
    #[test]
    #[ignore = "precisa de um vídeo em HN_VIDEO"]
    fn mede_um_bruto_comprido() {
        use crate::corte::{audio, bocados, copias};
        let video = PathBuf::from(std::env::var("HN_VIDEO").expect("HN_VIDEO"));
        let saida = PathBuf::from(std::env::var("HN_SAIDA").expect("HN_SAIDA"));
        std::fs::create_dir_all(&saida).unwrap();
        let mb = |f: &Path| std::fs::metadata(f).map(|m| m.len() as f64 / 1e6).unwrap_or(0.0);
        let mut quando = std::time::Instant::now();
        let mut diz = |o_que: &str| {
            println!("MEDE {o_que}: {:.1} s", quando.elapsed().as_secs_f64());
            quando = std::time::Instant::now();
        };
        let mut p = projecto_com(&video);
        p.objectivo.codigo = "aula".into();
        let b = p.brutos[0].clone();
        diz("ler o ficheiro");
        let som = saida.join("voz.flac");
        audio::extrair_voz(&video, &som).unwrap();
        diz(&format!("tirar o som ({:.0} MB)", mb(&som)));
        let silencios = audio::silencios(&som, b.media.duracao_ms, 250).unwrap();
        diz(&format!("achar {} silêncios", silencios.len()));
        let partes = bocados::do_som(b.media.duracao_ms, &silencios);
        for (n, x) in partes.iter().enumerate() {
            let f = saida.join(format!("{n}.flac"));
            bocados::tirar_som(&som, *x, &f).unwrap();
            println!("MEDE   parte {n}: {:.1} min, {:.1} MB", (x.fim_ms - x.inicio_ms) as f64 / 60_000.0, mb(&f));
        }
        diz("partir o som");
        let copia = copias::fazer(&saida.join("copias"), &b, &|_| {}).unwrap();
        diz(&format!("fazer a cópia leve ({:.0} MB)", mb(Path::new(&copia.caminho))));
        let m = medir::medir(Path::new(&copia.caminho), b.media.duracao_ms, &AtomicBool::new(false), &|_| {}).unwrap();
        diz("medir a imagem");
        let planos = planos::dividir(&b.id, &m, &[]);
        let imagens: usize = planos.iter().map(|x| planos::fotogramas(&m, x).len()).sum();
        diz(&format!("dividir em {} planos com {imagens} imagens", planos.len()));
        println!("MEDE ver: {:.2} $", custo::estimar(planos.len(), imagens, 448, 70_000));
        println!("MEDE memória no pico: {}", std::fs::read_to_string("/proc/self/status").unwrap_or_default().lines().find(|l| l.starts_with("VmHWM")).unwrap_or("?"));
    }
}
