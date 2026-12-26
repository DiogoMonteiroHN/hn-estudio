use super::*;
use crate::projecto::camaras::{Camara, Ficheiro};
use crate::projecto::{Media, Original, TipoSugestao};

fn w(texto: &str, inicio_ms: i64, fim_ms: i64) -> Palavra {
    Palavra { texto: texto.into(), inicio_ms, fim_ms, confianca: None }
}
fn bruto(id: &str, dura: i64) -> Bruto {
    Bruto {
        id: id.into(),
        nome: format!("{id}.MP4"),
        original: Original { caminho: format!("/cartao/{id}.MP4"), disco: None, tamanho_bytes: dura as u64 * 1000, modificado_em: None, resumo: None },
        comprimido: None,
        media: Media { duracao_ms: dura, largura: Some(1920), altura: Some(1080), ..Default::default() },
        claquete: None,
        ruido_da_sala: None,
    }
}
struct Pasta(PathBuf);
impl Pasta {
    fn nova() -> Self {
        let p = std::env::temp_dir().join(format!("hn-curtos-{}", novo_id()));
        std::fs::create_dir_all(&p).unwrap();
        Pasta(p)
    }
}
impl Drop for Pasta {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
fn ffmpeg(args: &[&str]) {
    let o = ferramentas::comando("ffmpeg").args(["-v", "error", "-nostdin", "-y"]).args(args).output().unwrap();
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
}
fn imagens(f: &Path) -> Vec<String> {
    let o = ferramentas::comando("ffmpeg").args(["-v", "error", "-i"]).arg(f).args(["-map", "0:v:0", "-fps_mode", "passthrough", "-f", "framemd5", "-"]).output().unwrap();
    String::from_utf8_lossy(&o.stdout).lines().filter(|l| !l.starts_with('#')).map(|l| l.rsplit(',').next().unwrap().trim().to_string()).collect()
}
/// 48 kHz, mono.
fn som(f: &Path) -> Vec<f32> {
    let o = ferramentas::comando("ffmpeg").args(["-v", "error", "-i"]).arg(f).args(["-map", "0:a:0", "-ac", "1", "-ar", "48000", "-f", "f32le", "-"]).output().unwrap();
    o.stdout.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect()
}
fn mais_alto(s: &[f32], de_ms: f64, ate_ms: f64) -> f32 {
    let i = |ms: f64| ((ms * 48.0) as usize).min(s.len());
    s[i(de_ms)..i(ate_ms)].iter().fold(0.0, |m, x| m.max(x.abs()))
}

#[test]
fn o_respiro_nao_apanha_as_palavras_de_fora() {
    let c = Curto { inicio_ms: 5000, fim_ms: 9000, ..Default::default() };
    let sozinho = margens(&[w("a", 5000, 5300), w("b", 8700, 9000)], &c, 60_000);
    assert_eq!(sozinho, Margens { de_ms: 4600, ate_ms: 9900 });
    let apertado = margens(&[w("antes", 4500, 4900), w("a", 5000, 5300), w("b", 8700, 9000), w("depois", 9200, 9500)], &c, 60_000);
    assert_eq!(apertado, Margens { de_ms: 4930, ate_ms: 9170 });
    let colado = margens(&[w("antes", 4500, 5000), w("a", 5000, 5300), w("b", 8700, 9000), w("depois", 9000, 9500)], &c, 9100);
    assert_eq!(colado, Margens { de_ms: 5000, ate_ms: 9000 });
}

/// Um vídeo com um fotograma inteiro de 27 em 27 imagens e um som que muda sempre: qualquer desvio se nota.
fn gravacao_de_prova(f: &Path, extra: &[&str]) {
    let mut a = vec!["-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30", "-f", "lavfi", "-i", "aevalsrc='0.4*sin(2*PI*(200+37*t)*t)':s=48000", "-t", "14",
        "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-bf", "2", "-g", "27", "-keyint_min", "27", "-sc_threshold", "0"];
    a.extend(extra);
    let f = f.to_string_lossy().into_owned();
    a.push(&f);
    ffmpeg(&a);
}

#[test]
fn o_bocado_tem_as_imagens_e_o_som_do_original_no_mesmo_sitio() {
    let d = Pasta::nova();
    // Um MP4 normal, e um ficheiro que não começa no zero (como os que saem de um directo).
    for (nome, extra) in [("a.mp4", vec!["-c:a", "aac", "-b:a", "256k"]), ("b.ts", vec!["-c:a", "aac", "-b:a", "256k", "-output_ts_offset", "7.3"])] {
        let f = d.0.join(nome);
        gravacao_de_prova(&f, &extra);
        let x = APedir { bruto_id: "a".into(), de_ms: 5000.0, ate_ms: 8400.0 };
        let (saida, de_ms) = cortar(&f, true, &x, &d.0, nome).unwrap();
        // 5 s é a imagem 150; o último fotograma inteiro antes é a 135.
        // No directo o som começa 21 ms antes da imagem, e é daí que o editor conta o tempo.
        assert!((-1.0..23.0).contains(&(de_ms - 4500.0)), "{nome}: {de_ms}");
        let (inteiro, bocado) = (imagens(&f), imagens(&saida));
        // No fim pode faltar uma: as imagens não vêm escritas pela ordem em que se vêem. Fica depois do que se usa.
        let certas = bocado.iter().zip(&inteiro[135..]).take_while(|(a, b)| a == b).count();
        assert!(certas >= bocado.len() - 3, "{nome}: só {certas} imagens iguais em {}", bocado.len());
        assert!((119..=124).contains(&bocado.len()), "{nome}: {} imagens", bocado.len());
        let (la, ca) = (som(&f), som(&saida));
        assert!(mais_alto(&ca, 0.0, 4980.0 - de_ms) < 0.001 && mais_alto(&ca, 8405.0 - de_ms, 8540.0 - de_ms) < 0.001, "{nome}: ouve-se o que está de fora");
        let zero = (de_ms * 48.0).round() as usize;
        let erro = |desvio: i64| (30_000..180_000).step_by(7).map(|k| (ca[k] - la[(zero as i64 + k as i64 + desvio) as usize]).abs()).fold(0.0f32, f32::max);
        assert!((-48..=48).any(|x| erro(x) < 0.02), "{nome}: o som está a mais de 1 ms do sítio");
        let m = importar::importar_um(&saida).unwrap().media;
        assert!((m.duracao_ms - 4050).abs() < 120 && m.fps_num == Some(30), "{nome}: {m:?}");
    }
}

#[test]
fn um_gravador_corta_se_no_sitio_e_um_que_nao_se_le_diz_porque() {
    let d = Pasta::nova();
    let f = d.0.join("voz.wav");
    ffmpeg(&["-f", "lavfi", "-i", "sine=f=300:d=10:r=48000", &f.to_string_lossy()]);
    let x = APedir { bruto_id: "a".into(), de_ms: 3000.0, ate_ms: 6000.0 };
    let (saida, de_ms) = cortar(&f, false, &x, &d.0, "curto").unwrap();
    assert_eq!((de_ms, saida.extension().unwrap().to_string_lossy().as_ref()), (3000.0, "wav"));
    assert!((som(&saida).len() as i64 - 151_200).abs() < 50);
    let nada = d.0.join("nada.mp4");
    std::fs::write(&nada, b"isto nao e um video").unwrap();
    assert!(cortar(&nada, true, &x, &d.0, "x").is_err());
    assert_eq!(std::fs::read_dir(&d.0).unwrap().count(), 3, "ficou lixo de um corte que falhou");
}

/// Uma aula com duas câmaras: a do som e outra que começou 2 s depois.
fn aula() -> Projecto {
    let mut p = novo("Aula de alongamento", Some(Destino { nome: "YouTube".into(), largura: 1920, altura: 1080, ..Destino::reels() }));
    p.peca.marca = Some("Hit Nails".into());
    p.objectivo.codigo = "aula".into();
    p.brutos = vec![bruto("som", 60_000), bruto("maos", 58_000)];
    p.corte.transcricoes = vec![Transcricao {
        bruto_id: "som".into(),
        motor: "ElevenLabs Scribe v1".into(),
        palavras: vec![w("antes.", 8000, 8400), w("O", 10_000, 10_200), w("erro", 10_250, 10_700), w("é", 13_000, 13_200), w("este.", 13_300, 13_800), w("Depois", 14_500, 14_900)],
        silencios_ms: vec![[8450, 9950], [10_750, 12_950], [13_850, 14_450]],
        ..Default::default()
    }];
    p.legendas.textos = vec![
        TextoCorrigido { bruto_id: "som".into(), inicio_ms: 10_250, ouvido: "erro".into(), texto: "Erro".into() },
        TextoCorrigido { bruto_id: "som".into(), inicio_ms: 8000, ouvido: "antes".into(), texto: "Antes".into() },
    ];
    let camara = |id: &str, b: &str, inicio_ms: f64| Camara {
        id: id.into(),
        ficheiros: vec![Ficheiro { bruto_id: b.into(), inicio_ms, acerto: "som".into(), ..Default::default() }],
        ..Default::default()
    };
    p.gravacoes = vec![Gravacao { id: "g".into(), confirmada: true, som: "1".into(), camaras: vec![camara("1", "som", 0.0), camara("2", "maos", 2000.0)], ..Default::default() }];
    p.ia.curtos = vec![Curto { id: "c1".into(), bruto_id: "som".into(), inicio_ms: 10_000, fim_ms: 13_800, titulo: "O erro".into(), objectivo: "falar".into(), ..Default::default() }];
    p
}

#[test]
fn o_projecto_do_curto_so_tem_o_que_se_escolheu() {
    let p = aula();
    let c = &p.ia.curtos[0];
    let m = margens_de(&p, c).unwrap();
    assert_eq!((m.de_ms, m.ate_ms), (9600, 14_470));
    let pedidos = a_pedir(&p, c, m);
    assert_eq!(pedidos.iter().map(|x| (x.bruto_id.as_str(), x.de_ms, x.ate_ms)).collect::<Vec<_>>(), [("som", 9600.0, 14_470.0), ("maos", 7600.0, 12_470.0)]);
    // O som começou 1100 ms antes do que se pediu, e a câmara das mãos 300 ms antes.
    let corte = |b: &str, id: &str, de_ms: f64, dura: i64| Corte { bruto_id: b.into(), novo: bruto(id, dura), de_ms };
    let q = projecto(&p, c, "/projectos/aula.hnestudio", m, &[corte("som", "som2", 8500.0, 6120), corte("maos", "maos2", 7300.0, 5400)]);

    assert_eq!((q.peca.titulo.as_str(), q.peca.marca.as_deref(), q.peca.id_hub.as_deref()), ("O erro", Some("Hit Nails"), None));
    assert_eq!((q.objectivo.codigo.as_str(), q.objectivo.por.as_str()), ("falar", "davi"));
    assert!(q.destino.altura > q.destino.largura, "uma gravação deitada dá um vídeo ao alto");
    assert_eq!(q.origem.as_ref().map(|o| (o.caminho.as_str(), o.inicio_ms, o.ouve_se_ms)), Some(("/projectos/aula.hnestudio", 10_000, [1100, 5970])));
    assert_eq!(q.origem.as_ref().unwrap().bruto_id, "som2");
    let t = &q.corte.transcricoes[0];
    assert_eq!(t.palavras.iter().map(|w| (w.texto.as_str(), w.inicio_ms)).collect::<Vec<_>>(), [("O", 1500), ("erro", 1750), ("é", 4500), ("este.", 4800)]);
    assert_eq!(t.silencios_ms, [[0, 1450], [2250, 4450], [5350, 6120]], "o que está antes e depois não se ouve");
    assert!(t.claude.is_none());
    assert_eq!(q.legendas.textos.iter().map(|x| (x.bruto_id.as_str(), x.inicio_ms)).collect::<Vec<_>>(), [("som2", 1750)]);

    // A mesma imagem no mesmo instante: 10 s da aula são 1500 ms no som novo, e 8000 − 7300 = 700 ms na câmara das mãos.
    let f = |k: usize| &q.gravacoes[0].camaras[k].ficheiros[0];
    assert_eq!((f(0).bruto_id.as_str(), f(0).inicio_ms, f(1).bruto_id.as_str()), ("som2", 0.0, "maos2"));
    assert_eq!(f(1).no_ficheiro(f(0).na_aula(1500.0)), 700.0);
    assert!(q.gravacoes[0].confirmada && q.gravacoes[0].som == q.gravacoes[0].camaras[0].id);

    // Sai o que está antes e depois do trecho, e a pausa do meio também se propõe.
    let pausas = |q: &Projecto| q.corte.sugestoes.iter().filter(|s| s.tipo == TipoSugestao::Pausa).map(|s| (s.inicio_ms, s.fim_ms)).collect::<Vec<_>>();
    let v = pausas(&q);
    assert!(v.contains(&(0, 1350)) && v.contains(&(5850, 6120)) && v.len() == 3, "{v:?}");

    // Com a frase anterior colada, e numa ficha que só tira pausas compridas, os bocados de fora saem na mesma.
    let mut colada = p.clone();
    colada.corte.transcricoes[0].palavras[0] = w("antes.", 9500, 9960);
    colada.ia.curtos[0].objectivo = "testemunho".into();
    let (c, m) = (&colada.ia.curtos[0], margens_de(&colada, &colada.ia.curtos[0]).unwrap());
    let q2 = projecto(&colada, c, "", m, &[corte("som", "som2", 9700.0, 4900)]);
    let v = pausas(&q2);
    assert!(v.contains(&(0, 290)) && v.contains(&(4650, 4900)), "{v:?}");
    let clips = &q.linha_do_tempo.faixas[0].clips;
    assert_eq!((clips.len(), clips[0].bruto_id.as_str(), clips[0].entrada_ms, clips[0].saida_ms), (1, "som2", 0, 6120));
}

#[test]
fn uma_camara_que_nao_estava_a_gravar_fica_de_fora() {
    let mut p = aula();
    p.gravacoes[0].camaras[1].ficheiros[0].inicio_ms = 14_000.0;
    let c = p.ia.curtos[0].clone();
    let m = margens_de(&p, &c).unwrap();
    assert_eq!(a_pedir(&p, &c, m).len(), 1, "700 ms não dão para a mostrar");
    let q = projecto(&p, &c, "", m, &[Corte { bruto_id: "som".into(), novo: bruto("som2", 6120), de_ms: 8500.0 }]);
    assert_eq!(q.gravacoes[0].camaras.len(), 1);
    assert_eq!(q.brutos.len(), 1);
}

#[test]
fn o_custo_e_o_tamanho_sabem_se_antes_de_cortar() {
    let p = aula();
    let q = faz_de_conta(&p, "c1").unwrap();
    assert_eq!((q.brutos.len(), q.brutos[0].media.duracao_ms, q.corte.transcricoes[0].palavras.len()), (2, 5020, 4));
    // 1000 bytes por ms, e 288 do som: 4,87 s e mais 2 s, em duas câmaras.
    assert_eq!(ocupa(&p, "c1").unwrap(), 2 * 6870 * 1288);
    assert!(faz_de_conta(&p, "outro").is_err());
    let mut sem = aula();
    sem.corte.transcricoes.clear();
    assert!(ocupa(&sem, "c1").unwrap_err().contains("procura outra vez"));
}

#[test]
fn criar_corta_e_monta_e_se_falhar_nao_deixa_nada() {
    let d = Pasta::nova();
    let f = d.0.join("C0012.MP4");
    gravacao_de_prova(&f, &["-c:a", "aac"]);
    let mut p = aula();
    p.gravacoes.clear();
    p.brutos = vec![importar::importar_um(&f).unwrap()];
    p.brutos[0].media.cor = crate::projecto::Cor { curva: Some("s-log3".into()), ..p.brutos[0].media.cor.clone() };
    let id = p.brutos[0].id.clone();
    p.corte.transcricoes[0].bruto_id = id.clone();
    p.ia.curtos[0].bruto_id = id;
    p.corte.transcricoes[0].palavras.retain(|w| w.inicio_ms < 14_000);
    let pasta = d.0.join("curtos");
    std::fs::create_dir(&pasta).unwrap();
    let q = criar(&p, "c1", "/aula", &pasta).unwrap();
    // 9,6 s é a imagem 288; a inteira antes é a 270, aos 9 s.
    assert_eq!(q.corte.transcricoes[0].palavras[0].inicio_ms, 1000);
    assert_eq!(q.brutos[0].media.cor, p.brutos[0].media.cor, "a cor lida no original não se perde");
    assert!(q.brutos[0].nome.starts_with("C0012 a 0m09s (") && Path::new(&q.brutos[0].original.caminho).exists(), "{}", q.brutos[0].nome);
    crate::projecto::validar(&q).unwrap();
    let outra = criar(&p, "c1", "/aula", &pasta).unwrap();
    assert_ne!(outra.brutos[0].original.caminho, q.brutos[0].original.caminho, "pedir outra vez não escreve por cima");

    // Com a segunda câmara num disco desligado, o que já se cortou apaga-se.
    p.brutos.push(bruto("maos", 58_000));
    p.gravacoes = aula().gravacoes;
    p.gravacoes[0].camaras[0].ficheiros[0].bruto_id = p.brutos[0].id.clone();
    let antes = std::fs::read_dir(&pasta).unwrap().count();
    assert!(criar(&p, "c1", "/aula", &pasta).is_err());
    assert_eq!(std::fs::read_dir(&pasta).unwrap().count(), antes);
}

#[test]
fn um_video_que_se_junte_depois_nao_perde_o_principio_nem_o_fim() {
    let p = aula();
    let c = &p.ia.curtos[0];
    let m = margens_de(&p, c).unwrap();
    let mut q = projecto(&p, c, "", m, &[Corte { bruto_id: "som".into(), novo: bruto("som2", 6120), de_ms: 8500.0 }]);
    q.brutos.push(bruto("outro", 60_000));
    q.corte.transcricoes.push(Transcricao {
        bruto_id: "outro".into(),
        motor: "ElevenLabs Scribe v1".into(),
        palavras: (0..58).map(|k| w("fala", k * 1000 + 100, k * 1000 + 1050)).collect(),
        silencios_ms: vec![[58_100, 60_000]],
        ..Default::default()
    });
    let v = sugerir::por_decidir(&q, &crate::ia::objectivo::afinacao(&q));
    assert!(v.iter().filter(|s| s.bruto_id == "outro").all(|s| s.inicio_ms >= 58_000), "{v:?}");
    assert!(v.iter().any(|s| s.bruto_id == "som2" && s.inicio_ms == 0), "no curto continuam a sair");
}

#[test]
fn so_se_faz_um_trecho_com_imagem_do_principio_ao_fim() {
    let mut p = aula();
    assert!(ve_se(&p, "som", 0, 60_000), "o próprio ficheiro tem imagem");
    // Passa a ser um gravador: a câmara das mãos começou aos 2 s e gravou 58 s.
    (p.brutos[0].media.largura, p.brutos[0].media.audio) = (None, Some(Default::default()));
    assert!(ve_se(&p, "som", 10_000, 13_800) && ve_se(&p, "som", 1990, 59_900));
    assert!(ve_se(&p, "som", 10_000, 60_000) && !ve_se(&p, "som", 1000, 13_800) && !ve_se(&p, "som", 50_000, 61_000));
    // A câmara parou logo a seguir à última palavra, e começou 200 ms antes da primeira: o respiro acaba e começa aí.
    p.brutos[1].media.duracao_ms = 12_000;
    p.gravacoes[0].camaras[1].ficheiros[0].inicio_ms = 9800.0;
    assert_eq!(margens_de(&p, &p.ia.curtos[0]).unwrap(), Margens { de_ms: 9800, ate_ms: 14_470 });
    p.brutos[1].media.duracao_ms = 4200;
    assert_eq!(margens_de(&p, &p.ia.curtos[0]).unwrap(), Margens { de_ms: 9800, ate_ms: 14_000 });
    // Dois ficheiros seguidos da mesma câmara: o plano que atravessasse a mudança ficava só com som.
    let mut partida = p.clone();
    partida.brutos.push(bruto("maos2", 40_000));
    partida.brutos[1].media.duracao_ms = 2000;
    partida.gravacoes[0].camaras[1].ficheiros.push(Ficheiro { bruto_id: "maos2".into(), inicio_ms: 11_800.0, acerto: "som".into(), ..Default::default() });
    assert!(margens_de(&partida, &partida.ia.curtos[0]).is_err());
    p.brutos[1].media.duracao_ms = 3000;
    assert_eq!(faz_de_conta(&p, "c1").unwrap_err(), "nenhuma câmara gravou este trecho do princípio ao fim");
    p.gravacoes.clear();
    assert!(!ve_se(&p, "som", 10_000, 13_800), "um ficheiro só de som não dá um vídeo");
}

#[test]
fn corta_desde_o_principio_mesmo_que_a_imagem_comece_depois_do_som() {
    let d = Pasta::nova();
    for (nome, atraso) in [("a.mkv", "0"), ("b.mp4", "0.05"), ("c.ts", "0.3")] {
        let f = d.0.join(nome);
        let caminho = f.to_string_lossy().into_owned();
        ffmpeg(&["-itsoffset", atraso, "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30", "-f", "lavfi", "-i", "aevalsrc='0.4*sin(2*PI*(200+37*t)*t)':s=48000", "-t", "8",
            "-map", "0:v", "-map", "1:a", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-g", "27", "-c:a", "aac", &caminho]);
        let (saida, de_ms) = cortar(&f, true, &APedir { bruto_id: "a".into(), de_ms: 0.0, ate_ms: 3000.0 }, &d.0, &format!("{nome} cortado")).unwrap();
        assert_eq!(de_ms, 0.0, "{nome}");
        assert!(imagens(&saida)[..60] == imagens(&f)[..60], "{nome}: as imagens não são as mesmas");
        let (la, ca) = (som(&f), som(&saida));
        let erro = |desvio: i64| (30_000..120_000i64).step_by(7).map(|k| (ca[k as usize] - la[(k + desvio) as usize]).abs()).fold(0.0f32, f32::max);
        assert!((-1200..=1200).any(|x| erro(x) < 0.02), "{nome}: o som não bate certo");
    }
}

#[test]
fn num_mts_corta_perto_do_principio() {
    let d = Pasta::nova();
    let f = d.0.join("00001.MTS");
    gravacao_de_prova(&f, &["-c:a", "ac3", "-f", "mpegts"]);
    // O respiro põe o começo nos 0,3 s, antes do segundo fotograma inteiro (aos 0,9 s).
    let (saida, de_ms) = cortar(&f, true, &APedir { bruto_id: "a".into(), de_ms: 300.0, ate_ms: 3000.0 }, &d.0, "curto").unwrap();
    assert!((0.0..100.0).contains(&de_ms), "{de_ms}");
    assert!(imagens(&saida)[..60] == imagens(&f)[..60]);
}
