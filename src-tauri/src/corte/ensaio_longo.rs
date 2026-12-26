//! Ensaio com uma aula de 90 minutos: quanto demora cada etapa e o que parte. Não corre com os outros testes; os números
//! estão em `docs/aulas-longas.md`. Para repetir:
//! `HN_LONGO=/pasta/aula90.mp4 cargo test --release ensaio_longo -- --ignored --nocapture --test-threads=1`

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use super::{audio, copias, exportar, legendas, sugerir};
use crate::projecto::{self, AudioInfo, Bruto, Clip, Cor, EstadoSugestao, Media, Original, Palavra, Projecto, Transcricao};

const DURACAO_MS: i64 = 90 * 60 * 1000;
/// O bruto de ensaio tem fala simulada: 6,5 s de som e 1,5 s de silêncio.
const CICLO_MS: i64 = 8000;

fn ficheiro() -> PathBuf {
    std::env::var("HN_LONGO").expect("falta HN_LONGO com o bruto de 90 min").into()
}

fn bruto(f: &Path) -> Bruto {
    Bruto {
        id: "b".into(),
        nome: "aula90.mp4".into(),
        original: Original { caminho: f.to_string_lossy().into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
        comprimido: None,
        media: Media {
            duracao_ms: DURACAO_MS, largura: Some(1920), altura: Some(1080), fps_num: Some(25), fps_den: Some(1),
            cor: Cor { curva: Some("rec709".into()), gamut: None, fonte: None },
            audio: Some(AudioInfo { canais: 1, taxa_hz: 48000, codec: None }), ..Default::default()
        },
        claquete: None,
        ruido_da_sala: None,
    }
}

/// Uma palavra a cada 400 ms de fala: 16 por ciclo, 10 800 em 90 minutos (umas 120 por minuto).
fn palavras() -> Vec<Palavra> {
    const LEXICO: [&str; 12] = ["agora", "passamos", "a", "camada", "fina", "de", "gel", "sem", "tocar", "na", "cutícula", "devagar"];
    (0..DURACAO_MS / CICLO_MS)
        .flat_map(|c| (0..16).map(move |k| (c, k)))
        .map(|(c, k)| {
            let i = c * CICLO_MS + k * 400;
            // O número da frase, para as frases não serem todas iguais.
            let texto = if k == 0 { format!("passo{c}") } else { LEXICO[((c * 7 + k * (1 + c % 5)) % 12) as usize].into() };
            Palavra { texto: if k == 15 { format!("{texto}.") } else { texto }, inicio_ms: i, fim_ms: i + 380, confianca: None }
        })
        .collect()
}

fn aula(f: &Path) -> Projecto {
    let mut p = projecto::novo("aula", None);
    p.brutos.push(bruto(f));
    (p.destino.largura, p.destino.altura) = (1920, 1080);
    p.corte.transcricoes.push(Transcricao {
        bruto_id: "b".into(), motor: "ensaio".into(), feita_em: String::new(), lingua: None, claude: None,
        silencios_ms: (0..DURACAO_MS / CICLO_MS).map(|c| [c * CICLO_MS + 6500, (c + 1) * CICLO_MS]).collect(),
        palavras: palavras(),
    });
    p
}

/// `n` pedaços espalhados pelo intervalo `[0, ate)` do bruto, com `total` ms no conjunto.
fn com_cortes(p: &mut Projecto, n: i64, ate: i64, total: i64) {
    let (passo, dura) = (ate / n, total / n);
    p.linha_do_tempo.faixas[0].clips = (0..n)
        .map(|i| Clip { id: format!("c{i}"), bruto_id: "b".into(), entrada_ms: i * passo, saida_ms: i * passo + dura, posicao_ms: i * dura, velocidade: 1.0, cor: None, camara: None, por_cima: None })
        .collect();
}

fn conta<T>(nome: &str, f: impl FnOnce() -> T) -> T {
    let t = Instant::now();
    let r = f();
    println!("ENSAIO {nome}: {:.2} s", t.elapsed().as_secs_f64());
    r
}

#[test]
#[ignore = "precisa de um bruto de 90 minutos (HN_LONGO)"]
fn contas_do_corte() {
    let f = ficheiro();
    let mut p = aula(&f);
    p.corte.sugestoes = conta("sugerir", || sugerir::sugerir(&p, &sugerir::Afinacao::default()));
    println!("ENSAIO sugestões: {}", p.corte.sugestoes.len());
    p.corte.sugestoes.iter_mut().for_each(|s| s.estado = EstadoSugestao::Aceite);
    p.linha_do_tempo = conta("montar", || sugerir::montar_linha_do_tempo(&p, &sugerir::Afinacao::default()));
    let clips = exportar::clips_de_video(&p);
    println!("ENSAIO clips: {}", clips.len());
    let blocos = conta("legendas", || legendas::blocos(&legendas::palavras_das_legendas(&p).0, &p.legendas.estilo, &legendas::quebras_na_linha_do_tempo(&p)));
    conta("verificar legendas", || legendas::verificar(&legendas::palavras_na_linha_do_tempo(&p), &blocos));
    println!("ENSAIO legendas: {} · projecto {} KB", blocos.len(), serde_json::to_vec(&p).unwrap().len() / 1024);
    for n in [10usize, 50, 100, 200, clips.len()] {
        let g = exportar::grafo(&p, &clips[..n.min(clips.len())], &["b".into()], &|_| Some(0), true, true, &[], 0, "anull");
        println!("ENSAIO instruções com {n} pedaços: {} letras (o Windows aceita 32 767 na linha de comando)", g.len());
    }
}

#[test]
#[ignore = "precisa de um bruto de 90 minutos (HN_LONGO)"]
fn som_e_copia() {
    let (f, pasta) = (ficheiro(), std::env::temp_dir().join("hn-ensaio"));
    std::fs::create_dir_all(&pasta).unwrap();
    let flac = pasta.join("v.flac");
    conta("tirar o som", || audio::extrair_voz(&f, &flac)).unwrap();
    println!("ENSAIO som para transcrever: {} MB", std::fs::metadata(&flac).unwrap().len() / 1_000_000);
    println!("ENSAIO silêncios: {}", conta("silêncios", || audio::silencios(&flac, DURACAO_MS, 700)).unwrap().len());
    let c = conta("cópia leve", || copias::fazer(&pasta, &bruto(&f), &|_| {})).unwrap();
    println!("ENSAIO cópia leve: {} MB em {}", std::fs::metadata(&c.caminho).unwrap().len() / 1_000_000, c.caminho);
}

/// `HN_CORTES`: quantos pedaços; `HN_ATE_MIN`: até que minuto do bruto; `HN_TOTAL_S`: duração do vídeo final;
/// `HN_CANCELAR_S`: cancelar ao fim de tantos segundos.
#[test]
#[ignore = "precisa de um bruto de 90 minutos (HN_LONGO)"]
fn exportar_com_cortes() {
    let v = |n: &str, d: i64| std::env::var(n).ok().and_then(|x| x.parse().ok()).unwrap_or(d);
    let (n, ate, total, cancelar_s) = (v("HN_CORTES", 10), v("HN_ATE_MIN", 10), v("HN_TOTAL_S", 60), v("HN_CANCELAR_S", 0));
    let mut p = aula(&ficheiro());
    com_cortes(&mut p, n, ate * 60_000, total * 1000);
    let pasta = std::env::temp_dir().join(format!("hn-ensaio-{}", projecto::novo_id()));
    std::fs::create_dir_all(&pasta).unwrap();
    let (saida, parar) = (pasta.join("final.mp4"), std::sync::Arc::new(AtomicBool::new(false)));
    if cancelar_s > 0 {
        let parar = parar.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(cancelar_s as u64));
            parar.store(true, Ordering::Relaxed);
        });
    }
    // Cancelada, volta-se a exportar: mede-se quanto se aproveita.
    for vez in 1..=2 {
        let (t, primeiro) = (Instant::now(), std::cell::Cell::new(0.0));
        let r = exportar::exportar(&p, &saida, &pasta.join("tmp"), None, &parar, &|_| {
            if primeiro.get() == 0.0 {
                primeiro.set(t.elapsed().as_secs_f64());
            }
        });
        let dura = super::sondar::sondar(&saida).map(|m| m.duracao_ms).unwrap_or(0);
        println!(
            "ENSAIO exportar {n} pedaços de {ate} min para {total} s, {vez}.ª vez: {:.1} s no total, {:.1} s até a imagem andar, saiu {dura} ms, {} MB, {}",
            t.elapsed().as_secs_f64(), primeiro.get(), std::fs::metadata(&saida).map(|m| m.len() / 1_000_000).unwrap_or(0),
            r.as_ref().map(|r| r.codificador.clone()).unwrap_or_else(|e| e.chars().take(300).collect())
        );
        if r.is_ok() {
            break;
        }
        parar.store(false, Ordering::Relaxed);
    }
    if let Ok(f) = std::env::var("HN_GUARDAR") {
        std::fs::copy(&saida, f).unwrap();
    }
    std::fs::remove_dir_all(pasta).unwrap();
}

/// Um projecto a sério, sem abrir o programa. `HN_PECA`: o ficheiro dele. Com `HN_MEDIR`, escreve aí onde está o produto em cada plano, a
/// cor que os iguala, como há de abrir, os planos que a montagem dá, o que se vê de cada um e os que se chegam nos cortes da fala; com
/// `HN_GUARDAR`, exporta para aí.
#[test]
#[ignore = "precisa de um projecto (HN_PECA)"]
fn exportar_uma_peca() {
    let p: projecto::Projecto = serde_json::from_slice(&std::fs::read(std::env::var("HN_PECA").expect("HN_PECA")).unwrap()).unwrap();
    let clips = exportar::clips_de_video(&p);
    if let Ok(f) = std::env::var("HN_MEDIR") {
        let bruto = |id: &str| p.brutos.iter().find(|b| b.id == id).unwrap();
        let produtos: Vec<_> = clips.iter().map(|c| crate::imagem::cena::produto(Path::new(&bruto(&c.bruto_id).original.caminho), c.entrada_ms, c.saida_ms, true).unwrap()).collect();
        let planos: Vec<crate::imagem::igualar::PlanoAIgualar> = clips.iter().map(|c| serde_json::from_value(serde_json::json!({ "clip_id": c.id, "bruto_id": c.bruto_id, "de_ms": c.entrada_ms, "ate_ms": c.saida_ms, "cor": null, "fora": null })).unwrap()).collect();
        let cores = crate::imagem::igualar::igualar_sozinho(&p.brutos, &planos, &[], true, |b| Ok(b.original.caminho.clone().into())).unwrap();
        let abertura = crate::imagem::textura::abrir(&p, |id| Ok(bruto(id).original.caminho.clone().into())).unwrap();
        let (montados, _) = super::edicao::acertar(&p, &[], &[], &crate::ia::objectivo::afinacao(&p));
        std::fs::write(f, serde_json::to_vec(&serde_json::json!({ "produtos": produtos, "cores": cores, "abertura": abertura, "clips": montados, "recortes": crate::ia::recortar::escolher(&p), "saltos": crate::ia::saltos::escolher(&p) })).unwrap()).unwrap();
    }
    if let Ok(f) = std::env::var("HN_GUARDAR") {
        let tmp = std::env::temp_dir().join(format!("hn-peca-{}", projecto::novo_id()));
        let fazer = |que: &str, p: &projecto::Projecto, f: &str| {
            let comeco = std::time::Instant::now();
            let r = exportar::exportar(p, Path::new(f), &tmp, None, &AtomicBool::new(false), &|_| {}).unwrap();
            println!("ENSAIO {que}: {} ms de vídeo em {:.1} s, refeitas {} de {}, {} {:?}", r.duracao_ms, comeco.elapsed().as_secs_f64(), r.refeitas, r.partes, r.feito_por, r.aviso);
        };
        fazer("de raiz", &p, &f);
        // Com `HN_OUTRA_VEZ`, mede o que se poupa: tal e qual, e depois com outro bocado no último plano.
        if std::env::var("HN_OUTRA_VEZ").is_ok() {
            fazer("igual", &p, &format!("{f}.igual.mp4"));
            let mut q = p.clone();
            let c = q.linha_do_tempo.faixas.iter_mut().find(|x| x.tipo == projecto::TipoFaixa::Video).and_then(|x| x.clips.last_mut()).unwrap();
            (c.entrada_ms, c.saida_ms) = (c.entrada_ms + 100, c.saida_ms + 100);
            fazer("um plano mudado", &q, &format!("{f}.mudado.mp4"));
        }
        let _ = std::fs::remove_dir_all(tmp);
    }
}
