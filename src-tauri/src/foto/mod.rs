//! Módulo Foto. A imagem é tratada por um programa à parte, o `hn-foto` (`motor-foto/`), que o editor lança, vigia e volta
//! a lançar se cair. Aqui está a conversa com ele e a pasta dos trabalhos; o que se pede e o que se mostra é do ecrã
//! (`src/ecras/foto/`).

mod partilha;
mod processo;
mod trabalhos;

use std::sync::Arc;

use serde::Serialize;
use serde_json::{json, Value};

pub use processo::Motor;
use trabalhos::Trabalho;

/// Um erro que o ecrã diz na língua de quem está a usar: o código escolhe a frase, o detalhe é o que o sistema disse.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Erro {
    pub codigo: String,
    pub detalhe: String,
}

impl Erro {
    fn novo(codigo: &str, detalhe: impl std::fmt::Display) -> Self {
        Self { codigo: codigo.into(), detalhe: detalhe.to_string() }
    }
}

impl From<std::io::Error> for Erro {
    fn from(e: std::io::Error) -> Self {
        use std::io::ErrorKind as K;
        let codigo = match e.kind() {
            K::NotFound => "ficheiro_nao_encontrado",
            K::PermissionDenied => "sem_permissao",
            K::StorageFull => "disco_cheio",
            _ => "outro",
        };
        Self::novo(codigo, e)
    }
}

type Resultado<T> = Result<T, Erro>;

/// Fora do fio da janela: um pedido pode demorar segundos (abrir um PSD grande).
async fn a_parte<T: Send + 'static>(f: impl FnOnce() -> Resultado<T> + Send + 'static) -> Resultado<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| Erro::novo("outro", e))?
}

/// O que o ecrã pode mandar fazer ao motor directamente. Gravar o trabalho passa por `foto_guardar`, que sabe onde.
const PEDIDOS: &[&str] = &["novo", "abrir", "estado", "fazer", "colocar", "desfazer", "refazer", "largar", "aceitar", "ir_para", "consultar", "histograma", "exportar", "fontes", "fechar"];
const COM_PIXEIS: &[&str] = &["tela", "miniatura", "seleccao"];

fn conferir(pedido: &Value, lista: &[&str]) -> Resultado<()> {
    match pedido["pedido"].as_str() {
        Some(p) if lista.contains(&p) => Ok(()),
        p => Err(Erro::novo("pedido_invalido", p.unwrap_or("—"))),
    }
}

#[tauri::command]
pub async fn foto_pedir(motor: tauri::State<'_, Arc<Motor>>, app: tauri::AppHandle, pedido: Value) -> Resultado<Value> {
    conferir(&pedido, PEDIDOS)?;
    let motor = motor.inner().clone();
    a_parte(move || motor.pedir(&app, pedido).map(|(v, _)| v)).await
}

/// Imagem do motor: largura e altura (4 bytes cada, little-endian) e os píxeis a seguir.
#[tauri::command]
pub async fn foto_pixeis(motor: tauri::State<'_, Arc<Motor>>, app: tauri::AppHandle, pedido: Value) -> Result<tauri::ipc::Response, Erro> {
    conferir(&pedido, COM_PIXEIS)?;
    let pedido_com_partilha = pedido["partilha"].as_bool() == Some(true);
    let motor = motor.inner().clone();
    a_parte(move || {
        let (v, dados) = motor.pedir(&app, pedido)?;
        let lado = |k: &str| u32::try_from(v[k].as_u64().unwrap_or(0)).unwrap_or(0).to_le_bytes();
        let mut tudo = Vec::with_capacity(8 + dados.len());
        tudo.extend_from_slice(&lado("largura"));
        tudo.extend_from_slice(&lado("altura"));
        // Só com o cabeçalho, a resposta diz ao ecrã que os píxeis estão na memória partilhada.
        if pedido_com_partilha && !dados.is_empty() && partilha::escrever(&dados) {
            return Ok(tauri::ipc::Response::new(tudo));
        }
        tudo.extend_from_slice(&dados);
        Ok(tauri::ipc::Response::new(tudo))
    })
    .await
}

/// Pede a memória partilhada com o ecrã. `false`: não há, e os píxeis vão nas respostas.
#[tauri::command]
pub async fn foto_partilhar(janela: tauri::WebviewWindow) -> bool {
    a_parte(move || Ok(partilha::abrir(&janela))).await.unwrap_or(false)
}

/// Pára o motor a meio do que está a fazer. O próximo pedido lança outro, sem nenhum documento aberto.
#[tauri::command]
pub fn foto_parar(motor: tauri::State<'_, Arc<Motor>>) {
    motor.parar();
}

/// Os trabalhos de Foto deste computador, o mexido há menos tempo primeiro.
#[tauri::command]
pub async fn foto_trabalhos(app: tauri::AppHandle) -> Resultado<Vec<Trabalho>> {
    a_parte(move || trabalhos::listar(&trabalhos::pasta(&app)?)).await
}

/// Dá sítio a um trabalho novo e grava nele o que está aberto no motor.
#[tauri::command]
pub async fn foto_criar(motor: tauri::State<'_, Arc<Motor>>, app: tauri::AppHandle, titulo: String, dados: Value) -> Resultado<Trabalho> {
    let motor = motor.inner().clone();
    a_parte(move || {
        let caminho = trabalhos::nome_livre(&trabalhos::pasta(&app)?, &titulo)?;
        motor.pedir(&app, json!({"pedido": "guardar", "caminho": caminho}))?;
        trabalhos::escrever_dados(&caminho, &dados)?;
        trabalhos::ler(&caminho)
    })
    .await
}

/// Grava o trabalho aberto por cima de si próprio. Só escreve na pasta dos trabalhos.
#[tauri::command]
pub async fn foto_guardar(motor: tauri::State<'_, Arc<Motor>>, app: tauri::AppHandle, caminho: String, dados: Value) -> Resultado<Value> {
    let motor = motor.inner().clone();
    a_parte(move || {
        let caminho = trabalhos::nosso(&trabalhos::pasta(&app)?, &caminho)?;
        let (v, _) = motor.pedir(&app, json!({"pedido": "guardar", "caminho": caminho}))?;
        trabalhos::escrever_dados(&caminho, &dados)?;
        Ok(v)
    })
    .await
}

/// O que se sabe de um trabalho além da imagem (se já foi entregue, por exemplo), sem gravar a imagem.
#[tauri::command]
pub async fn foto_anotar(app: tauri::AppHandle, caminho: String, dados: Value) -> Resultado<()> {
    a_parte(move || trabalhos::escrever_dados(&trabalhos::nosso(&trabalhos::pasta(&app)?, &caminho)?, &dados)).await
}

/// Põe no documento uma imagem que não está no disco: um logótipo do Hub, ou o que se colou.
#[tauri::command]
pub async fn foto_colocar_bytes(motor: tauri::State<'_, Arc<Motor>>, app: tauri::AppHandle, extensao: String, bytes: Vec<u8>, pedido: Value) -> Resultado<Value> {
    if !["png", "jpg", "jpeg", "webp", "svg"].contains(&extensao.as_str()) {
        return Err(Erro::novo("formato_desconhecido", extensao));
    }
    let motor = motor.inner().clone();
    a_parte(move || {
        let ficheiro = std::env::temp_dir().join(format!("hn-foto-{}.{extensao}", crate::projecto::novo_id()));
        std::fs::write(&ficheiro, bytes)?;
        let mut pedido = pedido;
        pedido["pedido"] = json!("colocar");
        pedido["caminho"] = json!(ficheiro);
        let r = motor.pedir(&app, pedido).map(|(v, _)| v);
        let _ = std::fs::remove_file(&ficheiro);
        r
    })
    .await
}

/// Onde fica a imagem que se entrega: numa pasta ao lado do trabalho, com um nome por usar.
#[tauri::command]
pub async fn foto_para_entregar(app: tauri::AppHandle, titulo: String, extensao: String) -> Resultado<String> {
    if !["png", "jpg", "webp"].contains(&extensao.as_str()) {
        return Err(Erro::novo("formato_desconhecido", extensao));
    }
    a_parte(move || {
        let pasta = trabalhos::pasta(&app)?.join("Entregues");
        std::fs::create_dir_all(&pasta)?;
        Ok(trabalhos::livre(&pasta, &titulo, &extensao).to_string_lossy().into_owned())
    })
    .await
}
