use super::*;
use crate::projecto::{novo, AudioInfo, Bruto, Clip, Media, Original, Palavra, Transcricao};

/// Dois brutos de 8 s com um tom cada um (300 e 900 Hz) e palavras onde se disser.
fn projecto(clips: &[(&str, i64, i64)], fala: &[(&str, &[(i64, i64)])]) -> Projecto {
    let mut p = novo("x", None);
    for id in ["a", "b"] {
        p.brutos.push(Bruto {
            id: id.into(), nome: id.into(),
            original: Original { caminho: id.into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, claquete: None, ruido_da_sala: None,
            media: Media { duracao_ms: 8000, audio: Some(AudioInfo::default()), ..Default::default() },
        });
        let palavras = fala.iter().filter(|x| x.0 == id).flat_map(|x| x.1).map(|(i, f)| Palavra { texto: "olá".into(), inicio_ms: *i, fim_ms: *f, confianca: None }).collect();
        p.corte.transcricoes.push(Transcricao { bruto_id: id.into(), palavras, ..Default::default() });
    }
    p.linha_do_tempo.faixas[0].clips = clips.iter().enumerate()
        .map(|(i, (b, e, s))| Clip { id: format!("c{i}"), bruto_id: b.to_string(), entrada_ms: *e, saida_ms: *s, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }).collect();
    p
}
fn ver(p: &Projecto) -> Vec<(String, i64, i64, i64, bool)> {
    caudas(p, &exportar::clips_de_video(p)).into_iter().map(|c| (c.bruto_id, c.de_ms, c.ate_ms, c.posicao_ms, c.apaga)).collect()
}

#[test]
fn a_sala_prolonga_se_para_os_dois_lados_do_corte() {
    let p = projecto(&[("a", 1000, 3000), ("b", 2000, 4000)], &[]);
    assert_eq!(ver(&p), [("a".into(), 3000, 3240, 2000, true), ("b".into(), 1760, 2000, 1760, false)]);
}

#[test]
fn nunca_volta_ao_video_uma_palavra_que_se_cortou() {
    // Depois da saída de «a» há uma palavra aos 3150; antes da entrada de «b», uma que acaba aos 1990.
    let p = projecto(&[("a", 1000, 3000), ("b", 2000, 4000)], &[("a", &[(3150, 3600)]), ("b", &[(1500, 1990)])]);
    let v = ver(&p);
    assert_eq!(v.len(), 1, "{v:?}");
    assert!(v[0].0 == "a" && v[0].2 <= 3150);
    // Bruto por ouvir: não se sabe o que lá está dito.
    let mut q = p.clone();
    q.corte.transcricoes.clear();
    assert!(ver(&q).is_empty());
}

#[test]
fn sem_corte_a_serio_ou_desligado_nao_ha_nada() {
    assert!(ver(&projecto(&[("a", 0, 2000), ("a", 2000, 4000)], &[])).is_empty(), "o mesmo bruto a continuar");
    let mut p = projecto(&[("a", 1000, 3000), ("b", 2000, 4000)], &[]);
    p.som.ambiente = false;
    assert!(ver(&p).is_empty());
    let antigo: crate::projecto::Som = serde_json::from_str("{}").unwrap();
    assert!(!antigo.ambiente, "um projecto antigo sai como saía");
}

#[test]
fn a_faixa_tem_o_tamanho_do_video_e_o_som_no_sitio() {
    if ferramentas::comando("ffmpeg").arg("-version").output().is_err() {
        return;
    }
    let d = std::env::temp_dir().join(format!("hn-desenho-{}", crate::projecto::novo_id()));
    std::fs::create_dir_all(&d).unwrap();
    for (n, hz) in [("a", 300), ("b", 900)] {
        let r = ferramentas::comando("ffmpeg").args(["-v", "error", "-y", "-f", "lavfi", "-i", &format!("sine=f={hz}:r=48000:d=8")]).arg(d.join(format!("{n}.wav"))).status().unwrap();
        assert!(r.success());
    }
    let p = projecto(&[("a", 1000, 3000), ("b", 2000, 4000)], &[]);
    let (clips, nao) = (exportar::clips_de_video(&p), AtomicBool::new(false));
    assert!(sons_para_exportar(&p, &clips, 4000, &d, None, None, &Falhas::default(), &nao).unwrap().ficheiro.is_none());
    let ambiente = ambiente_para_exportar(&p, &clips, 4000, &d, &|id| Some(d.join(format!("{id}.wav"))), &Falhas::default(), &nao).unwrap();
    let s = ler_trecho(&ambiente.unwrap(), 0, 9000, &Falhas::default()).unwrap();
    assert_eq!(s.len(), 4 * TAXA);
    let forca = |de: i64, ate: i64| (s[amostras(de) as usize..amostras(ate) as usize].iter().map(|x| x[0] * x[0]).sum::<f32>()).sqrt();
    assert_eq!((forca(0, 1755), forca(2245, 4000)), (0.0, 0.0));
    assert!(forca(1760, 1800) < forca(1960, 2000) && forca(2000, 2040) > forca(2200, 2240));
    std::fs::remove_dir_all(d).unwrap();
}

fn com_transicao(codigo: &str, fala: &[(&str, &[(i64, i64)])]) -> Projecto {
    let mut p = projecto(&[("a", 1000, 3000), ("b", 2000, 4000)], fala);
    p.imagem.transicoes = vec![crate::projecto::imagem::Transicao { clip_id: "c1".into(), codigo: codigo.into(), direcao: 0.0, ..Default::default() }];
    p
}
fn sons_de(p: &Projecto) -> Vec<Passagem> {
    let clips = exportar::clips_de_video(p);
    passagens(p, &onde_se_fala(p, &clips, 4000))
}

#[test]
fn cada_transicao_tem_o_som_dela_no_corte_e_com_o_volume_pedido() {
    let v = sons_de(&com_transicao("movimento", &[]));
    assert_eq!((v.len(), v[0].corte_ms, v[0].antes_ms, v[0].lado), (1, 2000, 300, 1.0));
    let mut p = com_transicao("movimento", &[]);
    p.imagem.transicoes[0].som.volume_db = -6.0;
    assert_eq!(sons_de(&p)[0].mistura.ar, v[0].mistura.ar.map(|x| x - 6.0));
    p.imagem.transicoes[0].som.ligado = false;
    assert!(sons_de(&p).is_empty());
    // Um código que esta versão não conhece é um corte seco: sem som.
    assert!(sons_de(&com_transicao("inventada", &[])).is_empty());
}

#[test]
fn o_silencio_antes_do_corte_nunca_cala_quem_fala() {
    assert_eq!(silencios(&sons_de(&com_transicao("aproximacao", &[]))), [(1910, 2000)]);
    // «a» acaba a falar em cima do corte.
    assert!(silencios(&sons_de(&com_transicao("aproximacao", &[("a", &[(2500, 2990)])]))).is_empty());
    // Bruto por ouvir: pode haver fala.
    let mut p = com_transicao("aproximacao", &[]);
    p.corte.transcricoes.clear();
    assert!(silencios(&sons_de(&p)).is_empty());
}

/// Num vídeo de publicidade sem voz, o som de uma transição segue a música à volta dela. Nos outros vídeos sai como sempre saiu.
#[test]
fn sem_voz_o_som_da_transicao_acerta_se_pela_musica_so_na_publicidade() {
    let d = std::env::temp_dir().join(format!("hn-desenho-{}", crate::projecto::novo_id()));
    std::fs::create_dir_all(&d).unwrap();
    let f = d.join("m.wav");
    let forca = |aqui: f64, longe: f64, publicidade: bool| {
        // O corte é aos 2 s: a música está a `aqui` do 1.º ao 3.º segundo e a `longe` no resto.
        let som = format!("aevalsrc='if(between(t,1,3),{aqui},{longe})*sin(2*PI*440*t)':s=48000:d=9");
        let r = ferramentas::comando("ffmpeg").args(["-v", "error", "-y", "-f", "lavfi", "-i", &som, "-ac", "2"]).arg(&f).status().unwrap();
        assert!(r.success());
        let mut p = com_transicao("movimento", &[]);
        musica::definir(&mut p, Some(musica::ler(&f).unwrap()));
        if publicidade {
            p.imagem.acabamento = Some(crate::projecto::imagem::Acabamento { cena: 60.0, ..Default::default() });
            p.som.momentos = Some(crate::projecto::Momentos::default());
            for m in p.som.momentos.iter_mut().flat_map(|m| [&mut m.luz, &mut m.gama, &mut m.logotipo]) {
                m.ligado = false;
            }
        }
        let clips = exportar::clips_de_video(&p);
        let fala = onde_se_fala(&p, &clips, 4000);
        let plano = momentos::plano(&p, &clips, &fala, false);
        let v = sons_por_cima(&p, &passagens(&p, &fala), &plano, Some(&f), &fala, &Falhas::default()).unwrap();
        20.0 * v.iter().map(|x| sons::mais_alto(&x.som)).fold(0f32, f32::max).log10()
    };
    let (alta, baixa) = (forca(0.3, 0.05, true), forca(0.05, 0.3, true));
    assert!(alta > baixa + 8.0, "com a música alta no corte {alta}, com ela baixa {baixa}");
    assert_eq!(forca(0.3, 0.05, false), forca(0.05, 0.3, false), "sem a luz de publicidade não olha para a música");
    std::fs::remove_dir_all(d).unwrap();
}
