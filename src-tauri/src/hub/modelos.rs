//! Os modelos da equipa: Marketing › Marcas › Modelos, no Hub. São ficheiros de marca como os outros, com a conta de quem
//! está a usar e as regras que o Hub já tem (`marketing_marcas_pode_gerir`, `…_pode_retirar`).
//!
//! Partilhar é um passo à parte de guardar: um ficheiro de marca abre-o quem tiver o link, e um modelo de campanha por
//! lançar fica só no computador até alguém o partilhar.
//!
//! O que sobe é um ficheiro `.hnmod`: um ZIP com o documento (`documento.hnfoto` ou `.hnvetor`) e a ficha (`modelo.json`).

use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::AsyncWriteExt;

use super::cliente::ClienteDoHub;
use super::drive::{encontrar_ou_criar, enviar_ficheiro, limite_da_subida, Acesso, FicheiroNoDrive};
use super::marca::{validar_codigo, validar_id};
use super::descargas;
use crate::modelos::{ferramenta_de, meu, pasta_da_equipa};
use crate::motores::trabalhos::{self, Trabalho};
use crate::motores::{a_parte, Erro, Resultado};

const FORMATO: &str = "HNMOD";
const EXTENSAO: &str = "hnmod";
/// As pastas do Drive onde o Hub guarda os modelos: `Marcas/<marca>/Modelos` (marcasDoMarketing.ts, `carregarNoDrive`).
const PASTA_DAS_MARCAS: &str = "Marcas";
const PASTA_DOS_MODELOS: &str = "Modelos";
const MAIOR_FICHA: u64 = 4 << 20;
const MAIOR_DOCUMENTO: u64 = if cfg!(test) { 1000 } else { 2 << 30 };

const SEM_PERMISSAO: &str = "sem_permissao_no_hub";

impl From<descargas::Erro> for Erro {
    fn from(e: descargas::Erro) -> Self {
        // À parte de «o Windows não deixou mexer no ficheiro», que tem o mesmo código.
        Self::novo(if e.codigo == "sem_permissao" { SEM_PERMISSAO } else { e.codigo }, e.detalhe)
    }
}

/// Uma frase do Hub ou do Drive: já vem em português e vai tal e qual.
fn do_hub(frase: String) -> Erro {
    // As frases de `cliente.rs`: sem ligação e sem sessão resolvem-se de outra maneira, e o ecrã di-lo na língua da pessoa.
    let comeca = |v: &[&str]| v.iter().any(|c| frase.starts_with(c));
    let codigo = if comeca(&["Sem ligação ao Hub", "O Hub demorou", "A ligação ao Hub caiu"]) {
        "sem_rede"
    } else if comeca(&["A sessão do Hub", "A sessão expirou", "Entra primeiro"]) {
        "sem_sessao"
    } else {
        "hub"
    };
    Erro::novo(codigo, frase)
}

#[derive(Clone, Debug, Deserialize)]
struct Linha {
    id: String,
    marca_codigo: String,
    nome: String,
    uso: Option<String>,
    drive_file_id: Option<String>,
    criado_em: Option<String>,
    criado_por: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ModeloDaEquipa {
    pub id: String,
    pub marca: String,
    pub nome: String,
    pub uso: Option<String>,
    /// O ficheiro no Drive: muda em cada versão.
    pub ficheiro: String,
    pub criado_em: Option<String>,
    /// Quem o partilhou; `null` se a conta não pode ver o nome.
    pub por: Option<String>,
    /// O que já está neste computador; `null` enquanto não se traz.
    pub modelo: Option<Trabalho>,
}

fn id_do_drive(id: &str) -> Resultado<&str> {
    let certo = !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if certo { Ok(id) } else { Err(Erro::novo("pedido_invalido", id)) }
}

fn ja_ca_esta(pasta: &Path, ficheiro: &str) -> Option<Trabalho> {
    ["hnfoto", "hnvetor"].iter().map(|e| pasta.join(format!("{ficheiro}.{e}"))).filter(|c| c.exists()).find_map(|c| trabalhos::ler(&c).ok()).filter(|t| t.dados.is_object())
}

/// O `formato` escreve-o o próprio Hub ao gravar a linha, pela extensão de `ficheiro_original` (trigger `marketing_marca_ficheiros_formato`):
/// de `x.hnmod` faz `HNMOD`.
async fn ler_do_hub(hub: &ClienteDoHub, pasta: &Path) -> Resultado<Vec<ModeloDaEquipa>> {
    let linhas: Vec<Linha> = descargas::ler(
        hub,
        &format!("marketing_marca_ficheiros?select=id,marca_codigo,nome,uso,drive_file_id,criado_em,criado_por&seccao=eq.modelos&formato=eq.{FORMATO}&retirado_em=is.null&order=nome.asc,id.asc&limit=1000"),
    )
    .await?;
    if linhas.is_empty() {
        descargas::confirmar_acesso(hub).await?; // vazio por não haver, ou por a conta não os poder ver?
    }
    #[derive(Deserialize)]
    struct Pessoa {
        id: String,
        full_name: Option<String>,
    }
    let mut quem: Vec<&str> = linhas.iter().filter_map(|l| l.criado_por.as_deref()).filter(|i| validar_id(i).is_ok()).collect();
    quem.sort_unstable();
    quem.dedup();
    // Só dá os nomes: sem eles, a lista vê-se na mesma.
    let pessoas: Vec<Pessoa> = if quem.is_empty() { vec![] } else { descargas::ler(hub, &format!("profiles?select=id,full_name&id=in.({})", quem.join(","))).await.unwrap_or_default() };
    Ok(linhas
        .into_iter()
        .filter_map(|l| {
            let ficheiro = l.drive_file_id.filter(|d| id_do_drive(d).is_ok())?;
            Some(ModeloDaEquipa {
                por: l.criado_por.and_then(|i| pessoas.iter().find(|p| p.id == i)?.full_name.clone()),
                modelo: ja_ca_esta(pasta, &ficheiro),
                id: l.id,
                marca: l.marca_codigo,
                nome: l.nome,
                uso: l.uso,
                criado_em: l.criado_em,
                ficheiro,
            })
        })
        .collect())
}

/// A última lista que o Hub deu: sem rede ou sem sessão, é por ela que se sabe quais dos ficheiros em `Equipa` ainda contam.
/// Estão lá também as versões antigas e os retirados.
const ULTIMA_LISTA: &str = "ultima-lista";

fn ultima_lista(pasta: &Path) -> Vec<Value> {
    std::fs::read(pasta.join(ULTIMA_LISTA)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn lembrar(pasta: &Path, lista: &[Value]) {
    // Se falhar, só faz falta sem rede: não estraga o que se acabou de fazer.
    let a_meio = pasta.join(format!("{ULTIMA_LISTA}.novo"));
    let _ = std::fs::create_dir_all(pasta).and_then(|()| std::fs::write(&a_meio, json!(lista).to_string())).and_then(|()| std::fs::rename(&a_meio, pasta.join(ULTIMA_LISTA)));
}

/// O que se mudou agora vale já, mesmo que a lista não se consiga ler a seguir. `None`: saiu.
fn lembrar_um(pasta: &Path, id: &str, muda: impl FnOnce(Option<Value>) -> Option<Value>) {
    let mut lista = ultima_lista(pasta);
    let era = lista.iter().position(|m| m["id"] == id).map(|i| lista.remove(i));
    lista.extend(muda(era));
    lembrar(pasta, &lista);
}

async fn listar(hub: &ClienteDoHub, pasta: &Path) -> Resultado<Vec<ModeloDaEquipa>> {
    let r = ler_do_hub(hub, pasta).await;
    match &r {
        Ok(v) => lembrar(pasta, &v.iter().map(|m| json!({ "id": m.id, "marca": m.marca, "nome": m.nome, "uso": m.uso, "ficheiro": m.ficheiro, "criado_em": m.criado_em, "por": m.por })).collect::<Vec<_>>()),
        // Quem deixou de os poder ver também não os vê sem rede.
        Err(e) if e.codigo == SEM_PERMISSAO => lembrar(pasta, &[]),
        Err(_) => {}
    }
    r
}

/// Os da última lista que já estão neste computador.
fn guardados(pasta: &Path) -> Vec<Value> {
    let mut lista = ultima_lista(pasta);
    lista.retain_mut(|m| {
        let Some(t) = m["ficheiro"].as_str().filter(|f| id_do_drive(f).is_ok()).and_then(|f| ja_ca_esta(pasta, f)) else { return false };
        m["modelo"] = json!(t);
        true
    });
    lista
}

/// O que não é para fora deste computador: a ligação ao Hub, quem o guardou, e o que ficou por registar.
fn para_fora(dados: &Value) -> Value {
    let mut d = dados.clone();
    if let Some(o) = d.as_object_mut() {
        for k in ["equipa", "por", "subido", "pedido", "origem"] {
            o.remove(k);
        }
    }
    d
}

fn embrulhar(modelo: &Path, dados: &Value, para: &Path) -> Resultado<()> {
    let zip_falhou = |e: zip::result::ZipError| Erro::novo("outro", e);
    let mut z = zip::ZipWriter::new(std::fs::File::create(para)?);
    let o = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).large_file(true);
    z.start_file("modelo.json", o).map_err(zip_falhou)?;
    z.write_all(para_fora(dados).to_string().as_bytes())?;
    z.start_file(format!("documento.{}", modelo.extension().unwrap_or_default().to_string_lossy()), o).map_err(zip_falhou)?;
    std::io::copy(&mut std::fs::File::open(modelo)?, &mut z)?;
    z.finish().map_err(zip_falhou)?;
    Ok(())
}

/// Do ficheiro que veio do Drive só se aproveitam o documento e a ficha, com nomes dados por nós.
fn desembrulhar(ficheiro: &Path, pasta: &Path, nome: &str) -> Resultado<Trabalho> {
    let mau = |d: &str| Erro::novo("modelo_estragado", d);
    let mut z = zip::ZipArchive::new(std::fs::File::open(ficheiro)?).map_err(|e| mau(&e.to_string()))?;
    let mut ficha = String::new();
    z.by_name("modelo.json").map_err(|e| mau(&e.to_string()))?.take(MAIOR_FICHA).read_to_string(&mut ficha).map_err(|e| mau(&e.to_string()))?;
    let mut dados: Value = serde_json::from_str(&ficha).map_err(|e| mau(&e.to_string()))?;
    // O que o ecrã precisa de encontrar. Uma ficha a meio não pode deixar a lista toda por abrir.
    let cadeias = |v: &Value| v.as_array().is_some_and(|a| a.iter().all(Value::is_string));
    let partes = dados["partes"].as_array().is_some_and(|a| a.iter().all(|p| p["id"].is_u64() && p["nome"].is_string() && p["tipo"].is_string() && p["muda"].is_boolean()));
    for (certo, campo) in [(partes, "partes"), (cadeias(&dados["medidas"]), "medidas"), (dados["nome"].is_string(), "nome"), (dados["versao"].is_u64(), "versao")] {
        if !certo {
            return Err(mau(campo));
        }
    }
    // A miniatura mostra-se tal como vem: só pode ser uma imagem que já cá está, nunca um endereço.
    if !dados["miniatura"].as_str().is_some_and(|m| m.starts_with("data:image/")) {
        dados["miniatura"] = Value::Null;
    }
    dados = para_fora(&dados);
    let extensao = ["hnfoto", "hnvetor"].into_iter().find(|e| z.by_name(&format!("documento.{e}")).is_ok()).ok_or_else(|| mau("documento"))?;
    let destino = pasta.join(format!("{nome}.{extensao}"));
    dados["ferramenta"] = json!(ferramenta_de(&destino)?);
    let a_meio = destino.with_extension("novo");
    let copiado = (|| {
        let mut d = z.by_name(&format!("documento.{extensao}")).map_err(|e| mau(&e.to_string()))?.take(MAIOR_DOCUMENTO + 1);
        let n = std::io::copy(&mut d, &mut std::fs::File::create(&a_meio)?).map_err(|e| mau(&e.to_string()))?;
        if n > MAIOR_DOCUMENTO { Err(Erro::novo("grande_de_mais", "")) } else { Ok(()) }
    })();
    if let Err(e) = copiado {
        let _ = std::fs::remove_file(&a_meio);
        return Err(e);
    }
    trabalhos::escrever_dados(&destino, &dados)?;
    std::fs::rename(&a_meio, &destino)?;
    trabalhos::ler(&destino)
}

/// Um ficheiro de passagem: apaga-se, corra como correr.
struct DePassagem(PathBuf);
impl DePassagem {
    fn novo() -> Self {
        Self(std::env::temp_dir().join(format!("hn-modelo-{}.{EXTENSAO}", crate::projecto::novo_id())))
    }
}
impl Drop for DePassagem {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

async fn trazer(hub: &ClienteDoHub, ficheiro: &str, pasta: PathBuf) -> Resultado<Trabalho> {
    use futures_util::StreamExt;
    let nome = id_do_drive(ficheiro)?.to_owned();
    // Um de cada vez: a lista pode pedir o mesmo outra vez antes de o primeiro chegar.
    static VEZ: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _vez = VEZ.lock().await;
    if let Some(t) = ja_ca_esta(&pasta, &nome) {
        return Ok(t);
    }
    let caiu = || Erro::novo("sem_rede", "");
    let mut fluxo = descargas::abrir_no_drive(hub, &nome).await?.bytes_stream();
    let zip = DePassagem::novo();
    let mut f = tokio::fs::File::create(&zip.0).await?;
    let mut total = 0;
    while let Some(b) = tokio::time::timeout(std::time::Duration::from_secs(60), fluxo.next()).await.map_err(|_| caiu())? {
        let b = b.map_err(|_| caiu())?;
        total += b.len() as u64;
        if total > MAIOR_DOCUMENTO + MAIOR_FICHA {
            return Err(Erro::novo("grande_de_mais", ""));
        }
        f.write_all(&b).await?;
    }
    f.flush().await?;
    drop(f);
    a_parte(move || {
        std::fs::create_dir_all(&pasta)?;
        desembrulhar(&zip.0, &pasta, &nome)
    })
    .await
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Permissoes {
    pub partilhar: bool,
    pub retirar: bool,
}

async fn permissoes(hub: &ClienteDoHub) -> Resultado<Permissoes> {
    if let Err(e) = hub.sessao_valida().await {
        // Sem rede a sessão fica guardada; recusada ou por entrar, não há.
        return Err(Erro::novo(if hub.tem_sessao().await { "sem_rede" } else { "sem_sessao" }, e));
    }
    let (partilhar, retirar) = tokio::try_join!(
        hub.chamar::<Option<bool>>("marketing_marcas_pode_gerir", json!({})),
        hub.chamar::<Option<bool>>("marketing_marcas_pode_retirar", json!({})),
    )
    .map_err(do_hub)?;
    Ok(Permissoes { partilhar: partilhar == Some(true), retirar: retirar == Some(true) })
}

/// Altera uma linha, só se ela ainda for a que se viu. Se não mudou nenhuma, diz porquê.
async fn alterar(hub: &ClienteDoHub, id: &str, ficheiro: &str, corpo: Value) -> Resultado<()> {
    validar_id(id).map_err(|e| Erro::novo("pedido_invalido", e))?;
    let filtro = format!("id=eq.{id}&seccao=eq.modelos&retirado_em=is.null");
    let pedido = corpo.as_object().cloned().unwrap_or_default();
    let r = hub.escrever::<Value>(reqwest::Method::PATCH, &format!("marketing_marca_ficheiros?{filtro}&drive_file_id=eq.{}&select=id", id_do_drive(ficheiro)?), corpo).await;
    let Err(frase) = r else { return Ok(()) };
    let agora: Vec<Value> = descargas::ler(hub, &format!("marketing_marca_ficheiros?select=drive_file_id,nome,uso&{filtro}")).await?;
    Err(match agora.first() {
        None => Erro::novo("ja_retirado", ""),
        // O Hub gravou e foi só a resposta que se perdeu: está lá tudo o que se pediu, e não só o mesmo ficheiro.
        // Retirar não entra aqui: se a linha ainda se encontra, não foi retirada.
        Some(l) if pedido.contains_key("nome") && ["drive_file_id", "nome", "uso"].iter().all(|c| pedido.get(*c).is_none_or(|v| &l[*c] == v)) => return Ok(()),
        Some(l) if l["drive_file_id"] != ficheiro => Erro::novo("mudou_no_hub", ""),
        _ => do_hub(frase),
    })
}

/// Sobe o modelo e regista-o nas Marcas. Só depois de registado deixa de ser «só deste computador».
async fn partilhar(hub: &ClienteDoHub, app: Option<&tauri::AppHandle>, subida_id: &str, modelo: PathBuf, uso: Option<&str>, equipa: PathBuf) -> Resultado<Trabalho> {
    let mut dados = trabalhos::ler(&modelo)?.dados;
    let nome = dados["nome"].as_str().map(str::trim).filter(|n| !n.is_empty()).ok_or_else(|| Erro::novo("modelo_estragado", "nome"))?.to_owned();
    let marca = dados["marca"].as_str().unwrap_or_default().to_owned();
    validar_codigo(&marca).map_err(|e| Erro::novo("sem_marca", e))?;
    if !permissoes(hub).await?.partilhar {
        return Err(Erro::novo(SEM_PERMISSAO, ""));
    }
    #[derive(Deserialize)]
    struct Marca {
        nome: String,
    }
    let marcas: Vec<Marca> = descargas::ler(hub, &format!("marketing_marcas?select=nome&activa=is.true&codigo=eq.{marca}")).await?;
    let Some(pasta_da_marca) = marcas.into_iter().next() else { return Err(Erro::novo("sem_marca", marca)) };

    // O último pedido que se fez ao Hub e a que não se soube a resposta: em que linha, com que ficheiro e com que nome. O número da
    // linha é dado aqui, por isso sabe-se se é a nossa mesmo que alguém a tenha mudado ou retirado entretanto.
    if let Some(id) = dados["pedido"]["id"].as_str().map(str::to_owned) {
        validar_id(&id).map_err(|e| Erro::novo("pedido_invalido", e))?;
        let la: Vec<Value> = descargas::ler(hub, &format!("marketing_marca_ficheiros?select=drive_file_id,retirado_em&id=eq.{id}&seccao=eq.modelos")).await?;
        match la.first() {
            Some(l) if !l["retirado_em"].is_null() => return Err(Erro::novo("ja_retirado", "")),
            // Chegou: a equipa tem o que se mandou.
            Some(l) if l["drive_file_id"] == dados["pedido"]["ficheiro"] => {
                dados["equipa"] = dados["pedido"].clone();
                trabalhos::escrever_dados(&modelo, &dados)?;
            }
            // A linha é nossa e já tem outro ficheiro: foi outra pessoa, e não se passa por cima.
            Some(_) if !dados["equipa"].is_object() => return Err(Erro::novo("mudou_no_hub", "")),
            // Não chegou. O que a equipa tem compara-se a seguir, como sempre.
            _ => {}
        }
    }

    let ficheiro_original = format!("{}.{EXTENSAO}", modelo.file_stem().unwrap_or_default().to_string_lossy());
    // Já tinha subido e só falhou o registo: não sobe outra vez.
    let subido: Option<FicheiroNoDrive> = serde_json::from_value(dados["subido"].clone()).ok();
    let no_drive = match subido {
        Some(f) => f,
        None => {
            // Uma versão nova de um que já saiu de lá, ou que alguém mudou entretanto, recusa-se antes de subir o ficheiro.
            if let (Some(id), Some(ficheiro)) = (dados["equipa"]["id"].as_str(), dados["equipa"]["ficheiro"].as_str()) {
                validar_id(id).map_err(|e| Erro::novo("pedido_invalido", e))?;
                let la: Vec<Value> = descargas::ler(hub, &format!("marketing_marca_ficheiros?select=id,drive_file_id&id=eq.{id}&seccao=eq.modelos&retirado_em=is.null")).await?;
                match la.first() {
                    None => return Err(Erro::novo("ja_retirado", "")),
                    Some(l) if l["drive_file_id"] != ficheiro => return Err(Erro::novo("mudou_no_hub", "")),
                    _ => {}
                }
            }
            let zip = DePassagem::novo();
            let (de, d, para) = (modelo.clone(), dados.clone(), zip.0.clone());
            a_parte(move || embrulhar(&de, &d, &para)).await?;
            let total = std::fs::metadata(&zip.0)?.len();
            if total > limite_da_subida(hub) {
                return Err(Erro::novo("grande_de_mais", ""));
            }
            let raiz = encontrar_ou_criar(hub, PASTA_DAS_MARCAS, None).await.map_err(do_hub)?;
            let da_marca = encontrar_ou_criar(hub, &pasta_da_marca.nome, Some(&raiz.id)).await.map_err(do_hub)?;
            let destino = encontrar_ou_criar(hub, PASTA_DOS_MODELOS, Some(&da_marca.id)).await.map_err(do_hub)?;
            let f = enviar_ficheiro(hub, app, subida_id, &zip.0, total, &destino.id, &ficheiro_original, "application/octet-stream", Acesso::Link).await.map_err(do_hub)?;
            dados["subido"] = serde_json::to_value(&f).unwrap_or_default();
            trabalhos::escrever_dados(&modelo, &dados)?;
            f
        }
    };
    id_do_drive(&no_drive.file_id)?;
    let mut corpo = json!({
        "nome": nome, "drive_file_id": no_drive.file_id, "drive_file_url": no_drive.file_url, "ficheiro_original": ficheiro_original,
        "mime_type": no_drive.mime_type, "tamanho": no_drive.size,
    });
    if let Some(uso) = uso {
        corpo["uso"] = json!(uso);
    }
    let frase = uso.map(str::to_owned);
    let da_equipa = dados["equipa"]["id"].as_str().map(str::to_owned).zip(dados["equipa"]["ficheiro"].as_str().map(str::to_owned));
    // Primeiro vê-se o que lá está: este ficheiro pode já ter chegado da outra vez, e só a resposta se ter perdido.
    let la: Vec<Value> = match &da_equipa {
        Some((id, _)) => {
            validar_id(id).map_err(|e| Erro::novo("pedido_invalido", e))?;
            descargas::ler(hub, &format!("marketing_marca_ficheiros?select=id,drive_file_id,nome,uso&id=eq.{id}&seccao=eq.modelos&retirado_em=is.null")).await?
        }
        None => vec![],
    };
    // Se o nome não se mudou aqui, vale o que lá está: alguém pode tê-lo mudado depois de se fazer esta versão.
    if let Some(agora) = la.first().and_then(|l| l["nome"].as_str()).filter(|_| dados["equipa"]["nome"] == nome) {
        corpo["nome"] = json!(agora);
        dados["nome"] = json!(agora);
    }
    let ja_chegou = la.into_iter().next().filter(|l| l["drive_file_id"] == no_drive.file_id);
    // Escreve-se antes de pedir: a resposta pode perder-se. Repetir uma partilha pede sempre a mesma linha.
    let id = da_equipa.as_ref().map(|(id, _)| id.as_str()).or(dados["pedido"]["id"].as_str()).map_or_else(crate::projecto::novo_id, str::to_owned);
    // Só com um ficheiro novo: é por ele que depois se sabe se chegou. Se só muda o nome, `alterar` confirma-o.
    if ja_chegou.is_none() {
        dados["pedido"] = json!({ "id": id, "ficheiro": no_drive.file_id, "nome": corpo["nome"] });
        trabalhos::escrever_dados(&modelo, &dados)?;
    }
    match (ja_chegou, da_equipa) {
        // Fica no Hub o nome e a frase que a pessoa acabou de mandar, como quando se muda o nome.
        (Some(l), _) => {
            if ["nome", "uso"].iter().any(|c| corpo.get(*c).is_some_and(|v| *v != l[*c])) {
                alterar(hub, &id, &no_drive.file_id, corpo).await?;
            }
        }
        // Uma versão nova de um que a equipa já tem: a mesma linha, com o ficheiro novo.
        (None, Some((_, ficheiro))) => alterar(hub, &id, &ficheiro, corpo).await?,
        _ => {
            let mut linha = corpo;
            linha["id"] = json!(id);
            linha["marca_codigo"] = json!(marca);
            linha["seccao"] = json!("modelos");
            hub.escrever::<Value>(reqwest::Method::POST, "marketing_marca_ficheiros?select=id", linha).await.map_err(do_hub)?;
        }
    }
    dados["equipa"] = json!({ "id": id, "ficheiro": no_drive.file_id, "nome": dados["nome"] });
    trabalhos::escrever_dados(&modelo, &dados)?;
    a_parte(move || {
        // O ficheiro é o mesmo: passa para o sítio dos da equipa em vez de se descarregar.
        std::fs::create_dir_all(&equipa)?;
        let para = equipa.join(format!("{}.{}", no_drive.file_id, modelo.extension().unwrap_or_default().to_string_lossy()));
        trabalhos::escrever_dados(&para, &para_fora(&dados))?;
        std::fs::rename(&modelo, &para)?;
        let _ = std::fs::remove_file(modelo.with_extension("json"));
        lembrar_um(&equipa, dados["equipa"]["id"].as_str().unwrap_or_default(), |era| {
            let mut m = era.unwrap_or_else(|| json!({ "id": dados["equipa"]["id"], "marca": marca, "uso": null, "criado_em": null, "por": null }));
            m["nome"] = dados["nome"].clone();
            m["ficheiro"] = json!(no_drive.file_id);
            if let Some(f) = frase {
                m["uso"] = json!(f);
            }
            Some(m)
        });
        trabalhos::ler(&para)
    })
    .await
}

fn da_equipa(app: &tauri::AppHandle) -> Resultado<(PathBuf, PathBuf)> {
    let equipa = pasta_da_equipa(app)?;
    Ok((equipa.parent().map(Path::to_path_buf).unwrap_or_default(), equipa))
}

/// Os modelos que a equipa partilhou, em todas as marcas que a conta pode ver.
#[tauri::command]
pub async fn hub_modelos_lista(hub: tauri::State<'_, ClienteDoHub>, app: tauri::AppHandle) -> Resultado<Vec<ModeloDaEquipa>> {
    listar(&hub, &pasta_da_equipa(&app)?).await
}

/// Sem rede ou sem sessão: os que já estão neste computador.
#[tauri::command]
pub async fn hub_modelos_guardados(app: tauri::AppHandle) -> Resultado<Vec<Value>> {
    let pasta = pasta_da_equipa(&app)?;
    a_parte(move || Ok(guardados(&pasta))).await
}

/// Traz um para este computador, se ainda cá não estiver.
#[tauri::command]
pub async fn hub_modelos_trazer(hub: tauri::State<'_, ClienteDoHub>, app: tauri::AppHandle, ficheiro: String) -> Resultado<Trabalho> {
    trazer(&hub, &ficheiro, pasta_da_equipa(&app)?).await
}

#[tauri::command]
pub async fn hub_modelos_pode(hub: tauri::State<'_, ClienteDoHub>) -> Resultado<Permissoes> {
    permissoes(&hub).await
}

/// `uso`: a frase que o Hub mostra por baixo do nome.
#[tauri::command]
pub async fn hub_modelos_partilhar(hub: tauri::State<'_, ClienteDoHub>, app: tauri::AppHandle, subida_id: String, modelo: String, uso: Option<String>) -> Resultado<Trabalho> {
    let (pasta, equipa) = da_equipa(&app)?;
    partilhar(&hub, Some(&app), &subida_id, meu(&pasta, &modelo)?, uso.as_deref(), equipa).await
}

#[tauri::command]
pub async fn hub_modelos_mudar_nome(hub: tauri::State<'_, ClienteDoHub>, app: tauri::AppHandle, id: String, ficheiro: String, nome: String) -> Resultado<()> {
    alterar(&hub, &id, &ficheiro, json!({ "nome": nome })).await?;
    lembrar_um(&pasta_da_equipa(&app)?, &id, |m| m.map(|mut m| { m["nome"] = json!(nome); m }));
    Ok(())
}

/// Deixa de se ver nas Marcas e aqui. O ficheiro continua no Drive, como no Hub.
#[tauri::command]
pub async fn hub_modelos_retirar(hub: tauri::State<'_, ClienteDoHub>, app: tauri::AppHandle, id: String, ficheiro: String) -> Resultado<()> {
    retirar(&hub, &id, &ficheiro, &pasta_da_equipa(&app)?).await
}

async fn retirar(hub: &ClienteDoHub, id: &str, ficheiro: &str, equipa: &Path) -> Resultado<()> {
    match alterar(hub, id, ficheiro, json!({ "retirado_em": chrono::Utc::now().to_rfc3339() })).await {
        // Já lá não está: foi outra pessoa, ou fomos nós e só a resposta se perdeu. É o que se queria.
        Err(e) if e.codigo != "ja_retirado" => return Err(e),
        _ => {}
    }
    lembrar_um(equipa, id, |_| None);
    Ok(())
}

#[cfg(test)]
mod testes;
