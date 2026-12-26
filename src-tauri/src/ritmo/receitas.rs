//! Receitas: música, quem manda nos cortes, legendas, som, cor e efeitos de um vídeo, para começar outro igual.
//! Há três da casa; as do Davi guardam-se neste computador. Aplicar uma receita não toca nos planos trancados nem na cor
//! ou nos efeitos que alguém pôs à mão num plano.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use super::disco;
use crate::corte::musica;
use crate::projecto::imagem::ImagemDoClip;
use crate::projecto::ritmo::{QuemManda, Visual};
use crate::projecto::{AjusteDeCor, Clip, EstiloLegendas, Musica, Projecto, Som, TipoFaixa};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Receita {
    pub id: String,
    pub nome: String,
    /// Uma frase para o ecrã.
    pub resumo: String,
    /// Vem com o editor: não se apaga.
    pub da_casa: bool,
    /// De que marca eram as cores e a letra das legendas.
    pub marca: Option<String>,
    /// `null` = fica a música que a peça já tiver.
    pub musica: Option<Musica>,
    pub origem: Option<String>,
    pub licenca: Option<String>,
    pub manda: QuemManda,
    /// Cortar nas batidas; `null` = sim.
    pub encaixar: Option<bool>,
    /// Volume a dar à música que a peça tiver (dB em relação à voz); `null` = fica o que está.
    pub volume_db: Option<f64>,
    pub estilo: Option<EstiloLegendas>,
    pub som: Option<Som>,
    pub visual: Visual,
}

pub fn da_casa() -> Vec<Receita> {
    let r = |id: &str, nome: &str, resumo: &str, manda| Receita {
        id: id.into(), nome: nome.into(), resumo: resumo.into(), da_casa: true, manda, ..Default::default()
    };
    let quente = AjusteDeCor { temperatura: 15.0, ..Default::default() };
    vec![
        r("casa-passo-a-passo", "Passo a passo", "Fala com música. Abertura e fecho na batida, explicação pela voz.", QuemManda::Misto),
        r("casa-so-o-resultado", "Só o resultado", "Todos os cortes nas batidas fortes.", QuemManda::Musica),
        Receita {
            visual: Visual { cor: Some(quente), imagem: None },
            ..r("casa-calmo-e-quente", "Calmo e quente", "Manda a voz, com a cor um pouco mais quente. Confirma a cor do verniz.", QuemManda::Voz)
        },
        Receita {
            encaixar: Some(false),
            volume_db: Some(-24.0),
            ..r("casa-aula", "Aula", "Manda a voz e não se corta nas batidas. Sem música, ou com ela muito baixa.", QuemManda::Voz)
        },
        Receita {
            volume_db: Some(-16.0),
            ..r("casa-a-voz-primeiro", "A voz primeiro", "Corta-se pelas frases, com a música baixa. Só o fecho cai na batida.", QuemManda::Voz)
        },
        r("casa-ao-ritmo", "Ao ritmo da música", "Planos curtos, com os cortes nas batidas fortes.", QuemManda::Musica),
    ]
}

/// O que mais tempo ocupa no vídeo: a cor de um plano de 6 s conta mais do que a de um de 1 s.
fn mais_usado<T: Clone + PartialEq>(clips: &[Clip], valor: impl Fn(&Clip) -> T) -> Option<T> {
    let mut v: Vec<(T, i64)> = Vec::new();
    for c in clips {
        let x = valor(c);
        match v.iter_mut().find(|(y, _)| *y == x) {
            Some((_, t)) => *t += c.duracao_ms(),
            None => v.push((x, c.duracao_ms())),
        }
    }
    v.into_iter().max_by_key(|(_, t)| *t).map(|(x, _)| x)
}

/// `visual` neste plano, que fica com o que é só dele: a parte que se vê, a câmara, a velocidade e o que se mediu no que se filmou.
fn vestido(plano: ImagemDoClip, visual: ImagemDoClip) -> ImagemDoClip {
    let ImagemDoClip { clip_id, produto, seguir, movimento, parada, velocidade, separacao, estabilizar, recorte, .. } = plano;
    ImagemDoClip { clip_id, produto, seguir, movimento, parada, velocidade, separacao, estabilizar, recorte, ..visual }
}

/// O que passa de um plano para outro: a cor avançada, o acabamento, os efeitos e a luz. `None` = nada disso.
fn visual_de(i: &ImagemDoClip) -> Option<ImagemDoClip> {
    Some(vestido(ImagemDoClip::default(), i.clone())).filter(|v| *v != ImagemDoClip::default())
}

fn visual_do_clip(p: &Projecto, id: &str) -> Option<ImagemDoClip> {
    p.imagem.clips.iter().find(|x| x.clip_id == id).and_then(visual_de)
}

fn clips_de_video(p: &Projecto) -> &[Clip] {
    p.linha_do_tempo.faixas.iter().find(|f| f.tipo == TipoFaixa::Video).map(|f| f.clips.as_slice()).unwrap_or_default()
}

/// A receita deste vídeo.
pub fn de_projecto(p: &Projecto, nome: &str) -> Result<Receita, String> {
    let nome = nome.trim();
    if nome.is_empty() {
        return Err("dá um nome à receita".into());
    }
    let clips = clips_de_video(p);
    let mut m = p.linha_do_tempo.faixas.iter().filter(|f| f.tipo == TipoFaixa::Audio).find_map(|f| f.musica.clone());
    // O começo que a montagem escolheu é para os planos deste vídeo: noutro, volta a escolhê-lo.
    if let Some(m) = m.as_mut().filter(|_| p.ritmo.inicio_por.as_deref() == Some(super::entrada::PELA_MONTAGEM)) {
        super::entrada::do_principio(p, m);
    }
    let visual = Visual {
        cor: mais_usado(clips, Clip::cor_a_aplicar).flatten(),
        imagem: mais_usado(clips, |c| visual_do_clip(p, &c.id)).flatten(),
    };
    let mut partes = vec![match p.ritmo.manda {
        QuemManda::Voz => "Manda a voz",
        QuemManda::Misto => "Voz e música",
        QuemManda::Musica => "Manda a música",
    }
    .to_string()];
    partes.extend(m.as_ref().map(|m| format!("«{}»", m.nome.rsplit_once('.').map_or(m.nome.as_str(), |(n, _)| n))));
    partes.extend(visual.cor.map(|_| "com cor".to_string()));
    partes.extend(visual.imagem.as_ref().map(|_| "com efeitos".to_string()));
    Ok(Receita {
        id: crate::projecto::novo_id(),
        nome: nome.into(),
        resumo: format!("{}.", partes.join(", ")),
        da_casa: false,
        marca: p.peca.marca.clone(),
        origem: m.as_ref().and(p.ritmo.origem.clone()),
        licenca: m.as_ref().and(p.ritmo.licenca.clone()),
        // Sem batidas contadas, «cortar nas batidas» está desligado só por ainda não haver nada a seguir.
        encaixar: (m.is_some() && !p.ritmo.batidas_ms.is_empty()).then_some(p.ritmo.encaixar),
        volume_db: None,
        musica: m,
        manda: p.ritmo.manda,
        estilo: Some(p.legendas.estilo.clone()),
        // Os sons próprios são deste vídeo: a receita não os leva.
        som: Some(Som { momentos: None, ..p.som.clone() }),
        visual,
    })
}

/// Dá a cor e os efeitos da receita aos planos que ainda não têm os seus. `antes` = a receita que lá estava: o que era
/// dela troca-se, o que alguém mudou fica. Um plano enquadrado, estabilizado ou com câmara não tem por isso efeitos seus.
fn vestir(p: &mut Projecto, antes: &Visual) {
    let novo = p.ritmo.visual.clone();
    let trancados: Vec<String> = p.ia.decisoes.iter().filter(|d| d.trancada).flat_map(|d| d.clip_ids.clone()).collect();
    let ids: Vec<String> = clips_de_video(p).iter().map(|c| c.id.clone()).filter(|id| !trancados.contains(id)).collect();
    for c in p.linha_do_tempo.faixas.iter_mut().filter(|f| f.tipo == TipoFaixa::Video).flat_map(|f| &mut f.clips) {
        if ids.contains(&c.id) && (c.cor_a_aplicar().is_none() || c.cor == antes.cor) {
            c.cor = novo.cor;
        }
        // A cor de quem fala por baixo, que volta com ele.
        if let Some(x) = c.por_cima.as_mut().filter(|x| x.cor.is_none() || x.cor == antes.cor) {
            x.cor = novo.cor;
        }
    }
    // As receitas de antes podem trazer também o que era só do plano de onde saíram.
    let [antes, novo] = [antes, &novo].map(|v| v.imagem.as_ref().and_then(visual_de));
    for id in ids {
        let actual = visual_do_clip(p, &id);
        if actual.is_none() || actual == antes {
            let k = p.imagem.clips.iter().position(|x| x.clip_id == id);
            let plano = k.map_or(ImagemDoClip { clip_id: id, ..Default::default() }, |k| p.imagem.clips.remove(k));
            let i = vestido(plano, novo.clone().unwrap_or_default());
            if (ImagemDoClip { clip_id: String::new(), ..i.clone() }) != ImagemDoClip::default() {
                p.imagem.clips.insert(k.unwrap_or(p.imagem.clips.len()), i);
            }
        }
    }
}

/// Clips acabados de montar: levam a cor e os efeitos da receita da peça.
pub fn vestir_novos(p: &mut Projecto) {
    let v = p.ritmo.visual.clone();
    if v != Visual::default() {
        vestir(p, &v);
    }
}

pub fn aplicar(p: &Projecto, r: &Receita) -> Projecto {
    let mut p = p.clone();
    if let Some(m) = &r.musica {
        // A mesma música que já lá estava, a começar onde a montagem escolheu para este vídeo: isso fica.
        let da_montagem = p.ritmo.inicio_por.as_deref() == Some(super::entrada::PELA_MONTAGEM);
        let ja_la = musica::musica_do_projecto(&p).filter(|x| da_montagem && x.caminho == m.caminho).cloned();
        if ja_la.is_none() {
            p.ritmo.inicio_por = None;
        }
        let nova = ja_la.map_or_else(|| m.clone(), |x| Musica { inicio_no_ficheiro_ms: x.inicio_no_ficheiro_ms, entrada_ms: x.entrada_ms, saida_ms: x.saida_ms, ..m.clone() });
        musica::definir(&mut p, Some(nova));
        p.ritmo.origem = r.origem.clone();
        p.ritmo.licenca = r.licenca.clone();
    }
    if let (Some(v), Some(m)) = (r.volume_db, musica::musica_do_projecto(&p).cloned()) {
        musica::definir(&mut p, Some(Musica { volume_db: v, ..m }));
    }
    p.ritmo.manda = r.manda;
    p.ritmo.encaixar = r.encaixar.unwrap_or(true);
    p.ritmo.receita_id = Some(r.id.clone());
    if let Some(e) = &r.estilo {
        let actual = p.legendas.estilo.clone();
        // As cores e a letra são da marca: noutra marca ficam as que a peça já tem.
        p.legendas.estilo = if r.marca == p.peca.marca {
            EstiloLegendas { ligadas: actual.ligadas, ..e.clone() }
        } else {
            EstiloLegendas { ligadas: actual.ligadas, letra: actual.letra, cor: actual.cor, cor_destaque: actual.cor_destaque, cor_contorno: actual.cor_contorno, ..e.clone() }
        };
    }
    if let Some(s) = &r.som {
        p.som = Som { momentos: p.som.momentos.take(), ..s.clone() };
    }
    let antes = std::mem::replace(&mut p.ritmo.visual, r.visual.clone());
    vestir(&mut p, &antes);
    // Mudou quem manda: os cortes voltam a acertar-se (com outra música, só depois de contadas as batidas dela).
    let e = super::encaixe::encaixar(&p, false);
    if let Some(f) = p.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video) {
        f.clips = e.clips;
    }
    p.ritmo.acertos = e.acertos;
    p
}

fn ficheiro(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(disco::pasta(app)?.join("receitas.json"))
}

/// As da casa e, a seguir, as do Davi, da mais nova para a mais antiga.
#[tauri::command]
pub fn receitas_ler(app: tauri::AppHandle) -> Result<Vec<Receita>, String> {
    let _t = disco::trancar();
    Ok(da_casa().into_iter().chain(disco::ler::<Vec<Receita>>(&ficheiro(&app)?)?).collect())
}

/// Guarda a receita deste vídeo. Com o nome de uma que já existe, troca-a.
#[tauri::command]
pub fn receita_guardar(app: tauri::AppHandle, projecto: Projecto, nome: String) -> Result<Receita, String> {
    let f = ficheiro(&app)?;
    let mut r = de_projecto(&projecto, &nome)?;
    let _t = disco::trancar();
    let mut v: Vec<Receita> = disco::ler(&f)?;
    if let Some(i) = v.iter().position(|x| x.nome.to_lowercase() == r.nome.to_lowercase()) {
        r.id = v.remove(i).id;
    }
    v.insert(0, r.clone());
    disco::gravar(&f, &v)?;
    Ok(r)
}

#[tauri::command]
pub fn receita_apagar(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let f = ficheiro(&app)?;
    let _t = disco::trancar();
    let mut v: Vec<Receita> = disco::ler(&f)?;
    v.retain(|r| r.id != id);
    disco::gravar(&f, &v)
}

#[tauri::command]
pub fn receita_aplicar(projecto: Projecto, receita: Receita) -> Projecto {
    aplicar(&projecto, &receita)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::ia::Decisao;
    use crate::projecto::imagem::Camada;
    use crate::projecto::{novo, Limpeza};

    fn clip(id: &str, ms: i64, cor: Option<AjusteDeCor>) -> Clip {
        Clip { id: id.into(), bruto_id: "a".into(), entrada_ms: 0, saida_ms: ms, posicao_ms: 0, velocidade: 1.0, cor, camara: None, por_cima: None }
    }
    fn quente(t: f64) -> Option<AjusteDeCor> {
        Some(AjusteDeCor { temperatura: t, ..Default::default() })
    }
    fn peca(clips: Vec<Clip>) -> Projecto {
        let mut p = novo("x", None);
        p.linha_do_tempo.faixas[0].clips = clips;
        p
    }
    fn cores(p: &Projecto) -> Vec<f64> {
        clips_de_video(p).iter().map(|c| c.cor.map_or(0.0, |c| c.temperatura)).collect()
    }

    #[test]
    fn a_receita_leva_o_que_mais_se_ve_e_aplica_se_noutra_peca() {
        let mut p = peca(vec![clip("1", 6000, quente(20.0)), clip("2", 1000, quente(-50.0)), clip("3", 2000, None)]);
        p.peca.marca = Some("hn".into());
        p.ritmo.manda = QuemManda::Musica;
        (p.ritmo.origem, p.ritmo.licenca) = (Some("artlist".into()), Some("Pro".into()));
        p.som.limpar = Limpeza::Pouco;
        p.legendas.estilo.max_palavras = 2;
        p.legendas.estilo.cor_destaque = "#123456".into();
        p.imagem.clips = vec![ImagemDoClip { clip_id: "1".into(), grao: 0.4, camadas: vec![Camada { tipo: "zoom".into(), ..Default::default() }], ..Default::default() }];
        let m: Musica = serde_json::from_value(serde_json::json!({ "caminho": "/m/Leve.mp3", "nome": "Leve.mp3", "duracao_ms": 9000, "volume_db": -6.0 })).unwrap();
        musica::definir(&mut p, Some(m.clone()));
        let r = de_projecto(&p, "  Verão ").unwrap();
        assert_eq!((r.nome.as_str(), r.resumo.as_str()), ("Verão", "Manda a música, «Leve», com cor, com efeitos."));
        assert_eq!(r.visual.cor, quente(20.0));
        assert!(de_projecto(&p, " ").is_err());

        // Outra peça da mesma marca: fica tudo. O plano com cor posta à mão fica com ela.
        let mut q = peca(vec![clip("a", 1000, None), clip("b", 1000, quente(-9.0))]);
        q.peca.marca = Some("hn".into());
        q.legendas.estilo.ligadas = false;
        let q = aplicar(&q, &r);
        assert!(!q.legendas.estilo.ligadas, "ter legendas ou não é deste vídeo");
        assert_eq!(cores(&q), [20.0, -9.0]);
        assert_eq!(musica::musica_do_projecto(&q), Some(&m));
        assert_eq!((q.ritmo.manda, q.ritmo.encaixar, q.ritmo.licenca.as_deref()), (QuemManda::Musica, true, Some("Pro")));
        assert_eq!((q.som.limpar, q.legendas.estilo.max_palavras, q.legendas.estilo.cor_destaque.as_str()), (Limpeza::Pouco, 2, "#123456"));
        assert_eq!(q.imagem.clips.iter().map(|i| (i.clip_id.as_str(), i.grao)).collect::<Vec<_>>(), [("a", 0.4), ("b", 0.4)]);

        // Noutra marca, as cores das legendas são as dela.
        let mut outra = peca(vec![]);
        outra.peca.marca = Some("be".into());
        let outra = aplicar(&outra, &r);
        assert_eq!((outra.legendas.estilo.max_palavras, outra.legendas.estilo.cor_destaque.as_str()), (2, "#E60F7D"));
        assert_eq!(crate::projecto::validar(&outra).is_ok(), true);
    }

    /// O começo que a montagem escolheu é para os planos de um vídeo: noutro, parecia escolhido pelo Davi e a gama nunca entrava com a música.
    #[test]
    fn a_receita_nao_leva_o_comeco_que_a_montagem_escolheu() {
        let mut p = peca(vec![clip("1", 2000, None)]);
        let m: Musica = serde_json::from_value(serde_json::json!({ "caminho": "/m.mp3", "nome": "m.mp3", "duracao_ms": 40_000, "inicio_no_ficheiro_ms": 7200, "entrada_ms": 300 })).unwrap();
        musica::definir(&mut p, Some(m));
        let comeco = |r: &Receita| r.musica.as_ref().map(|m| (m.inicio_no_ficheiro_ms, m.entrada_ms)).unwrap();
        p.ritmo.inicio_por = Some("davi".into());
        assert_eq!(comeco(&de_projecto(&p, "x").unwrap()), (7200, 300), "o dele vai");
        p.ritmo.inicio_por = Some(super::super::entrada::PELA_MONTAGEM.into());
        assert_eq!(comeco(&de_projecto(&p, "x").unwrap()), (0, 300), "a entrada suave é dele");
        p.ritmo.entradas = vec![crate::projecto::ritmo::Entrada { ms: 7550, forca: 9.0 }];
        let r = de_projecto(&p, "x").unwrap();
        assert_eq!(comeco(&r), (0, 1000), "esta pô-la a montagem, por causa da pancada dos 7550");
        // Com outra música, está outra vez por escolher. No vídeo de onde veio, e com a mesma, fica onde a montagem a pôs.
        let onde = |p: &Projecto| (p.ritmo.inicio_por.clone(), musica::musica_do_projecto(p).map(|m| m.inicio_no_ficheiro_ms));
        assert_eq!(onde(&aplicar(&p, &r)), (Some("montagem".into()), Some(7200)));
        let mut q = p.clone();
        let outra = Musica { caminho: "/outra.mp3".into(), ..musica::musica_do_projecto(&p).unwrap().clone() };
        musica::definir(&mut q, Some(outra));
        assert_eq!(onde(&aplicar(&q, &r)), (None, Some(0)));
    }

    #[test]
    fn trocar_de_receita_tira_o_que_era_da_primeira_e_respeita_o_trancado() {
        let casa = da_casa();
        let (sem_cor, com_cor) = (&casa[0], &casa[2]);
        let p = aplicar(&peca(vec![clip("1", 1000, None), clip("2", 1000, None)]), com_cor);
        assert_eq!(cores(&p), [15.0, 15.0]);
        let mut p = p;
        p.ia.decisoes = vec![Decisao { trancada: true, clip_ids: vec!["2".into()], ..Default::default() }];
        assert_eq!(cores(&aplicar(&p, sem_cor)), [0.0, 15.0]);
        // Um plano que se montou depois também leva a cor da receita.
        p.linha_do_tempo.faixas[0].clips.push(clip("3", 1000, None));
        vestir_novos(&mut p);
        assert_eq!(cores(&p), [15.0, 15.0, 15.0]);
    }

    /// O que é só de um plano: a parte que se vê, a câmara e o que se estabilizou. Põe-se sozinho ao fazer o vídeo.
    fn da_montagem(id: &str) -> ImagemDoClip {
        serde_json::from_value(serde_json::json!({
            "clip_id": id, "recorte": { "centro": [0.25, 0.5], "bruto_id": "a", "por": "ia" }, "estabilizar": { "ligada": true, "bruto_id": "a", "por": "ia" },
            "movimento": { "tipo": "fixar", "fim_ms": 900, "quanto": 1.12, "por": "montagem" }
        }))
        .unwrap()
    }

    /// Um plano que só tem isso não «tem os seus efeitos»: ficava sem o visual da receita, e com o da anterior ao trocar.
    #[test]
    fn a_receita_veste_os_planos_ja_enquadrados_e_deixa_o_que_e_de_cada_um() {
        let com_grao = |grao: f64| Receita { visual: Visual { cor: None, imagem: Some(ImagemDoClip { grao, ..Default::default() }) }, ..Default::default() };
        let ve = |p: &Projecto| ["1", "2"].map(|id| p.imagem.clips.iter().find(|i| i.clip_id == id).cloned().unwrap_or_default());
        let mut p = peca(vec![clip("1", 1000, None), clip("2", 1000, None)]);
        p.imagem.clips = vec![da_montagem("1")];
        let q = aplicar(&p, &com_grao(20.0));
        assert_eq!(ve(&q), [ImagemDoClip { grao: 20.0, ..da_montagem("1") }, ImagemDoClip { clip_id: "2".into(), grao: 20.0, ..Default::default() }]);
        assert_eq!(ve(&aplicar(&q, &com_grao(70.0))).map(|i| i.grao), [70.0, 70.0]);
        // Sem visual nenhum, tira o da outra, e o que não tem mais nada sai do projecto.
        assert_eq!(aplicar(&q, &Receita::default()).imagem.clips, [da_montagem("1")]);
        // Um plano novo, que herdou o enquadramento do antigo.
        let mut nova = q.clone();
        nova.linha_do_tempo.faixas[0].clips = vec![clip("3", 1000, None)];
        nova.imagem.clips = vec![da_montagem("3")];
        vestir_novos(&mut nova);
        assert_eq!(nova.imagem.clips, [ImagemDoClip { grao: 20.0, ..da_montagem("3") }]);
        // O que alguém pôs à mão fica.
        p.imagem.clips[0].cantos = 30.0;
        assert_eq!(ve(&aplicar(&p, &com_grao(20.0))).map(|i| (i.cantos, i.grao)), [(30.0, 0.0), (0.0, 20.0)]);
    }

    #[test]
    fn a_receita_nao_leva_o_que_e_so_de_cada_plano() {
        let mut p = peca(vec![clip("1", 1000, None), clip("2", 1000, None), clip("3", 1500, None)]);
        p.imagem.clips = ["1", "2", "3"].map(da_montagem).to_vec();
        let r = de_projecto(&p, "x").unwrap();
        assert_eq!((r.resumo.as_str(), r.visual.imagem), ("Voz e música.", None));
        // Dois planos com o mesmo visual contam juntos, ainda que se vejam partes diferentes de cada um.
        (p.imagem.clips[0].grao, p.imagem.clips[1].grao) = (20.0, 20.0);
        p.imagem.clips[1].recorte = None;
        assert_eq!(de_projecto(&p, "x").unwrap().visual.imagem, Some(ImagemDoClip { grao: 20.0, ..Default::default() }));
        // Uma guardada com isso lá dentro não o põe nos planos de outro vídeo.
        let antiga = Receita { visual: Visual { cor: None, imagem: Some(ImagemDoClip { grao: 20.0, ..da_montagem("") }) }, ..Default::default() };
        assert_eq!(aplicar(&peca(vec![clip("1", 1000, None)]), &antiga).imagem.clips, [ImagemDoClip { clip_id: "1".into(), grao: 20.0, ..Default::default() }]);
    }

    #[test]
    fn com_as_batidas_ja_contadas_os_cortes_vao_logo_para_elas() {
        let mut p = peca(vec![clip("1", 1700, None)]);
        p.objectivo.codigo = "tecnica".into();
        p.brutos = vec![serde_json::from_value(serde_json::json!({ "id": "a", "nome": "a", "original": { "caminho": "a", "tamanho_bytes": 0 }, "media": { "duracao_ms": 9000 } })).unwrap()];
        let m: Musica = serde_json::from_value(serde_json::json!({ "caminho": "m", "nome": "m", "duracao_ms": 9000 })).unwrap();
        musica::definir(&mut p, Some(m));
        p.ritmo.ficheiro = Some("m".into());
        p.ritmo.batidas_ms = vec![0, 500, 1000, 1500, 2000];
        p.ritmo.fortes_ms = vec![0, 2000];
        let q = aplicar(&p, &da_casa()[1]);
        assert_eq!((clips_de_video(&q)[0].saida_ms, q.ritmo.acertos.len()), (2000, 1));
        p.linha_do_tempo.editada_a_mao = true;
        assert_eq!(clips_de_video(&aplicar(&p, &da_casa()[1]))[0].saida_ms, 1700);
    }

    #[test]
    fn a_receita_da_aula_baixa_a_musica_e_nao_corta_nas_batidas() {
        let casa = |id: &str| da_casa().into_iter().find(|r| r.id == id).unwrap();
        let mut p = peca(vec![clip("1", 1700, None)]);
        p.objectivo.codigo = "tecnica".into();
        p.brutos = vec![serde_json::from_value(serde_json::json!({ "id": "a", "nome": "a", "original": { "caminho": "a", "tamanho_bytes": 0 }, "media": { "duracao_ms": 9000 } })).unwrap()];
        let m: Musica = serde_json::from_value(serde_json::json!({ "caminho": "m", "nome": "m", "duracao_ms": 9000 })).unwrap();
        musica::definir(&mut p, Some(m));
        p.ritmo.ficheiro = Some("m".into());
        (p.ritmo.batidas_ms, p.ritmo.fortes_ms) = (vec![0, 500, 1000, 1500, 2000], vec![0, 2000]);
        let ritmo = aplicar(&p, &casa("casa-ao-ritmo"));
        assert_eq!((clips_de_video(&ritmo)[0].saida_ms, musica::musica_do_projecto(&ritmo).unwrap().volume_db), (2000, -10.0));
        // Passar para aula devolve o corte de origem.
        let aula = aplicar(&ritmo, &casa("casa-aula"));
        assert_eq!((clips_de_video(&aula)[0].saida_ms, aula.ritmo.encaixar, musica::musica_do_projecto(&aula).unwrap().volume_db), (1700, false, -24.0));
        // Uma receita guardada a partir daqui também não corta nas batidas.
        assert!(!aplicar(&ritmo, &de_projecto(&aula, "Curso").unwrap()).ritmo.encaixar);
    }

    #[test]
    fn uma_receita_sem_musica_deixa_a_que_la_esta() {
        let mut p = peca(vec![]);
        let m: Musica = serde_json::from_value(serde_json::json!({ "caminho": "m", "nome": "m", "duracao_ms": 1 })).unwrap();
        musica::definir(&mut p, Some(m));
        p.ritmo.licenca = Some("minha".into());
        let q = aplicar(&p, &da_casa()[1]);
        assert!(musica::musica_do_projecto(&q).is_some());
        assert_eq!(q.ritmo.licenca.as_deref(), Some("minha"));
    }

    #[test]
    fn guarda_no_disco_e_um_ficheiro_estragado_nao_se_perde() {
        let f = std::env::temp_dir().join(format!("hn-receitas-{}", crate::projecto::novo_id())).join("receitas.json");
        assert_eq!(disco::ler::<Vec<Receita>>(&f).unwrap(), []);
        disco::gravar(&f, &da_casa()).unwrap();
        assert_eq!(disco::ler::<Vec<Receita>>(&f).unwrap(), da_casa());
        std::fs::write(&f, "{ isto não é uma lista").unwrap();
        assert_eq!(disco::ler::<Vec<Receita>>(&f).unwrap(), []);
        assert!(f.with_extension("estragado.json").is_file());
        std::fs::remove_dir_all(f.parent().unwrap()).unwrap();
    }
}
