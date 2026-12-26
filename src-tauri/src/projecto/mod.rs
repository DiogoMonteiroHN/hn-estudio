//! Projecto do HN Estúdio: criar, abrir, validar e gravar (gravação atómica, com cópia da versão anterior).
//! O formato está em `modelo.rs` e documentado em `docs/projecto.md`.

pub mod comandos;
pub mod ia;
pub mod imagem;
pub mod camaras;
pub mod modelo;
pub mod ritmo;

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub use imagem::{Camada, Chave, ChaveDoFoco, Foco, ImagemDoClip, Estabilizacao, Luz, LuzDaCamada, MascaraDoEfeito, Movimento, Recorte, Velocidade, Rodas, Seguimento, Separacao, SomDaTransicao, Transicao, UmaCor};
pub use modelo::*;

#[derive(Debug, thiserror::Error)]
pub enum ErroProjecto {
    #[error("não consegui ler ou escrever o ficheiro: {0}")]
    Io(#[from] std::io::Error),
    #[error("o ficheiro não é um projecto válido: {0}")]
    Json(#[from] serde_json::Error),
    #[error("este ficheiro não é um projecto do HN Estúdio")]
    NaoEProjecto,
    #[error("o projecto foi gravado por uma versão mais nova do editor (formato {0}); actualiza o HN Estúdio")]
    VersaoNova(u32),
    #[error("o projecto no disco é mais recente (revisão {no_disco}) do que o aberto (revisão {aberto}); reabre-o antes de gravar")]
    Conflito { no_disco: u64, aberto: u64 },
    #[error("projecto inválido: {0}")]
    Invalido(String),
}

/// Data e hora actual em RFC 3339 (UTC).
pub fn agora() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

/// Identificador novo (UUID v4).
pub fn novo_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

/// Projecto vazio para uma peça, com o destino dado (por omissão Reels).
pub fn novo(titulo: &str, destino: Option<Destino>) -> Projecto {
    let agora = agora();
    Projecto {
        formato: FORMATO.into(),
        versao: 1,
        id: novo_id(),
        criado_em: agora.clone(),
        gravado_em: agora,
        revisao: 0,
        peca: Peca { titulo: titulo.into(), ..Default::default() },
        destino: destino.unwrap_or_else(Destino::reels),
        cadencia_por: "auto".into(),
        brutos: vec![],
        linha_do_tempo: LinhaDoTempo::default(),
        corte: Corte::default(),
        legendas: Legendas::default(),
        som: Som { ambiente: true, ..Default::default() },
        capa: None,
        motion: Default::default(),
        objectivo: Default::default(),
        ia: Default::default(),
        ritmo: Default::default(),
        imagem: Default::default(),
        sons: vec![],
        gravacoes: vec![],
        origem: None,
    }
}

/// Lê um projecto de texto JSON, migrando versões antigas.
pub fn de_json(texto: &str) -> Result<Projecto, ErroProjecto> {
    let valor: serde_json::Value = serde_json::from_str(texto)?;
    if valor.get("formato").and_then(|f| f.as_str()) != Some(FORMATO) {
        return Err(ErroProjecto::NaoEProjecto);
    }
    let versao = valor.get("versao").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
    if versao > VERSAO {
        return Err(ErroProjecto::VersaoNova(versao));
    }
    // Um projecto da versão 1 lê-se tal como está: a 2 só junta as hesitações às sugestões.
    let mut projecto: Projecto = serde_json::from_value(valor)?;
    crate::corte::fala::limpar_projecto(&mut projecto);
    validar(&projecto)?;
    Ok(projecto)
}

/// Abre um projecto do disco.
pub fn abrir(caminho: &Path) -> Result<Projecto, ErroProjecto> {
    let texto = fs::read_to_string(caminho)?;
    de_json(&texto)
}

/// Verifica a coerência interna (ids únicos, clips que apontam para brutos que existem, tempos com sentido).
pub fn validar(p: &Projecto) -> Result<(), ErroProjecto> {
    let invalido = |m: String| Err(ErroProjecto::Invalido(m));
    let mut ids = std::collections::HashSet::new();
    for b in &p.brutos {
        if !ids.insert(b.id.as_str()) {
            return invalido(format!("bruto repetido: {}", b.id));
        }
    }
    let mut ids_clips = std::collections::HashSet::new();
    for f in &p.linha_do_tempo.faixas {
        for c in &f.clips {
            if !ids_clips.insert(c.id.as_str()) {
                return invalido(format!("clip repetido: {}", c.id));
            }
            if !ids.contains(c.bruto_id.as_str()) {
                return invalido(format!("o clip {} aponta para um bruto que não está no projecto ({})", c.id, c.bruto_id));
            }
            if let Some(x) = c.por_cima.as_ref().filter(|x| !ids.contains(x.bruto_id.as_str()) || x.inicio_ms < 0) {
                return invalido(format!("o clip {} mostra um bruto que não está no projecto ({})", c.id, x.bruto_id));
            }
            if c.saida_ms <= c.entrada_ms || c.entrada_ms < 0 || c.posicao_ms < 0 {
                return invalido(format!("o clip {} tem tempos sem sentido", c.id));
            }
            if !(c.velocidade > 0.0) {
                return invalido(format!("o clip {} tem velocidade {}", c.id, c.velocidade));
            }
        }
    }
    for s in &p.corte.sugestoes {
        if !ids.contains(s.bruto_id.as_str()) {
            return invalido(format!("a sugestão {} aponta para um bruto que não está no projecto", s.id));
        }
        if s.fim_ms <= s.inicio_ms {
            return invalido(format!("a sugestão {} tem tempos sem sentido", s.id));
        }
    }
    Ok(())
}

fn com_sufixo(caminho: &Path, sufixo: &str) -> PathBuf {
    let mut nome = caminho.as_os_str().to_owned();
    nome.push(sufixo);
    PathBuf::from(nome)
}

/// A versão 2 trouxe as hesitações entre as sugestões do corte.
fn versao_precisa(p: &Projecto) -> u32 {
    if p.corte.sugestoes.iter().any(|s| s.tipo == TipoSugestao::Hesitacao) { 2 } else { 1 }
}

/// Lê só a revisão do projecto no disco (para detectar que outra cópia gravou entretanto).
fn revisao_no_disco(caminho: &Path) -> Option<u64> {
    let texto = fs::read_to_string(caminho).ok()?;
    let valor: serde_json::Value = serde_json::from_str(&texto).ok()?;
    valor.get("revisao")?.as_u64()
}

/// Grava o projecto de forma atómica:
/// 1. recusa se o ficheiro no disco tiver uma revisão mais nova do que a do projecto aberto;
/// 2. escreve tudo num `.tmp` e força a escrita no disco;
/// 3. copia o ficheiro actual para `.anterior` (fica sempre uma versão boa se algo falhar);
/// 4. troca o `.tmp` pelo ficheiro.
///
/// Sobe a `revisao` e escreve `gravado_em`. Devolve o projecto como ficou gravado.
pub fn gravar(caminho: &Path, projecto: &Projecto) -> Result<Projecto, ErroProjecto> {
    validar(projecto)?;
    if let Some(no_disco) = revisao_no_disco(caminho) {
        if no_disco > projecto.revisao {
            return Err(ErroProjecto::Conflito { no_disco, aberto: projecto.revisao });
        }
    }
    let mut p = projecto.clone();
    p.formato = FORMATO.into();
    p.versao = versao_precisa(&p);
    p.revisao += 1;
    p.gravado_em = agora();
    let texto = serde_json::to_string_pretty(&p)?;

    if let Some(pasta) = caminho.parent() {
        if !pasta.as_os_str().is_empty() {
            fs::create_dir_all(pasta)?;
        }
    }
    let tmp = com_sufixo(caminho, ".tmp");
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(texto.as_bytes())?;
        f.sync_all()?;
    }
    if caminho.exists() {
        fs::copy(caminho, com_sufixo(caminho, ".anterior"))?;
    }
    fs::rename(&tmp, caminho)?;
    Ok(p)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn bruto(id: &str) -> Bruto {
        Bruto {
            id: id.into(),
            nome: format!("{id}.MP4"),
            original: Original { caminho: format!("E:/brutos/{id}.MP4"), disco: Some("DAVI".into()), tamanho_bytes: 10, modificado_em: None, resumo: None },
            comprimido: None,
            media: Media { duracao_ms: 10_000, ..Default::default() },
            claquete: None,
        ruido_da_sala: None,
        }
    }

    fn clip(id: &str, bruto: &str) -> Clip {
        Clip { id: id.into(), bruto_id: bruto.into(), entrada_ms: 0, saida_ms: 1000, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }
    }

    fn pasta_de_teste(nome: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("hn-estudio-teste-{nome}-{}", novo_id()));
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn novo_projecto_vai_e_volta_em_json() {
        let mut p = novo("Reel teste", None);
        p.brutos.push(bruto("b1"));
        p.linha_do_tempo.faixas[0].clips.push(clip("c1", "b1"));
        let texto = serde_json::to_string(&p).unwrap();
        assert_eq!(de_json(&texto).unwrap(), p);
        assert_eq!(p.destino.largura, 1080);
        assert_eq!(p.destino.volume_lufs, -14.0);
    }

    #[test]
    fn campos_em_falta_ficam_com_valor_por_omissao() {
        let texto = r#"{"formato":"hn-estudio-projecto","versao":1,"id":"x","criado_em":"a","gravado_em":"a",
            "peca":{},"destino":{"codigo":"reels","nome":"Reels","largura":1080,"altura":1920,"fps":30,
            "codec_video":"h264","volume_lufs":-14}}"#;
        let p = de_json(texto).unwrap();
        assert_eq!(p.linha_do_tempo.faixas.len(), 2);
        assert_eq!(p.destino.pico_real_dbtp, -1.0);
        assert!(p.capa.is_none());
        assert_eq!(p.ia, Default::default());
        assert_eq!(p.ritmo.manda, ritmo::QuemManda::Misto);
        assert!(p.imagem.clips.is_empty());
    }

    #[test]
    fn recusa_outros_ficheiros_e_versoes_novas() {
        assert!(matches!(de_json(r#"{"a":1}"#), Err(ErroProjecto::NaoEProjecto)));
        let mut v = serde_json::to_value(novo("x", None)).unwrap();
        v["versao"] = 99.into();
        assert!(matches!(de_json(&v.to_string()), Err(ErroProjecto::VersaoNova(99))));
    }

    #[test]
    fn valida_clips_e_brutos() {
        let mut p = novo("x", None);
        p.linha_do_tempo.faixas[0].clips.push(clip("c1", "nao-existe"));
        assert!(matches!(validar(&p), Err(ErroProjecto::Invalido(_))));
        p.brutos.push(bruto("nao-existe"));
        assert!(validar(&p).is_ok());
        p.linha_do_tempo.faixas[0].clips[0].saida_ms = 0;
        assert!(validar(&p).is_err());
    }

    /// Um editor que não conhece as hesitações tem de dizer que é preciso actualizá-lo, e não que o ficheiro está estragado.
    #[test]
    fn so_sobe_a_versao_com_o_que_um_editor_antigo_nao_le() {
        let pasta = pasta_de_teste("versao");
        let caminho = pasta.join("x.hnestudio");
        let mut p = novo("x", None);
        p.brutos.push(bruto("b"));
        p = gravar(&caminho, &p).unwrap();
        assert_eq!(p.versao, 1);
        // Um projecto de antes de haver o visto das legendas abre com elas.
        let mut antigo = serde_json::to_value(&p).unwrap();
        antigo["legendas"]["estilo"].as_object_mut().unwrap().remove("ligadas").unwrap();
        assert!(serde_json::from_value::<Projecto>(antigo).unwrap().legendas.estilo.ligadas);
        p.corte.sugestoes.push(Sugestao { id: "s".into(), tipo: TipoSugestao::Hesitacao, bruto_id: "b".into(), inicio_ms: 0, fim_ms: 500, motivo: String::new(), estado: EstadoSugestao::Aceite });
        gravar(&caminho, &p).unwrap();
        assert_eq!(abrir(&caminho).unwrap().versao, 2);
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn grava_atomico_com_anterior_e_recusa_conflito() {
        let pasta = pasta_de_teste("gravar");
        let caminho = pasta.join("reel.hnestudio");
        let p = novo("Reel", None);
        let g1 = gravar(&caminho, &p).unwrap();
        assert_eq!(g1.revisao, 1);
        assert!(!com_sufixo(&caminho, ".anterior").exists());
        let g2 = gravar(&caminho, &g1).unwrap();
        assert_eq!(g2.revisao, 2);
        assert!(com_sufixo(&caminho, ".anterior").exists());
        assert!(!com_sufixo(&caminho, ".tmp").exists());
        assert_eq!(abrir(&caminho).unwrap().revisao, 2);
        // Uma cópia antiga (revisão 1) não pode pisar a gravação mais nova.
        assert!(matches!(gravar(&caminho, &g1), Err(ErroProjecto::Conflito { no_disco: 2, aberto: 1 })));
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn duracao_do_clip_conta_a_velocidade() {
        let mut c = clip("c", "b");
        c.velocidade = 0.5;
        assert_eq!(c.duracao_ms(), 2000);
    }
}
