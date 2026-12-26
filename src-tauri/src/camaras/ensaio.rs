//! Ensaios com câmaras simuladas: cada fotograma traz a hora da aula desenhada (devagar à esquerda, depressa à direita) e
//! cada câmara tem a sua cor. Assim lê-se no vídeo exportado que câmara e que instante se vê em cada momento.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;

use super::testes::camara_de;
use super::*;
use crate::projecto::{AudioInfo, Cor, Media, Original};

pub fn ffmpeg(args: &[&str]) {
    let r = Command::new("ffmpeg").args(["-v", "error", "-y"]).args(args).output().unwrap();
    assert!(r.status.success(), "{}", String::from_utf8_lossy(&r.stderr));
}

const AULA_S: f64 = 20.0;

/// Uma câmara que começou aos `inicio` s da aula, com o relógio a andar `relogio` vezes, e a cor `cb`.
fn filmar(d: &Path, id: &str, fps: u32, dura: f64, inicio: f64, relogio: f64, cb: u32) -> Bruto {
    let f = d.join(format!("{id}.mp4"));
    let l = format!("({inicio}+T*{relogio})");
    let v = format!("color=c=gray:s=64x64:r={fps}:d={dura},geq=lum='if(lt(X,32),20+200*{l}/{AULA_S},20+200*mod({l},1))':cb={cb}:cr=128");
    let a = format!("aevalsrc='0.2*sin(2*PI*(200+20*t)*t)':s=48000:d={dura}");
    ffmpeg(&["-f", "lavfi", "-i", &v, "-f", "lavfi", "-i", &a, "-pix_fmt", "yuv420p", "-c:v", "libx264", "-qp", "4", "-c:a", "aac", f.to_str().unwrap()]);
    Bruto {
        original: Original { caminho: f.to_string_lossy().into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
        media: Media {
            duracao_ms: (dura * 1000.0) as i64, largura: Some(64), altura: Some(64), fps_num: Some(fps), fps_den: Some(1),
            cor: Cor { curva: Some("rec709".into()), gamut: None, fonte: None }, audio: Some(AudioInfo { canais: 1, taxa_hz: 48_000, codec: None }), ..Default::default()
        },
        ..super::testes::bruto_de(id, 0, true)
    }
}

/// (instante da aula em s, cor) de cada fotograma.
fn horas(f: &Path) -> Vec<(f64, u8)> {
    let r = Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(f).args(["-f", "rawvideo", "-pix_fmt", "yuv420p", "-"]).output().unwrap();
    let n = 64 * 64;
    r.stdout
        .chunks_exact(n * 3 / 2)
        .map(|q| {
            let media = |x0: usize| (24..40).flat_map(|y| (x0..x0 + 16).map(move |x| q[y * 64 + x] as f64)).sum::<f64>() / 256.0;
            let (grosso, fino) = ((media(8) - 20.0) / 200.0 * AULA_S, (media(40) - 20.0) / 200.0);
            let s = (grosso - fino).round() + fino;
            (s, q[n + 16 * 32 + 16])
        })
        .collect()
}
fn som(f: &Path) -> Vec<u8> {
    Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(f).args(["-map", "0:a", "-f", "s16le", "-"]).output().unwrap().stdout
}

fn aula(d: &Path, planos: &[(i64, i64, Option<&str>)]) -> Projecto {
    let mut p = novo_projecto();
    // 1000 partes por milhão é vinte vezes o que uma câmara se desvia: em 15 s dá para se ver.
    p.brutos = vec![filmar(d, "cara", 25, AULA_S, 0.0, 1.0, 90), filmar(d, "maos", 30, 15.0, 3.217, 1.001, 170)];
    p.gravacoes = vec![Gravacao { id: "a".into(), confirmada: true, recusada: false, som: "cara".into(), camaras: vec![camara_de("cara", &[("cara", 0.0, 1.0)]), camara_de("maos", &[("maos", 3217.0, 1.001)])] }];
    let mut posicao = 0;
    p.linha_do_tempo.faixas[0].clips = planos
        .iter()
        .enumerate()
        .map(|(i, (e, s, c))| {
            posicao += s - e;
            Clip { id: format!("c{i}"), bruto_id: "cara".into(), entrada_ms: *e, saida_ms: *s, posicao_ms: posicao - (s - e), velocidade: 1.0, cor: None, camara: c.map(String::from), por_cima: None }
        })
        .collect();
    p
}
fn novo_projecto() -> Projecto {
    let mut p = crate::projecto::novo("aula", None);
    (p.destino.largura, p.destino.altura) = (64, 64);
    p
}
pub fn pasta() -> PathBuf {
    let d = std::env::temp_dir().join(format!("hn-camaras-{}", novo_id()));
    std::fs::create_dir_all(&d).unwrap();
    d
}

/// Exporta e confirma, fotograma a fotograma, a câmara e a hora; e que o som é o mesmo com e sem trocas.
fn confirmar(planos: &[(i64, i64, Option<&str>)]) {
    let d = pasta();
    let p = aula(&d, planos);
    let exportar = |p: &Projecto, nome: &str| {
        let f = d.join(nome);
        crate::corte::exportar::exportar(p, &f, &d.join(format!("tmp-{nome}")), None, &AtomicBool::new(false), &|_| {}).unwrap();
        f
    };
    let f = exportar(&p, "a.mp4");
    let v = horas(&f);
    let total: i64 = planos.iter().map(|x| x.1 - x.0).sum();
    assert_eq!(v.len() as i64, (total as f64 / 1000.0 * 30.0).round() as i64);
    let mut inicio = 0;
    let mut pior: f64 = 0.0;
    for (e, s, c) in planos {
        let (a, b) = ((inicio as f64 * 0.03).round() as usize, ((inicio + s - e) as f64 * 0.03).round() as usize);
        for (n, (hora, cor)) in v.iter().enumerate().take(b).skip(a) {
            let certo = *e as f64 / 1000.0 + (n as f64 / 30.0 - inicio as f64 / 1000.0);
            pior = pior.max((hora - certo).abs());
            assert_eq!(*cor > 128, *c == Some("maos"), "fotograma {n}: câmara errada");
            // Uma imagem do bruto (40 ms) mais meia do vídeo: é o que escolher a imagem mais próxima pode dar.
            assert!((hora - certo).abs() < 0.050, "fotograma {n}: vê-se {hora:.3} e devia ser {certo:.3}");
        }
        inicio += s - e;
    }
    eprintln!("pior desvio: {:.0} ms", pior * 1000.0);
    let mut sem = p.clone();
    sem.linha_do_tempo.faixas[0].clips.iter_mut().for_each(|c| c.camara = None);
    assert!(som(&f) == som(&exportar(&sem, "b.mp4")), "trocar de câmara mudou o som");
    std::fs::remove_dir_all(d).unwrap();
}

#[test]
fn exporta_a_camara_certa_no_instante_certo() {
    confirmar(&[(4_000, 8_000, None), (8_000, 14_000, Some("maos")), (14_500, 17_000, Some("maos")), (17_000, 18_000, None)]);
}

#[test]
fn em_blocos_tambem() {
    // 24 planos: passa a exportar-se em blocos.
    let v: Vec<_> = (0..24).map(|i| (4_000 + i * 500, 4_500 + i * 500, (i % 2 == 0).then_some("maos"))).collect();
    confirmar(&v);
}

/// Um gravador à parte: importa-se, tem cópia leve e cópia para o Hub só com som, e o vídeo sai com a voz dele.
#[test]
fn um_gravador_so_com_som_serve_do_principio_ao_fim() {
    let d = pasta();
    let mut p = aula(&d, &[(4_000, 7_000, Some("maos")), (8_000, 10_000, None)]);
    let f = d.join("gravador.wav");
    ffmpeg(&["-f", "lavfi", "-i", &format!("sine=f=1000:d={AULA_S}:r=48000"), f.to_str().unwrap()]);
    let b = crate::corte::importar::importar_um(&f).unwrap();
    assert!(de_som(&b) && !tem_imagem(&b));
    let leve = crate::corte::copias::fazer(&d.join("cache"), &b, &|_| {}).unwrap();
    let hub = crate::corte::arquivo::fazer(&d.join("hub"), &b, &p.destino, &AtomicBool::new(false), &|_| {}).unwrap();
    for c in [leve.caminho.clone(), hub.comprimido.caminho.clone().unwrap()] {
        let m = crate::corte::sondar::sondar(Path::new(&c)).unwrap();
        assert!(m.audio.is_some() && m.largura.is_none() && (m.duracao_ms - 20_000).abs() < 100, "{c}");
    }
    let id = b.id.clone();
    p.brutos.push(b);
    p.gravacoes[0].camaras.push(camara_de("g", &[(id.as_str(), 0.0, 1.0)]));
    p.gravacoes[0].som = "g".into();
    p.linha_do_tempo.faixas[0].clips.iter_mut().for_each(|c| c.bruto_id = id.clone());
    let saida = d.join("s.mp4");
    crate::corte::exportar::exportar(&p, &saida, &d.join("tmp"), None, &AtomicBool::new(false), &|_| {}).unwrap();
    let v = horas(&saida);
    let maos = v.iter().position(|x| x.1 < 128);
    assert_eq!((v.len(), maos, v[92..].iter().all(|x| x.1 < 128)), (150, Some(90), true), "{:?}", v.iter().map(|x| x.1).collect::<Vec<_>>());
    // 1000 Hz: dois sinais trocados por milésimo, do princípio ao fim.
    let s: Vec<i16> = som(&saida).chunks_exact(4).map(|x| i16::from_le_bytes([x[0], x[1]])).collect();
    let voltas = s[4_800..230_000].windows(2).filter(|w| (w[0] < 0) != (w[1] < 0)).count() as f64 / (225_200.0 / 48_000.0);
    assert!((voltas - 2_000.0).abs() < 20.0, "{voltas}");
    std::fs::remove_dir_all(d).ok();
}
