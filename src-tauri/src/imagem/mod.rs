//! Motor da imagem profissional (frente «imagem»): cor avançada, acabamento e efeitos. A decisão está em
//! `docs/motor-da-imagem.md`. A regra é uma: **todas as contas fazem-se aqui**, uma vez; o visor (WebGL) e a exportação
//! (ffmpeg e `motor.rs`) só aplicam o que daqui sai.
//!
//! - `tabelas.rs`: a cor de um clip em tabelas. O ffmpeg lê-as em `.cube`, o visor recebe os mesmos números.
//! - `cena.rs`: a luz de cena do acabamento «Publicidade».
//! - `textura.rs`: o recorte com que um vídeo de publicidade abre, na textura do material.
//! - `efeitos.rs`: onde e como se desenha cada efeito em cada fotograma; `folhas.rs`: os desenhos deles.
//! - `estabilizar.rs`: tira o tremor de um plano filmado à mão.
//! - `igualar.rs`: que ajustes põem a pele igual em todos os planos.
//! - `luz.rs`: a luz que segue a unha.
//! - `motor.rs`: o que uma tabela não faz (zoom, nitidez, cantos, luz, efeitos, grão), fotograma a fotograma, na exportação.
//! - `pelicula.rs`: o halo e a profundidade do acabamento do vídeo todo.
//! - `reflexo.rs`: onde um brilho fica natural: num reflexo que a câmara apanhou.
//! - `seguir.rs`: segue a unha entre fotogramas, no computador.
//! - `ponte.rs`: ffmpeg que lê → motor → ffmpeg que grava.

pub mod cena;
pub mod efeitos;
pub mod estabilizar;
pub mod folhas;
pub mod igualar;
pub mod luz;
pub mod motor;
pub mod pelicula;
pub mod ponte;
pub mod realizar;
pub mod reflexo;
pub mod tempo;
pub mod seguir;
pub mod tabelas;
pub mod textura;
pub mod transicoes;

use serde::Serialize;

use crate::projecto::{AjusteDeCor, Bruto, Clip, ImagemDoClip, Projecto, Seguimento};

/// A imagem profissional de um clip, dentro dos limites e com o acabamento do vídeo todo. `None` se não mudar nada.
pub fn do_clip(p: &Projecto, clip: &Clip) -> Option<ImagemDoClip> {
    let dele = p.imagem.clips.iter().find(|i| i.clip_id == clip.id).cloned();
    let i = match (dele, p.imagem.acabamento) {
        (i, Some(a)) => i.unwrap_or_else(|| ImagemDoClip { clip_id: clip.id.clone(), ..Default::default() }).com_acabamento(&a),
        (i, None) => i?,
    };
    Some(i.limitada()).filter(|i| i.muda_alguma_coisa())
}

/// O que o visor precisa para um clip: as tabelas da cor e os números do acabamento. `isolar` mostra só o que «mudar só
/// uma cor» apanha (nunca vai para o vídeo). Formato em `tabelas::para_o_visor`.
#[tauri::command(async)]
pub fn imagem_tabelas(cor: Option<AjusteDeCor>, imagem: Option<ImagemDoClip>, isolar: bool) -> tauri::ipc::Response {
    tauri::ipc::Response::new(tabelas::para_o_visor(cor, imagem, isolar))
}

/// O que se faz a cada fotograma de um clip: zoom, luz e efeitos, e as camadas separadas.
fn quadros_do_clip(p: &Projecto, c: &Clip, i: &ImagemDoClip, inicio_ms: i64, imagens: std::ops::Range<i64>, caderno: &mut folhas::Caderno) -> Vec<efeitos::Quadro> {
    let mut q = efeitos::do_clip(p, c, i, inicio_ms, imagens.clone(), caderno);
    let fps = if p.destino.fps > 0.0 { p.destino.fps } else { 30.0 };
    let desvio_ms = (inicio_ms as f64 / 1000.0 * fps).round() / fps * 1000.0 - inicio_ms as f64;
    crate::camadas::quadro::por(p, c, i, imagens, desvio_ms, &mut q);
    q
}

/// Os trechos do motor para os clips dados, com as folhas dos efeitos. Um clip com passagem leva também os fotogramas de
/// antes do princípio e de depois do fim.
pub fn trechos(p: &Projecto, clips: &[Clip], imagens: &[usize]) -> (Vec<motor::Trecho>, Vec<folhas::Folha>) {
    let mut caderno = folhas::Caderno::default();
    let mut inicio_ms = 0;
    let janelas = transicoes::janelas(p);
    let trechos = clips
        .iter()
        .zip(imagens)
        .map(|(c, &n)| {
            let i = do_clip(p, c);
            let alcance = transicoes::alcance(&janelas, &c.id, n);
            let antes = alcance.start.unsigned_abs() as usize;
            let quadros = i.as_ref().map(|i| quadros_do_clip(p, c, i, inicio_ms, alcance, &mut caderno)).unwrap_or_default();
            inicio_ms += c.duracao_ms();
            motor::Trecho { antes, ..motor::Trecho::novo(n, i.as_ref(), quadros) }
        })
        .collect();
    (trechos, caderno.folhas)
}

#[derive(Serialize)]
struct CabecalhoDosQuadros<'a> {
    folhas: &'a [String],
    imagens: usize,
    /// Quantos dos primeiros são de antes do princípio do clip (numa passagem).
    antes: usize,
    /// Num plano estabilizado, a correcção de cada fotograma do bruto: instante (ms) e, do píxel do vídeo para o do plano, a
    /// transformação. A tocar, o visor nem sempre está no fotograma que o relógio diz, e a do lado fazia tremer.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    estavel: Vec<[f64; 7]>,
    /// Qual delas já vai em cada fotograma da lista.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    corrigido: Vec<usize>,
}

/// O que se desenha em cada fotograma de um clip, para o visor. Bytes: tamanho do cabeçalho (u32), cabeçalho em JSON com
/// espaços até ser múltiplo de 4, e números f32. Por fotograma: há zoom (0/1), 6 do zoom, posições do
/// rasto (0 = não há), 6 da base no princípio dele, há luz (0/1), 15 da luz (`m` (6),
/// força, escurecer, suavidade, cor (3), unha (2), quanto se vê), há luz de cena (0/1), 11 dela (`m` (6), meias medidas da
/// caixa do produto (2), força, onde vai a faixa, quanto já acendeu), há camadas (0/1) e, se houver, instante no bruto, `m` (6), quanto,
/// desfocar, onde está a pessoa, os dois desvios do desfoque, quantas luzes e 16 por luz,
/// há foco (0/1) e, se houver, distância, abertura, quanto está na pessoa e os três desvios; quantos desenhos; por desenho:
/// folha, opacidade, mistura, nível, amostras, camada, `de` (6), `ate` (6), e a máscara: em que camada se vê (−1 = em tudo), se é
/// ao contrário e quanto amacia. Lido em `src/ecras/imagem/lerEfeitos.ts`.
pub fn quadros_para_o_visor(p: &Projecto, clip_id: &str) -> Vec<u8> {
    let clips = crate::camaras::imagens(p);
    let fps = if p.destino.fps > 0.0 { p.destino.fps } else { 30.0 };
    let imagens = crate::corte::exportar::imagens_por_clip(&clips, fps);
    let mut caderno = folhas::Caderno::default();
    let mut inicio_ms = 0;
    let mut quadros = vec![];
    let (mut antes, mut estavel, mut corrigido) = (0, vec![], vec![]);
    let janelas = transicoes::janelas(p);
    for (c, n) in clips.iter().zip(imagens) {
        if c.id == clip_id {
            let alcance = transicoes::alcance(&janelas, clip_id, n);
            antes = alcance.start.unsigned_abs() as usize;
            quadros = do_clip(p, c).map(|i| quadros_do_clip(p, c, &i, inicio_ms, alcance.clone(), &mut caderno)).unwrap_or_default();
            (estavel, corrigido) = efeitos::correccoes(p, c, inicio_ms, alcance);
        }
        inicio_ms += c.duracao_ms();
    }
    let mut cabecalho = serde_json::to_vec(&CabecalhoDosQuadros { folhas: &caderno.chaves, imagens: quadros.len(), antes, estavel, corrigido }).unwrap_or_default();
    cabecalho.resize(cabecalho.len().next_multiple_of(4), b' ');
    let mut v: Vec<f32> = Vec::new();
    for q in &quadros {
        v.push(if q.base.is_some() { 1.0 } else { 0.0 });
        v.extend(q.base.unwrap_or([1.0, 0.0, 0.0, 0.0, 1.0, 0.0]));
        let (antes, posicoes) = q.rasto.unwrap_or_default();
        v.push(posicoes as f32);
        v.extend(antes);
        v.push(if q.luz.is_some() { 1.0 } else { 0.0 });
        let z = q.luz.unwrap_or_default();
        v.extend(z.m.iter().chain(&[z.forca, z.escurecer, z.suavidade]).chain(&z.cor).chain(&z.unha).chain(&[z.visivel]));
        v.push(if q.cena.is_some() { 1.0 } else { 0.0 });
        let z = q.cena.unwrap_or_default();
        v.extend(z.m.iter().chain(&z.caixa).chain(&[z.forca, z.onde, z.acesa]));
        v.push(if q.separacao.is_some() { 1.0 } else { 0.0 });
        if let Some(z) = &q.separacao {
            let desvios = crate::camadas::juntar::desvios(p.destino.largura as usize, p.destino.altura as usize, z.desfocar);
            v.push(z.ms as f32);
            v.extend(z.m.iter().chain(&[z.quanto, z.desfocar, z.onde_esta]).chain(&desvios));
            v.push(z.luzes.len() as f32);
            for l in &z.luzes {
                v.extend([l.camada as f32, l.tipo as f32, l.forca].iter().chain(&l.cor).chain(&l.m).chain(&[l.suavidade]).chain(&l.para).chain(&[l.relevo]));
            }
            v.push(if z.foco.is_some() { 1.0 } else { 0.0 });
            if let Some(f) = z.foco {
                v.extend([f.onde, f.abertura, f.na_pessoa].iter().chain(&crate::camadas::juntar::desvios_do_foco(p.destino.largura as usize, p.destino.altura as usize)));
            }
        }
        v.push(q.desenhos.len() as f32);
        for d in &q.desenhos {
            v.extend([d.folha as f32, d.opacidade, d.mistura as u8 as f32, d.nivel as f32, d.amostras as f32, d.camada as f32]);
            v.extend(d.de.iter().chain(&d.ate));
            v.extend(d.mascara.map_or([-1.0, 0.0, 0.0], |m| [m.camada as f32, if m.inverter { 1.0 } else { 0.0 }, m.suavizar]));
        }
    }
    let mut b = (cabecalho.len() as u32).to_le_bytes().to_vec();
    b.extend(cabecalho);
    b.extend(v.iter().flat_map(|x| x.to_le_bytes()));
    b
}

#[tauri::command(async)]
pub fn imagem_quadros(projecto: Projecto, clip_id: String) -> tauri::ipc::Response {
    tauri::ipc::Response::new(quadros_para_o_visor(&projecto, &clip_id))
}

/// As transições que saem mesmo, com a janela que coube: o ecrã e o visor não fazem estas contas outra vez.
#[tauri::command(async)]
pub fn imagem_janelas(projecto: Projecto) -> Vec<transicoes::Janela> {
    transicoes::janelas(&projecto)
}

/// Para que lado anda a imagem à volta do corte de entrada deste clip, em graus (0 direita, 90 baixo…), para a passagem ir
/// atrás desse movimento. `None` = os dois planos estão parados.
#[tauri::command]
pub async fn imagem_direcao(app: tauri::AppHandle, sai: (Bruto, i64), entra: (Bruto, i64)) -> Result<Option<f64>, String> {
    const OLHAR_MS: i64 = 350;
    let pasta = crate::corte::copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let anda = |b: &Bruto, de: i64, ate: i64| -> Result<(f64, f64), String> {
            let copia = crate::corte::copias::fazer(&pasta, b, &|_| {})?;
            Ok(seguir::movimento(std::path::Path::new(&copia.caminho), de, ate).unwrap_or_default())
        };
        let a = anda(&sai.0, sai.1 - OLHAR_MS, sai.1)?;
        let b = anda(&entra.0, entra.1, entra.1 + OLHAR_MS)?;
        Ok(transicoes::direcao(a, b))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Até onde a câmara se pode aproximar neste plano, e o que a limita.
#[tauri::command(async)]
pub fn imagem_limite(projecto: Projecto, clip_id: String) -> Option<realizar::Limite> {
    crate::camaras::imagens(&projecto).iter().find(|c| c.id == clip_id).map(|c| realizar::limite(&projecto, c))
}

/// Até onde se pode abrandar e acelerar neste plano, e porque não se pode mais.
#[tauri::command(async)]
pub fn imagem_limite_do_tempo(projecto: Projecto, clip_id: String) -> Option<tempo::LimiteDoTempo> {
    crate::camaras::imagens(&projecto).iter().find(|c| c.id == clip_id).map(|c| tempo::limite(&projecto, c))
}

/// Os planos que mudam de velocidade a meio, para o visor: o caminho de cada um (`tempo::Tempo`).
#[tauri::command(async)]
pub fn imagem_tempos(projecto: Projecto) -> std::collections::HashMap<String, tempo::Tempo> {
    crate::camaras::imagens(&projecto).iter().filter_map(|c| Some((c.id.clone(), tempo::do_plano(&projecto, c)?))).collect()
}

/// Segue o que está em `caixa` neste clip, na cópia leve do visor (faz-se se ainda não existir).
#[tauri::command]
pub async fn imagem_seguir(app: tauri::AppHandle, bruto: Bruto, de_ms: i64, ate_ms: i64, partida_ms: i64, caixa: [f64; 4]) -> Result<Seguimento, String> {
    let pasta = crate::corte::copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let copia = crate::corte::copias::fazer(&pasta, &bruto, &|_| {})?;
        let medidas = bruto.media.medidas().unwrap_or((1080, 1920));
        let caminho = seguir::seguir(std::path::Path::new(&copia.caminho), medidas, de_ms, ate_ms, partida_ms, caixa)?;
        Ok(Seguimento { bruto_id: bruto.id, ..caminho })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Onde, em `caixa`, há um reflexo em que um brilho fique natural (0 a 1 no fotograma). `None` = não há.
#[tauri::command]
pub async fn imagem_reflexo(app: tauri::AppHandle, bruto: Bruto, ms: i64, caixa: [f64; 4]) -> Result<Option<[f64; 2]>, String> {
    let pasta = crate::corte::copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let copia = crate::corte::copias::fazer(&pasta, &bruto, &|_| {})?;
        let medidas = bruto.media.medidas().unwrap_or((1080, 1920));
        reflexo::reflexo(std::path::Path::new(&copia.caminho), medidas, ms, caixa)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Onde está o produto em cada um destes planos (x, y, largura e altura, de 0 a 1 no fotograma), para a luz de cena e para as frases
/// não lhe caírem em cima. `None` = não se distingue do fundo.
#[tauri::command]
pub async fn imagem_produto(app: tauri::AppHandle, planos: Vec<(Bruto, i64, i64)>) -> Result<Vec<Option<[f64; 4]>>, String> {
    let pasta = crate::corte::copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        planos
            .iter()
            .map(|(b, de, ate)| {
                let copia = crate::corte::copias::fazer(&pasta, b, &|_| {})?;
                cena::produto(std::path::Path::new(&copia.caminho), *de, *ate, b.media.medidas().is_none_or(|(l, a)| a > l))
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Como há de abrir um vídeo de publicidade: com um recorte apertado do material, ou com um pormenor que já esteja filmado. Só diz; quem o
/// junta às escolhas da IA é o ecrã.
#[tauri::command]
pub async fn imagem_abertura(app: tauri::AppHandle, projecto: Projecto) -> Result<textura::Abertura, String> {
    let pasta = crate::corte::copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        textura::abrir(&projecto, |id| {
            let b = projecto.brutos.iter().find(|b| b.id == id).ok_or("falta um dos vídeos")?;
            Ok(std::path::PathBuf::from(crate::corte::copias::fazer(&pasta, b, &|_| {})?.caminho))
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Uma folha para o visor: largura, altura e níveis (u32) e os bytes de cada nível, do maior para o mais pequeno.
pub fn folha_para_o_visor(chave: &str, largura: u32) -> Vec<u8> {
    let f = folhas::folha(chave, largura);
    let mut b: Vec<u8> = [f.largura as u32, f.altura as u32, f.niveis.len() as u32].iter().flat_map(|x| x.to_le_bytes()).collect();
    f.niveis.iter().for_each(|n| b.extend(n));
    b
}

#[tauri::command(async)]
pub fn imagem_folha(chave: String, largura: u32) -> tauri::ipc::Response {
    tauri::ipc::Response::new(folha_para_o_visor(&chave, largura.clamp(16, 7680)))
}
