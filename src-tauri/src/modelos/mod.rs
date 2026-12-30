//! Módulo Modelos. Um modelo é uma cópia de um trabalho da Foto ou do Vetor, com uma ficha ao lado que diz o que se pode
//! mudar: `Documentos/HN Estúdio/Modelos/<nome>.hnfoto` (ou `.hnvetor`) e `<nome>.json`. Os da equipa vêm do Hub
//! (`hub/modelos.rs`) e guardam-se em `Modelos/Equipa`. Começar um trabalho é copiar o modelo: nada aqui grava por cima dele.
//!
//! As medidas de uma peça fazem-se num motor só deste módulo, para não mexer no que está aberto na Foto e no Vetor.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{json, Value};

use crate::motores::trabalhos::{self, Tipo, Trabalho};
use crate::motores::{a_parte, conferir, Erro, Motor, Resultado};

const FOTO: Tipo = Tipo { nome: "Foto", extensao: "hnfoto" };
const VETOR: Tipo = Tipo { nome: "Vetor", extensao: "hnvetor" };
const MODELO_DA_FOTO: Tipo = Tipo { nome: "Modelos", extensao: "hnfoto" };
const MODELO_DO_VETOR: Tipo = Tipo { nome: "Modelos", extensao: "hnvetor" };
/// Os da equipa que já se leram, com o nome que têm no Drive.
const EQUIPA: &str = "Equipa";
/// A versão que uma nova veio substituir: não se perde.
const ANTERIORES: &str = "Anteriores";

pub struct MotoresDosModelos {
    foto: Arc<Motor>,
    vetor: Arc<Motor>,
}

impl Default for MotoresDosModelos {
    fn default() -> Self {
        Self { foto: Arc::new(Motor::novo("hn-foto")), vetor: Arc::new(Motor::novo("hn-vetor")) }
    }
}

impl MotoresDosModelos {
    fn de(&self, ferramenta: &str) -> Resultado<Arc<Motor>> {
        match ferramenta {
            "foto" => Ok(self.foto.clone()),
            "vetor" => Ok(self.vetor.clone()),
            f => Err(Erro::novo("pedido_invalido", f)),
        }
    }
}

fn dos_trabalhos(ferramenta: &str) -> Resultado<&'static Tipo> {
    match ferramenta {
        "foto" => Ok(&FOTO),
        "vetor" => Ok(&VETOR),
        f => Err(Erro::novo("pedido_invalido", f)),
    }
}

fn dos_modelos(ferramenta: &str) -> Resultado<&'static Tipo> {
    match ferramenta {
        "foto" => Ok(&MODELO_DA_FOTO),
        "vetor" => Ok(&MODELO_DO_VETOR),
        f => Err(Erro::novo("pedido_invalido", f)),
    }
}

fn pasta(app: &tauri::AppHandle) -> Resultado<PathBuf> {
    trabalhos::pasta(&MODELO_DA_FOTO, app)
}

pub(crate) fn pasta_da_equipa(app: &tauri::AppHandle) -> Resultado<PathBuf> {
    Ok(pasta(app)?.join(EQUIPA))
}

/// A ferramenta de um modelo é a do ficheiro dele.
pub(crate) fn ferramenta_de(caminho: &Path) -> Resultado<&'static str> {
    match caminho.extension().and_then(|e| e.to_str()) {
        Some("hnfoto") => Ok("foto"),
        Some("hnvetor") => Ok("vetor"),
        _ => Err(Erro::novo("pedido_invalido", caminho.display())),
    }
}

/// O caminho, se for de um modelo guardado neste computador. É o único sítio onde se muda, apaga ou grava um modelo.
pub(crate) fn meu(pasta: &Path, caminho: &str) -> Resultado<PathBuf> {
    trabalhos::nosso(dos_modelos(ferramenta_de(Path::new(caminho))?)?, pasta, caminho)
}

/// Para ler servem também os da equipa que já estão neste computador.
fn qualquer(pasta: &Path, caminho: &str) -> Resultado<PathBuf> {
    meu(pasta, caminho).or_else(|_| meu(&pasta.join(EQUIPA), caminho))
}

/// Um nome por usar. A ficha chama-se como o modelo, por isso «X» da Foto e «X» do Vetor não podem viver lado a lado.
fn sitio_livre(pasta: &Path, nome: &str, ferramenta: &str) -> Resultado<PathBuf> {
    std::fs::create_dir_all(pasta)?;
    let tipo = dos_modelos(ferramenta)?;
    let nome: String = nome.chars().take(70).collect(); // o número tem de caber no que `livre` aproveita do nome
    for n in 1.. {
        let nome = if n == 1 { nome.clone() } else { format!("{nome} ({n})") };
        let c = trabalhos::livre(tipo, pasta, &nome, tipo.extensao);
        if ["hnfoto", "hnvetor", "json"].iter().all(|e| !c.with_extension(e).exists()) {
            return Ok(c);
        }
    }
    unreachable!()
}

/// Copia para um nome provisório e só depois lhe dá o certo: uma cópia que fique a meio não passa por modelo.
fn copiar(de: &Path, para: &Path) -> Resultado<()> {
    let a_meio = para.with_extension("novo");
    let r = std::fs::copy(de, &a_meio).and_then(|_| std::fs::rename(&a_meio, para));
    if r.is_err() {
        let _ = std::fs::remove_file(&a_meio);
    }
    Ok(r?)
}

/// O documento e a ficha de um modelo mudam os dois ou nenhum: a ficha sabe o número de cada camada, e com um documento de outra
/// altura apontava para camadas que já lá não estão. Faz-se como a troca das medidas, que se repõe ao abrir se a luz faltar.
fn os_dois(caminho: &Path, dados: &Value, escrever: impl FnOnce(&Path) -> Resultado<()>) -> Resultado<Trabalho> {
    let prontos = a_parte_de(caminho.parent().unwrap_or(Path::new("")), &crate::projecto::novo_id())?;
    std::fs::create_dir_all(&prontos)?;
    let novo = prontos.join(caminho.file_name().unwrap_or_default());
    let r = escrever(&novo).and_then(|()| trabalhos::escrever_dados(&novo, dados)).and_then(|()| trocar_ficheiros(&so_um()?, &prontos, &[caminho]));
    if !prontos.join(A_MEIO).exists() {
        let _ = std::fs::remove_dir_all(&prontos);
    }
    r?;
    trabalhos::ler(caminho)
}

/// Um trabalho a trocar, como estava quando se leu: a data do documento, e a ficha, onde a Foto anota a entrega.
#[derive(serde::Deserialize)]
pub struct ATrocar {
    caminho: String,
    mexido_ms: u64,
    dados: Value,
}

/// Enquanto a troca corre, fica este ficheiro ao pé das cópias. Se ainda lá estiver depois, as cópias são precisas: não se apagam.
const A_MEIO: &str = "a-meio";

/// Onde se preparam as versões novas de uma peça: numa pasta à parte, para nenhum trabalho mudar enquanto não estiverem todas.
fn a_parte_de(pasta: &Path, vez: &str) -> Resultado<PathBuf> {
    if vez.is_empty() || !vez.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(Erro::novo("pedido_invalido", vez));
    }
    Ok(pasta.join(format!(".a-mudar-{vez}")))
}

/// O que ficou preparado de um dia para o outro, porque o programa fechou: os trabalhos nunca chegaram a mudar.
fn limpar_esquecidos(pasta: &Path) {
    let velho = |c: &Path| std::fs::metadata(c).and_then(|m| m.modified()).is_ok_and(|m| m.elapsed().is_ok_and(|d| d.as_secs() > 86_400));
    for c in std::fs::read_dir(pasta).into_iter().flatten().flatten().map(|f| f.path()) {
        if c.is_dir() && c.file_name().is_some_and(|n| n.to_string_lossy().starts_with(".a-mudar-")) && !c.join(A_MEIO).exists() && velho(&c) {
            let _ = std::fs::remove_dir_all(c);
        }
    }
}

/// O antivírus e o OneDrive prendem um ficheiro por instantes.
fn por_no_lugar(de: &Path, para: &Path) -> std::io::Result<()> {
    for _ in 0..5 {
        if std::fs::rename(de, para).is_ok() {
            return Ok(());
        }
        std::thread::sleep(std::time::Duration::from_millis(200));
    }
    std::fs::rename(de, para)
}

/// A marca que ficasse por apagar fazia repor as versões antigas ao abrir o programa: insiste-se, como com os outros ficheiros.
fn tirar_a_marca(prontos: &Path) {
    for _ in 0..5 {
        if std::fs::remove_file(prontos.join(A_MEIO)).is_ok() {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(200));
    }
}

/// Sem isto, a luz a faltar logo a seguir deixava o nome do ficheiro no disco e o conteúdo por escrever.
fn ate_ao_disco(c: &Path) -> std::io::Result<()> {
    std::fs::File::options().write(true).open(c)?.sync_all()
}

/// Põe no lugar as versões preparadas, todas ou nenhuma. Se alguém gravou um dos trabalhos entretanto, não se lhe mexe.
fn trocar(prontos: &Path, trabalhos: &[(PathBuf, u64, Value)]) -> Resultado<Vec<Trabalho>> {
    // Antes de comparar: quem esperou por outra troca tem de ver o que ela lá deixou.
    let trinco = so_um()?;
    for (t, mexido_ms, dados) in trabalhos {
        let agora = trabalhos::ler(t)?;
        if agora.mexido_ms != *mexido_ms || agora.dados != *dados {
            return Err(Erro::novo("mudou_entretanto", ""));
        }
    }
    trocar_ficheiros(&trinco, prontos, &trabalhos.iter().map(|(t, ..)| t.as_path()).collect::<Vec<_>>())?;
    trabalhos.iter().map(|(t, ..)| trabalhos::ler(t)).collect()
}

/// Um programa de cada vez a trocar ou a repor: aberto duas vezes, o segundo tomava a troca do primeiro por uma falha de luz.
fn so_um() -> std::io::Result<std::fs::File> {
    let f = std::fs::File::options().create(true).truncate(false).write(true).open(std::env::temp_dir().join("hn-estudio-modelos.trinco"))?;
    f.lock()?; // larga-se sozinho quando o ficheiro se fecha, ou quando o programa acaba
    Ok(f)
}

/// Cada documento com a sua ficha. `prontos` tem as versões novas, com os mesmos nomes.
fn trocar_ficheiros(_trinco: &std::fs::File, prontos: &Path, documentos: &[&Path]) -> Resultado<()> {
    let mut pares = Vec::new();
    for t in documentos {
        // A cópia faz-se antes de se trocar o primeiro: sem espaço para ela, não se começa.
        for velho in [t.to_path_buf(), t.with_extension("json")] {
            let nome = velho.file_name().unwrap_or_default();
            let (novo, antes) = (prontos.join(nome), prontos.join(format!("{}.antes", nome.to_string_lossy())));
            std::fs::copy(&velho, &antes)?;
            ate_ao_disco(&novo)?;
            ate_ao_disco(&antes)?;
            pares.push((novo, velho, antes));
        }
    }
    if pares.is_empty() {
        return Ok(());
    }
    // A marca só depois de as cópias estarem mesmo no disco: é ela que diz que se pode repor.
    std::fs::write(prontos.join(A_MEIO), "")?;
    ate_ao_disco(&prontos.join(A_MEIO))?;
    for (n, (novo, velho, _)) in pares.iter().enumerate() {
        if let Err(e) = por_no_lugar(novo, velho) {
            let mut voltaram = true;
            for (_, velho, antes) in &pares[..n] {
                voltaram &= por_no_lugar(antes, velho).is_ok();
            }
            if !voltaram {
                return Err(Erro::novo("originais_a_parte", prontos.to_string_lossy()));
            }
            tirar_a_marca(prontos);
            return Err(e.into());
        }
    }
    tirar_a_marca(prontos);
    Ok(())
}

/// O computador desligou-se a meio de uma troca: umas medidas ficaram novas e outras velhas, ou um documento com a ficha do outro.
/// Voltam todas ao que eram. Se alguém já mexeu numa delas depois disso, não se toca em nada e os originais ficam onde estão.
fn acabar_o_que_ficou_a_meio(pasta: &Path) {
    let Ok(_trinco) = so_um() else { return };
    let mexido = |c: &Path| std::fs::metadata(c).and_then(|m| m.modified()).ok();
    for prontos in std::fs::read_dir(pasta).into_iter().flatten().flatten().map(|f| f.path()) {
        let Some(quando) = mexido(&prontos.join(A_MEIO)) else { continue };
        if !prontos.file_name().is_some_and(|n| n.to_string_lossy().starts_with(".a-mudar-")) {
            continue;
        }
        let pares: Vec<(PathBuf, PathBuf)> = std::fs::read_dir(&prontos).into_iter().flatten().flatten().map(|f| f.path())
            .filter_map(|antes| Some((antes.clone(), pasta.join(antes.file_name()?.to_string_lossy().strip_suffix(".antes")?))))
            .collect();
        // Já não há nenhuma por pôr no lugar: a troca acabou, e foi só a marca que ficou.
        if !pares.iter().any(|(_, velho)| velho.file_name().is_some_and(|n| prontos.join(n).exists())) {
            let _ = std::fs::remove_dir_all(&prontos);
            continue;
        }
        if pares.iter().any(|(_, velho)| mexido(velho).is_none_or(|m| m > quando)) {
            continue;
        }
        // Uma cópia vazia não chegou ao disco: não se põe por cima de nada.
        if pares.iter().any(|(antes, _)| std::fs::metadata(antes).map_or(true, |m| m.len() == 0)) {
            continue;
        }
        // Copia-se, em vez de mudar de sítio: se isto também ficar a meio, da próxima vez ainda há de onde repor.
        let repor = |(antes, velho): &(PathBuf, PathBuf)| -> std::io::Result<()> {
            let novo = prontos.join("a-repor");
            std::fs::copy(antes, &novo)?;
            std::fs::File::options().write(true).open(&novo)?.set_modified(quando)?;
            ate_ao_disco(&novo)?;
            por_no_lugar(&novo, velho)
        };
        if pares.iter().all(|p| repor(p).is_ok()) {
            let _ = std::fs::remove_dir_all(&prontos);
        }
    }
}

/// Ao abrir o programa, antes de alguém ler os trabalhos e os modelos.
pub fn arrancar(app: &tauri::AppHandle) {
    for tipo in [&FOTO, &VETOR, &MODELO_DA_FOTO] {
        if let Ok(p) = trabalhos::pasta(tipo, app) {
            acabar_o_que_ficou_a_meio(&p);
        }
    }
}

/// Grava ao lado a versão nova do que está aberto no motor. O trabalho fica como está até `modelos_trocar`.
#[tauri::command]
pub async fn modelos_preparar(motores: tauri::State<'_, MotoresDosModelos>, app: tauri::AppHandle, ferramenta: String, vez: String, caminho: String, dados: Value) -> Resultado<()> {
    let motor = motores.de(&ferramenta)?;
    a_parte(move || {
        let tipo = dos_trabalhos(&ferramenta)?;
        let pasta = trabalhos::pasta(tipo, &app)?;
        let trabalho = trabalhos::nosso(tipo, &pasta, &caminho)?;
        let prontos = a_parte_de(&pasta, &vez)?;
        if !prontos.exists() {
            limpar_esquecidos(&pasta);
        }
        std::fs::create_dir_all(&prontos)?;
        let novo = prontos.join(trabalho.file_name().unwrap_or_default());
        motor.pedir(&app, json!({"pedido": "guardar", "caminho": novo, "soLer": true}))?;
        trabalhos::escrever_dados(&novo, &dados)
    })
    .await
}

/// Põe tudo no lugar. Sem trabalhos, só deita fora o que se preparou.
#[tauri::command]
pub async fn modelos_trocar(app: tauri::AppHandle, ferramenta: String, vez: String, trabalhos: Vec<ATrocar>) -> Resultado<Vec<Trabalho>> {
    a_parte(move || {
        let tipo = dos_trabalhos(&ferramenta)?;
        let pasta = trabalhos::pasta(tipo, &app)?;
        let prontos = a_parte_de(&pasta, &vez)?;
        let nossos = trabalhos.into_iter().map(|t| Ok((trabalhos::nosso(tipo, &pasta, &t.caminho)?, t.mexido_ms, t.dados))).collect::<Resultado<Vec<_>>>()?;
        let r = trocar(&prontos, &nossos);
        if !prontos.join(A_MEIO).exists() {
            let _ = std::fs::remove_dir_all(&prontos);
        }
        r
    })
    .await
}

/// O que fica de uma partilha que não acabou é do modelo em que se carregou, e de mais nenhum.
fn sem_partilha_a_meio(dados: &Value) -> Value {
    let mut d = dados.clone();
    if let Some(o) = d.as_object_mut() {
        o.remove("subido");
        o.remove("subidoAntes");
        o.remove("linha");
    }
    d
}

fn com_ficha(caminho: &Path, dados: &Value) -> Resultado<Trabalho> {
    if let Err(e) = trabalhos::escrever_dados(caminho, dados) {
        let _ = std::fs::remove_file(caminho); // sem ficha não se sabia o que se pode mudar
        return Err(e);
    }
    trabalhos::ler(caminho)
}

fn listar(pasta: &Path) -> Resultado<Vec<Trabalho>> {
    let mut v = trabalhos::listar(&MODELO_DA_FOTO, pasta)?;
    v.extend(trabalhos::listar(&MODELO_DO_VETOR, pasta)?);
    v.sort_by_key(|t| std::cmp::Reverse(t.mexido_ms));
    Ok(v)
}

fn guardar(pasta: &Path, trabalho: &Path, nome: &str, dados: &Value) -> Resultado<Trabalho> {
    let para = sitio_livre(pasta, nome, ferramenta_de(trabalho)?)?;
    copiar(trabalho, &para)?;
    com_ficha(&para, dados)
}

/// O modelo passa a ser o trabalho de agora. O que lá estava fica em «Anteriores».
fn nova_versao(pasta: &Path, modelo: &Path, trabalho: &Path, dados: &Value) -> Resultado<Trabalho> {
    if ferramenta_de(modelo)? != ferramenta_de(trabalho)? {
        return Err(Erro::novo("pedido_invalido", trabalho.display()));
    }
    let velha = trabalhos::ler(modelo)?;
    let nome = format!("{} v{}", modelo.file_stem().unwrap_or_default().to_string_lossy(), velha.dados["versao"].as_u64().unwrap_or(1));
    guardar(&pasta.join(ANTERIORES), modelo, &nome, &velha.dados)?;
    let mut dados = sem_partilha_a_meio(dados);
    // A ligação à equipa é a que está no disco: uma partilha que ficou a meio pode tê-la mudado depois de o ecrã a ler.
    if velha.dados["equipa"].is_object() {
        dados["equipa"] = velha.dados["equipa"].clone();
    }
    // O que subiu e não se soube se ficou registado: ao partilhar esta, pergunta-se primeiro ao Hub por esse ficheiro.
    let por_saber = [&velha.dados["subido"]["fileId"], &velha.dados["subidoAntes"]].into_iter().find(|v| v.is_string());
    if let Some(f) = por_saber {
        dados["subidoAntes"] = f.clone();
        dados["linha"] = velha.dados["linha"].clone();
    }
    os_dois(modelo, &dados, |novo| copiar(trabalho, novo))
}

/// Outro modelo, sem ligação nenhuma ao da equipa.
fn duplicar(pasta: &Path, modelo: &Path, nome: &str, dados: &Value) -> Resultado<Trabalho> {
    let mut dados = sem_partilha_a_meio(dados);
    if let Some(o) = dados.as_object_mut() {
        o.remove("equipa");
    }
    guardar(pasta, modelo, nome, &dados)
}

fn mudar_nome(pasta: &Path, modelo: &Path, nome: &str) -> Resultado<Trabalho> {
    let mut dados = trabalhos::ler(modelo)?.dados;
    if !dados.is_object() {
        dados = json!({});
    }
    dados["nome"] = json!(nome);
    // O ficheiro acompanha o nome, para se dar com ele na pasta.
    let para = sitio_livre(pasta, nome, ferramenta_de(modelo)?)?;
    trabalhos::escrever_dados(&para, &dados)?;
    if let Err(e) = std::fs::rename(modelo, &para) {
        let _ = std::fs::remove_file(para.with_extension("json"));
        return Err(e.into());
    }
    let _ = std::fs::remove_file(modelo.with_extension("json"));
    trabalhos::ler(&para)
}

fn apagar(modelo: &Path) -> Resultado<()> {
    std::fs::remove_file(modelo)?;
    match std::fs::remove_file(modelo.with_extension("json")) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// O que o ecrã pode pedir ao motor deste módulo. Gravar passa por `modelos_gravar`, que sabe onde.
const PEDIDOS: &[&str] = &["novo", "abrir", "estado", "partes", "ler", "fazer", "colocar", "herdar", "exportar", "fechar"];
const COM_PIXEIS: &[&str] = &["tela", "miniatura"];

#[tauri::command]
pub async fn modelos_pedir(motores: tauri::State<'_, MotoresDosModelos>, app: tauri::AppHandle, ferramenta: String, mut pedido: Value) -> Resultado<Value> {
    conferir(&pedido, PEDIDOS)?;
    // O que se abre aqui pode ser um modelo. Se o programa fechar a meio, o motor não grava por cima dele.
    pedido["soLer"] = json!(true);
    let motor = motores.de(&ferramenta)?;
    a_parte(move || motor.pedir(&app, pedido).map(|(v, _)| v)).await
}

/// Largura e altura (4 bytes cada, little-endian) e os píxeis em RGBA.
#[tauri::command]
pub async fn modelos_pixeis(motores: tauri::State<'_, MotoresDosModelos>, app: tauri::AppHandle, ferramenta: String, pedido: Value) -> Result<tauri::ipc::Response, Erro> {
    conferir(&pedido, COM_PIXEIS)?;
    let motor = motores.de(&ferramenta)?;
    a_parte(move || {
        let (v, dados) = motor.pedir(&app, pedido)?;
        let lado = |k: &str| u32::try_from(v[k].as_u64().unwrap_or(0)).unwrap_or(0).to_le_bytes();
        let mut tudo = Vec::with_capacity(8 + dados.len());
        tudo.extend_from_slice(&lado("largura"));
        tudo.extend_from_slice(&lado("altura"));
        tudo.extend_from_slice(&dados);
        Ok(tauri::ipc::Response::new(tudo))
    })
    .await
}

/// Saiu-se do módulo: os motores dele não ficam a ocupar memória.
#[tauri::command]
pub async fn modelos_largar(motores: tauri::State<'_, MotoresDosModelos>, app: tauri::AppHandle) -> Resultado<()> {
    let motores = [motores.foto.clone(), motores.vetor.clone()];
    a_parte(move || {
        for m in motores {
            m.parar();
            // A ligação ao que parou só se larga ao dar por isso: sem este pedido, falhava o primeiro de quem voltasse. Não lança outro.
            let _ = m.pedir(&app, json!({"pedido": "estado"}));
        }
        Ok(())
    })
    .await
}

/// Dos ficheiros que se vão exportar, os que já existem: pergunta-se por todos antes de gravar o primeiro.
#[tauri::command]
pub fn modelos_ja_existem(caminhos: Vec<PathBuf>) -> Vec<PathBuf> {
    caminhos.into_iter().filter(|c| c.exists()).collect()
}

/// Grava o que está aberto no motor deste módulo num trabalho novo da Foto ou do Vetor.
#[tauri::command]
pub async fn modelos_gravar(motores: tauri::State<'_, MotoresDosModelos>, app: tauri::AppHandle, ferramenta: String, titulo: String, dados: Value) -> Resultado<Trabalho> {
    let motor = motores.de(&ferramenta)?;
    a_parte(move || {
        let tipo = dos_trabalhos(&ferramenta)?;
        let caminho = trabalhos::nome_livre(tipo, &trabalhos::pasta(tipo, &app)?, &titulo)?;
        if let Err(e) = motor.pedir(&app, json!({"pedido": "guardar", "caminho": caminho, "soLer": true})) {
            let _ = std::fs::remove_file(&caminho);
            return Err(e);
        }
        com_ficha(&caminho, &dados)
    })
    .await
}

/// Os modelos guardados neste computador, o mais recente primeiro.
#[tauri::command]
pub async fn modelos_lista(app: tauri::AppHandle) -> Resultado<Vec<Trabalho>> {
    a_parte(move || listar(&pasta(&app)?)).await
}

/// Guarda uma cópia de um trabalho como modelo. O trabalho fica como estava.
#[tauri::command]
pub async fn modelos_guardar(app: tauri::AppHandle, ferramenta: String, trabalho: String, nome: String, dados: Value) -> Resultado<Trabalho> {
    a_parte(move || {
        let tipo = dos_trabalhos(&ferramenta)?;
        let trabalho = trabalhos::nosso(tipo, &trabalhos::pasta(tipo, &app)?, &trabalho)?;
        guardar(&pasta(&app)?, &trabalho, &nome, &dados)
    })
    .await
}

#[tauri::command]
pub async fn modelos_nova_versao(app: tauri::AppHandle, ferramenta: String, trabalho: String, modelo: String, dados: Value) -> Resultado<Trabalho> {
    a_parte(move || {
        let tipo = dos_trabalhos(&ferramenta)?;
        let trabalho = trabalhos::nosso(tipo, &trabalhos::pasta(tipo, &app)?, &trabalho)?;
        let pasta = pasta(&app)?;
        nova_versao(&pasta, &meu(&pasta, &modelo)?, &trabalho, &dados)
    })
    .await
}

/// Uma cópia neste computador, mesmo de um da equipa.
#[tauri::command]
pub async fn modelos_duplicar(app: tauri::AppHandle, modelo: String, nome: String, dados: Value) -> Resultado<Trabalho> {
    a_parte(move || {
        let pasta = pasta(&app)?;
        duplicar(&pasta, &qualquer(&pasta, &modelo)?, &nome, &dados)
    })
    .await
}

#[tauri::command]
pub async fn modelos_mudar_nome(app: tauri::AppHandle, modelo: String, nome: String) -> Resultado<Trabalho> {
    a_parte(move || {
        let pasta = pasta(&app)?;
        mudar_nome(&pasta, &meu(&pasta, &modelo)?, &nome)
    })
    .await
}

#[tauri::command]
pub async fn modelos_apagar(app: tauri::AppHandle, modelo: String) -> Resultado<()> {
    a_parte(move || apagar(&meu(&pasta(&app)?, &modelo)?)).await
}

#[cfg(test)]
mod testes {
    use super::*;

    struct Raiz(PathBuf);
    impl Raiz {
        fn nova() -> Self {
            let r = std::env::temp_dir().join(format!("hn-modelos-{}", crate::projecto::novo_id()));
            std::fs::create_dir_all(r.join("Foto")).unwrap();
            Self(r)
        }
        fn modelos(&self) -> PathBuf {
            self.0.join("Modelos")
        }
        fn trabalho(&self, nome: &str, conteudo: &str) -> PathBuf {
            let c = self.0.join("Foto").join(nome);
            std::fs::write(&c, conteudo).unwrap();
            c
        }
    }
    impl Drop for Raiz {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
    fn de(t: &Trabalho) -> PathBuf {
        PathBuf::from(&t.caminho)
    }
    fn conteudo(c: impl AsRef<Path>) -> String {
        std::fs::read_to_string(c).unwrap()
    }

    #[test]
    fn se_a_ficha_nao_se_gravar_o_documento_volta_ao_de_antes() {
        let r = Raiz::nova();
        std::fs::create_dir_all(r.modelos()).unwrap();
        let c = r.modelos().join("A.hnfoto");
        std::fs::write(&c, "um").unwrap();
        std::fs::write(c.with_extension("json"), "{}").unwrap();
        // A ficha nova não se consegue escrever.
        assert!(os_dois(&c, &json!({}), |p| Ok(std::fs::create_dir(p.with_extension("json"))?)).is_err());
        assert_eq!(conteudo(&c), "um");
        os_dois(&c, &json!({"nome": "A"}), |p| Ok(std::fs::write(p, "dois")?)).unwrap();
        assert_eq!(conteudo(&c), "dois");
        assert_eq!(std::fs::read_dir(r.modelos()).unwrap().count(), 2, "ficou a pasta das cópias");
        // Um ficheiro novo que não chegou a ter ficha não fica para trás.
        let n = r.modelos().join("B.hnfoto");
        std::fs::write(&n, "x").unwrap();
        std::fs::create_dir(n.with_extension("json")).unwrap();
        assert!(com_ficha(&n, &json!({})).is_err());
        assert!(!n.exists());
    }

    #[test]
    fn quem_esperou_por_outra_troca_ve_o_que_ela_deixou() {
        let r = Raiz::nova();
        let prontos = r.modelos().join(".a-mudar-x");
        std::fs::create_dir_all(&prontos).unwrap();
        let c = r.modelos().join("A.hnfoto");
        std::fs::write(&c, "um").unwrap();
        trabalhos::escrever_dados(&c, &json!({"n": 1})).unwrap();
        std::fs::write(prontos.join("A.hnfoto"), "o meu").unwrap();
        std::fs::write(prontos.join("A.json"), "{}").unwrap();
        let t = trabalhos::ler(&c).unwrap();
        let trinco = so_um().unwrap();
        let eu = { let (p, a) = (prontos.clone(), vec![(c.clone(), t.mexido_ms, t.dados)]); std::thread::spawn(move || trocar(&p, &a).map(|_| ()).map_err(|e| e.codigo)) };
        std::thread::sleep(std::time::Duration::from_millis(300));
        std::fs::write(&c, "o do outro").unwrap();
        trabalhos::escrever_dados(&c, &json!({"n": 2})).unwrap();
        drop(trinco);
        assert_eq!(eu.join().unwrap().unwrap_err(), "mudou_entretanto");
        assert_eq!(conteudo(&c), "o do outro");
    }

    #[test]
    fn repor_espera_que_a_troca_do_outro_programa_acabe() {
        let r = Raiz::nova();
        let (p, prontos) = (r.modelos(), r.modelos().join(".a-mudar-x"));
        std::fs::create_dir_all(&prontos).unwrap();
        for f in ["A.hnfoto", "A.json"] {
            std::fs::write(p.join(f), "um").unwrap();
            std::fs::write(prontos.join(format!("{f}.antes")), "um").unwrap();
            std::fs::write(prontos.join(f), "dois").unwrap();
        }
        let trinco = so_um().unwrap();
        std::fs::write(prontos.join(A_MEIO), "").unwrap();
        let outro = { let p = p.clone(); std::thread::spawn(move || acabar_o_que_ficou_a_meio(&p)) };
        std::thread::sleep(std::time::Duration::from_millis(300));
        for f in ["A.hnfoto", "A.json"] {
            por_no_lugar(&prontos.join(f), &p.join(f)).unwrap();
        }
        tirar_a_marca(&prontos);
        drop(trinco);
        outro.join().unwrap();
        assert_eq!(conteudo(p.join("A.hnfoto")), "dois");
    }

    #[test]
    fn uma_copia_vazia_nao_se_poe_por_cima_de_nada() {
        let r = Raiz::nova();
        let (p, prontos) = (r.modelos(), r.modelos().join(".a-mudar-x"));
        std::fs::create_dir_all(&prontos).unwrap();
        for (f, antes) in [("A.hnfoto", ""), ("A.json", "um")] {
            std::fs::write(p.join(f), "um").unwrap();
            std::fs::write(prontos.join(format!("{f}.antes")), antes).unwrap();
            std::fs::write(prontos.join(f), "dois").unwrap();
        }
        std::fs::write(prontos.join(A_MEIO), "").unwrap();
        acabar_o_que_ficou_a_meio(&p);
        assert_eq!(conteudo(p.join("A.hnfoto")), "um");
        assert!(prontos.exists());
    }

    #[test]
    fn trocam_se_todas_ou_nenhuma() {
        let r = Raiz::nova();
        let (p, prontos) = (r.modelos(), r.modelos().join(".a-mudar-x"));
        std::fs::create_dir_all(&p).unwrap();
        let v = ["A", "B"].map(|n| p.join(format!("{n}.hnfoto")));
        let escrever = |c: &Path, t: &str| {
            std::fs::write(c, t).unwrap();
            trabalhos::escrever_dados(c, &json!({"t": t})).unwrap();
        };
        let preparar = || {
            std::fs::create_dir_all(&prontos).unwrap();
            v.iter().for_each(|c| escrever(&prontos.join(c.file_name().unwrap()), "dois"));
        };
        let estao = |t: &str| v.iter().all(|c| std::fs::read_to_string(c).unwrap() == t && trabalhos::ler(c).unwrap().dados["t"] == t);
        let lidos = || v.clone().map(|c| { let t = trabalhos::ler(&c).unwrap(); (c, t.mexido_ms, t.dados) });
        v.iter().for_each(|c| escrever(c, "um"));
        // A última não se consegue pôr no lugar: as outras três voltam.
        preparar();
        std::fs::remove_file(prontos.join("B.json")).unwrap();
        assert!(trocar(&prontos, &lidos()).is_err());
        assert!(estao("um"));
        // Alguém gravou uma delas na Foto entretanto.
        preparar();
        let mut antigos = lidos();
        antigos[1].1 -= 1;
        assert_eq!(trocar(&prontos, &antigos).unwrap_err().codigo, "mudou_entretanto");
        assert!(estao("um"));
        // Entregou-se na Foto: só a ficha mudou, e a nota da entrega não se perde.
        let mut antigos = lidos();
        antigos[0].2 = json!({"t": "um", "entrega": null});
        assert_eq!(trocar(&prontos, &antigos).unwrap_err().codigo, "mudou_entretanto");
        assert!(estao("um") && !prontos.join(A_MEIO).exists());
        preparar();
        trocar(&prontos, &lidos()).unwrap();
        assert!(estao("dois") && !prontos.join(A_MEIO).exists());
    }

    #[test]
    fn se_a_luz_faltar_a_meio_da_troca_voltam_todas_ao_que_eram() {
        for mexeram in [false, true] {
            let r = Raiz::nova();
            let (p, prontos) = (r.modelos(), r.modelos().join(".a-mudar-x"));
            std::fs::create_dir_all(&prontos).unwrap();
            let ficheiros = ["A.hnfoto", "A.json", "B.hnfoto", "B.json"];
            for f in ficheiros {
                std::fs::write(p.join(f), "um").unwrap();
                std::fs::write(prontos.join(format!("{f}.antes")), "um").unwrap();
                std::fs::write(prontos.join(f), "dois").unwrap();
            }
            std::fs::write(prontos.join(A_MEIO), "").unwrap();
            // Só o primeiro documento chegou ao lugar: a ficha dele ainda é a antiga.
            std::fs::rename(prontos.join("A.hnfoto"), p.join("A.hnfoto")).unwrap();
            if mexeram {
                let depois = std::time::SystemTime::now() + std::time::Duration::from_secs(60);
                std::fs::File::options().write(true).open(p.join("B.hnfoto")).unwrap().set_modified(depois).unwrap();
            }
            acabar_o_que_ficou_a_meio(&p);
            assert_eq!(std::fs::read_to_string(p.join("A.hnfoto")).unwrap(), if mexeram { "dois" } else { "um" });
            assert_eq!(prontos.exists(), mexeram, "os originais só saem depois de repostos");
        }
    }

    #[test]
    fn uma_troca_acabada_nao_se_desfaz_por_a_marca_ter_ficado() {
        let r = Raiz::nova();
        let (p, prontos) = (r.modelos(), r.modelos().join(".a-mudar-x"));
        std::fs::create_dir_all(&prontos).unwrap();
        for f in ["A.hnfoto", "A.json"] {
            std::fs::write(p.join(f), "dois").unwrap();
            std::fs::write(prontos.join(format!("{f}.antes")), "um").unwrap();
        }
        std::fs::write(prontos.join(A_MEIO), "").unwrap();
        acabar_o_que_ficou_a_meio(&p);
        assert_eq!(std::fs::read_to_string(p.join("A.hnfoto")).unwrap(), "dois");
        assert!(!prontos.exists());
    }

    #[test]
    fn uma_partilha_a_meio_nao_passa_para_a_copia_nem_para_a_versao_nova() {
        let r = Raiz::nova();
        std::fs::create_dir_all(r.modelos()).unwrap();
        let c = r.modelos().join("A.hnfoto");
        std::fs::write(&c, "um").unwrap();
        let a_meio = json!({"nome": "A", "versao": 1, "subido": {"fileId": "d1"}, "linha": "l1", "equipa": {"id": "x", "ficheiro": "d1"}});
        trabalhos::escrever_dados(&c, &a_meio).unwrap();
        let copia = duplicar(&r.modelos(), &c, "A (cópia)", &a_meio).unwrap();
        assert!(copia.dados.get("subido").is_none() && copia.dados.get("equipa").is_none());
        // O ecrã ainda não sabia da ligação à equipa: a que está no disco é que vale.
        let nova = nova_versao(&r.modelos(), &c, Path::new(&copia.caminho), &json!({"nome": "A", "versao": 2, "subido": {"fileId": "d1"}})).unwrap();
        assert!(nova.dados.get("subido").is_none());
        assert_eq!(nova.dados["equipa"]["id"], "x");
        assert_eq!(nova.dados["subidoAntes"], "d1", "não se sabe se este chegou ao Hub: tem de se perguntar");
        assert_eq!(nova.dados["linha"], "l1");
        let copia = duplicar(&r.modelos(), &c, "Outra", &nova.dados).unwrap();
        assert!(copia.dados.get("subidoAntes").is_none() && copia.dados.get("linha").is_none());
    }

    #[test]
    fn guardar_copia_o_trabalho_e_o_mesmo_nome_nunca_troca_a_ficha_de_outro() {
        let r = Raiz::nova();
        assert!(listar(&r.modelos()).unwrap().is_empty());
        let foto = r.trabalho("a.hnfoto", "foto");
        let vetor = r.trabalho("a.hnvetor", "vetor");
        let a = guardar(&r.modelos(), &foto, "Campanha", &json!({"nome": "Campanha", "de": "foto"})).unwrap();
        let b = guardar(&r.modelos(), &vetor, "Campanha", &json!({"nome": "Campanha", "de": "vetor"})).unwrap();
        assert_eq!(de(&a).file_name().unwrap(), "Campanha.hnfoto");
        assert_eq!(de(&b).file_name().unwrap(), "Campanha (2).hnvetor");
        assert_eq!((trabalhos::ler(&de(&a)).unwrap().dados["de"].as_str(), trabalhos::ler(&de(&b)).unwrap().dados["de"].as_str()), (Some("foto"), Some("vetor")));
        assert_eq!(conteudo(&foto), "foto");
        assert_eq!(listar(&r.modelos()).unwrap().len(), 2);
    }

    #[test]
    fn um_nome_enorme_tambem_arranja_sitio() {
        let r = Raiz::nova();
        let nome = "x".repeat(200);
        for f in ["a.hnvetor", "b.hnfoto", "c.hnfoto"] {
            guardar(&r.modelos(), &r.trabalho(f, f), &nome, &json!({})).unwrap();
        }
        assert_eq!(listar(&r.modelos()).unwrap().len(), 3);
    }

    #[test]
    fn uma_versao_nova_guarda_a_que_la_estava() {
        let r = Raiz::nova();
        let m = guardar(&r.modelos(), &r.trabalho("a.hnfoto", "um"), "Story", &json!({"versao": 1})).unwrap();
        let n = nova_versao(&r.modelos(), &de(&m), &r.trabalho("b.hnfoto", "dois"), &json!({"versao": 2})).unwrap();
        assert_eq!((n.caminho.as_str(), n.dados["versao"].as_u64()), (m.caminho.as_str(), Some(2)));
        assert_eq!(conteudo(de(&n)), "dois");
        assert_eq!(conteudo(r.modelos().join("Anteriores/Story v1.hnfoto")), "um");
        assert_eq!(listar(&r.modelos()).unwrap().len(), 1);
        assert!(nova_versao(&r.modelos(), &de(&m), &r.trabalho("c.hnvetor", "x"), &json!({})).is_err());
        assert_eq!(conteudo(de(&n)), "dois");
    }

    #[test]
    fn mudar_o_nome_e_apagar_levam_a_ficha_atras() {
        let r = Raiz::nova();
        let m = guardar(&r.modelos(), &r.trabalho("a.hnfoto", "um"), "Story", &json!({"nome": "Story", "versao": 3})).unwrap();
        let n = mudar_nome(&r.modelos(), &de(&m), "Post: verão").unwrap();
        assert_eq!(de(&n).file_name().unwrap(), "Post verão.hnfoto");
        assert_eq!((n.dados["nome"].as_str(), n.dados["versao"].as_u64()), (Some("Post: verão"), Some(3)));
        assert!(!de(&m).exists() && !de(&m).with_extension("json").exists());
        apagar(&de(&n)).unwrap();
        assert_eq!(std::fs::read_dir(r.modelos()).unwrap().count(), 0);
        assert_eq!(apagar(&de(&n)).unwrap_err().codigo, "ficheiro_nao_encontrado");
    }

    #[test]
    fn so_se_mexe_nos_modelos_deste_computador() {
        let r = Raiz::nova();
        let p = r.modelos();
        let em = |c: &str| p.join(c).to_string_lossy().into_owned();
        assert!(meu(&p, &em("a.hnfoto")).is_ok() && meu(&p, &em("a.hnvetor")).is_ok());
        assert!(meu(&p, &em("Equipa/a.hnfoto")).is_err() && qualquer(&p, &em("Equipa/a.hnfoto")).is_ok());
        for mau in ["../Foto/a.hnfoto", "a.psd", "a.json", "Anteriores/a.hnfoto"] {
            assert!(meu(&p, &em(mau)).is_err() && qualquer(&p, &em(mau)).is_err(), "{mau}");
        }
    }
}
