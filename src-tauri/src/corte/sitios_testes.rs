use super::*;
use crate::projecto::{novo, novo_id, Clip, Media, Musica, Original};

fn pasta() -> PathBuf {
    let p = std::env::temp_dir().join(format!("hn-sitios-{}", novo_id()));
    std::fs::create_dir_all(&p).unwrap();
    p
}
fn escrever(f: &Path, conteudo: &[u8], data_s: u64) {
    std::fs::create_dir_all(f.parent().unwrap()).unwrap();
    std::fs::write(f, conteudo).unwrap();
    std::fs::OpenOptions::new().append(true).open(f).unwrap().set_modified(std::time::UNIX_EPOCH + Duration::from_secs(data_s)).unwrap();
}
const DATA: u64 = 1_790_000_000;

/// Um bruto importado de `de`, que já lá não está; `f` é o mesmo ficheiro, noutro sítio.
fn bruto(de: &str, f: &Path, resumo: bool) -> Bruto {
    let data = chrono::DateTime::from_timestamp(DATA as i64, 0).unwrap().to_rfc3339();
    Bruto {
        id: novo_id(),
        nome: nome_de(de).into(),
        original: Original {
            caminho: de.into(),
            disco: None,
            tamanho_bytes: std::fs::metadata(f).unwrap().len(),
            modificado_em: Some(data),
            resumo: resumo.then(|| guardado::chave(f).unwrap()),
        },
        comprimido: None,
        media: Media { duracao_ms: 1000, largura: Some(320), altura: Some(240), ..Default::default() },
        claquete: None,
        ruido_da_sala: None,
    }
}
fn projecto(brutos: Vec<Bruto>) -> Projecto {
    Projecto { brutos, ..novo("t", None) }
}
/// Um caminho que não existe, diferente em cada teste: o livro é o mesmo para todos.
fn antigo(nome: &str) -> String {
    format!("/disco-que-nao-ha/{}/{nome}", novo_id())
}

#[test]
fn os_sitios_obvios_por_ordem() {
    let m = |a: &str, b: &str| mudanca(a, b).map(|(a, b)| format!("{a} → {b}"));
    assert_eq!(m(r"D:\aula\C1.MP4", r"E:\aula\C1.MP4").as_deref(), Some("D: → E:"));
    assert_eq!(m(r"D:\aula\dia 1\C1.MP4", r"D:\arquivo\Dia 1\C1.MP4").as_deref(), Some(r"D:\aula → D:\arquivo"));
    assert_eq!(m(r"D:\C1.MP4", "/Volumes/DAVI/C1.MP4").as_deref(), Some("D: → /Volumes/DAVI"));
    assert_eq!(m(r"D:\C1.MP4", r"D:\C2.MP4"), None);
    let x = (r"D:\aula".to_string(), r"E:\novo".to_string());
    assert_eq!(mudado(r"D:\Aula\dia\C1.MP4", &x).as_deref(), Some(r"E:\novo\dia\C1.MP4"));
    assert_eq!(mudado(r"D:\aulas\C1.MP4", &x), None, "outra pasta que começa igual");

    let ao_pe = Path::new("/pecas").join("C1.MP4").to_string_lossy().into_owned(); // no Windows a barra é a outra
    let v = candidatos(r"D:\aula\C1.MP4", &["D:".into(), "E:".into(), "F:".into()], &[x, ("D:".into(), "f:".into())], Path::new("/pecas"));
    assert_eq!(v, [r"E:\novo\C1.MP4", r"f:\aula\C1.MP4", r"E:\aula\C1.MP4", &ao_pe], "nem o próprio, nem o mesmo duas vezes");
    assert_eq!(candidatos(r"\\nas\brutos\C1.MP4", &["E:".into()], &[], Path::new("/pecas")), [ao_pe], "a pasta de rede não tem letra");
    assert_eq!((disco_de(r"\\NAS\Brutos\a\C1.MP4"), disco_de(r"D:\a\C1.MP4")), (r"\\nas\brutos".into(), "d:".into()));
}

#[test]
fn ao_pe_do_projecto_acha_se_sozinho() {
    let p = pasta();
    escrever(&p.join("C0001.MP4"), b"um video", DATA);
    escrever(&p.join("C0002.MP4"), b"OUTRO vi", DATA); // o mesmo tamanho e a mesma data
    let (de, de2) = (antigo("C0001.MP4"), antigo("C0002.MP4"));
    let mut outro = bruto(&de2, &p.join("C0002.MP4"), true);
    outro.original.resumo = Some("0123456789abcdef".into());
    let x = projecto(vec![bruto(&de, &p.join("C0001.MP4"), true), outro]);
    let r = procurar(&x, &p.join("peca.hnestudio"), None).unwrap();
    assert_eq!(r.fontes.iter().map(|x| x.de).collect::<Vec<_>>(), ["original", "nenhuma"], "o segundo tem outro conteúdo");
    assert_eq!((r.ligados, r.em_duvida.len(), r.parou), (1, 0, false));
    assert_eq!(arquivo::fonte(&x.brutos[0]), Ok(arquivo::Fonte::Original(p.join("C0001.MP4"))));
    assert_eq!(x.brutos[0].original.caminho, de, "o projecto não muda");
    // O que se achou desapareceu: volta a faltar.
    std::fs::remove_file(p.join("C0001.MP4")).unwrap();
    assert!(arquivo::fonte(&x.brutos[0]).is_err());
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn sem_resumo_vale_o_nome_e_a_data() {
    let p = pasta();
    let f = p.join("cartao/PRIVATE/M4ROOT/CLIP/C0001.MP4");
    escrever(&f, b"um video", DATA + 3600); // a hora de verão num disco exFAT
    let x = projecto(vec![bruto(&antigo("c0001.mp4"), &f, false)]);
    assert_eq!(procurar(&x, &p.join("a.hnestudio"), None).unwrap().ligados, 0, "não está num sítio óbvio");
    assert_eq!(procurar(&x, &p.join("a.hnestudio"), Some(&p)).unwrap().ligados, 1);

    // Com outra data não chega o tamanho e o nome: este ficheiro nem é um vídeo.
    escrever(&f, b"um video", DATA + 86_400);
    let x = projecto(vec![bruto(&antigo("C0001.MP4"), &f, false)]);
    assert_eq!(procurar(&x, &p.join("a.hnestudio"), Some(&p)).unwrap().ligados, 0);
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn dois_que_servem_e_sao_diferentes_nao_se_escolhe() {
    let p = pasta();
    escrever(&p.join("cartao A/C0001.MP4"), b"um video", DATA);
    escrever(&p.join("cartao B/C0001.MP4"), b"UM VIDEO", DATA);
    let mut x = projecto(vec![bruto(&antigo("C0001.MP4"), &p.join("cartao A/C0001.MP4"), false)]);
    let r = procurar(&x, &p.join("a.hnestudio"), Some(&p)).unwrap();
    assert_eq!((r.ligados, r.em_duvida, r.fontes[0].de), (0, vec!["C0001.MP4".to_string()], "nenhuma"));
    // Com o resumo sabe-se qual é.
    x.brutos[0].original.resumo = Some(guardado::chave(&p.join("cartao B/C0001.MP4")).unwrap());
    assert_eq!(procurar(&x, &p.join("a.hnestudio"), Some(&p)).unwrap().ligados, 1);
    assert_eq!(arquivo::original(&x.brutos[0]), p.join("cartao B/C0001.MP4"));
    // Duas cópias do mesmo não são dúvida.
    escrever(&p.join("cartao B/C0001.MP4"), b"um video", DATA);
    let y = projecto(vec![bruto(&antigo("C0001.MP4"), &p.join("cartao A/C0001.MP4"), false)]);
    assert_eq!(procurar(&y, &p.join("a.hnestudio"), Some(&p)).unwrap().ligados, 1);
    std::fs::remove_dir_all(p).unwrap();
}

fn ffmpeg(args: &[&str], f: &Path) {
    let r = std::process::Command::new("ffmpeg").args(["-v", "error", "-y"]).args(args).arg(f).output().unwrap();
    assert!(r.status.success(), "{}", String::from_utf8_lossy(&r.stderr));
}

#[test]
fn a_mao_aceita_um_video_com_outra_data_mas_nunca_so_som() {
    let p = pasta();
    let (v, s) = (p.join("C0001.MP4"), p.join("ZOOM0001.WAV"));
    ffmpeg(&["-f", "lavfi", "-i", "testsrc2=size=320x240:rate=25:d=1", "-pix_fmt", "yuv420p"], &v);
    ffmpeg(&["-f", "lavfi", "-i", "sine=f=300:d=1"], &s);
    let som = Bruto { media: sondar::sondar(&s).unwrap(), ..bruto(&antigo("ZOOM0001.WAV"), &s, false) };
    let x = projecto(vec![bruto(&antigo("C0001.MP4"), &v, false), som]);
    assert_eq!(procurar(&x, &p.join("a.hnestudio"), None).unwrap().ligados, 0, "sozinha não: a data é outra");
    let r = procurar(&x, &p.join("a.hnestudio"), Some(&p)).unwrap();
    assert_eq!(r.fontes.iter().map(|x| x.de).collect::<Vec<_>>(), ["original", "nenhuma"]);
    std::fs::remove_dir_all(p).unwrap();
}

/// A cópia leve, as camadas e o som tratado têm esta chave no nome: mudar de disco não os pode deitar fora.
#[test]
fn mudar_de_disco_nao_refaz_as_copias() {
    let p = pasta();
    let (antes, depois) = (p.join("d/C0001.MP4"), p.join("e/C0001.MP4"));
    escrever(&antes, b"um video", DATA);
    let b = bruto(&antes.to_string_lossy(), &antes, true);
    let chave = |b: &Bruto| super::super::copias::chave_do_bruto(b);
    let (k, _) = chave(&b);
    escrever(&depois, b"um video", DATA);
    std::fs::remove_file(&antes).unwrap();
    assert_eq!(chave(&b), (k.clone(), false));
    let x = projecto(vec![b]);
    assert_eq!(procurar(&x, &depois, None).unwrap().ligados, 1);
    assert_eq!(chave(&x.brutos[0]), (k, true));
    // Copiado sem guardar a data: as cópias fazem-se uma vez, e com o disco desligado continuam a servir.
    escrever(&depois, b"um video", DATA + 500);
    ligar(&[(x.brutos[0].original.caminho.clone(), depois.clone())]).unwrap();
    let (k, _) = chave(&x.brutos[0]);
    std::fs::remove_file(&depois).unwrap();
    assert_eq!(chave(&x.brutos[0]), (k, false));
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn outro_video_no_mesmo_caminho_nao_se_usa() {
    let p = pasta();
    let f = p.join("C0001.MP4");
    escrever(&f, b"um video", DATA);
    let mut b = bruto(&f.to_string_lossy(), &f, true);
    escrever(&f, b"o cartao de hoje", DATA);
    let e = arquivo::fonte(&b).unwrap_err();
    assert!(e.contains("outro vídeo com o mesmo nome"), "{e}");
    assert!(arquivo::estado_das_fontes(&projecto(vec![b.clone()]))[0].trocado);
    // Um projecto antigo sem tamanho não acusa nada.
    b.original.tamanho_bytes = 0;
    assert!(arquivo::fonte(&b).is_ok());
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn a_musica_que_mudou_de_disco_ouve_se() {
    let p = pasta();
    std::fs::create_dir_all(p.join("a")).unwrap();
    ffmpeg(&["-f", "lavfi", "-i", "sine=f=300:d=2"], &p.join("a/Leve.wav"));
    ffmpeg(&["-f", "lavfi", "-i", "sine=f=300:d=3"], &p.join("Leve.wav")); // outra música com o mesmo nome
    let de = antigo("Leve.wav");
    let m = Musica { caminho: de.clone(), ..super::super::musica::ler(&p.join("a/Leve.wav")).unwrap() };
    let mut x = projecto(vec![]);
    super::super::musica::definir(&mut x, Some(m.clone()));
    let r = procurar(&x, &p.join("a.hnestudio"), None).unwrap();
    assert_eq!((r.ligados, r.sons_em_falta), (0, vec![de.clone()]));
    assert!(!super::super::musica::problemas(&m).is_empty());
    let r = procurar(&x, &p.join("a.hnestudio"), Some(&p)).unwrap();
    assert_eq!((r.ligados, r.sons_em_falta.len()), (1, 0));
    assert!(super::super::musica::problemas(&m).is_empty());
    assert_eq!(do_som(&de), p.join("a/Leve.wav"));
    assert_eq!(super::super::musica::ler(Path::new(&de)).unwrap().caminho, de, "o nome no projecto continua a ser o mesmo");
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn um_disco_que_nao_responde_nao_prende_os_outros() {
    let a = |c: &str, ms: u64| (c.to_string(), ms);
    let ver = |v, prazo: fn(&str) -> Duration| {
        a_cada_disco(v, prazo, |ms: u64| {
            std::thread::sleep(Duration::from_millis(ms));
            ms
        })
    };
    let curto = |_: &str| Duration::from_millis(300);
    assert_eq!(ver(vec![a("d:/x", 900), a("e:/x", 0), a("e:/y", 0)], curto), [None, Some(0), Some(0)]);
    // Lento, mas a responder: conta desde a última resposta.
    assert_eq!(ver(vec![a("d:/x", 200), a("d:/y", 200), a("d:/z", 200)], curto), [Some(200); 3]);
    // Um disco externo a acordar tem mais tempo do que um de rede.
    assert_eq!(ver(vec![a("d:/x", 600), a("//nas/x", 1500)], |d| Duration::from_millis(if d == "d:" { 1000 } else { 100 })), [Some(600), None]);
}

/// Exportar por cima do original apagava-o: a trava vale também para o sítio onde ele está agora.
#[test]
fn nao_se_exporta_por_cima_do_que_mudou_de_disco() {
    let p = pasta();
    let f = p.join("C0001.MP4");
    escrever(&f, b"um video", DATA);
    let mut x = projecto(vec![bruto(&antigo("C0001.MP4"), &f, true)]);
    x.brutos[0].media.cor.curva = Some("rec709".into());
    let bruto_id = x.brutos[0].id.clone();
    x.linha_do_tempo.faixas[0].clips = vec![Clip { id: "1".into(), bruto_id, entrada_ms: 0, saida_ms: 900, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
    assert_eq!(procurar(&x, &p.join("a.hnestudio"), None).unwrap().ligados, 1);
    let e = super::super::exportar::exportar(&x, &f, &p.join("tmp"), None, &std::sync::atomic::AtomicBool::new(false), &|_| {}).unwrap_err();
    assert!(e.contains("é o bruto C0001.MP4"), "{e}");
    assert_eq!(std::fs::read(&f).unwrap(), b"um video");
    std::fs::remove_dir_all(p).unwrap();
}

/// Escolher uma música que ficou no caminho de outra já ligada a outro sítio dava a antiga, sem uma palavra.
#[test]
fn a_musica_nova_no_caminho_de_uma_que_mudou_e_a_nova() {
    let p = pasta();
    let (velho, novo) = (p.join("d/Leve.wav"), p.join("e/Leve.wav"));
    escrever(&novo, b"a de antes", DATA);
    let c = velho.to_string_lossy().into_owned();
    ligar(&[(c.clone(), novo.clone())]).unwrap();
    e_este_agora(&velho).unwrap();
    assert_eq!(do_som(&c), novo, "ainda lá não está nada");
    escrever(&velho, b"outra", DATA);
    e_este_agora(&velho).unwrap();
    assert_eq!(do_som(&c), velho);
    // Um vídeo conhece-se também pelo tamanho: o que mudou continua no sítio dele.
    assert_eq!(de(&c, 10), Some(novo));
    std::fs::remove_dir_all(p).unwrap();
}

/// E a peça que já usava a antiga continua com a antiga: das duas com este caminho, é a que dura o mesmo.
#[test]
fn a_peca_de_antes_fica_com_a_musica_dela() {
    let p = pasta();
    let (velho, novo) = (p.join("d/Leve.wav"), p.join("e/Leve.wav"));
    let tom = |f: &Path, s: u32| {
        std::fs::create_dir_all(f.parent().unwrap()).unwrap();
        assert!(std::process::Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "lavfi", "-i", &format!("sine=d={s}")]).arg(f).status().unwrap().success());
    };
    tom(&novo, 3);
    let c = velho.to_string_lossy().into_owned();
    ligar(&[(c.clone(), novo.clone())]).unwrap();
    tom(&velho, 5);
    e_este_agora(&velho).unwrap();
    assert_eq!((deste_som(&c, 3000), deste_som(&c, 5000)), (novo.clone(), velho.clone()));
    // A que lá está é outra vez outra, sem ninguém o dizer: conta o que dura agora.
    tom(&velho, 7);
    assert_eq!((deste_som(&c, 3000), deste_som(&c, 7000)), (novo.clone(), velho));
    // O disco da antiga desligou-se: falta ela, e não se toca a outra.
    std::fs::remove_file(&novo).unwrap();
    assert_eq!(deste_som(&c, 3000), novo);
    std::fs::remove_dir_all(p).unwrap();
}

/// Com o NAS desligado, começar por ele gastava o tempo todo e não se chegava ao disco daqui.
#[test]
fn o_que_foi_para_um_disco_de_rede_ve_se_no_fim() {
    let p = pasta();
    let (na_rede, ao_pe) = (p.join("nas/C0001.MP4"), p.join("C0001.MP4"));
    escrever(&na_rede, b"um video", DATA);
    escrever(&ao_pe, b"um video", DATA);
    let c = antigo("C0001.MP4");
    let falta = [Falta::Bruto(Box::new(bruto(&c, &ao_pe, true)))];
    let mudou = vec![mudanca(&c, &na_rede.to_string_lossy()).unwrap()];
    let achar = |de_rede: &str| {
        let (dizer, ouvir) = mpsc::channel();
        nos_sitios_obvios(&falta, &[vec![], vec![de_rede.into()]], mudou.clone(), &p, &dizer);
        ouvir.try_recv().unwrap().unwrap().1
    };
    assert_eq!((achar("z:"), achar(&disco_de(&na_rede.to_string_lossy()))), (na_rede.clone(), ao_pe.clone()));
    // Achou-se tarde de mais: fica apontado para a próxima vez.
    let (dizer, _) = mpsc::channel(); // já ninguém ouve
    nos_sitios_obvios(&falta, &Default::default(), vec![], &p, &dizer);
    assert_eq!(de(&c, 8), Some(ao_pe));
    std::fs::remove_dir_all(p).unwrap();
}

/// Do que já se sabe que falta, vê-se se há cópia sem voltar ao disco dele: os nomes têm de ser os mesmos.
#[test]
fn a_copia_do_que_falta_acha_se_sem_ir_ao_disco_dele() {
    use super::super::copias::{ha_do_que_falta, ja_feita};
    let p = pasta();
    let f = p.join("C0001.MP4");
    escrever(&f, b"um video", DATA);
    for curva in ["rec709", "s-log3"] {
        let mut b = bruto(&antigo("C0001.MP4"), &f, true);
        b.media.cor.curva = Some(curva.into());
        assert!(!ha_do_que_falta(&p, &b) && ja_feita(&p, &b).is_none());
        let k = super::super::copias::chave_do_bruto(&b).0;
        std::fs::write(p.join(format!("{k}.mp4")), b"x").unwrap();
        assert!(ha_do_que_falta(&p, &b) && ja_feita(&p, &b).is_some(), "{curva}");
    }
    std::fs::remove_dir_all(p).unwrap();
}
