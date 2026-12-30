//! Módulo Página. A paginação é feita por um programa à parte, o `hn-pagina` (`motor-pagina/`), que o editor lança, vigia e
//! volta a lançar se cair. Aqui está a conversa com ele e a pasta dos trabalhos; o que se pede e o que se mostra é do ecrã
//! (`src/ecras/pagina/`).

mod partilha;

use std::sync::Arc;

use serde_json::{json, Value};

use crate::motores::trabalhos::{self, Tipo, Trabalho};
use crate::motores::{a_parte, conferir, Erro, Motor, Resultado};

const TIPO: Tipo = Tipo { nome: "Página", extensao: "hnpagina" };

/// O motor da Página, guardado pelo Tauri.
pub struct MotorDaPagina(Arc<Motor>);

impl Default for MotorDaPagina {
    fn default() -> Self {
        Self(Arc::new(Motor::novo("hn-pagina")))
    }
}

/// O que o ecrã pode mandar ao motor. Gravar o trabalho passa por `pagina_guardar`, que sabe onde.
const PEDIDOS: &[&str] = &[
    "novo", "abrir", "aceitar", "recusar", "fechar", "verificar", "estado", "ler", "letras", "quadro", "ponteiro", "tecla", "texto", "compor", "ferramenta", "fazer", "colocar",
    "exportar", "miniatura",
];

/// O tamanho do JSON (4 bytes, little-endian), o JSON, e a tela em RGBA se a houver: uma viagem só, porque nas ferramentas
/// de arrasto cada uma conta.
fn junto(v: &Value, dados: &[u8]) -> tauri::ipc::Response {
    let v = v.to_string();
    let mut tudo = Vec::with_capacity(4 + v.len() + dados.len());
    tudo.extend_from_slice(&u32::try_from(v.len()).unwrap_or(0).to_le_bytes());
    tudo.extend_from_slice(v.as_bytes());
    tudo.extend_from_slice(dados);
    tauri::ipc::Response::new(tudo)
}

#[tauri::command]
pub async fn pagina_pedir(motor: tauri::State<'_, MotorDaPagina>, app: tauri::AppHandle, pedido: Value, partilhada: bool) -> Result<tauri::ipc::Response, Erro> {
    conferir(&pedido, PEDIDOS)?;
    let motor = motor.0.clone();
    a_parte(move || {
        let (mut v, dados) = motor.pedir(&app, pedido)?;
        if let Some(onde) = partilhada.then(|| partilha::escrever(&dados)).flatten() {
            v["partilhada"] = json!([onde, dados.len()]);
            return Ok(junto(&v, &[]));
        }
        Ok(junto(&v, &dados))
    })
    .await
}

/// Entrega ao ecrã a memória por onde passam as telas. Onde não houver, diz porquê, e elas vão na resposta.
#[tauri::command]
pub async fn pagina_partilhar(janela: tauri::WebviewWindow) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || partilha::ligar(&janela)).await.map_err(|e| e.to_string())?
}

/// Pára o motor a meio do que está a fazer. O próximo pedido lança outro, sem nenhum documento aberto.
#[tauri::command]
pub fn pagina_parar(motor: tauri::State<'_, MotorDaPagina>) {
    motor.0.parar();
}

/// Os trabalhos de Página deste computador, o mexido há menos tempo primeiro.
#[tauri::command]
pub async fn pagina_trabalhos(app: tauri::AppHandle) -> Resultado<Vec<Trabalho>> {
    a_parte(move || trabalhos::listar(&TIPO, &trabalhos::pasta(&TIPO, &app)?)).await
}

/// Dá sítio a um trabalho novo e grava nele o que está aberto no motor.
#[tauri::command]
pub async fn pagina_criar(motor: tauri::State<'_, MotorDaPagina>, app: tauri::AppHandle, titulo: String, dados: Value) -> Resultado<Trabalho> {
    let motor = motor.0.clone();
    a_parte(move || {
        let caminho = trabalhos::nome_livre(&TIPO, &trabalhos::pasta(&TIPO, &app)?, &titulo)?;
        motor.pedir(&app, json!({"pedido": "guardar", "caminho": caminho}))?;
        trabalhos::escrever_dados(&caminho, &dados)?;
        trabalhos::ler(&caminho)
    })
    .await
}

/// Grava o trabalho aberto por cima de si próprio. Só escreve na pasta dos trabalhos.
#[tauri::command]
pub async fn pagina_guardar(motor: tauri::State<'_, MotorDaPagina>, app: tauri::AppHandle, caminho: String, dados: Value) -> Resultado<Value> {
    let motor = motor.0.clone();
    a_parte(move || {
        let caminho = trabalhos::nosso(&TIPO, &trabalhos::pasta(&TIPO, &app)?, &caminho)?;
        let (v, _) = motor.pedir(&app, json!({"pedido": "guardar", "caminho": caminho}))?;
        trabalhos::escrever_dados(&caminho, &dados)?;
        Ok(v)
    })
    .await
}

/// O que se sabe de um trabalho além do documento, sem o gravar.
#[tauri::command]
pub async fn pagina_anotar(app: tauri::AppHandle, caminho: String, dados: Value) -> Resultado<()> {
    a_parte(move || trabalhos::escrever_dados(&trabalhos::nosso(&TIPO, &trabalhos::pasta(&TIPO, &app)?, &caminho)?, &dados)).await
}

/// Põe no documento um ficheiro que não está no disco: um logótipo do Hub, ou o que se colou.
#[tauri::command]
pub async fn pagina_bytes(motor: tauri::State<'_, MotorDaPagina>, app: tauri::AppHandle, extensao: String, bytes: Vec<u8>, pedido: Value) -> Result<tauri::ipc::Response, Erro> {
    conferir(&pedido, &["colocar"])?;
    if !["svg", "ai", "eps", "pdf", "png", "jpg", "jpeg", "webp"].contains(&extensao.as_str()) {
        return Err(Erro::novo("formato_desconhecido", extensao));
    }
    // Numa pasta só dele: o motor procura as imagens ligadas ao lado do ficheiro, e na pasta temporária há de tudo.
    let pasta = std::env::temp_dir().join(format!("hn-pagina-{}", crate::projecto::novo_id()));
    let ficheiro = pasta.join(format!("ficheiro.{extensao}"));
    let motor = motor.0.clone();
    a_parte(move || {
        std::fs::create_dir_all(&pasta)?;
        let r = std::fs::write(&ficheiro, bytes).map_err(Erro::from).and_then(|()| {
            let mut pedido = pedido;
            pedido["caminho"] = json!(ficheiro);
            motor.pedir(&app, pedido)
        });
        let _ = std::fs::remove_dir_all(&pasta);
        let (v, dados) = r?;
        Ok(junto(&v, &dados))
    })
    .await
}
