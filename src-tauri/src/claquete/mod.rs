//! F2 — Lista de planos e claquete QR.
//!
//! - `modelo`: cenas → planos → takes de cada peça, «falta filmar».
//! - `codigo_qr`: o texto do QR da claquete (peça + cena + plano + take) e o desenho em SVG.
//! - `servidor`: a vista do telemóvel do Davi, servida pelo editor só na rede local.
//! - `leitor`: ler o QR nos primeiros segundos de cada bruto importado e arrumá-lo.
//!
//! Comandos para o ecrã: todos começam por `claquete_`.

pub mod codigo_qr;
pub mod leitor;
pub mod modelo;
pub mod nome;
pub mod ruido;
pub mod servidor;

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use rand::Rng;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use codigo_qr::RefClaquete;
use modelo::{Dados, FaltaFilmar, PecaParaPlanos};

/// Nome do evento que o ecrã ouve para se actualizar (o telemóvel marcou um take, um bruto foi arrumado…).
pub const EVENTO: &str = "claquete-mudou";
const TENTATIVAS_ATE_MUDAR_O_CODIGO: u32 = 5;

pub fn agora() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Código de 6 algarismos mostrado no PC, e as senhas dos telemóveis já emparelhados.
/// As senhas e «ligado» guardam-se em `telemovel.json`: fechar e abrir o editor não obriga a emparelhar
/// outra vez, e o servidor volta a ligar-se sozinho se estava ligado. O código muda a cada arranque.
pub struct Emparelhamento {
    pub codigo: String,
    senhas: HashSet<String>,
    falhas: u32,
    /// O Davi deixou o telemóvel ligado (volta a ligar ao abrir o editor).
    pub quer_ligado: bool,
}

#[derive(Serialize, serde::Deserialize, Default)]
struct TelemovelGuardado {
    senhas: Vec<String>,
    ligado: bool,
}

impl Emparelhamento {
    pub fn novo() -> Self {
        Emparelhamento { codigo: novo_codigo(), senhas: HashSet::new(), falhas: 0, quer_ligado: false }
    }
    fn de_ficheiro(f: &Path) -> Self {
        let g: TelemovelGuardado =
            std::fs::read_to_string(f).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        Emparelhamento { codigo: novo_codigo(), senhas: g.senhas.into_iter().collect(), falhas: 0, quer_ligado: g.ligado }
    }
    fn para_ficheiro(&self) -> String {
        let mut senhas: Vec<String> = self.senhas.iter().cloned().collect();
        senhas.sort();
        serde_json::to_string_pretty(&TelemovelGuardado { senhas, ligado: self.quer_ligado }).unwrap_or_default()
    }
    /// Os telemóveis emparelhados deixam de entrar (têm de voltar a pôr o código).
    pub fn esquecer(&mut self) {
        self.senhas.clear();
        self.codigo = novo_codigo();
        self.falhas = 0;
    }
    pub fn tentar(&mut self, codigo: &str) -> Option<String> {
        if codigo.trim() == self.codigo {
            self.falhas = 0;
            let senha: String = (0..32).map(|_| format!("{:x}", rand::thread_rng().gen_range(0..16u8))).collect();
            self.senhas.insert(senha.clone());
            Some(senha)
        } else {
            self.falhas += 1;
            if self.falhas >= TENTATIVAS_ATE_MUDAR_O_CODIGO {
                self.codigo = novo_codigo();
                self.falhas = 0;
            }
            None
        }
    }
    pub fn senha_valida(&self, senha: &str) -> bool {
        !senha.is_empty() && self.senhas.contains(senha)
    }
    pub fn emparelhados(&self) -> usize {
        self.senhas.len()
    }
}

fn novo_codigo() -> String {
    format!("{:06}", rand::thread_rng().gen_range(0..1_000_000u32))
}

type Aviso = Box<dyn Fn(&str) + Send + Sync>;

/// O estado partilhado entre o ecrã do PC e o servidor do telemóvel.
pub struct Nucleo {
    pub dados: Mutex<Dados>,
    ficheiro: Option<PathBuf>,
    /// Um a gravar de cada vez: vários brutos importam-se ao mesmo tempo.
    gravar: Mutex<()>,
    pub emparelhamento: Mutex<Emparelhamento>,
    ficheiro_telemovel: Option<PathBuf>,
    aviso: Option<Aviso>,
}

impl Nucleo {
    #[cfg(test)]
    pub fn em_memoria(dados: Dados) -> Self {
        Nucleo {
            dados: Mutex::new(dados),
            ficheiro: None,
            gravar: Mutex::new(()),
            emparelhamento: Mutex::new(Emparelhamento::novo()),
            ficheiro_telemovel: None,
            aviso: None,
        }
    }

    /// Lê `claquete.json` da pasta de dados do editor; se não existir, começa com os dados de exemplo.
    pub fn do_ficheiro(ficheiro: PathBuf, aviso: Aviso) -> Self {
        let dados = match std::fs::read_to_string(&ficheiro) {
            Err(_) => modelo::dados_de_exemplo(),
            Ok(t) => serde_json::from_str::<Dados>(&t).unwrap_or_else(|e| {
                // Não se escreve por cima de um ficheiro que não se percebe: fica de lado, com a data.
                let lado = ficheiro.with_extension(format!("estragado-{}.json", agora()));
                eprintln!("claquete: {} ilegível ({e}); guardado em {}", ficheiro.display(), lado.display());
                let _ = std::fs::rename(&ficheiro, &lado);
                modelo::dados_de_exemplo()
            }),
        };
        let ficheiro_telemovel = ficheiro.with_file_name("telemovel.json");
        Nucleo {
            dados: Mutex::new(dados),
            emparelhamento: Mutex::new(Emparelhamento::de_ficheiro(&ficheiro_telemovel)),
            ficheiro_telemovel: Some(ficheiro_telemovel),
            ficheiro: Some(ficheiro),
            gravar: Mutex::new(()),
            aviso: Some(aviso),
        }
    }

    pub fn avisar(&self, o_que: &str) {
        if let Some(a) = &self.aviso {
            a(o_que);
        }
    }

    /// Guarda e avisa o ecrã. Chamar sempre depois de mudar `dados`.
    pub fn mudou(&self) {
        if let Some(f) = &self.ficheiro {
            let _um_de_cada_vez = self.gravar.lock().unwrap_or_else(|e| e.into_inner());
            let texto = serde_json::to_string_pretty(&*self.dados.lock().unwrap()).unwrap_or_default();
            if let Err(e) = guardar(f, &texto) {
                eprintln!("claquete: não consegui guardar {}: {e}", f.display());
            }
        }
        self.avisar("dados");
    }

    /// Guarda as senhas dos telemóveis e se o servidor está ligado. Chamar depois de mudar `emparelhamento`.
    pub fn guardar_telemovel(&self) {
        if let Some(f) = &self.ficheiro_telemovel {
            let texto = self.emparelhamento.lock().unwrap().para_ficheiro();
            if let Err(e) = guardar(f, &texto) {
                eprintln!("claquete: não consegui guardar {}: {e}", f.display());
            }
        }
    }
}

/// Escreve num ficheiro temporário e troca: um corte de luz a meio não deixa o ficheiro estragado.
fn guardar(f: &Path, texto: &str) -> std::io::Result<()> {
    if let Some(p) = f.parent() {
        std::fs::create_dir_all(p)?;
    }
    let tmp = f.with_extension("json.tmp");
    std::fs::write(&tmp, texto)?;
    std::fs::rename(&tmp, f)
}

/// Estado do Tauri. O núcleo cria-se no primeiro comando (precisa da pasta de dados do editor).
#[derive(Default)]
pub struct EstadoClaquete {
    nucleo: OnceLock<Arc<Nucleo>>,
    servidor: tokio::sync::Mutex<Option<servidor::ServidorLigado>>,
}

impl EstadoClaquete {
    fn nucleo(&self, app: &AppHandle) -> Arc<Nucleo> {
        self.nucleo
            .get_or_init(|| {
                let pasta = app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("hn-estudio"));
                let emissor = app.clone();
                Arc::new(Nucleo::do_ficheiro(
                    pasta.join("claquete.json"),
                    Box::new(move |o_que| {
                        let _ = emissor.emit(EVENTO, o_que.to_string());
                    }),
                ))
            })
            .clone()
    }
}

#[derive(Serialize)]
pub struct InfoTelemovel {
    pub ligado: bool,
    /// Ex.: http://192.168.1.20:8737
    pub endereco: Option<String>,
    pub codigo: String,
    /// QR com o endereço e o código: o Davi aponta a câmara do telemóvel e fica emparelhado.
    pub qr_svg: Option<String>,
    pub emparelhados: usize,
    pub aviso: Option<String>,
}

#[derive(Serialize)]
pub struct ResultadoBruto {
    pub caminho: String,
    /// «arrumado», «sem_qr» ou «erro».
    pub estado: String,
    pub claquete: Option<RefClaquete>,
    pub mensagem: String,
    /// Silêncio da sala no início do bruto (amostra de ruído para o áudio).
    pub amostra_ruido: Option<ruido::Trecho>,
}

fn info(n: &Nucleo, porta: Option<u16>) -> InfoTelemovel {
    let e = n.emparelhamento.lock().unwrap();
    let ip = servidor::ip_na_rede_local();
    let endereco = match (porta, ip) {
        (Some(p), Some(ip)) => Some(format!("http://{ip}:{p}")),
        _ => None,
    };
    let aviso = match (porta, ip) {
        (Some(_), None) => Some("O computador não parece estar ligado a nenhuma rede.".to_string()),
        _ => None,
    };
    let qr_svg = endereco.as_ref().and_then(|u| codigo_qr::svg_de(&format!("{u}/#codigo={}", e.codigo)).ok());
    InfoTelemovel { ligado: porta.is_some(), endereco, codigo: e.codigo.clone(), qr_svg, emparelhados: e.emparelhados(), aviso }
}

#[tauri::command]
pub fn claquete_dados(app: AppHandle, estado: State<'_, EstadoClaquete>) -> Dados {
    estado.nucleo(&app).dados.lock().unwrap().clone()
}

#[tauri::command]
pub fn claquete_falta_filmar(app: AppHandle, estado: State<'_, EstadoClaquete>) -> Vec<FaltaFilmar> {
    estado.nucleo(&app).dados.lock().unwrap().falta_filmar()
}

#[tauri::command]
pub fn claquete_marcar_take(app: AppHandle, estado: State<'_, EstadoClaquete>, claquete: RefClaquete) -> Result<(), String> {
    let n = estado.nucleo(&app);
    let r = n.dados.lock().unwrap().marcar_gravado(&claquete, agora());
    r.map_err(|e| e.to_string())?;
    n.mudou();
    Ok(())
}

#[tauri::command]
pub fn claquete_desfazer_take(app: AppHandle, estado: State<'_, EstadoClaquete>, claquete: RefClaquete) -> Result<bool, String> {
    let n = estado.nucleo(&app);
    let r = n.dados.lock().unwrap().desmarcar(&claquete).map_err(|e| e.to_string())?;
    if r {
        n.mudou();
    }
    Ok(r)
}

#[tauri::command]
pub fn claquete_qr_svg(claquete: RefClaquete) -> Result<String, String> {
    codigo_qr::svg_de(&claquete.texto())
}

#[tauri::command]
pub async fn claquete_telemovel_info(app: AppHandle, estado: State<'_, EstadoClaquete>) -> Result<InfoTelemovel, String> {
    let n = estado.nucleo(&app);
    let s = estado.servidor.lock().await;
    Ok(info(&n, s.as_ref().map(|s| s.porta)))
}

async fn ligar_servidor(n: &Arc<Nucleo>, estado: &EstadoClaquete) -> Result<Option<u16>, String> {
    let mut s = estado.servidor.lock().await;
    if s.is_none() {
        *s = Some(servidor::ligar(n.clone()).await?);
    }
    Ok(s.as_ref().map(|s| s.porta))
}

#[tauri::command]
pub async fn claquete_telemovel_ligar(app: AppHandle, estado: State<'_, EstadoClaquete>) -> Result<InfoTelemovel, String> {
    let n = estado.nucleo(&app);
    let porta = ligar_servidor(&n, &estado).await?;
    n.emparelhamento.lock().unwrap().quer_ligado = true;
    n.guardar_telemovel();
    Ok(info(&n, porta))
}

/// Desliga o servidor. Os telemóveis continuam emparelhados (para os pôr fora: «Esquecer telemóveis»).
#[tauri::command]
pub async fn claquete_telemovel_desligar(app: AppHandle, estado: State<'_, EstadoClaquete>) -> Result<InfoTelemovel, String> {
    let n = estado.nucleo(&app);
    let mut s = estado.servidor.lock().await;
    if let Some(ligado) = s.take() {
        ligado.desligar();
    }
    n.emparelhamento.lock().unwrap().quer_ligado = false;
    n.guardar_telemovel();
    Ok(info(&n, None))
}

/// Põe fora todos os telemóveis emparelhados e muda o código (ex.: telemóvel perdido).
#[tauri::command]
pub async fn claquete_telemovel_esquecer(app: AppHandle, estado: State<'_, EstadoClaquete>) -> Result<InfoTelemovel, String> {
    let n = estado.nucleo(&app);
    n.emparelhamento.lock().unwrap().esquecer();
    n.guardar_telemovel();
    let s = estado.servidor.lock().await;
    Ok(info(&n, s.as_ref().map(|s| s.porta)))
}

/// Ao abrir o editor: se o telemóvel estava ligado quando se fechou, volta a ligar.
pub fn arrancar(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let estado = app.state::<EstadoClaquete>();
        let n = estado.nucleo(&app);
        let quer = n.emparelhamento.lock().unwrap().quer_ligado;
        if quer {
            if let Err(e) = ligar_servidor(&n, &estado).await {
                eprintln!("claquete: não consegui voltar a ligar o telemóvel: {e}");
            }
            n.avisar("emparelhamento");
        }
    });
}

/// Lê o QR de cada bruto e arruma-o. Os que não têm QR ficam «por arrumar».
#[tauri::command]
pub async fn claquete_ler_brutos(
    app: AppHandle,
    estado: State<'_, EstadoClaquete>,
    caminhos: Vec<String>,
) -> Result<Vec<ResultadoBruto>, String> {
    let n = estado.nucleo(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let ffmpeg = leitor::localizar_ffmpeg();
        let mut v = Vec::new();
        for caminho in caminhos {
            let amostra = ruido::amostra_de_ruido(Path::new(&caminho));
            n.dados.lock().unwrap().guardar_amostra(&caminho, amostra);
            let r = match leitor::ler_qr_do_bruto(&ffmpeg, Path::new(&caminho), None) {
                Ok(Some(claquete)) => {
                    let res = n.dados.lock().unwrap().arrumar_bruto(&claquete, &caminho);
                    match res {
                        Ok(()) => ResultadoBruto {
                            mensagem: format!("cena {} · plano {} · take {}", claquete.cena, claquete.plano, claquete.take),
                            caminho,
                            estado: "arrumado".into(),
                            claquete: Some(claquete),
                            amostra_ruido: amostra,
                        },
                        Err(e) => {
                            let m = e.to_string();
                            n.dados.lock().unwrap().juntar_por_arrumar(&caminho, &m);
                            ResultadoBruto { caminho, estado: "erro".into(), claquete: Some(claquete), mensagem: m, amostra_ruido: amostra }
                        }
                    }
                }
                Ok(None) => {
                    let m = format!("sem claquete nos primeiros {} s", leitor::SEGUNDOS_A_PROCURAR);
                    let mut d = n.dados.lock().unwrap();
                    d.juntar_por_arrumar(&caminho, &m);
                    let mensagem = match d.por_arrumar.iter().find(|b| b.caminho == caminho).and_then(|b| b.proposta.as_ref()) {
                        Some(p) => format!("{m}; pelo nome: {} · take {} (escolhe o plano)", p.peca_titulo, p.take),
                        None => m,
                    };
                    drop(d);
                    ResultadoBruto { caminho, estado: "sem_qr".into(), claquete: None, mensagem, amostra_ruido: amostra }
                }
                Err(e) => ResultadoBruto { caminho, estado: "erro".into(), claquete: None, mensagem: e, amostra_ruido: amostra },
            };
            v.push(r);
        }
        n.mudou();
        v
    })
    .await
    .map_err(|e| e.to_string())
}

impl From<&RefClaquete> for crate::projecto::Claquete {
    fn from(r: &RefClaquete) -> Self {
        crate::projecto::Claquete { cena: Some(r.cena.to_string()), take: Some(r.take), plano: Some(r.plano.to_string()) }
    }
}

/// Para a F1, ao importar um bruto no projecto: lê o QR, arruma o bruto na lista de planos
/// e devolve o que vai para `brutos[].claquete` do projecto. `Ok(None)` = sem claquete.
/// A peça do QR vem em `RefClaquete::peca_id` (= `peca.id_hub`), para a F1 avisar se for de outra peça.
/// `passo` avisa que o silêncio da sala já está visto (falta o QR).
pub fn ler_e_arrumar(app: &AppHandle, caminho: &Path, duracao_ms: i64, passo: &dyn Fn()) -> Result<Option<RefClaquete>, String> {
    let estado = app.state::<EstadoClaquete>();
    let n = estado.nucleo(app);
    let c = caminho.to_string_lossy();
    let amostra = ruido::amostra_de_ruido(caminho);
    n.dados.lock().unwrap().guardar_amostra(&c, amostra);
    passo();
    let Some(r) = leitor::ler_qr_do_bruto(&leitor::localizar_ffmpeg(), caminho, Some(duracao_ms))? else {
        // Entrou no projecto sem claquete: fica em «Por arrumar» no ecrã «Planos».
        let m = format!("sem claquete nos primeiros {} s", leitor::SEGUNDOS_A_PROCURAR);
        n.dados.lock().unwrap().juntar_por_arrumar(&c, &m);
        n.mudou();
        return Ok(None);
    };
    arrumar_lido(&n, &r, &c);
    Ok(Some(r))
}

/// Arruma um bruto cujo QR já se leu; se o QR não serve (peça ou plano desconhecidos), fica «por arrumar».
fn arrumar_lido(n: &Nucleo, r: &RefClaquete, caminho: &str) {
    // Um só lock: em edition 2021 o guard de um `if let x.lock()…` vive até ao fim do bloco, e trancar outra
    // vez lá dentro bloqueava a importação para sempre.
    let mut d = n.dados.lock().unwrap();
    if let Err(e) = d.arrumar_bruto(r, caminho) {
        d.juntar_por_arrumar(caminho, &e.to_string());
    }
    drop(d);
    n.mudou();
}

/// Para a importação do Corte: o que vai para `bruto.claquete` do projecto, ou um aviso se o QR é de outra
/// peça (aí a cena/plano dele não servem a este projecto). Sem peça do Hub no projecto, usa-se o QR como vem.
pub fn claquete_para_o_projecto(
    q: &RefClaquete,
    peca_do_projecto: Option<&str>,
    titulo_da_outra: Option<String>,
) -> Result<crate::projecto::Claquete, String> {
    match peca_do_projecto {
        Some(p) if !p.is_empty() && p != q.peca_id => Err(format!(
            "o QR deste bruto é de outra peça ({}): cena {} · plano {} · take {} não usados neste projecto",
            titulo_da_outra.map(|t| format!("«{t}»")).unwrap_or_else(|| q.peca_id.clone()),
            q.cena,
            q.plano,
            q.take
        )),
        _ => Ok(crate::projecto::Claquete::from(q)),
    }
}

/// Título de uma peça que está na lista de planos (para avisos).
pub fn titulo_da_peca(app: &AppHandle, peca_id: &str) -> Option<String> {
    let n = app.state::<EstadoClaquete>().nucleo(app);
    let d = n.dados.lock().unwrap();
    d.listas.iter().find(|l| l.peca_id == peca_id).map(|l| l.peca_titulo.clone())
}

/// Para a F1: a amostra de ruído (silêncio da sala no início) que `ler_e_arrumar` encontrou neste bruto.
pub fn amostra_de_ruido_guardada(app: &AppHandle, caminho: &Path) -> Option<ruido::Trecho> {
    let n = app.state::<EstadoClaquete>().nucleo(app);
    let d = n.dados.lock().unwrap();
    d.amostras_de_ruido.get(caminho.to_string_lossy().as_ref()).copied()
}

/// Junta as peças de vídeo da fila do Hub (`hub_fila` da F3): lista nova a partir do roteiro.
#[tauri::command]
pub fn claquete_juntar_pecas(app: AppHandle, estado: State<'_, EstadoClaquete>, pecas: Vec<PecaParaPlanos>) -> Dados {
    let n = estado.nucleo(&app);
    let mudou = n.dados.lock().unwrap().juntar_pecas(&pecas);
    if mudou {
        n.mudou();
    }
    let d = n.dados.lock().unwrap().clone();
    d
}

fn editar<T>(app: &AppHandle, estado: &EstadoClaquete, f: impl FnOnce(&mut Dados) -> Result<T, modelo::ErroEditar>) -> Result<T, String> {
    let n = estado.nucleo(app);
    let r = f(&mut n.dados.lock().unwrap()).map_err(|e| e.to_string())?;
    n.mudou();
    Ok(r)
}

#[tauri::command]
pub fn claquete_adicionar_cena(app: AppHandle, estado: State<'_, EstadoClaquete>, peca_id: String, titulo: String) -> Result<u32, String> {
    editar(&app, &estado, |d| d.adicionar_cena(&peca_id, &titulo))
}

#[tauri::command]
pub fn claquete_adicionar_plano(
    app: AppHandle,
    estado: State<'_, EstadoClaquete>,
    peca_id: String,
    cena: u32,
    descricao: String,
) -> Result<u32, String> {
    editar(&app, &estado, |d| d.adicionar_plano(&peca_id, cena, &descricao))
}

/// Muda o título da cena (`plano` nulo) ou a descrição do plano.
#[tauri::command]
pub fn claquete_mudar_texto(
    app: AppHandle,
    estado: State<'_, EstadoClaquete>,
    peca_id: String,
    cena: u32,
    plano: Option<u32>,
    texto: String,
) -> Result<(), String> {
    editar(&app, &estado, |d| d.mudar_texto(&peca_id, cena, plano, &texto))
}

/// Apaga a cena (`plano` nulo) ou o plano, só se não tiver takes.
#[tauri::command]
pub fn claquete_remover(
    app: AppHandle,
    estado: State<'_, EstadoClaquete>,
    peca_id: String,
    cena: u32,
    plano: Option<u32>,
) -> Result<(), String> {
    editar(&app, &estado, |d| d.remover(&peca_id, cena, plano))
}

/// Arrumar à mão um bruto sem QR (ou com QR ilegível).
#[tauri::command]
pub fn claquete_arrumar_a_mao(
    app: AppHandle,
    estado: State<'_, EstadoClaquete>,
    caminho: String,
    claquete: RefClaquete,
) -> Result<(), String> {
    let n = estado.nucleo(&app);
    let r = n.dados.lock().unwrap().arrumar_bruto(&claquete, &caminho);
    r.map_err(|e| e.to_string())?;
    n.mudou();
    Ok(())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn codigo_muda_depois_de_5_erros() {
        let mut e = Emparelhamento::novo();
        let original = e.codigo.clone();
        assert_eq!(original.len(), 6);
        for _ in 0..4 {
            assert!(e.tentar("x").is_none());
        }
        assert_eq!(e.codigo, original);
        assert!(e.tentar("x").is_none());
        assert_ne!(e.codigo, original, "à 5.ª tentativa errada o código muda");
        let c = e.codigo.clone();
        let senha = e.tentar(&c).unwrap();
        assert!(e.senha_valida(&senha));
        assert!(!e.senha_valida(""));
        assert!(!e.senha_valida("outra"));
    }

    #[test]
    fn telemovel_fica_emparelhado_depois_de_fechar() {
        let pasta = std::env::temp_dir().join(format!("hn-telemovel-{}", std::process::id()));
        let f = pasta.join("claquete.json");
        let n = Nucleo::do_ficheiro(f.clone(), Box::new(|_| {}));
        let codigo = n.emparelhamento.lock().unwrap().codigo.clone();
        let senha = n.emparelhamento.lock().unwrap().tentar(&codigo).unwrap();
        n.emparelhamento.lock().unwrap().quer_ligado = true;
        n.guardar_telemovel();
        let n2 = Nucleo::do_ficheiro(f.clone(), Box::new(|_| {}));
        {
            let e = n2.emparelhamento.lock().unwrap();
            assert!(e.senha_valida(&senha));
            assert!(e.quer_ligado);
            assert_ne!(e.codigo, "", "código novo a cada arranque");
        }
        n2.emparelhamento.lock().unwrap().esquecer();
        n2.guardar_telemovel();
        let n3 = Nucleo::do_ficheiro(f, Box::new(|_| {}));
        assert!(!n3.emparelhamento.lock().unwrap().senha_valida(&senha));
        let _ = std::fs::remove_dir_all(pasta);
    }

    /// Um QR de peça ou plano que não existe não pode prender a importação (antes: o mesmo Mutex
    /// trancado duas vezes na mesma linha do `if let` → bloqueio para sempre).
    #[test]
    fn qr_de_peca_desconhecida_nao_bloqueia() {
        let n = Arc::new(Nucleo::em_memoria(modelo::dados_de_exemplo()));
        let (tx, rx) = std::sync::mpsc::channel();
        let n2 = n.clone();
        std::thread::spawn(move || {
            let r = RefClaquete { peca_id: "outra-peca".into(), cena: 1, plano: 1, take: 1 };
            arrumar_lido(&n2, &r, "/d/C0001.MP4");
            let r = RefClaquete { peca_id: "exemplo-1".into(), cena: 99, plano: 1, take: 1 };
            arrumar_lido(&n2, &r, "/d/C0002.MP4");
            let _ = tx.send(());
        });
        rx.recv_timeout(std::time::Duration::from_secs(5)).expect("arrumar_lido ficou bloqueado");
        let d = n.dados.lock().unwrap();
        assert_eq!(d.por_arrumar.len(), 2);
        assert!(d.por_arrumar[0].motivo.contains("outra-peca"));
    }

    #[test]
    fn qr_de_outra_peca_nao_entra_no_projecto() {
        let q = RefClaquete { peca_id: "peca-b".into(), cena: 2, plano: 1, take: 3 };
        let ok = claquete_para_o_projecto(&q, Some("peca-b"), None).unwrap();
        assert_eq!((ok.cena.as_deref(), ok.plano.as_deref(), ok.take), (Some("2"), Some("1"), Some(3)));
        assert!(claquete_para_o_projecto(&q, None, None).is_ok(), "projecto sem peça do Hub: usa-se o QR");
        let aviso = claquete_para_o_projecto(&q, Some("peca-a"), Some("Story · Cor nova".into())).unwrap_err();
        assert!(aviso.contains("outra peça") && aviso.contains("«Story · Cor nova»"), "{aviso}");
        assert!(claquete_para_o_projecto(&q, Some("peca-a"), None).unwrap_err().contains("peca-b"));
    }

    #[test]
    fn guarda_e_rele() {
        let f = std::env::temp_dir().join(format!("hn-claquete-{}.json", std::process::id()));
        let n = Nucleo::do_ficheiro(f.clone(), Box::new(|_| {}));
        let r = RefClaquete { peca_id: "exemplo-1".into(), cena: 2, plano: 1, take: 1 };
        n.dados.lock().unwrap().marcar_gravado(&r, 5).unwrap();
        n.mudou();
        let n2 = Nucleo::do_ficheiro(f.clone(), Box::new(|_| {}));
        assert_eq!(n2.dados.lock().unwrap().listas[0].cenas[1].planos[0].takes.len(), 1);
        let _ = std::fs::remove_file(f);
    }
}
