use super::*;
use crate::projecto::ia::PlanoVisto;
use crate::projecto::{novo, AjusteDeCor, Bruto, Media, Original, Sugestao, TipoSugestao};

const L: usize = 720;
const A: usize = 1280;

/// Um frasco visto de cima num fundo rosa: aro claro e gel vivo lá dentro. `meio` e `raio` do gel em píxeis; `desfoca`: quantos píxeis se
/// espalha a textura dele.
fn frasco(imagem: &mut [u8], (cx, cy): (f64, f64), (rx, ry): (f64, f64), desfoca: f64) {
    for k in 0..L * A {
        let (x, y) = ((k % L) as f64, (k / L) as f64);
        let r = (((x - cx) / rx).powi(2) + ((y - cy) / ry).powi(2)).sqrt();
        let c = if r < 1.0 {
            // Purpurina: riscos cruzados, de 5 em 5 píxeis; desfocada, muito mais larga e mais fraca.
            let passo = 5.0 + 6.0 * desfoca;
            let v = (((x - cx) / passo * 6.28).sin() * ((y - cy) / passo * 6.28).cos()) * 45.0 / (1.0 + 2.0 * desfoca);
            [225.0 + v / 2.0, 80.0 + v, 160.0 + v]
        } else if r < 1.18 {
            [238.0, 236.0, 240.0]
        } else {
            continue;
        };
        imagem[k * 3..k * 3 + 3].copy_from_slice(&c.map(|x| x as u8));
    }
}
fn fundo() -> Vec<u8> {
    [226u8, 172, 184].repeat(L * A)
}

#[test]
fn acha_o_gel_dentro_do_aro_e_mede_a_nitidez_dele() {
    let mut v = fundo();
    frasco(&mut v, (230.0, 400.0), (110.0, 100.0), 0.0);
    frasco(&mut v, (500.0, 900.0), (120.0, 110.0), 1.5);
    // Um rótulo dentro de uma faixa clara não é material, e o que sai do quadro também não.
    for k in 0..L * A {
        let (x, y) = (k % L, k / L);
        if (300..700).contains(&x) && (100..300).contains(&y) {
            let c = if (330..670).contains(&x) && (130..270).contains(&y) { [200, 60, 120] } else { [240, 240, 240] };
            v[k * 3..k * 3 + 3].copy_from_slice(&c);
        }
    }
    frasco(&mut v, (10.0, 1150.0), (90.0, 80.0), 0.0);
    let (m, luz) = manchas(&v, L, None);
    assert_eq!(m.len(), 2, "{m:?}");
    let (nitido, mole) = if m[0].caixa[1] < m[1].caixa[1] { (m[0], m[1]) } else { (m[1], m[0]) };
    assert!((nitido.meio().0 - 230.0 / 720.0).abs() < 0.01 && (nitido.caixa[2] - 220.0 / 720.0).abs() < 0.02, "{nitido:?}");
    assert!(nitido.focada() && !mole.focada(), "o aro é nítido nos dois, o gel só num: {nitido:?} {mole:?}");
    assert!(nitido.viva > 0.5);
    // O que mexe vê-se de um instante para o outro.
    let mut depois = fundo();
    frasco(&mut depois, (233.0, 402.0), (110.0, 100.0), 0.0);
    let (d, _) = manchas(&depois, L, Some(&luz));
    assert!(d[0].mexe > 0.0 && nitido.mexe == 0.0, "{d:?}");
}

#[test]
fn acha_uma_zona_toda_ela_textura_sem_aro() {
    let mut v = fundo();
    for k in 0..L * A {
        let (x, y) = (k % L, k / L);
        let dentro = ((x as f64 - 360.0) / 200.0).powi(2) + ((y as f64 - 640.0) / 190.0).powi(2) < 1.0;
        if dentro {
            let b = (x * 7919 + y * 104_729) % 97; // purpurina: cada ponto da cor dele
            v[k * 3..k * 3 + 3].copy_from_slice(&[220, 90 + b as u8, 150 + b as u8 / 2]);
        }
    }
    let (m, _) = manchas(&v, L, None);
    assert!(m.len() == 1 && (m[0].caixa[2] - 400.0 / 720.0).abs() < 0.06 && m[0].focada(), "{m:?}");
}

const GEL: Mancha = Mancha { caixa: [0.2, 0.4, 0.3, 0.16], viva: 0.45, nitida: 0.6, salta: 30.0, mexe: 0.0, enche: false };

#[test]
fn so_conta_se_a_mancha_ficar_focada_e_a_vista_o_trecho_todo() {
    let mole = Mancha { nitida: 0.35, ..GEL };
    let ao_lado = Mancha { caixa: [0.6, 0.4, 0.3, 0.16], ..GEL };
    let v: Vec<Vec<Mancha>> = [GEL, GEL, GEL, GEL, GEL, GEL, mole, mole, mole, ao_lado].iter().map(|m| vec![*m]).collect();
    let t = trechos(&v, 1000, 1500);
    assert_eq!(t.iter().map(|x| x.trecho).collect::<Vec<_>>(), [(1000, 2500), (1250, 2750)], "{t:?}");
    assert!(trechos(&v[6..], 0, 1500).is_empty());
    // Na prova de 24/12/2026 abria com um fotograma arrastado: a câmara ainda vinha a chegar. A primeira imagem tem de ser nítida.
    let a_chegar: Vec<Vec<Mancha>> = [mole, GEL, GEL, GEL, GEL, GEL].iter().map(|m| vec![*m]).collect();
    assert!(trechos(&a_chegar, 0, 1500).is_empty());
    assert_eq!(trechos(&a_chegar, 0, DURA_MINIMA_MS)[0].trecho, (250, 1500), "o que sobra ainda dá para o mínimo");
}

/// Três planos de 2 s de três ficheiros de 10 s, já na linha do tempo.
fn montado(largura: u32, altura: u32) -> (Projecto, Vec<Clip>) {
    let mut p = novo("Colecção nova", None);
    p.objectivo.codigo = "produto".into();
    for id in ["a", "b", "c"] {
        p.brutos.push(Bruto {
            id: id.into(), nome: format!("{id}.MP4"), original: Original { caminho: format!("/{id}"), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, media: Media { duracao_ms: 10_000, largura: Some(largura), altura: Some(altura), ..Default::default() }, claquete: None, ruido_da_sala: None,
        });
        p.corte.transcricoes.push(serde_json::from_value(serde_json::json!({ "bruto_id": id, "motor": "scribe", "palavras": [] })).unwrap());
        p.ia.planos.push(PlanoVisto { id: id.into(), bruto_id: id.into(), inicio_ms: 0, fim_ms: 10_000, papel: "produto".into(), ..Default::default() });
        for (i, f) in [(0, 4000), (6000, 10_000)] {
            p.corte.sugestoes.push(Sugestao { id: format!("{id}{i}"), bruto_id: id.into(), inicio_ms: i, fim_ms: f, tipo: TipoSugestao::Plano, motivo: String::new(), estado: EstadoSugestao::Aceite });
        }
    }
    p.linha_do_tempo = sugerir::montar_linha_do_tempo(&p, &objectivo::afinacao(&p));
    let clips = clips(&p);
    assert_eq!(clips.iter().map(|c| (c.entrada_ms, c.saida_ms)).collect::<Vec<_>>(), [(4000, 6000); 3]);
    (p, clips)
}
fn clips(p: &Projecto) -> Vec<Clip> {
    p.linha_do_tempo.faixas.iter().find(|f| f.tipo == TipoFaixa::Video).unwrap().clips.clone()
}
fn em(k: usize, de: i64, m: Mancha) -> (usize, Achado) {
    (k, Achado { trecho: (de, de + 1500), m })
}

#[test]
fn abre_com_um_recorte_do_material_mais_vivo_e_noutro_instante() {
    let (p, c) = montado(1080, 1920);
    let palido = Mancha { viva: 0.2, ..GEL };
    let a = escolher(&p, &c, &[em(1, 4100, GEL), em(1, 7000, GEL), em(2, 4000, palido)], 4000);
    let d = a.decisao.expect("abre");
    let x = d.abre.as_ref().unwrap();
    assert_eq!((x.trecho.bruto_id.as_str(), x.trecho.inicio_ms, x.trecho.fim_ms), ("b", 7000, 8500), "o plano inteiro aparece noutro instante");
    // 0,3 da largura a encher 0,65 dela, e a recuar até lá.
    assert!((x.movimento.quanto - 2.3).abs() < 0.02, "num bruto do tamanho do vídeo não se passa de 2,3: {}", x.movimento.quanto);
    assert_eq!((x.movimento.tipo.as_str(), x.movimento.por.as_str(), x.movimento.fim_ms), ("abrir", "montagem", 1500));
    let [px, _, pl, _] = x.produto.unwrap();
    assert!(px < 0.2 && px + pl > 0.5, "a luz vai até ao aro: {:?}", x.produto);
    assert!(d.id.starts_with(DAQUI) && d.estado == "feita" && d.clip_ids == [x.clip_id.clone()] && d.fez.contains("2,3 vezes"), "{d:?}");
    // Um material pequeno demais num vídeo de 1080 não chega a encher metade; num bruto de 4K também se recorta mais.
    let pequeno = Mancha { caixa: [0.4, 0.4, 0.2, 0.11], ..GEL };
    assert!(escolher(&p, &c, &[em(1, 4000, pequeno)], 4000).decisao.is_none());
    let (p4, c4) = montado(2160, 3840);
    let q = escolher(&p4, &c4, &[em(1, 4000, pequeno)], 4000).decisao.unwrap().abre.unwrap().movimento.quanto;
    assert!((3.3..=3.5).contains(&q), "{q}");
    // Colado à borda do que se filmou não fica ao meio, mas ainda cabe inteiro.
    assert!(escolher(&p, &c, &[em(1, 4000, Mancha { caixa: [0.0, 0.4, 0.3, 0.16], ..GEL })], 4000).decisao.is_some(), "encostado, mas ainda inteiro");
}

#[test]
fn um_pormenor_ja_filmado_passa_para_a_frente_e_ganha_o_que_mexe() {
    let (mut p, c) = montado(1080, 1920);
    let perto = Mancha { caixa: [0.15, 0.3, 0.7, 0.35], viva: 0.3, ..GEL };
    let mexe = Mancha { mexe: 8.0, viva: 0.25, ..perto };
    let d = escolher(&p, &c, &[em(1, 4200, perto), em(1, 7000, GEL)], 4000).decisao.unwrap();
    assert!(d.abre.is_none() && d.ordem.iter().map(|t| t.bruto_id.as_str()).collect::<Vec<_>>() == ["b", "a", "c"], "{d:?}");
    // Entre dois, o que tem alguma coisa a mexer. O último é o fim do vídeo e não sai de lá.
    let mut quatro = c.clone();
    quatro.push(Clip { id: "4".into(), posicao_ms: 6000, entrada_ms: 0, saida_ms: 2000, ..c[0].clone() });
    let d = escolher(&p, &quatro, &[em(1, 4200, perto), em(2, 4200, mexe)], 4000).decisao.unwrap();
    assert_eq!(d.ordem[0].bruto_id, "c");
    assert!(escolher(&p, &c, &[em(2, 4200, mexe)], 4000).decisao.is_none());
    // Já abre assim: não há nada a fazer.
    assert!(escolher(&p, &c, &[em(0, 4200, perto), em(1, 7000, GEL)], 4000).decisao.is_none());
    // A ordem que ele pediu é dele; o recorte não lhe mexe.
    p.ia.decisoes.push(Decisao { area: "corte".into(), estado: "feita".into(), trancada: true, pedido: true, ordem: d.ordem.clone(), ..Default::default() });
    let d = escolher(&p, &c, &[em(1, 4200, perto), em(1, 7000, GEL)], 4000).decisao.unwrap();
    assert!(d.ordem.is_empty() && d.abre.is_some());
}

#[test]
fn sem_lugar_ou_so_com_o_primeiro_plano_nao_se_forca() {
    let (p, c) = montado(1080, 1920);
    assert_eq!(escolher(&p, &c, &[em(1, 7000, GEL)], 1300).decisao.unwrap().abre.unwrap().trecho.fim_ms, 8300);
    let a = escolher(&p, &c, &[em(1, 7000, GEL)], 900);
    assert!(a.decisao.is_none() && a.falta.contains("tamanho máximo"));
    // Do primeiro plano, só outro instante.
    assert!(escolher(&p, &c, &[em(0, 4200, GEL)], 4000).decisao.is_none());
    assert!(escolher(&p, &c, &[em(0, 7000, GEL)], 4000).decisao.is_some());
    assert!(escolher(&p, &c, &[], 4000) .decisao.is_none());
}

/// A linha do tempo monta-se outra vez a cada mudança: a abertura tem de lá ficar, com o nome e a cor dela, e sem mexer no plano de onde sai.
#[test]
fn a_abertura_fica_na_linha_do_tempo_e_sai_quando_se_desfaz() {
    let (mut p, c) = montado(1080, 1920);
    let azul = AjusteDeCor { temperatura: -20.0, ..Default::default() };
    p.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video).unwrap().clips[1].cor = Some(azul);
    p.ia.decisoes.push(escolher(&p, &c, &[em(1, 4500, GEL)], 4000).decisao.unwrap());
    let monta = |p: &mut Projecto| { p.linha_do_tempo = sugerir::montar_linha_do_tempo(p, &objectivo::afinacao(p)); clips(p) };
    let v = monta(&mut p);
    let abre = p.ia.abre().unwrap().clip_id.clone();
    assert_eq!(v.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), [abre.as_str(), &c[0].id, &c[1].id, &c[2].id]);
    assert_eq!(v.iter().map(|x| x.posicao_ms).collect::<Vec<_>>(), [0, 1500, 3500, 5500]);
    assert_eq!((v[0].cor, v[2].cor), (Some(azul), Some(azul)), "é o mesmo plano: a mesma cor");
    assert_eq!(monta(&mut p), v, "montar outra vez dá o mesmo");
    p.ia.decisoes[0].estado = "desfeita".into();
    assert_eq!(monta(&mut p).iter().map(|x| &x.id).collect::<Vec<_>>(), c.iter().map(|x| &x.id).collect::<Vec<_>>());
    // Um projecto antigo, sem isto, abre na mesma; e um com isto volta igual do ficheiro.
    assert_eq!(serde_json::from_str::<Decisao>("{}").unwrap().abre, None);
    let d: Decisao = serde_json::from_str(&serde_json::to_string(&p.ia.decisoes[0]).unwrap()).unwrap();
    assert_eq!(d, p.ia.decisoes[0]);
}

/// O gel a sair pelas bordas não se recorta: já é um pormenor, e não se põe um recorte digital de outro plano à frente dele.
#[test]
fn um_plano_que_e_todo_ele_textura_ja_esta_de_perto() {
    let pinta = |dentro: &dyn Fn(usize, usize) -> bool| {
        let mut v = fundo();
        for k in (0..L * A).filter(|k| dentro(k % L, k / L)) {
            let b = (k % L * 7919 + k / L * 104_729) % 97;
            v[k * 3..k * 3 + 3].copy_from_slice(&[220, 90 + b as u8, 150 + b as u8 / 2]);
        }
        manchas(&v, L, None).0
    };
    for m in [pinta(&|_, _| true), pinta(&|_, y| (200..1100).contains(&y))] {
        assert!(m.len() == 1 && m[0].enche && m[0].focada(), "{m:?}");
    }
    assert!(pinta(&|x, y| x < 200 && (300..700).contains(&y)).is_empty(), "um bocado cortado pela borda não é um plano de perto");
    // Um frasco liso, pousado num papel de purpurina com cor: ao meio, ou para um lado.
    let frasco = |cx: i64, cy: i64| pinta(&|x, y| (x as i64 - cx).pow(2) + (y as i64 - cy).pow(2) > 130 * 130);
    assert!(frasco(360, 640).iter().chain(&frasco(330, 560)).all(|m| !m.enche));
    let (p, c) = montado(1080, 1920);
    let toda = Mancha { caixa: [0.0, 0.0, 1.0, 1.0], enche: true, ..GEL };
    assert!(escolher(&p, &c, &[em(0, 4200, toda), em(1, 7000, GEL)], 4000).decisao.is_none(), "já abre na textura");
    let d = escolher(&p, &c, &[em(1, 4200, toda), em(1, 7000, GEL)], 4000).decisao.unwrap();
    assert!(d.abre.is_none() && d.ordem[0].bruto_id == "b", "passa para a frente, inteiro: {d:?}");
}

/// Num bruto deitado, o que está para os lados fica fora do vídeo: não conta como já filmado de perto.
#[test]
fn a_textura_tem_de_se_ver_no_quadro_do_video() {
    let (p, c) = montado(3840, 2160);
    let (fora, dentro) = (Mancha { caixa: [0.1, 0.3, 0.2, 0.35], ..GEL }, Mancha { caixa: [0.4, 0.3, 0.2, 0.35], ..GEL });
    assert!(escolher(&p, &c, &[em(1, 4200, fora)], 4000).decisao.is_none_or(|d| d.ordem.is_empty()));
    assert_eq!(escolher(&p, &c, &[em(1, 4200, dentro)], 4000).decisao.unwrap().ordem[0].bruto_id, "b");
}
