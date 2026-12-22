//! «Testar a subida»: mede até que tamanho a subida para o Drive aguenta pelas funções que o
//! Hub já tem, com ficheiros de teste gerados aqui (bytes sem significado, nada da empresa).
//!
//! Porque é preciso medir: cada pedido a uma função do servidor do Hub tem tempo máximo
//! (documentação do Supabase: 150 s no plano gratuito, 400 s nos pagos) e o tamanho que cabe
//! nesse tempo depende da internet de quem sobe. Sem medir, não se sabe se um bruto de
//! 500 MB passa.
//!
//! Os ficheiros vão para `<raiz do Drive do marketing>/HN Estúdio — testes de subida/` e no fim
//! de cada um vão para o LIXO do Drive (`google-drive-delete` com `trash: true`, recuperável
//! 30 dias). O ficheiro temporário no computador apaga-se sempre.

use std::time::Instant;

use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;

use super::cliente::ClienteDoHub;
use super::config::DRIVE_DO_MARKETING;
use super::drive::{enviar_ficheiro, Acesso};

pub const PASTA_DE_TESTES: &str = "HN Estúdio — testes de subida";

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct ResultadoDoTeste {
    pub tamanho_mb: u64,
    pub ok: bool,
    pub segundos: f64,
    /// Velocidade média em MB/s (só quando subiu).
    pub mb_por_segundo: Option<f64>,
    pub erro: Option<String>,
    /// O ficheiro de teste foi para o lixo do Drive (false = ficou lá; apagar à mão).
    pub foi_para_o_lixo: bool,
}

#[derive(Deserialize)]
struct Pasta {
    id: String,
}

/// Bytes pseudo-aleatórios (xorshift), para nenhuma camada comprimir o teste.
pub fn bloco_de_teste(semente: u64, tamanho: usize) -> Vec<u8> {
    let mut x = semente | 1;
    let mut v = Vec::with_capacity(tamanho);
    while v.len() < tamanho {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        v.extend_from_slice(&x.to_le_bytes());
    }
    v.truncate(tamanho);
    v
}

async fn criar_ficheiro(caminho: &std::path::Path, mb: u64) -> Result<(), String> {
    let mut f = tokio::fs::File::create(caminho)
        .await
        .map_err(|e| format!("Não consegui criar o ficheiro de teste: {e}"))?;
    let bloco = bloco_de_teste(mb, 1 << 20);
    for _ in 0..mb {
        f.write_all(&bloco)
            .await
            .map_err(|e| format!("Não consegui escrever o ficheiro de teste (disco cheio?): {e}"))?;
    }
    f.flush().await.map_err(|e| e.to_string())
}

/// Sobe ficheiros de teste dos tamanhos dados (em MB, por ordem). Pára no primeiro que falhar:
/// os maiores também falhariam.
pub async fn testar_subida(
    hub: &ClienteDoHub,
    app: Option<&tauri::AppHandle>,
    subida_id: &str,
    tamanhos_mb: &[u64],
) -> Result<Vec<ResultadoDoTeste>, String> {
    if tamanhos_mb.is_empty() || tamanhos_mb.iter().any(|&t| t == 0 || t > 4096) {
        return Err("Tamanhos de teste entre 1 e 4096 MB.".into());
    }
    let pasta: Pasta = hub
        .funcao(
            "google-drive-find-or-create-folder",
            serde_json::json!({ "name": PASTA_DE_TESTES, "department_code": DRIVE_DO_MARKETING }),
        )
        .await?;

    let mut resultados = Vec::new();
    for &mb in tamanhos_mb {
        let caminho = std::env::temp_dir().join(format!("hn-estudio-teste-{mb}MB.bin"));
        let total = mb * 1_048_576;
        let mut r = ResultadoDoTeste {
            tamanho_mb: mb,
            ok: false,
            segundos: 0.0,
            mb_por_segundo: None,
            erro: None,
            foi_para_o_lixo: false,
        };
        match criar_ficheiro(&caminho, mb).await {
            Err(e) => r.erro = Some(e),
            Ok(()) => {
                let inicio = Instant::now();
                let nome = format!("teste-de-subida-{mb}MB.bin");
                let envio = enviar_ficheiro(
                    hub, app, subida_id, &caminho, total, &pasta.id, &nome, "application/octet-stream", Acesso::Link,
                )
                .await;
                r.segundos = (inicio.elapsed().as_secs_f64() * 10.0).round() / 10.0;
                match envio {
                    Ok(f) => {
                        r.ok = true;
                        r.mb_por_segundo = Some(((mb as f64 / r.segundos.max(0.1)) * 10.0).round() / 10.0);
                        r.foi_para_o_lixo = hub
                            .funcao::<serde_json::Value>(
                                "google-drive-delete",
                                serde_json::json!({
                                    "fileId": f.file_id,
                                    "department_code": DRIVE_DO_MARKETING,
                                    "trash": true,
                                }),
                            )
                            .await
                            .is_ok();
                    }
                    Err(e) => r.erro = Some(e),
                }
            }
        }
        let _ = tokio::fs::remove_file(&caminho).await;
        let falhou = !r.ok;
        resultados.push(r);
        if falhou {
            break;
        }
    }
    Ok(resultados)
}

/// O maior ficheiro que deve caber num pedido, à velocidade medida, com 20% de folga.
pub fn maior_que_cabe(mb_por_segundo: f64, limite_segundos: f64) -> u64 {
    (mb_por_segundo * limite_segundos * 0.8).floor().max(0.0) as u64
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn bloco_tem_o_tamanho_e_nao_e_repetitivo() {
        let b = bloco_de_teste(7, 1 << 20);
        assert_eq!(b.len(), 1 << 20);
        assert_ne!(&b[0..8], &b[8..16]);
        assert_ne!(bloco_de_teste(7, 64), bloco_de_teste(8, 64));
    }

    #[test]
    fn estimativa_do_limite() {
        // 2,5 MB/s (≈ 20 Mbit/s de subida): 300 MB em 150 s, 800 MB em 400 s, com folga.
        assert_eq!(maior_que_cabe(2.5, 150.0), 300);
        assert_eq!(maior_que_cabe(2.5, 400.0), 800);
        assert_eq!(maior_que_cabe(0.0, 400.0), 0);
    }

    #[tokio::test]
    async fn cria_o_ficheiro_de_teste() {
        let c = std::env::temp_dir().join("hn-estudio-teste-unidade.bin");
        criar_ficheiro(&c, 2).await.unwrap();
        assert_eq!(tokio::fs::metadata(&c).await.unwrap().len(), 2 * 1_048_576);
        tokio::fs::remove_file(&c).await.unwrap();
    }
}
