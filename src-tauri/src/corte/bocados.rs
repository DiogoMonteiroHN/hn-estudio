//! Brutos compridos por bocados: o som vai a transcrever em partes de até 15 minutos e o texto à IA em partes de umas 1500
//! palavras. Cada parte guarda-se logo que chega: se a rede cair ou o editor fechar, a seguir só se paga o que falta.

use std::future::Future;
use std::path::{Path, PathBuf};

use serde::{de::DeserializeOwned, Serialize};

use super::ferramentas;
use crate::projecto::Palavra;

/// O Hub aceita 40 MB; a 16 bits são ~1 MB por minuto. E uma parte que falhe não obriga a repetir a hora toda.
const SOM_NO_MAXIMO_MS: i64 = 15 * 60_000;
/// Procura-se um silêncio no último terço da parte.
const SOM_NO_MINIMO_MS: i64 = 10 * 60_000;
/// Um silêncio mais curto do que isto pode ser uma sílaba fraca: aí as duas partes sobrepõem-se.
const SILENCIO_CERTO_MS: i64 = 500;
const SOBREPOSICAO_MS: i64 = 10_000;

pub const PALAVRAS_NO_MAXIMO: usize = 1500;
/// O fim da parte anterior, que a IA também lê: uma frase repetida pode ter ficado dos dois lados.
const PALAVRAS_DE_ANTES: usize = 80;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Bocado {
    pub inicio_ms: i64,
    pub fim_ms: i64,
}

/// Onde partir o som. As partes encostam no meio do maior silêncio; sem silêncio que chegue, sobrepõem-se.
pub fn do_som(duracao_ms: i64, silencios: &[(i64, i64)]) -> Vec<Bocado> {
    let mut v = Vec::new();
    let mut de = 0;
    while duracao_ms - de > SOM_NO_MAXIMO_MS {
        let (a, b) = (de + SOM_NO_MINIMO_MS, de + SOM_NO_MAXIMO_MS);
        let melhor = silencios.iter().map(|&(i, f)| (i.max(a), f.min(b))).filter(|(i, f)| f - i >= SILENCIO_CERTO_MS).max_by_key(|(i, f)| f - i);
        let (fim, seguinte) = match melhor {
            Some((i, f)) => ((i + f) / 2, (i + f) / 2),
            None => (b, b - SOBREPOSICAO_MS),
        };
        v.push(Bocado { inicio_ms: de, fim_ms: fim });
        de = seguinte;
    }
    v.push(Bocado { inicio_ms: de, fim_ms: duracao_ms });
    v
}

/// Junta as palavras das partes, já com os tempos do bruto. Onde se sobrepõem, passa-se de uma para a outra no maior
/// intervalo entre palavras: nenhuma se perde nem vem duas vezes.
pub fn juntar(partes: Vec<(Bocado, Vec<Palavra>)>) -> Vec<Palavra> {
    let meio = |w: &Palavra| (w.inicio_ms + w.fim_ms) / 2;
    let mut v: Vec<Palavra> = Vec::new();
    let mut fim_anterior = 0;
    for (b, palavras) in partes {
        let novas = palavras.into_iter().map(|w| Palavra { inicio_ms: w.inicio_ms + b.inicio_ms, fim_ms: w.fim_ms + b.inicio_ms, ..w });
        if b.inicio_ms < fim_anterior {
            // Os dois lados da sobreposição podem ter uma palavra cortada: conta o meio dela.
            let (de, ate) = (b.inicio_ms + 1000, fim_anterior - 1000);
            let dentro: Vec<&Palavra> = v.iter().filter(|w| w.fim_ms >= de && w.inicio_ms <= ate).collect();
            let costura = match dentro.windows(2).max_by_key(|x| x[1].inicio_ms - x[0].fim_ms) {
                Some(x) => (x[0].fim_ms + x[1].inicio_ms) / 2,
                None => (de + ate) / 2,
            };
            v.retain(|w| meio(w) < costura);
            v.extend(novas.filter(|w| meio(w) >= costura));
        } else {
            v.extend(novas);
        }
        fim_anterior = b.fim_ms;
    }
    v
}

/// Onde partir o texto: na maior pausa. Cada parte é (primeira palavra que se lê, primeira que conta, fim).
pub fn do_texto(palavras: &[Palavra], maximo: usize) -> Vec<(usize, usize, usize)> {
    let mut v = Vec::new();
    let mut de = 0;
    while palavras.len() - de > maximo {
        let fim = (de + maximo * 2 / 3..=de + maximo).max_by_key(|&i| palavras[i].inicio_ms - palavras[i - 1].fim_ms).unwrap_or(de + maximo);
        v.push((de.saturating_sub(PALAVRAS_DE_ANTES), de, fim));
        de = fim;
    }
    v.push((de.saturating_sub(PALAVRAS_DE_ANTES), de, palavras.len()));
    v
}

// ───────────────────────── O que já se pagou ─────────────────────────

fn resumo(trabalho: &str) -> String {
    let h = trabalho.bytes().fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3));
    format!("{h:016x}")
}

/// Quantos se guardam. São ficheiros pequenos; os mais antigos saem.
const PAGOS_NO_MAXIMO: usize = 500;

/// Um trabalho acabado, que serve às outras peças deste computador: o que se ouviu de um ficheiro, o que a IA leu num texto.
/// É a fala das pessoas: fica na pasta das transcrições, e nunca vai para o registo.
pub struct Pago {
    ficheiro: PathBuf,
}

impl Pago {
    /// `trabalho` diz tudo o que muda o resultado, como na `Guarda`.
    pub fn novo(raiz: &Path, trabalho: &str) -> Self {
        Pago { ficheiro: raiz.join("pagos").join(format!("{}.json", resumo(trabalho))) }
    }

    /// `None` também quando está estragado: faz-se outra vez.
    pub fn ler<T: DeserializeOwned>(&self) -> Option<T> {
        serde_json::from_slice(&std::fs::read(&self.ficheiro).ok()?).ok()
    }

    pub fn esquecer(&self) {
        let _ = std::fs::remove_file(&self.ficheiro);
    }

    /// Sem conseguir guardar, só se perde o poder servir a outra peça.
    pub fn guardar(&self, x: &impl Serialize) {
        let _ = crate::ia::guardado::escrever(&self.ficheiro, x);
        let Some(lista) = self.ficheiro.parent().and_then(|p| std::fs::read_dir(p).ok()) else { return };
        let mut v: Vec<_> = lista.flatten().filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path()))).collect();
        v.sort_unstable();
        for (_, f) in v.iter().take(v.len().saturating_sub(PAGOS_NO_MAXIMO)) {
            let _ = std::fs::remove_file(f);
        }
    }
}

/// Os resultados das partes de um trabalho por acabar, em ficheiros. Acabado, apagam-se.
pub struct Guarda {
    pasta: PathBuf,
}

impl Guarda {
    /// `trabalho` diz tudo o que muda o resultado (o ficheiro, o modelo, o texto pedido): se mudar, é outro trabalho.
    pub fn nova(raiz: &Path, trabalho: &str) -> Self {
        Guarda { pasta: raiz.join("bocados").join(resumo(trabalho)) }
    }

    /// O resultado guardado desta parte ou, se não há, o de `fazer`, guardado logo.
    pub async fn parte<T: Serialize + DeserializeOwned, F: Future<Output = Result<T, String>>>(&self, n: usize, fazer: impl FnOnce() -> F) -> Result<T, String> {
        let f = self.pasta.join(format!("{n}.json"));
        if let Some(x) = std::fs::read(&f).ok().and_then(|b| serde_json::from_slice(&b).ok()) {
            return Ok(x);
        }
        let x = fazer().await?;
        // Sem conseguir guardar continua-se: só se perde o poder retomar.
        let _ = crate::ia::guardado::escrever(&f, &x);
        Ok(x)
    }

    pub fn acabou(&self) {
        let _ = std::fs::remove_dir_all(&self.pasta);
    }
}

/// Tira uma parte do som já extraído, para outro FLAC.
pub fn tirar_som(som: &Path, b: Bocado, saida: &Path) -> Result<(), String> {
    let s = |ms: i64| format!("{:.3}", ms as f64 / 1000.0);
    let r = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-y", "-ss", &s(b.inicio_ms), "-t", &s(b.fim_ms - b.inicio_ms), "-i"])
        .arg(som)
        .args(["-c:a", "flac", "-sample_fmt", "s16"])
        .arg(saida)
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if r.status.success() { Ok(()) } else { Err(format!("o ffmpeg não conseguiu partir o som: {}", String::from_utf8_lossy(&r.stderr).trim())) }
}

/// Transcreve um som comprido por partes. `transcrever` recebe o ficheiro de cada uma; `andar`, quantas de quantas.
pub async fn ouvir<F: Future<Output = Result<(Vec<Palavra>, Option<String>), String>>>(
    som: &Path,
    duracao_ms: i64,
    silencios: &[(i64, i64)],
    guarda: &Guarda,
    andar: impl Fn(usize, usize),
    transcrever: impl Fn(PathBuf) -> F,
) -> Result<(Vec<Palavra>, Option<String>), String> {
    let partes = do_som(duracao_ms, silencios);
    if partes.len() == 1 {
        return transcrever(som.to_path_buf()).await;
    }
    let mut feitas = Vec::new();
    let mut lingua = None;
    for (n, &b) in partes.iter().enumerate() {
        andar(n, partes.len());
        let (palavras, l): (Vec<Palavra>, Option<String>) = guarda
            .parte(n, || async {
                let f = som.with_extension(format!("{n}.flac"));
                let (de, para) = (som.to_path_buf(), f.clone());
                tauri::async_runtime::spawn_blocking(move || tirar_som(&de, b, &para)).await.map_err(|e| e.to_string())??;
                let r = transcrever(f.clone()).await;
                let _ = std::fs::remove_file(&f);
                r
            })
            .await
            .map_err(|e| if n > 0 { format!("{e} (ouvi {n} de {} partes; ao analisar outra vez, continua daí)", partes.len()) } else { e })?;
        lingua = lingua.or(l);
        feitas.push((b, palavras));
    }
    Ok((juntar(feitas), lingua))
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::sync::Mutex;

    const MIN: i64 = 60_000;
    fn w(t: &str, i: i64, f: i64) -> Palavra {
        Palavra { texto: t.into(), inicio_ms: i, fim_ms: f, confianca: None }
    }

    #[test]
    fn o_som_parte_se_nos_silencios_e_nunca_passa_do_limite() {
        assert_eq!(do_som(15 * MIN, &[]).len(), 1);
        let v = do_som(40 * MIN, &[(5 * MIN, 6 * MIN), (11 * MIN, 11 * MIN + 900), (13 * MIN, 13 * MIN + 2000), (24 * MIN, 24 * MIN + 300)]);
        assert_eq!(v[0], Bocado { inicio_ms: 0, fim_ms: 13 * MIN + 1000 }, "o maior silêncio do último terço");
        assert_eq!(v[1].inicio_ms, v[0].fim_ms);
        // O silêncio seguinte é curto demais: as partes sobrepõem-se.
        assert_eq!(v[2].inicio_ms, v[1].fim_ms - SOBREPOSICAO_MS);
        assert_eq!(v.last().unwrap().fim_ms, 40 * MIN);
        for d in [16, 29, 31, 90, 200] {
            let v = do_som(d * MIN, &[]);
            assert!(v.iter().all(|b| b.fim_ms - b.inicio_ms <= SOM_NO_MAXIMO_MS && b.fim_ms > b.inicio_ms));
            assert!(v.windows(2).all(|x| x[1].inicio_ms <= x[0].fim_ms) && v[0].inicio_ms == 0);
        }
    }

    /// Uma palavra a cada meio segundo, ouvida em duas partes sobrepostas com os tempos uns milésimos ao lado.
    #[test]
    fn na_costura_nao_se_perde_nem_se_repete_nenhuma_palavra() {
        let (a, b) = (Bocado { inicio_ms: 0, fim_ms: 60_000 }, Bocado { inicio_ms: 50_000, fim_ms: 100_000 });
        let certas: Vec<Palavra> = (0..200).map(|i| w(&format!("p{i}"), i * 500, i * 500 + if i == 110 { 200 } else { 420 })).collect();
        let ouve = |b: Bocado, erro: i64| -> Vec<Palavra> {
            certas.iter().filter(|x| x.fim_ms > b.inicio_ms && x.inicio_ms < b.fim_ms).map(|x| w(&x.texto, x.inicio_ms - b.inicio_ms + erro, x.fim_ms - b.inicio_ms + erro)).collect()
        };
        let r = juntar(vec![(a, ouve(a, 0)), (b, ouve(b, 35))]);
        assert_eq!(r.iter().map(|x| &x.texto).collect::<Vec<_>>(), certas.iter().map(|x| &x.texto).collect::<Vec<_>>());
        assert!(r.windows(2).all(|x| x[0].inicio_ms < x[1].inicio_ms));
        // Encostadas, só se somam os inícios.
        let r = juntar(vec![(a, vec![w("x", 100, 200)]), (Bocado { inicio_ms: 60_000, fim_ms: 90_000 }, vec![w("y", 100, 200)])]);
        assert_eq!((r[1].inicio_ms, r.len()), (60_100, 2));
    }

    #[test]
    fn o_texto_parte_se_na_maior_pausa_e_leva_o_fim_da_parte_anterior() {
        let p: Vec<Palavra> = (0..4000i64).map(|i| w("a", i * 400 + if i >= 1200 { 3000 } else { 0 }, i * 400 + 300 + if i >= 1200 { 3000 } else { 0 })).collect();
        let v = do_texto(&p, PALAVRAS_NO_MAXIMO);
        assert_eq!(v[0], (0, 0, 1200));
        assert_eq!((v[1].0, v[1].1), (1120, 1200));
        assert!(v.iter().all(|x| x.2 - x.1 <= PALAVRAS_NO_MAXIMO) && v.windows(2).all(|x| x[0].2 == x[1].1) && v.last().unwrap().2 == 4000);
        assert_eq!(do_texto(&p[..10], PALAVRAS_NO_MAXIMO), [(0, 0, 10)]);
        assert_eq!(do_texto(&[], PALAVRAS_NO_MAXIMO), [(0, 0, 0)]);
    }

    #[test]
    fn os_pagos_nao_se_trocam_e_os_mais_antigos_saem() {
        let raiz = std::env::temp_dir().join(format!("hn-pagos-{}", crate::projecto::novo_id()));
        let um = Pago::novo(&raiz, "um");
        assert!(um.ler::<String>().is_none());
        um.guardar(&"olá");
        assert_eq!(um.ler::<String>().as_deref(), Some("olá"));
        assert!(Pago::novo(&raiz, "outro").ler::<String>().is_none());
        // Estragado a meio de escrever: salta-se, e o seguinte põe-se por cima.
        std::fs::write(&um.ficheiro, "\"ol").unwrap();
        assert!(um.ler::<String>().is_none());
        um.guardar(&"adeus");
        assert_eq!(um.ler::<String>().as_deref(), Some("adeus"));
        // Cheia, com este o mais antigo de todos: sai ele, e só ele.
        std::fs::File::options().append(true).open(&um.ficheiro).unwrap().set_modified(std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000_000)).unwrap();
        for i in 1..PAGOS_NO_MAXIMO {
            std::fs::write(raiz.join("pagos").join(format!("{i}.json")), "1").unwrap();
        }
        let novo = Pago::novo(&raiz, "novo");
        novo.guardar(&"novo");
        assert!(!um.ficheiro.exists() && novo.ficheiro.exists());
        assert_eq!(std::fs::read_dir(raiz.join("pagos")).unwrap().count(), PAGOS_NO_MAXIMO);
        std::fs::remove_dir_all(raiz).unwrap();
    }

    /// Com o ffmpeg a sério: 31 minutos de som, a rede cai na segunda parte, e à segunda só se pede o que falta.
    #[tokio::test(flavor = "multi_thread")]
    async fn retoma_sem_voltar_a_pagar() {
        let pasta = std::env::temp_dir().join(format!("hn-bocados-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let som = pasta.join("voz.flac");
        let ok = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "sine=f=300:r=16000", "-t", "1860", "-ac", "1", "-c:a", "flac", "-sample_fmt", "s16"])
            .arg(&som)
            .status();
        if !matches!(ok, Ok(s) if s.success()) {
            eprintln!("ffmpeg indisponível: teste ignorado");
            return;
        }
        let guarda = Guarda::nova(&pasta, "este som");
        let pedidos = Mutex::new(Vec::new());
        let vai = |cai: bool| {
            let pedidos = &pedidos;
            ouvir(&som, 1_860_000, &[], &guarda, |_, _| {}, move |f| {
                let dura = crate::corte::sondar::sondar(&f).map(|m| m.duracao_ms).unwrap_or(0);
                pedidos.lock().unwrap().push(dura);
                async move { if cai && pedidos.lock().unwrap().len() == 2 { Err("sem rede".to_string()) } else { Ok((vec![w("olá", 20_000, 20_300)], Some("por".into()))) } }
            })
        };
        let e = vai(true).await.unwrap_err();
        assert!(e.starts_with("sem rede (ouvi 1 de 3 partes"), "{e}");
        let (p, l) = vai(false).await.unwrap();
        assert_eq!(p.iter().map(|x| x.inicio_ms).collect::<Vec<_>>(), [20_000, 15 * MIN - 10_000 + 20_000, 30 * MIN - 20_000 + 20_000]);
        assert_eq!(l.as_deref(), Some("por"));
        let feitos = pedidos.lock().unwrap().clone();
        assert_eq!(feitos.len(), 4, "a primeira parte só se pagou uma vez");
        assert!((feitos[0] - 15 * MIN).abs() < 100, "{feitos:?}");
        guarda.acabou();
        assert!(!guarda.pasta.exists());
        std::fs::remove_dir_all(pasta).unwrap();
    }
}
