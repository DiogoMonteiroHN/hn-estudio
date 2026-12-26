use super::*;
use crate::projecto::imagem::Acabamento;
use crate::projecto::{novo, AudioInfo, Bruto, Media, Momentos, Original, Palavra, Transcricao};
use crate::ritmo::sons::TAXA;

/// Um vídeo de publicidade de quatro planos (0, 2, 5 e 8 s; acaba aos 10), com cartão de 3 s e uma música de 40 s em 120 por minuto.
fn projecto() -> Projecto {
    let mut p = novo("x", None);
    for i in 0..4 {
        p.brutos.push(Bruto {
            id: format!("b{i}"), nome: "b".into(),
            original: Original { caminho: "b".into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, claquete: None, ruido_da_sala: None,
            media: Media { duracao_ms: 8000, audio: Some(AudioInfo::default()), ..Default::default() },
        });
        p.corte.transcricoes.push(Transcricao { bruto_id: format!("b{i}"), ..Default::default() });
    }
    p.linha_do_tempo.faixas[0].clips = [2000, 3000, 3000, 2000].iter().enumerate()
        .map(|(i, d)| Clip { id: format!("c{i}"), bruto_id: format!("b{i}"), entrada_ms: 1000, saida_ms: 1000 + d, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }).collect();
    p.imagem.acabamento = Some(Acabamento { cena: 60.0, ..Default::default() });
    p.motion.fecho.ligado = true;
    p.motion.fecho.duracao_ms = 3000;
    musica::definir(&mut p, Some(serde_json::from_value(serde_json::json!({ "caminho": "/m.mp3", "nome": "m.mp3", "duracao_ms": 40_000 })).unwrap()));
    p.ritmo.ficheiro = Some("/m.mp3".into());
    p.ritmo.batidas_ms = (0..80).map(|i| i * 500).collect();
    p.ritmo.fortes_ms = (0..20).map(|i| i * 2000).collect();
    p.som.momentos = Some(Momentos::default());
    p
}
fn plano_de(p: &Projecto) -> Plano {
    let clips = exportar::clips_de_video(p);
    plano(p, &clips, &onde_se_fala(p, &clips, 13_000), false)
}
fn que(p: &Projecto) -> Vec<(Que, i64)> {
    plano_de(p).momentos.iter().map(|m| (m.que, m.ms)).collect()
}
fn dizer(p: &mut Projecto, bruto: usize, de: i64, ate: i64) {
    p.corte.transcricoes[bruto].palavras.push(Palavra { texto: "olá".into(), inicio_ms: de, fim_ms: ate, confianca: None });
}

#[test]
fn sao_tres_e_seguem_a_linha_do_tempo() {
    let mut p = projecto();
    assert_eq!(que(&p), [(Que::Luz, 0), (Que::Gama, 8000), (Que::Logotipo, 10_000)]);
    // Encurtou-se um plano a meio: a gama e o logótipo andam com ele (o logótipo procura a batida: já não há nenhuma aos 9,7 s).
    p.linha_do_tempo.faixas[0].clips[1].saida_ms -= 300;
    assert_eq!(que(&p), [(Que::Luz, 0), (Que::Gama, 7700), (Que::Logotipo, 10_000)]);
    // Partiu-se o último plano ao meio: a gama continua a entrar onde entrava.
    let ultimo = p.linha_do_tempo.faixas[0].clips[3].clone();
    p.linha_do_tempo.faixas[0].clips[3].saida_ms = 2000;
    p.linha_do_tempo.faixas[0].clips.push(Clip { id: "c4".into(), entrada_ms: 2000, ..ultimo });
    assert_eq!(que(&p)[1], (Que::Gama, 7700));
    // Sem cartão não há logótipo, nem a música acaba nele.
    p.motion.fecho.ligado = false;
    assert_eq!(que(&p).len(), 2);
    assert_eq!(acaba(&p), None);
}

#[test]
fn so_num_video_de_publicidade_e_so_depois_de_alguem_os_por() {
    let mut p = projecto();
    p.som.momentos = None;
    assert!(plano_de(&p).vazio() && acaba(&p).is_none(), "um projecto antigo sai como saía");
    p.som.momentos = Some(Momentos::default());
    p.imagem.acabamento = Some(Acabamento { cena: 0.0, grao: 30.0, ..Default::default() });
    assert!(plano_de(&p).vazio() && acaba(&p).is_none(), "sem a luz de publicidade não há nenhum");
    // O ficheiro de um projecto antigo não ganha campos.
    assert!(!serde_json::to_string(&novo("x", None)).unwrap().contains("momentos"));
}

#[test]
fn nunca_por_cima_de_fala() {
    let mut p = projecto();
    dizer(&mut p, 3, 1200, 1600); // na gama, aos 8,2 s
    assert_eq!(que(&p).iter().map(|x| x.0).collect::<Vec<_>>(), [Que::Luz, Que::Logotipo]);
    let mut q = projecto();
    dizer(&mut q, 0, 1500, 2000); // no princípio
    assert_eq!(que(&q).iter().map(|x| x.0).collect::<Vec<_>>(), [Que::Gama, Que::Logotipo]);
    // Fala longe: ficam todos. E um bruto por ouvir pode ter lá alguém a falar.
    let mut r = projecto();
    dizer(&mut r, 1, 2500, 3000);
    assert_eq!(que(&r).len(), 3);
    r.corte.transcricoes.retain(|t| t.bruto_id != "b3");
    assert_eq!(que(&r).len(), 2);
    // Uma voz por cima do cartão: a música continua por baixo dela, em vez de se calar.
    let mut s = projecto();
    s.sons.push(serde_json::from_value(serde_json::json!({ "id": "v", "tipo": "voz", "caminho": "/v.wav", "nome": "v", "duracao_ms": 3000, "clip_id": "c3", "no_bruto_ms": 2900 })).unwrap());
    assert_eq!(acaba(&s), None);
    let ecra = ritmo_momentos(s);
    assert_eq!((ecra.logotipo.porque, ecra.fecho_da_musica.porque), (Some(HA_VOZ), Some("há voz por cima do cartão")));
    assert_eq!(ecra.luz, NoEcra { ms: Some(0), porque: None });
}

#[test]
fn cada_um_liga_se_e_tem_o_seu_volume() {
    let mut p = projecto();
    let m = p.som.momentos.as_mut().unwrap();
    (m.luz.ligado, m.gama.volume_db, m.logotipo.volume_db) = (false, -6.0, 99.0);
    let v = plano_de(&p).momentos;
    assert_eq!(v.iter().map(|x| (x.que, x.volume_db)).collect::<Vec<_>>(), [(Que::Gama, -6.0), (Que::Logotipo, 6.0)]);
    // Desligar a pancada do logótipo não impede a música de acabar lá; e a música pode continuar a descer devagar.
    let m = p.som.momentos.as_mut().unwrap();
    m.logotipo.ligado = false;
    assert_eq!(acaba(&p), Some((10_120, 10_400)));
    p.som.momentos.as_mut().unwrap().fecho_da_musica = false;
    assert_eq!(acaba(&p), None);
    // Com todos desligados não há nada a tocar, mas os sons das transições, se as houver, continuam a acertar-se pela música.
    let m = p.som.momentos.as_mut().unwrap();
    m.gama.ligado = false;
    let pl = plano_de(&p);
    assert!(pl.vazio() && pl.pela_musica);
}

#[test]
fn a_musica_acaba_na_batida_forte_mais_perto_do_logotipo() {
    let mut p = projecto();
    // As fortes aos 10,3 s e as outras a cada 500 ms a contar daí: a forte ganha à fraca dos 9,95.
    p.ritmo.batidas_ms = (0..80).map(|i| i * 500 + 300).collect();
    p.ritmo.fortes_ms = (0..20).map(|i| i * 2000 + 300).collect();
    assert_eq!(acaba(&p).unwrap().0 - SEGURA_MS, 10_300);
    // A forte longe de mais: serve a que lá houver.
    p.ritmo.fortes_ms = (0..20).map(|i| i * 2000 + 1300).collect();
    assert_eq!(acaba(&p).unwrap().0 - SEGURA_MS, 10_300);
    // Sem batidas: quando o cartão começa a entrar.
    p.ritmo.batidas_ms.clear();
    p.ritmo.fortes_ms.clear();
    assert_eq!(acaba(&p).unwrap().0 - SEGURA_MS, 10_000);
    // A música acaba antes: não há nada para parar.
    let m = musica::musica_do_projecto(&p).unwrap().clone();
    musica::definir(&mut p, Some(crate::projecto::Musica { duracao_ms: 9000, ..m }));
    assert_eq!(acaba(&p), None);
}

/// Uma música que é um tom de 220 Hz com esta força (dBFS).
fn tom(dbfs: f32) -> impl Fn(i64, i64) -> Result<Vec<Amostra>, String> {
    let a = 10f32.powf(dbfs / 20.0) * std::f32::consts::SQRT_2;
    move |de, ate| Ok((amostras(de)..amostras(ate)).map(|i| [a * (std::f32::consts::TAU * 220.0 * i as f32 / TAXA as f32).sin(); 2]).collect())
}
fn forte(v: &[Pedaco]) -> f32 {
    v.iter().map(|x| em_db(&x.som)).fold(f32::NEG_INFINITY, f32::max)
}

#[test]
fn sem_voz_o_volume_acerta_se_pelo_da_musica() {
    let p = projecto();
    let so = |que: Que| Plano { momentos: plano_de(&p).momentos.into_iter().filter(|m| m.que == que).collect(), fecho_ms: None, ..plano_de(&p) };
    let gama = |db: f32| forte(&sons(&so(Que::Gama), &tom(db)).unwrap());
    assert!((gama(-14.0) - -18.0).abs() < 0.2, "{}", gama(-14.0));
    assert!((gama(-14.0) - gama(-20.0) - 6.0).abs() < 0.2, "a música 6 dB mais baixa leva o som atrás");
    // Quase calada, o som não desaparece com ela. E com voz no vídeo não conta a música, que está por baixo dela.
    assert!((gama(-60.0) - (MUSICA_DBFS.0 - 4.0)).abs() < 0.2);
    let com_voz = Plano { com_voz: true, ..so(Que::Gama) };
    assert!((forte(&sons(&com_voz, &tom(-30.0)).unwrap()) - (VOZ_DBFS - 4.0)).abs() < 0.2);
}

#[test]
fn depois_do_logotipo_fica_a_cauda_e_acaba_em_silencio() {
    let p = projecto();
    let pl = plano_de(&p);
    assert_eq!((pl.fecho_ms, pl.fecho_da_musica(), pl.total_ms), (Some(10_000), Some(10_400), 13_000));
    let v = sons(&pl, &tom(-14.0)).unwrap();
    let mut faixa = vec![[0f32; 2]; amostras(pl.total_ms) as usize];
    for x in &v {
        assert!(x.inicio >= 0 && x.inicio + x.som.len() as i64 <= amostras(pl.total_ms - SILENCIO_NO_FIM_MS) + 1, "nada passa para o silêncio do fim");
        assert!(x.som.iter().flatten().all(|a| a.abs() < 0.7));
        x.som.iter().enumerate().for_each(|(i, s)| { let k = x.inicio as usize + i; if k < faixa.len() { faixa[k] = [faixa[k][0] + s[0], faixa[k][1] + s[1]]; } });
    }
    let em = |de: i64, ate: i64| em_db(&faixa[amostras(de) as usize..amostras(ate) as usize]);
    assert!(em(10_000, 10_100) > em(10_500, 10_600) + 6.0 && em(10_500, 10_600) > em(11_500, 11_600) + 6.0, "a cauda desce");
    assert!(em(10_500, 10_600) > -45.0, "mas ouve-se: {}", em(10_500, 10_600));
    assert!(em(12_600, 13_000) < -100.0);
    // Entre os momentos não há nada: a música é que se ouve.
    assert!(em(3000, 7000) < -100.0);
}

#[test]
fn o_sopro_da_gama_cresce_e_acaba_no_corte() {
    let p = projecto();
    let v = sons(&Plano { momentos: vec![Momento { que: Que::Gama, ms: 8000, volume_db: 0.0 }], fecho_ms: None, ..plano_de(&p) }, &tom(-14.0)).unwrap();
    let sopro = &v[0];
    assert_eq!(sopro.inicio + sopro.som.len() as i64, amostras(8000));
    let t = sopro.som.len() / 4;
    let f: Vec<f32> = (0..4).map(|i| em_db(&sopro.som[i * t..(i + 1) * t])).collect();
    assert!(f.windows(2).all(|w| w[1] > w[0] + 1.0) && f[3] > f[0] + 20.0, "{f:?}");
    assert!(sopro.som.last().unwrap()[0].abs() < 0.01, "não estala");
}

fn ffmpeg(args: &[&str]) -> std::process::Output {
    std::process::Command::new("ffmpeg").args(["-v", "error", "-y"]).args(args).output().unwrap()
}
/// O volume (dBFS) de um ficheiro entre dois instantes (ms).
fn no_ficheiro(f: &std::path::Path, de: i64, ate: i64) -> f32 {
    let o = ffmpeg(&["-i", f.to_str().unwrap(), "-vn", "-ac", "2", "-ar", "48000", "-f", "f32le", "-"]).stdout;
    let v: Vec<Amostra> = o.chunks_exact(8).map(|b| [0, 4].map(|i| f32::from_le_bytes(b[i..i + 4].try_into().unwrap()))).collect();
    em_db(&v[(amostras(de) as usize).min(v.len())..(amostras(ate) as usize).min(v.len())])
}

/// Do ficheiro da música ao vídeo exportado: a música pára na batida do logótipo, fica a cauda, e o cartão acaba em silêncio. O visor
/// toca os mesmos sons, ao mesmo volume.
#[test]
fn o_video_acaba_na_batida_do_logotipo_e_o_visor_toca_o_mesmo() {
    let pasta = std::env::temp_dir().join(format!("hn-momentos-{}", crate::projecto::novo_id()));
    std::fs::create_dir_all(&pasta).unwrap();
    let f = |n: &str| pasta.join(n).to_string_lossy().into_owned();
    // Bombo a 120 por minuto, com uma cama por baixo.
    let som = "aevalsrc='0.5*sin(2*PI*90*mod(t,0.5))*exp(-12*mod(t,0.5))+0.08*sin(2*PI*220*t)':s=48000:d=12";
    if !ffmpeg(&["-f", "lavfi", "-i", "testsrc2=size=160x284:rate=25", "-t", "4", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", &f("b.mp4")]).status.success() {
        eprintln!("sem ffmpeg/libx264: ignorado");
        return;
    }
    ffmpeg(&["-f", "lavfi", "-i", som, "-ac", "2", &f("m.wav")]);
    ffmpeg(&["-f", "lavfi", "-i", "color=black:s=90x160", "-frames:v", "1", &f("cartao.png")]);
    let mut p = projecto();
    (p.destino.largura, p.destino.altura, p.destino.fps) = (90, 160, 25.0);
    p.brutos.truncate(2);
    for b in &mut p.brutos {
        b.original.caminho = f("b.mp4");
        b.media = Media { duracao_ms: 4000, largura: Some(160), altura: Some(284), fps_num: Some(25), fps_den: Some(1), cor: crate::projecto::Cor { curva: Some("rec709".into()), ..Default::default() }, ..Default::default() };
    }
    p.linha_do_tempo.faixas[0].clips.truncate(2);
    for (i, c) in p.linha_do_tempo.faixas[0].clips.iter_mut().enumerate() {
        (c.entrada_ms, c.saida_ms, c.posicao_ms) = (0, 2000, 2000 * i as i64);
    }
    (p.motion.fecho.imagem, p.motion.fecho.desenho, p.motion.fecho.duracao_ms) = (Some(f("cartao.png")), Some("x".into()), 2500);
    musica::definir(&mut p, Some(musica::ler(std::path::Path::new(&f("m.wav"))).unwrap()));
    p.ritmo.ficheiro = Some(f("m.wav"));
    assert_eq!((que(&p), acaba(&p)), (vec![(Que::Luz, 0), (Que::Gama, 2000), (Que::Logotipo, 4000)], Some((4120, 4400))));

    let saida = pasta.join("final.mp4");
    let exportado = |p: &Projecto| exportar::exportar(p, &saida, &pasta.join("tmp"), None, &std::sync::atomic::AtomicBool::new(false), &|_| {}).unwrap();
    assert!((exportado(&p).duracao_ms - 6500).abs() < 60);
    let em = |de: i64, ate: i64| no_ficheiro(&saida, de, ate);
    // De 120 a 300 Hz: o que um telemóvel ainda toca de uma pancada.
    let corpo = |t: i64| {
        let g = pasta.join("corpo.wav");
        ffmpeg(&["-i", saida.to_str().unwrap(), "-vn", "-af", "highpass=f=120,highpass=f=120,lowpass=f=300,lowpass=f=300", g.to_str().unwrap()]);
        no_ficheiro(&g, t, t + 100)
    };
    // A música já vai no limite do volume: a pancada do logótipo não sai mais alta do que as outras, sai com mais corpo.
    assert!(em(4000, 4100) > em(3500, 3600) - 1.0, "não fica atrás das outras: {} e {}", em(4000, 4100), em(3500, 3600));
    assert!(corpo(4000) > corpo(3500) + 3.0, "tem mais corpo: {} e {}", corpo(4000), corpo(3500));
    assert!(em(4500, 4600) < em(3500, 3600) - 6.0, "aos 4,5 s já não há bombo: {}", em(4500, 4600));
    assert!((-50.0..-15.0).contains(&em(4700, 4900)), "fica a cauda: {}", em(4700, 4900));
    assert!(em(6150, 6400) < -60.0, "e depois silêncio: {}", em(6150, 6400));

    let sons = pasta.join("tmp").join("transicoes.flac");
    let visor = super::super::desenho::para_o_visor(&pasta, &p).unwrap().unwrap().caminho;
    for (de, ate) in [(300, 900), (1700, 1980), (2010, 2150), (4010, 4200), (4600, 4900)] {
        let (a, b) = (no_ficheiro(&sons, de, ate), no_ficheiro(std::path::Path::new(&visor), de, ate));
        assert!((a - b).abs() < 1.0, "aos {de} ms a exportação dá {a} e o visor {b}");
    }

    // Um projecto sem os sons próprios sai como saía: a música vai até ao fim, com a saída suave dela.
    p.som.momentos = None;
    exportado(&p);
    assert!(em(4500, 4600) > -25.0, "{}", em(4500, 4600));
    let _ = std::fs::remove_dir_all(pasta);
}

/// Um vídeo a sério com uma música a sério, sem abrir o programa. `HN_PECA`: o projecto; `HN_MUSICA`: a música; `HN_GUARDAR`: para onde
/// exporta. Com `HN_ANTES` fica só com a música e os cortes nas batidas, sem o começo escolhido nem os sons próprios; com `HN_VOZ`, com o som dos brutos.
#[test]
#[ignore = "precisa de um projecto (HN_PECA) e de uma música (HN_MUSICA)"]
fn exportar_uma_peca_com_musica() {
    let v = |n: &str| std::env::var(n).unwrap_or_else(|_| panic!("falta {n}"));
    let mut p: Projecto = serde_json::from_slice(&std::fs::read(v("HN_PECA")).unwrap()).unwrap();
    // Só com música: os brutos ficam sem som, para se medir o que se acrescenta.
    if std::env::var("HN_VOZ").is_err() {
        p.brutos.iter_mut().for_each(|b| b.media.audio = None);
    }
    let caminho = std::path::PathBuf::from(v("HN_MUSICA"));
    musica::definir(&mut p, Some(musica::ler(&caminho).unwrap()));
    let c = super::super::contar(&caminho).unwrap();
    println!("ENSAIO bpm {:?}, pausas {:?}, entradas {:?}, final {:?}", c.bpm, c.pausas_ms, c.entradas, c.remate);
    p.ritmo.ficheiro = Some(c.ficheiro);
    (p.ritmo.bpm, p.ritmo.batidas_ms, p.ritmo.fortes_ms, p.ritmo.encaixar) = (c.bpm, c.batidas_ms, c.fortes_ms, true);
    (p.ritmo.compassos, p.ritmo.pausas_ms, p.ritmo.entradas, p.ritmo.remate) = (c.compassos, c.pausas_ms, c.entradas, c.remate);
    let e = super::super::encaixe::acabar(&mut p);
    println!("ENSAIO cortes {:?}, {} de {} na batida", e.clips.iter().map(|c| (c.posicao_ms, c.duracao_ms())).collect::<Vec<_>>(), e.na_batida, e.pedidos);
    if std::env::var("HN_ANTES").is_err() {
        let e = super::super::entrada::escolher(&p, false);
        println!("ENSAIO começo {e:?}");
        if let Ok(e) = e {
            let acerto = super::super::entrada::acertar(&p, &e);
            if let (Some(x), Some(f)) = (acerto, p.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == crate::projecto::TipoFaixa::Video)) {
                println!("ENSAIO cortes acertados {:?}", x.clips.iter().map(|c| (c.posicao_ms, c.duracao_ms())).collect::<Vec<_>>());
                (f.clips, p.ritmo.acertos) = (x.clips, x.acertos);
            }
            let m = musica::musica_do_projecto(&p).unwrap().clone();
            musica::definir(&mut p, Some(crate::projecto::Musica { inicio_no_ficheiro_ms: e.inicio_ms, entrada_ms: e.entrada_ms, saida_ms: e.saida_ms, ..m }));
        }
        p.som.momentos = Some(Momentos::default());
        println!("ENSAIO {:?}", ritmo_momentos(p.clone()));
    }
    let tmp = std::env::temp_dir().join(format!("hn-momentos-{}", crate::projecto::novo_id()));
    let r = exportar::exportar(&p, std::path::Path::new(&v("HN_GUARDAR")), &tmp, None, &std::sync::atomic::AtomicBool::new(false), &|_| {}).unwrap();
    println!("ENSAIO {} ms, {:?}", r.duracao_ms, r.aviso);
    // Só o que se acrescentou, para se ver e medir à parte.
    let _ = std::fs::copy(tmp.join("transicoes.flac"), format!("{}.sons.flac", v("HN_GUARDAR")));
    std::fs::write(format!("{}.json", v("HN_GUARDAR")), serde_json::to_vec(&p).unwrap()).unwrap();
    let _ = std::fs::remove_dir_all(tmp);
}

/// A folga à volta da última palavra não é voz por cima do cartão: ela cala-se com o plano.
#[test]
fn uma_palavra_que_acaba_no_ultimo_corte_nao_cala_o_fecho() {
    let mut p = projecto();
    let antes = (que(&p), plano_de(&p).fecho_ms);
    let c = exportar::clips_de_video(&p).last().unwrap().clone();
    let bruto = p.brutos.iter().position(|b| b.id == c.bruto_id).unwrap();
    // No último plano, para lá de onde a gama entra.
    dizer(&mut p, bruto, c.saida_ms - 400, c.saida_ms - 20);
    let depois = plano_de(&p);
    assert!(antes.1.is_some() && depois.fecho_ms == antes.1, "{depois:?}");
    assert_eq!(que(&p).last(), antes.0.last(), "e o som do logótipo também fica");
}
