//! Exportar só o que mudou. O que interessa provar é uma coisa: uma parte guardada nunca aparece num vídeo que já não é o dela.

use super::testes::{bruto_de_teste, cinzentos};
use super::*;
use crate::projecto::{novo, AjusteDeCor, ElementoMotion, Palavra, Transcricao};
use serde_json::json;

fn ff(a: &[&str]) {
    assert!(std::process::Command::new("ffmpeg").args(["-v", "error", "-y"]).args(a).status().unwrap().success(), "{a:?}");
}

/// A imagem e o som, descodificados.
fn md5(f: &Path) -> String {
    let o = std::process::Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(f).args(["-map", "0", "-f", "streamhash", "-hash", "md5", "-"]).output().unwrap();
    String::from_utf8(o.stdout).unwrap()
}

fn pasta(nome: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!("hn-{nome}-{}", crate::projecto::novo_id()));
    std::fs::create_dir_all(&p).unwrap();
    p
}

/// Onze segundos e meio em três blocos, com um pouco de tudo: motor da imagem, transição, um efeito às batidas, câmara a mexer, legendas,
/// título, marca, fecho, música e um som solto.
fn peca(pasta: &Path) -> Option<Projecto> {
    let mut b = bruto_de_teste(pasta, 25, 20)?;
    b.original.modificado_em = None;
    let mut p = novo("partes", None);
    (p.destino.largura, p.destino.altura, p.destino.fps) = (320, 180, 25.0);
    p.brutos.push(b);
    p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), motor: "t".into(),
        palavras: (0..50).map(|i| Palavra { texto: format!("p{i}"), inicio_ms: i * 400, fim_ms: i * 400 + 380, confianca: None }).collect(), ..Default::default() });
    let mut pos = 0;
    p.linha_do_tempo.faixas[0].clips = (0..9i64).map(|i| {
        let ent = i * 2000 + 13;
        let c = Clip { id: format!("c{i}"), bruto_id: "b".into(), entrada_ms: ent, saida_ms: ent + 1100 + (i * 170) % 400, posicao_ms: pos, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        pos += c.duracao_ms();
        c
    }).collect();
    let imagem = |v: serde_json::Value| serde_json::from_value(v).unwrap();
    p.imagem.clips = vec![
        imagem(json!({ "clip_id": "c1", "cantos": 40.0 })),
        imagem(json!({ "clip_id": "c2", "movimento": { "tipo": "aproximar", "inicio_ms": 0, "fim_ms": 900, "quanto": 1.3, "foco": [0.4, 0.6] } })),
        imagem(json!({ "clip_id": "c8", "camadas": [{ "id": "z", "tipo": "zoom", "ligada": true, "pulsar": 20.0 }] })),
    ];
    p.imagem.acabamento = Some(serde_json::from_value(json!({ "grao": 40.0 })).unwrap());
    p.imagem.transicoes = vec![crate::projecto::Transicao { clip_id: "c5".into(), codigo: "luz".into(), duracao_ms: 400, ..Default::default() }];
    let em = |nome: &str| pasta.join(nome).to_string_lossy().into_owned();
    ff(&["-f", "lavfi", "-i", "color=c=red@0.6:s=320x180,format=rgba", "-frames:v", "1", &em("cartao.png")]);
    ff(&["-f", "lavfi", "-i", "color=c=blue:s=40x20,format=rgba,pad=320:180:10:150:black@0", "-frames:v", "1", &em("marca.png")]);
    ff(&["-f", "lavfi", "-i", "aevalsrc='0.3*sin(2*PI*(300+40*t)*t)':s=48000:d=40", &em("musica.wav")]);
    ff(&["-f", "lavfi", "-i", "sine=f=3000:r=48000:d=0.4", &em("efeito.wav")]);
    let titulo = |f: &str, dura: i64| ElementoMotion { ligado: true, inicio_ms: 0, duracao_ms: dura, imagem: Some(em(f)), desenho: Some("x".into()), ..Default::default() };
    (p.motion.abertura, p.motion.fecho) = (titulo("cartao.png", 1500), titulo("cartao.png", 1000));
    p.motion.marca = Some(serde_json::from_value(json!({ "ligado": true, "imagem": em("marca.png"), "desenho": "x" })).unwrap());
    musica::definir(&mut p, Some(musica::ler(Path::new(&em("musica.wav"))).unwrap()));
    p.ritmo.ficheiro = Some(em("musica.wav"));
    p.ritmo.batidas_ms = (0..60).map(|i| i * 610 + 90).collect();
    p.sons = vec![serde_json::from_value(json!({ "id": "s", "tipo": "efeito", "caminho": em("efeito.wav"), "nome": "x", "duracao_ms": 400, "clip_id": "c3", "no_bruto_ms": 6200, "volume_db": 0.0 })).unwrap()];
    Some(p)
}

type Mudanca = (&'static str, std::ops::RangeInclusive<usize>, Box<dyn Fn(&mut Projecto) + Sync>);

fn mudancas() -> Vec<Mudanca> {
    fn m(nome: &'static str, blocos: std::ops::RangeInclusive<usize>, f: impl Fn(&mut Projecto) + Sync + 'static) -> Mudanca {
        (nome, blocos, Box::new(f))
    }
    let da_musica = |p: &mut Projecto, f: fn(&mut crate::projecto::Musica)| p.linha_do_tempo.faixas.iter_mut().filter_map(|x| x.musica.as_mut()).for_each(f);
    vec![
        // Quantos blocos da imagem se refazem, dos três.
        m("a cor de um plano", 1..=1, |p| p.linha_do_tempo.faixas[0].clips[1].cor = Some(AjusteDeCor { exposicao: 0.4, ..Default::default() })),
        // O que lá se diz é outro, e a legenda pode juntar-se à do plano seguinte, que é de outro bloco.
        m("outro bocado, com a mesma duração", 1..=2, |p| { let c = &mut p.linha_do_tempo.faixas[0].clips[7]; (c.entrada_ms, c.saida_ms) = (c.entrada_ms + 300, c.saida_ms + 300); }),
        m("só o corte entre dois planos", 1..=2, |p| { let c = &mut p.linha_do_tempo.faixas[0].clips; c[1].saida_ms += 80; c[2].entrada_ms += 80; c[2].posicao_ms += 80; }),
        m("mais uma transição", 1..=2, |p| p.imagem.transicoes.push(crate::projecto::Transicao { clip_id: "c2".into(), codigo: "aproximacao".into(), duracao_ms: 300, ..Default::default() })),
        m("um efeito noutro plano", 1..=1, |p| p.imagem.clips[0].nitidez = 60.0),
        m("os cantos", 1..=1, |p| p.imagem.clips[0].cantos = 70.0),
        m("uma palavra das legendas", 1..=1, |p| p.legendas.textos.push(crate::projecto::TextoCorrigido { bruto_id: "b".into(), inicio_ms: 400, ouvido: "p1".into(), texto: "Verniz".into() })),
        m("o estilo das legendas", 3..=3, |p| p.legendas.estilo.cor = "#FF0000".into()),
        m("onde a música começa", 1..=1, move |p| da_musica(p, |m| m.inicio_no_ficheiro_ms = 250)),
        m("o volume da música", 0..=0, move |p| da_musica(p, |m| m.volume_db -= 6.0)),
        m("quanto a câmara anda", 1..=1, |p| p.imagem.clips[1].movimento.as_mut().unwrap().quanto = 1.15),
        m("a parte que se vê", 1..=1, |p| p.imagem.clips[1].movimento.as_mut().unwrap().foco = [0.7, 0.3]),
        m("o que a IA viu", 1..=1, |p| p.ia.planos = vec![crate::projecto::ia::PlanoVisto { bruto_id: "b".into(), inicio_ms: 4000, fim_ms: 5600, foco: Some([0.1, 0.1, 0.8, 0.8]), ..Default::default() }]),
        m("o efeito às batidas", 1..=1, |p| p.imagem.clips[2].camadas[0].pulsar = 35.0),
        m("sem a marca", 3..=3, |p| p.motion.marca = None),
        m("sem o título", 1..=1, |p| p.motion.abertura.ligado = false),
        m("um fecho mais comprido", 1..=1, |p| p.motion.fecho.duracao_ms = 1600),
        m("sem o som solto", 0..=0, |p| p.sons.clear()),
        m("o volume da voz", 0..=0, |p| p.som.voz_db = 4.0),
        m("as imagens por segundo", 3..=3, |p| p.destino.fps = 30.0),
        // Os títulos desenham-se para cada medida: estes já não serviam.
        m("as medidas", 3..=3, |p| { (p.destino.largura, p.destino.altura) = (180, 320); (p.motion.abertura.ligado, p.motion.fecho.ligado, p.motion.marca) = (false, false, None); }),
        // Dez segundos: já só são dois blocos, e tudo o que vinha a seguir mudou de sítio.
        m("menos um plano no princípio", 2..=2, |p| { let c = &mut p.linha_do_tempo.faixas[0].clips; let d = c.remove(0).duracao_ms(); c.iter_mut().for_each(|c| c.posicao_ms -= d); }),
    ]
}

/// Para cada mudança, com tudo o que já se fez guardado, sai o mesmo que a começar do zero, ao bit; e só se refaz o que ela toca.
#[test]
fn nunca_sai_um_plano_velho() {
    let d = pasta("so-o-que-mudou");
    let Some(p) = peca(&d) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
    let nao = AtomicBool::new(false);
    let fazer = |p: &Projecto, nome: &str, sons: &Path| {
        let f = d.join(format!("{nome}.mp4"));
        let r = exportar_com(p, &f, &d.join(format!("tmp-{nome}")), sons, None, &nao, &|_| {}).unwrap();
        assert_eq!(r.aviso, None);
        (md5(&f), r.partes, r.refeitas, r.volume_original_lufs)
    };
    let cheia = d.join("cheia");
    let primeira = fazer(&p, "base", &cheia);
    assert_eq!((primeira.1, primeira.2), (4, 4), "três blocos e o som");
    assert_eq!(primeira.0.lines().filter(|l| !l.starts_with('#')).count(), 2, "imagem e som: {}", primeira.0);

    // Nada mudou, ou mudou o que não se vê nem se ouve: o clique inteiro acaba com a IA a ver o vídeo, e a capa escolhe-se depois.
    let mut q = p.clone();
    (q.revisao, q.gravado_em) = (77, "2026-12-26T10:00:00Z".into());
    q.capa = Some(serde_json::from_value(json!({ "tempo_ms": 500, "titulo": "Olá" })).unwrap());
    q.ia.visto = Some(serde_json::from_value(json!({ "estado": "bom", "visto_em": "x" })).unwrap());
    let outra = fazer(&q, "igual", &cheia);
    assert_eq!((outra.0, outra.1, outra.2, outra.3), (primeira.0.clone(), 4, 0, None));

    // A gravar o título outra vez com os mesmos desenhos, também não.
    let t = std::fs::read(d.join("cartao.png")).unwrap();
    std::fs::write(d.join("cartao.png"), t).unwrap();
    assert_eq!(fazer(&p, "titulo", &cheia).2, 0);

    let mudancas = mudancas();
    let proxima = std::sync::atomic::AtomicUsize::new(0);
    std::thread::scope(|s| {
        for fio in 0..4 {
            let (mudancas, proxima, fazer, p, d, cheia, base) = (&mudancas, &proxima, &fazer, &p, &d, &cheia, &primeira.0);
            s.spawn(move || {
                // Cada fio tem a sua pasta, que vai enchendo com as partes de todas as mudanças que lhe calham.
                let minha = d.join(format!("cheia-{fio}"));
                copiar(cheia, &minha);
                while let Some((nome, blocos, mudar)) = mudancas.get(proxima.fetch_add(1, Ordering::Relaxed)) {
                    let mut q = p.clone();
                    mudar(&mut q);
                    let com = fazer(&q, &format!("com-{fio}"), &minha);
                    let sem = fazer(&q, &format!("sem-{fio}"), &d.join(format!("vazia-{}", crate::projecto::novo_id())));
                    assert_eq!(&com.0, &sem.0, "{nome}: com partes guardadas saiu outro vídeo");
                    assert_ne!(&com.0, base, "{nome}: não mudou nada, e o teste não prova");
                    let da_imagem = com.2 - 1;
                    assert!(blocos.contains(&da_imagem), "{nome}: refez {da_imagem} blocos de {}", com.1 - 1);
                }
            });
        }
    });
    std::fs::remove_dir_all(d).unwrap();
}

fn copiar(de: &Path, para: &Path) {
    std::fs::create_dir_all(para).unwrap();
    for e in std::fs::read_dir(de).unwrap().flatten() {
        let f = para.join(e.file_name());
        if e.path().is_dir() { copiar(&e.path(), &f) } else { std::fs::copy(e.path(), f).map(|_| ()).unwrap() }
    }
}

/// Uma legenda que acaba e outra que começa no ms da junta de dois blocos vêem-se nas mesmas imagens que num ffmpeg só.
#[test]
fn as_legendas_na_junta_de_dois_blocos() {
    let d = pasta("junta");
    let Some(b) = bruto_de_teste(&d, 25, 12) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
    let mut p = novo("junta", None);
    (p.destino.largura, p.destino.altura) = (320, 180);
    p.brutos.push(b);
    p.linha_do_tempo.faixas[0].clips = [(0, 2617), (2617, 5231), (5231, 8003)].iter().enumerate()
        .map(|(i, &(de, ate))| Clip { id: format!("c{i}"), bruto_id: "b".into(), entrada_ms: de + 700, saida_ms: ate + 700, posicao_ms: de, velocidade: 1.0, cor: None, camara: None, por_cima: None }).collect();
    let legenda = |inicio_ms: i64, fim_ms: i64, texto: &str| BlocoLegenda { inicio_ms, fim_ms, texto: texto.into(), palavras: vec![] };
    for fps in [25.0, 30000.0 / 1001.0, 30.0] {
        p.destino.fps = fps;
        for (acaba, comeca) in [(5231, 5231), (5211, 5251)] {
            p.legendas.blocos = vec![legenda(4000, acaba, "ANTES"), legenda(comeca, 6500, "DEPOIS")];
            let v = [false, true].map(|em_blocos| {
                let f = d.join("x.mp4");
                exportar_assim(&p, &f, &d.join("tmp"), &d.join("sons"), None, &AtomicBool::new(false), &|_| {}, em_blocos).unwrap();
                cinzentos(&f)
            });
            assert_eq!(v[0].len(), v[1].len());
            let pior = v[0].iter().zip(&v[1]).map(|(a, b)| a.iter().zip(b).map(|(x, y)| f64::from(x.abs_diff(*y))).sum::<f64>() / a.len() as f64).fold(0.0, f64::max);
            assert!(pior < 1.0, "a {fps:.2}, {acaba}/{comeca}: há uma imagem diferente ({pior:.2})");
        }
    }
    std::fs::remove_dir_all(d).unwrap();
}

/// Um bruto que só chegou a meio (uma cópia interrompida, o disco que falhou): o ffmpeg diz sempre que correu bem. Avisa-se, não se
/// guarda o que saiu mal, e com o ficheiro bom o vídeo sai certo.
#[test]
fn o_que_se_leu_mal_nao_fica_guardado() {
    let d = pasta("mal-lido");
    let Some(mut b) = bruto_de_teste(&d, 25, 12) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
    let (inteiro, cortado) = (d.join("inteiro.mp4"), d.join("cortado.mp4"));
    // Com o índice no princípio, que é como fica legível um ficheiro cortado, e imagens-chave de segundo a segundo.
    ff(&["-i", &b.original.caminho, "-c:v", "libx264", "-g", "25", "-c:a", "copy", "-movflags", "+faststart", inteiro.to_str().unwrap()]);
    let bytes = std::fs::read(&inteiro).unwrap();
    std::fs::write(&cortado, &bytes[..bytes.len() / 2]).unwrap();
    b.original.caminho = cortado.to_string_lossy().into();
    let mut p = novo("mal lido", None);
    (p.destino.largura, p.destino.altura, p.destino.fps) = (320, 180, 25.0);
    p.brutos.push(b);
    // Até onde é que o ficheiro cortado se lê.
    let o = std::process::Command::new("ffmpeg").args(["-v", "error", "-stats", "-i"]).arg(&cortado).args(["-map", "0:v", "-f", "null", "-"]).output().unwrap();
    let dito = String::from_utf8_lossy(&o.stderr).into_owned();
    let lidas: i64 = dito.rsplit("frame=").next().and_then(|t| t.split_whitespace().next()).and_then(|t| t.parse().ok()).unwrap();
    let acaba = lidas * 40;
    assert!((3_000..9_000).contains(&acaba), "{acaba}");
    let clip = |i: usize, de: i64, posicao_ms: i64| Clip { id: format!("c{i}"), bruto_id: "b".into(), entrada_ms: de, saida_ms: de + 1500, posicao_ms, velocidade: 1.0, cor: None, camara: None, por_cima: None };
    let (nao, sons, f) = (AtomicBool::new(false), d.join("sons"), d.join("x.mp4"));
    let fazer = |p: &Projecto, sons: &Path| exportar_com(p, &f, &d.join("tmp"), sons, None, &nao, &|_| {});
    let guardados = || -> Vec<String> {
        let pastas = std::fs::read_dir(sons.join(blocos::PASTA)).unwrap().flatten();
        pastas.flat_map(|x| std::fs::read_dir(x.path()).unwrap().flatten()).map(|x| x.file_name().to_string_lossy().into_owned()).filter(|n| n.ends_with(".mp4")).collect()
    };

    // Um plano bom, e outro que apanha o fim do que há: o vídeo sai, com o aviso, e só se guarda o bloco bom.
    p.linha_do_tempo.faixas[0].clips = (0..4).map(|i| clip(i, 200, i as i64 * 1500)).chain([clip(4, acaba - 700, 6000)]).collect();
    let r = fazer(&p, &sons).unwrap();
    let aviso = r.aviso.unwrap();
    assert!(aviso.contains("bruto.mp4") && aviso.contains("imagens paradas"), "{aviso}");
    assert!(r.feito_por.contains("não guardei"), "{}", r.feito_por);
    assert_eq!((r.partes, r.refeitas, guardados().len()), (3, 3, 1), "{:?}", guardados());
    assert_eq!(fazer(&p, &sons).unwrap().refeitas, 2, "o que se leu mal faz-se outra vez");

    // Um plano todo depois do fim: não sai imagem nenhuma, e o ffmpeg não diz nada. Não há vídeo.
    let mut q = p.clone();
    q.linha_do_tempo.faixas[0].clips[4] = clip(4, 10_000, 6000);
    let e = fazer(&q, &sons).unwrap_err();
    assert!(e.contains("bruto.mp4") && e.contains("faltam"), "{e}");
    assert_eq!(guardados().len(), 1);

    // O mesmo nome, já inteiro: sai o que tinha de sair.
    std::fs::write(&cortado, &bytes).unwrap();
    let r = fazer(&q, &sons).unwrap();
    assert_eq!(r.aviso, None);
    let com = md5(&f);
    fazer(&q, &d.join("vazia")).unwrap();
    assert_eq!(com, md5(&f));
    std::fs::remove_dir_all(d).unwrap();
}

/// «Era para se ouvir»: a escolha fica nas legendas, e a exportação tem de a respeitar mesmo com o som de antes guardado.
#[test]
fn a_voz_que_se_quis_ouvir_ouve_se() {
    let d = pasta("ouvir");
    let Some(b) = bruto_de_teste(&d, 25, 12) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
    let mut p = novo("ouvir", None);
    (p.destino.largura, p.destino.altura, p.destino.fps) = (320, 180, 25.0);
    p.brutos.push(b);
    p.linha_do_tempo.faixas[0].clips = vec![Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 3000, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
    p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), motor: "t".into(),
        palavras: (0..3).map(|i| Palavra { texto: format!("p{i}"), inicio_ms: 300 + i * 500, fim_ms: 700 + i * 500, confianca: None }).collect(), ..Default::default() });
    p.objectivo.codigo = "evento".into();
    p.ia.percebido = Some(serde_json::from_value(json!({ "brutos": [{ "bruto_id": "b", "como": "ambiente" }] })).unwrap());
    let m = d.join("m.wav");
    ff(&["-f", "lavfi", "-i", "sine=f=5000:r=48000:d=20", m.to_str().unwrap()]);
    musica::definir(&mut p, Some(musica::ler(&m).unwrap()));
    assert!(legendas::calados(&p).contains("c"));
    // O tom do bruto é de 300 Hz e a música de 5000: o que sobra em baixo é a voz.
    let voz = |p: &Projecto| {
        let f = d.join("x.mp4");
        exportar_com(p, &f, &d.join("tmp"), &d.join("sons"), None, &AtomicBool::new(false), &|_| {}).unwrap();
        let baixo = d.join("baixo.wav");
        ff(&["-i", f.to_str().unwrap(), "-af", "lowpass=f=800:p=2,lowpass=f=800:p=2,lowpass=f=800:p=2", "-ac", "1", "-ar", "48000", baixo.to_str().unwrap()]);
        super::super::som::testes::pcm(&baixo).iter().map(|x| x * x).sum::<f64>().sqrt()
    };
    let calada = voz(&p);
    p.legendas.textos = (0..3).map(|i| crate::projecto::TextoCorrigido { bruto_id: "b".into(), inicio_ms: 300 + i * 500, ouvido: format!("p{i}"), texto: format!("p{i}") }).collect();
    let ouvida = voz(&p);
    assert!(ouvida > calada * 20.0, "{calada:.3} → {ouvida:.3}");
    std::fs::remove_dir_all(d).unwrap();
}

fn com_o_indice_no_principio(b: &mut Bruto, nome: &Path) -> Vec<u8> {
    ff(&["-i", &b.original.caminho, "-c:v", "libx264", "-g", "25", "-c:a", "copy", "-movflags", "+faststart", nome.to_str().unwrap()]);
    b.original.caminho = nome.to_string_lossy().into();
    std::fs::read(nome).unwrap()
}

fn planos(quais: &[(i64, i64)]) -> Vec<Clip> {
    let mut posicao_ms = 0;
    quais.iter().enumerate().map(|(i, (de, ate))| {
        let c = Clip { id: format!("c{i}"), bruto_id: "b".into(), entrada_ms: *de, saida_ms: *ate, posicao_ms, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        posicao_ms += ate - de;
        c
    }).collect()
}

/// Falta um bloco a meio (alguém limpou a cache): o ffmpeg salta-o e diz que correu bem. Não pode sair um vídeo cortado.
#[test]
fn sem_um_dos_blocos_nao_ha_video() {
    let d = pasta("bloco-a-menos");
    let Some(b) = bruto_de_teste(&d, 25, 16) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
    let mut p = novo("x", None);
    (p.destino.largura, p.destino.altura, p.destino.fps) = (320, 180, 25.0);
    p.brutos.push(b);
    p.linha_do_tempo.faixas[0].clips = planos(&[(0, 5000), (5100, 10_100), (10_200, 14_200)]);
    let (nao, sons, f) = (AtomicBool::new(false), d.join("sons"), d.join("x.mp4"));
    assert_eq!(exportar_com(&p, &f, &d.join("tmp"), &sons, None, &nao, &|_| {}).unwrap().partes, 4);
    let feita = std::fs::read_dir(sons.join(blocos::PASTA)).unwrap().next().unwrap().unwrap().path();
    let lista = std::fs::read_to_string(feita.join(LISTA_DO_VIDEO)).unwrap();
    let ficheiros: Vec<&str> = lista.lines().filter_map(|l| l.strip_prefix("file ")).collect();
    let som = std::fs::read_dir(&feita).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).find(|n| n.starts_with(SOM_GUARDADO)).unwrap();
    let feito = Feito { pasta: feita.clone(), lido: String::new(), refeitas: 0, imagens: 350, comprido: false, queixas: vec![] };
    juntar(&feito, &som, &d.join("inteiro.mp4"), &nao).unwrap();
    std::fs::remove_file(feita.join(ficheiros[1])).unwrap();
    let e = juntar(&feito, &som, &d.join("cortado.mp4"), &nao).unwrap_err();
    assert!(e.contains(" de 350 imagens"), "{e}");
    assert!(!d.join("cortado.mp4").exists());
    std::fs::remove_dir_all(d).unwrap();
}

/// As imagens do ficheiro são a soma das dos blocos, em qualquer cadência: contar a mais recusava um vídeo bom.
#[test]
fn a_qualquer_cadencia_juntam_se_as_imagens_todas() {
    let d = pasta("cadencias");
    let Some(b) = bruto_de_teste(&d, 25, 12) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
    let mut p = novo("x", None);
    p.brutos.push(b);
    p.linha_do_tempo.faixas[0].clips = planos(&[(0, 5013), (5100, 10_107), (10_200, 11_250)]);
    for fps in [24_000.0 / 1001.0, 24.0, 30_000.0 / 1001.0, 30.0, 50.0, 60_000.0 / 1001.0, 60.0] {
        (p.destino.largura, p.destino.altura, p.destino.fps) = (320, 180, fps);
        let f = d.join("x.mp4");
        let r = exportar_com(&p, &f, &d.join("tmp"), &d.join("sons"), None, &AtomicBool::new(false), &|_| {}).unwrap_or_else(|e| panic!("{fps}: {e}"));
        let (quantas, devidas) = (imagens_no_ficheiro(&f).unwrap(), 11.07 * fps);
        assert!((quantas as f64 - devidas).abs() <= 2.0 && r.partes == 4, "{fps}: {quantas} de {devidas:.1}, {} partes", r.partes);
    }
    std::fs::remove_dir_all(d).unwrap();
}

/// Com a voz tratada, o som do bruto passa por um ficheiro da cache. Se se leu mal, esse está inteiro e a ele falta a voz: tem de se
/// dizer, e de se tentar outra vez.
#[test]
fn a_voz_tratada_que_se_leu_mal_volta_a_fazer_se() {
    let d = pasta("voz-mal-lida");
    let Some(mut b) = bruto_de_teste(&d, 25, 12) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
    let f = d.join("voz.mp4");
    let bytes = com_o_indice_no_principio(&mut b, &f);
    std::fs::write(&f, &bytes[..bytes.len() / 2]).unwrap();
    let mut p = novo("x", None);
    (p.destino.largura, p.destino.altura, p.destino.fps) = (320, 180, 25.0);
    p.som.voz = crate::projecto::Pista { eq: [3.0, 0.0, 0.0, 0.0], ..Default::default() };
    p.brutos.push(b);
    p.linha_do_tempo.faixas[0].clips = planos(&[(0, 2000)]);
    let sons = d.join("sons");
    let fazer = || exportar_com(&p, &d.join("x.mp4"), &d.join("tmp"), &sons, None, &AtomicBool::new(false), &|_| {}).unwrap();
    let nomes = |que: &str| std::fs::read_dir(&sons).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().contains(que)).count();
    let r = fazer();
    assert!(r.aviso.as_deref().is_some_and(|a| a.contains("o som")), "{:?} {}", r.aviso, r.feito_por);
    assert_eq!((r.refeitas, nomes("-mal.mp4")), (2, 1));
    assert_eq!(fazer().refeitas, 1, "a imagem está boa, e o som tenta-se outra vez");
    // O disco voltou.
    std::fs::write(&f, &bytes).unwrap();
    assert_eq!(fazer().aviso, None);
    assert_eq!((fazer().refeitas, nomes("-mal.mp4")), (0, 1), "o mal lido não se apaga: o visor pode estar a tocá-lo");
    std::fs::remove_dir_all(d).unwrap();
}

/// Com a câmara a mexer, o plano lê-se à parte, e no lugar dele vai um preto à espera: se não houver imagens, não pode ficar o preto.
#[test]
fn um_plano_com_movimento_sem_imagens_nao_sai_preto() {
    let d = pasta("movimento-sem-imagens");
    let Some(mut b) = bruto_de_teste(&d, 25, 12) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
    let f = d.join("curto.mp4");
    let bytes = com_o_indice_no_principio(&mut b, &f);
    std::fs::write(&f, &bytes[..bytes.len() / 2]).unwrap();
    let mut p = novo("x", None);
    (p.destino.largura, p.destino.altura, p.destino.fps) = (320, 180, 25.0);
    p.brutos.push(b);
    p.linha_do_tempo.faixas[0].clips = planos(&[(200, 1700), (10_000, 11_000)]);
    let mexer = |clip: &str| serde_json::from_value(json!({ "clip_id": clip, "movimento": { "tipo": "aproximar", "inicio_ms": 0, "fim_ms": 900, "quanto": 1.5, "foco": [0.5, 0.5] } })).unwrap();
    let fazer = |p: &Projecto| exportar_com(p, &d.join("x.mp4"), &d.join("tmp"), &d.join("sons"), None, &AtomicBool::new(false), &|_| {});
    p.imagem.clips = vec![mexer("c1")];
    let e = fazer(&p).unwrap_err();
    assert!(e.contains("bruto.mp4 leu-se mal: faltam imagens"), "{e}");
    // O outro, que se lê, faz-se.
    p.linha_do_tempo.faixas[0].clips.pop();
    p.imagem.clips = vec![mexer("c0")];
    fazer(&p).unwrap();
    std::fs::remove_dir_all(d).unwrap();
}

#[test]
#[ignore]
fn ensaio_windows() {
    let d = pasta("ensaio");
    let p = peca(&d).unwrap();
    println!("codificador {} fios {:?}", codificador(), std::thread::available_parallelism());
    let saida = |a: &[&str]| { let o = std::process::Command::new("ffmpeg").args(["-v", "error"]).args(a).output().unwrap(); print!("{}", String::from_utf8_lossy(&o.stderr)); String::from_utf8_lossy(&o.stdout).into_owned() };
    let imagens = |f: &Path| saida(&["-i", f.to_str().unwrap(), "-map", "0:v:0", "-f", "framemd5", "-"]).lines().filter(|l| !l.starts_with('#')).map(|l| l.rsplit(',').next().unwrap().trim().to_string()).collect::<Vec<_>>();
    let quatro = |f: &(dyn Fn(usize) + Sync)| std::thread::scope(|s| { for i in 0..4 { s.spawn(move || for k in 0..3 { f(i * 3 + k) }); } });
    let bruto = d.join("bruto.mp4");
    let b = bruto.to_str().unwrap();
    // 1. Ler. 2. Ler e passar por filtros. 3. Gravar.
    let ver = |nome: &str, v: Vec<Vec<String>>| {
        let maus: Vec<_> = v.iter().enumerate().filter(|(_, x)| **x != v[0]).map(|(i, x)| (i, x.iter().zip(&v[0]).enumerate().filter(|(_, (a, b))| a != b).map(|(n, _)| n).collect::<Vec<_>>())).collect();
        println!("== {nome}: {} de {} diferentes; {} imagens; {:?}", maus.len(), v.len(), v[0].len(), maus.iter().map(|(i, m)| (*i, m.len(), m.first().copied(), m.last().copied())).collect::<Vec<_>>());
    };
    let varias = |nome: &str, f: &(dyn Fn(usize) -> Vec<String> + Sync)| {
        let v = std::sync::Mutex::new(vec![vec![]; 12]);
        quatro(&|i| { let r = f(i); v.lock().unwrap()[i] = r; });
        ver(nome, v.into_inner().unwrap());
    };
    let quadros = |a: &[&str]| saida(a).lines().filter(|l| !l.starts_with('#')).map(|l| l.rsplit(',').next().unwrap().trim().to_string()).collect::<Vec<_>>();
    varias("ler", &|_| quadros(&["-i", b, "-map", "0:v", "-f", "framemd5", "-"]));
    varias("ler a partir dos 7 s", &|_| quadros(&["-ss", "7", "-t", "5", "-i", b, "-map", "0:v", "-f", "framemd5", "-"]));
    varias("medida", &|_| quadros(&["-i", b, "-map", "0:v", "-vf", "scale=320:180", "-f", "framemd5", "-"]));
    varias("medida lanczos rgb", &|_| quadros(&["-i", b, "-map", "0:v", "-vf", "scale=320:180:flags=lanczos,format=gbrp", "-f", "framemd5", "-"]));
    // De RGB para o vídeo, como no fim do motor da imagem: de um ficheiro, por um cano, e com as contas de várias maneiras.
    let raw = d.join("x.rgb");
    saida(&["-y", "-i", b, "-vf", "scale=320:180,noise=alls=12:allf=t:all_seed=4", "-pix_fmt", "gbrp", "-f", "rawvideo", raw.to_str().unwrap()]);
    let entra = ["-f", "rawvideo", "-pix_fmt", "gbrp", "-video_size", "320x180", "-framerate", "25", "-i"];
    let bt = "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p";
    for (nome, antes, filtro) in [("rgb para video", vec![], bt.to_string()), ("rgb para video, filtros com 1 fio", vec!["-filter_threads", "1"], bt.to_string()), ("rgb para video exacto", vec![], bt.replace("scale=", "scale=flags=bicubic+accurate_rnd+bitexact:")),
        ("com legendas", vec![], format!("{bt},drawbox=x=20:y=20:w=60:h=30:c=red@0.5:t=fill"))] {
        varias(nome, &|_| {
            let mut a = antes.clone();
            a.extend(entra);
            a.extend([raw.to_str().unwrap(), "-vf", &filtro, "-f", "framemd5", "-"]);
            quadros(&a)
        });
        varias(&format!("{nome}, pelo cano"), &|_| {
            let mut a = vec!["-v", "error"];
            a.extend(antes.clone());
            a.extend(entra);
            a.extend(["pipe:0", "-vf", &filtro, "-f", "framemd5", "-"]);
            let o = std::process::Command::new("ffmpeg").args(&a).stdin(std::fs::File::open(&raw).unwrap()).output().unwrap();
            String::from_utf8_lossy(&o.stdout).lines().filter(|l| !l.starts_with('#')).map(|l| l.rsplit(',').next().unwrap().trim().to_string()).collect()
        });
    }
    type Muda = Box<dyn Fn(&mut Projecto) + Sync>;
    let sem_motor = |p: &mut Projecto| { p.imagem.clips.clear(); p.imagem.acabamento = None; p.imagem.transicoes.clear(); };
    let sem_titulos = |p: &mut Projecto| { p.motion.abertura.ligado = false; p.motion.fecho.ligado = false; p.motion.marca = None; };
    let sem_legendas = |p: &mut Projecto| p.legendas.estilo.ligadas = false;
    let casos: Vec<(&str, Muda)> = vec![
        ("tudo", Box::new(|_| {})),
        ("sem motor", Box::new(sem_motor)),
        ("sem titulos", Box::new(sem_titulos)),
        ("sem legendas", Box::new(sem_legendas)),
        ("so planos", Box::new(move |p| { sem_motor(p); sem_titulos(p); sem_legendas(p); })),
        ("so motor", Box::new(move |p| { sem_titulos(p); sem_legendas(p); })),
        ("sem grao", Box::new(|p| p.imagem.acabamento = None)),
        ("sem transicao", Box::new(|p| p.imagem.transicoes.clear())),
        ("sem camara", Box::new(|p| { p.imagem.clips.remove(1); })),
    ];
    for (nome, muda) in &casos {
        let mut q = p.clone();
        muda(&mut q);
        varias(nome, &|i| {
            let f = d.join(format!("v{i}.mp4"));
            let r = exportar_com(&q, &f, &d.join(format!("tmp-{i}")), &d.join(format!("sons-{}-{i}", nome.replace(' ', "-"))), None, &AtomicBool::new(false), &|_| {}).unwrap();
            if r.aviso.is_some() { println!("{:?}", r.aviso); }
            imagens(&f)
        });
        // Onde começa: no que entra no motor, no que sai dele, ou só depois.
        let notas: Vec<std::collections::BTreeMap<(usize, usize, String), String>> = (0..12).map(|i| {
            let f = d.join(format!("nota-tmp-{i}.txt"));
            let t = std::fs::read_to_string(&f).unwrap_or_default();
            let _ = std::fs::remove_file(&f);
            let mut blocos: Vec<&str> = vec![];
            t.lines().map(|l| {
                let v: Vec<&str> = l.splitn(4, ' ').collect();
                let k = blocos.iter().position(|b| *b == v[0]).unwrap_or_else(|| { blocos.push(v[0]); blocos.len() - 1 });
                ((k, v[1].parse().unwrap(), v[2].to_string()), v[3].to_string())
            }).collect()
        }).collect();
        for i in 1..12 {
            for que in ["entra", "sai"] {
                let maus: Vec<_> = notas[i].iter().filter(|(k, v)| k.2 == que && notas[0].get(*k) != Some(*v)).map(|(k, _)| (k.0, k.1)).collect();
                if !maus.is_empty() { println!("   nota {i} {que}: {} de {} diferentes, primeiras {:?}", maus.len(), notas[i].len() / 2, &maus[..maus.len().min(12)]); }
            }
        }
        // Quanto é a diferença, na pior imagem de cada um.
        for i in 1..12 {
            let o = saida(&["-i", d.join("v0.mp4").to_str().unwrap(), "-i", d.join(format!("v{i}.mp4")).to_str().unwrap(), "-lavfi", "[0:v][1:v]psnr=stats_file=-", "-f", "null", "-"]);
            let mut piores: Vec<(f64, &str)> = o.lines().filter_map(|l| Some((l.split("mse_avg:").nth(1)?.split(' ').next()?.parse().ok()?, l))).filter(|x: &(f64, &str)| x.0 > 0.0).collect();
            piores.sort_by(|a, b| b.0.total_cmp(&a.0));
            if let Some(x) = piores.first() { println!("   v{i}: {} imagens, a pior: {}", piores.len(), x.1); }
        }
    }
}
