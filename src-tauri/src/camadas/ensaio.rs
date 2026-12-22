//! Ensaio com vídeos verdadeiros, fora dos testes de sempre: mede o tempo, guarda as máscaras e exporta o plano com camadas.
//!   HN_ONNXRUNTIME=… HN_ENSAIO='{"video":…,"modelos":…,"pasta":…,"de_ms":0,"ate_ms":3000,"destino":[1080,1920],"separacao":{…},"efeitos":[…]}' \
//!   cargo test --release --lib ensaio_com_video -- --ignored --nocapture

use std::path::PathBuf;

use serde::Deserialize;

use super::*;
use crate::projecto::ImagemDoClip;

#[derive(Deserialize)]
struct Pedido {
    video: PathBuf,
    modelos: PathBuf,
    pasta: PathBuf,
    de_ms: i64,
    ate_ms: i64,
    destino: [u32; 2],
    #[serde(default)]
    separacao: Option<Separacao>,
    /// Imagens por segundo do vídeo; sem isto, as do bruto.
    fps: Option<f64>,
    #[serde(default)]
    efeitos: Vec<crate::projecto::Camada>,
}

#[test]
#[ignore]
fn ensaio_com_video() {
    let x: Pedido = serde_json::from_str(&std::env::var("HN_ENSAIO").expect("falta HN_ENSAIO")).unwrap();
    std::fs::create_dir_all(&x.pasta).unwrap();
    usar_pastas(Pastas { copias: x.pasta.join("copias"), camadas: x.pasta.join("camadas"), modelos: x.modelos.clone() });
    let b = Bruto { id: "b".into(), ..crate::corte::importar::importar_um(&x.video).unwrap() };
    let mut b = b;
    b.media.cor.curva.get_or_insert("rec709".into());
    let copia = copias::fazer(&x.pasta.join("copias"), &b, &|_| {}).unwrap();
    let destino = caminho(&x.pasta.join("camadas"), &b, x.de_ms, x.ate_ms);
    if !destino.is_file() {
        let t = analisar::Trabalho { video: copia.caminho.into(), medidas: medidas_da_copia(&b), fps: fps_do_bruto(&b), de_ms: x.de_ms, ate_ms: x.ate_ms, destino: destino.clone(), modelos: x.modelos, placa: false };
        let agora = std::time::Instant::now();
        analisar::analisar(&t, &mut |_| {}).unwrap();
        println!("{:.1} s para {:.1} s de vídeo; {:.2} MB", agora.elapsed().as_secs_f64(), (x.ate_ms - x.de_ms) as f64 / 1000.0, std::fs::metadata(&destino).unwrap().len() as f64 / 1e6);
    }
    let f = Ficheiro::abrir(&destino).unwrap();
    println!("{} fotogramas a {}, máscara {:?}, distância {:?}, {}", f.c.fotogramas.len(), f.c.fps, f.c.mascara, f.c.distancia, f.c.nota);
    println!("{:?}", f.c.qualidade);
    let (mut m, mut d, mut g) = (vec![], vec![], vec![]);
    for n in 0..f.c.fotogramas.len() {
        let y = f.ler(n).unwrap();
        m.extend(y.assunto.v.iter().map(|v| (v * 255.0 + 0.5) as u8));
        g.extend(y.frente.iter().flat_map(|x| x.v.iter().map(|v| (v * 255.0 + 0.5) as u8)));
        d.extend(y.distancia.v.iter().flat_map(|v| v.to_le_bytes()));
    }
    std::fs::write(x.pasta.join("mascara.u8"), m).unwrap();
    std::fs::write(x.pasta.join("distancia.f32"), d).unwrap();
    std::fs::write(x.pasta.join("frente.u8"), g).unwrap();
    let Some(s) = x.separacao else { return };
    let mut p = crate::projecto::novo("ensaio", None);
    (p.destino.largura, p.destino.altura, p.destino.fps) = (x.destino[0], x.destino[1], x.fps.unwrap_or(fps_do_bruto(&b)));
    p.brutos.push(b);
    p.linha_do_tempo.faixas = serde_json::from_value(serde_json::json!([{ "id": "v1", "tipo": "video", "nome": "V", "mudo": false, "clips":
        [{ "id": "c", "bruto_id": "b", "entrada_ms": x.de_ms, "saida_ms": x.ate_ms, "posicao_ms": 0, "velocidade": 1.0 }] }])).unwrap();
    p.imagem.clips = vec![ImagemDoClip { clip_id: "c".into(), separacao: Some(Separacao { ligada: true, bruto_id: "b".into(), de_ms: x.de_ms, ate_ms: x.ate_ms, qualidade: "boa".into(), ..s }), camadas: x.efeitos, ..Default::default() }];
    let agora = std::time::Instant::now();
    crate::corte::exportar::exportar(&p, &x.pasta.join("sai.mp4"), &x.pasta.join("tmp"), None, &AtomicBool::new(false), &|_| {}).unwrap();
    println!("exportado em {:.1} s", agora.elapsed().as_secs_f64());
}
