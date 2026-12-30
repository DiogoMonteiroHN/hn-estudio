//! Um documento de cada vez, e o que se lhe pode pedir.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{Map, Value, json};
use vectorcraft_doc::Document;
use vectorcraft_engine::file_access::{self, AutomationRoots};
use vectorcraft_engine::{Session, UiRequest};
use vectorcraft_render::{RenderOptions, Renderer};
use vectorcraft_tools::{Mods, PointerEvent, PointerKind, ToolKey};

use crate::avisos::Erro;
use crate::ficheiros::{Guardado, registar_fontes};
use crate::guias;
use crate::protocolo::{Atende, Feito, Resposta, so};
use crate::vista::Vista;

pub struct Motor {
    pub sessao: Session,
    desenhador: Renderer,
    pub vista: Vista,
    /// De onde veio o ficheiro aberto (um AI, um PDF): nunca se grava por cima sem confirmação.
    pub origem: Option<PathBuf>,
    pub guardado: Option<Guardado>,
    /// O que está na última tela mandada: enquanto for igual, não se desenha outra vez.
    desenhado: Option<(Arc<Document>, Vista, Option<u64>, bool)>,
    /// Onde está o rato, para o cursor e para o contorno ao passar.
    rato: Option<(craft_geom::Point, Mods)>,
    revisao_dita: Option<(u64, u64)>,
    /// Ver → Trancar guias: a sessão guarda-o mas não o mostra, e o menu tem de o dizer.
    pub guias_trancadas: bool,
    /// O que os comandos podem ler e escrever: nada. Abrir, gravar e exportar têm pedidos próprios.
    fechado: Arc<AutomationRoots>,
}

pub fn texto<'a>(p: &'a Value, chave: &str) -> Result<&'a str, Erro> {
    p[chave].as_str().ok_or_else(|| Erro::novo("pedido_invalido", format!("falta «{chave}»")))
}

pub fn numero(p: &Value, chave: &str) -> Result<f64, Erro> {
    p[chave].as_f64().filter(|n| n.is_finite()).ok_or_else(|| Erro::novo("pedido_invalido", format!("falta «{chave}»")))
}

/// As teclas que estão em baixo: `s` Shift, `a` Alt, `c` Ctrl, `e` espaço.
fn mods(p: &Value) -> Mods {
    let t = p["m"].as_str().unwrap_or_default();
    Mods { shift: t.contains('s'), alt: t.contains('a'), cmd: t.contains('c'), space: t.contains('e'), ..Mods::default() }
}

fn tecla(nome: &str) -> Option<ToolKey> {
    Some(match nome {
        "Enter" => ToolKey::Enter,
        "Escape" => ToolKey::Escape,
        "Backspace" => ToolKey::Backspace,
        "Delete" => ToolKey::Delete,
        "ArrowUp" => ToolKey::Up,
        "ArrowDown" => ToolKey::Down,
        "ArrowLeft" => ToolKey::Left,
        "ArrowRight" => ToolKey::Right,
        "[" => ToolKey::BracketLeft,
        "]" => ToolKey::BracketRight,
        "Tab" => ToolKey::Tab,
        "Home" => ToolKey::Home,
        "End" => ToolKey::End,
        "Alt" => ToolKey::AltTap,
        _ => {
            let mut letras = nome.chars();
            match (letras.next()?, letras.next()) {
                (c, None) if c.is_ascii_digit() => ToolKey::Digit(c as u8 - b'0'),
                (c, None) if c.is_ascii_alphabetic() => ToolKey::Letter(c.to_ascii_lowercase()),
                _ => return None,
            }
        }
    })
}

/// Os comandos e as ferramentas do motor, para gerar as listas do ecrã.
pub fn catalogo() -> Value {
    let sessao = Session::new();
    let opcoes: Map<String, Value> = vectorcraft_tools::catalog::groups().iter().flatten().map(|t| (t.id.to_string(), sessao.tool_options_of(t.id))).collect();
    json!({
        "opcoes": opcoes,
        "comandos": vectorcraft_engine::command_specs().iter().map(|c| json!({"id": c.id, "nome": c.label, "menu": c.menu, "atalho": c.shortcut, "parametros": c.params, "regista": c.journal})).collect::<Vec<_>>(),
        "ferramentas": vectorcraft_tools::catalog::groups(),
    })
}

impl Atende for Motor {
    fn responder(&mut self, p: &Value) -> Feito {
        if !p["vista"].is_null() {
            self.vista = serde_json::from_value::<Vista>(p["vista"].clone()).map_err(|e| Erro::novo("pedido_invalido", e.to_string()))?.verificar()?;
        }
        match texto(p, "pedido")? {
            "novo" => self.novo_documento(p),
            "fechar" => {
                self.largar();
                so(Value::Null)
            }
            "abrir" => self.abrir(p),
            "guardar" => self.guardar(p),
            "exportar" => self.exportar(p),
            "colocar" => self.colocar(p),
            "miniatura" => self.miniatura(p),
            "estado" => so(self.estado()?),
            "partes" => so(self.partes()?),
            "herdar" => self.herdar(p),
            "ler" => self.ler(p),
            "quadro" => {
                // Quem volta ao ecrã precisa da tela, mesmo que nada tenha mudado.
                if p["tudo"].as_bool() == Some(true) {
                    self.desenhado = None;
                }
                self.quadro(Vec::new(), Value::Null)
            }
            "ponteiro" => self.ponteiro(p),
            "tecla" => self.tecla(p),
            "texto" => {
                let pedidos = self.sessao.tool_typed_text(texto(p, "texto")?, self.vista.do_motor())?;
                self.quadro_de(pedidos)
            }
            "letras" => self.letras(p["cortar"].as_bool() == Some(true)),
            "tique" => {
                let pedidos = self.sessao.tool_tick(numero(p, "dt")?.clamp(0.0, 1.0), self.vista.do_motor())?;
                self.quadro_de(pedidos)
            }
            "ferramenta" => {
                let id = texto(p, "id")?;
                if vectorcraft_tools::tool_info(id).is_none() {
                    return Err(Erro::novo("pedido_invalido", id));
                }
                self.sessao.select_tool(id, self.vista.do_motor())?;
                self.quadro(Vec::new(), Value::Null)
            }
            "opcao" => {
                let r = self.sessao.set_tool_option_cmd(&json!({"values": p["p"]})).map_err(crate::avisos::de_texto)?;
                self.quadro(Vec::new(), r)
            }
            "fazer" => self.fazer(p),
            outro => Err(Erro::novo("pedido_invalido", outro)),
        }
    }

    fn ultima_vontade(&mut self) {
        self.gravar_o_que_falta();
    }
}

impl Motor {
    pub fn novo(fontes: Option<&Path>) -> Self {
        if let Some(pasta) = fontes {
            registar_fontes(pasta);
        }
        let mut sessao = Session::new();
        // As cotas escrevem-se em milímetros, como tudo o resto no ecrã.
        sessao.prefs.tool_settings.entry("dimension".to_string()).or_default().insert("style".to_string(), json!({"units": "mm"}));
        Self {
            sessao,
            desenhador: Renderer::new(),
            vista: Vista::default(),
            origem: None,
            guardado: None,
            desenhado: None,
            rato: None,
            revisao_dita: None, guias_trancadas: false,
            fechado: AutomationRoots::none(),
        }
    }

    fn largar(&mut self) {
        while !self.sessao.documents().is_empty() {
            self.sessao.close_document(0);
        }
        self.esquecer();
    }

    /// O que se sabia do documento de antes.
    pub fn esquecer(&mut self) {
        self.origem = None;
        self.guardado = None;
        self.desenhado = None;
        self.revisao_dita = None;
        self.rato = None;
    }

    /// O documento aberto passa a ler-se em milímetros: só muda o que o motor escreve nas etiquetas, nunca o desenho.
    pub fn em_milimetros(&mut self) {
        if let Some(d) = self.sessao.active_mut() {
            let doc = std::sync::Arc::make_mut(&mut d.doc);
            doc.units = vectorcraft_doc::Unit::Millimeters;
            // A grelha é a mesma que o ecrã desenha (`vista.ts`, GRELHA): um risco por centímetro, dividido em milímetros.
            doc.grid.spacing = 720.0 / 25.4;
            doc.grid.subdivisions = 10;
        }
    }

    pub fn executar(&mut self, id: &str, p: &Value) -> Result<Value, Erro> {
        let fechado = self.fechado.clone();
        let r = file_access::confine(Some(&fechado), || self.sessao.execute(id, p))?;
        if id == "view.guides.lock" {
            self.guias_trancadas = r["locked"] == true;
        }
        Ok(r)
    }

    fn novo_documento(&mut self, p: &Value) -> Feito {
        let (l, a) = (numero(p, "largura")?, numero(p, "altura")?);
        self.largar();
        self.executar("file.new", &json!({"width": l, "height": a}))?;
        self.em_milimetros();
        self.quadro(Vec::new(), Value::Null)
    }

    /// Uma pergunta ao motor (as amostras, as letras, a história), sem mexer em nada e sem desenhar.
    fn ler(&mut self, p: &Value) -> Feito {
        let id = texto(p, "id")?;
        // Os comandos que ficam no registo são os que mudam o documento.
        if vectorcraft_engine::find_command(id).is_none_or(|c| c.journal) {
            return Err(Erro::novo("pedido_invalido", id));
        }
        let vazio = json!({});
        so(self.executar(id, if p["p"].is_null() { &vazio } else { &p["p"] })?)
    }

    fn fazer(&mut self, p: &Value) -> Feito {
        let vazio = json!({});
        let parametros = if p["p"].is_null() { &vazio } else { &p["p"] };
        let r = self.executar(texto(p, "id")?, parametros)?;
        self.quadro(Vec::new(), r)
    }

    fn ponteiro(&mut self, p: &Value) -> Feito {
        let eventos = p["eventos"].as_array().ok_or_else(|| Erro::novo("pedido_invalido", "falta «eventos»"))?;
        let vista = self.vista.do_motor();
        let mut lidos = Vec::with_capacity(eventos.len());
        for e in eventos {
            let kind = match e["t"].as_str().unwrap_or_default() {
                "baixo" => PointerKind::Down,
                "arrasta" => PointerKind::Drag,
                "cima" => PointerKind::Up,
                "passa" => PointerKind::Move,
                "duplo" => PointerKind::DoubleClick,
                "triplo" => PointerKind::TripleClick,
                outro => return Err(Erro::novo("pedido_invalido", format!("ponteiro «{outro}»"))),
            };
            let pos = self.vista.ao_documento(numero(e, "x")?, numero(e, "y")?);
            let pressao = e["p"].as_f64().map_or(1.0, |v| v.clamp(0.0, 1.0) as f32);
            lidos.push(PointerEvent { kind, pos, mods: mods(e), backquote: false, pressure: pressao, pen: None });
        }
        let mut saida = Vec::new();
        for ev in lidos {
            self.rato = Some((ev.pos, ev.mods));
            let antes = self.sessao.tool_id();
            let pedidos = self.sessao.pointer(&ev, vista)?;
            self.atender(pedidos, &mut saida)?;
            // Um duplo clique num texto muda para a ferramenta de texto: o cursor vai logo para onde se carregou.
            if ev.kind == PointerKind::DoubleClick && antes != "type" && self.sessao.tool_id() == "type" {
                self.sessao.set_tool_option("prevTool", &json!(antes));
                self.sessao.set_tool_option("editAtPress", &json!(true));
                for kind in [PointerKind::Down, PointerKind::Up] {
                    let pedidos = self.sessao.pointer(&PointerEvent { kind, mods: Mods { cmd: false, ..ev.mods }, ..ev }, vista)?;
                    self.atender(pedidos, &mut saida)?;
                }
            }
            // O que a ferramenta calcula noutro fio (a junção de uma forma, o mapa ao passar) espera-se ao largar.
            if self.sessao.tool_waiting() && !matches!(ev.kind, PointerKind::Drag | PointerKind::Move) {
                let pedidos = self.sessao.tool_poll(vista, true)?;
                self.atender(pedidos, &mut saida)?;
            }
        }
        self.quadro(saida, Value::Null)
    }

    /// As letras marcadas no texto em que se está a escrever. Cortar é copiá-las e apagá-las.
    fn letras(&mut self, cortar: bool) -> Feito {
        if self.sessao.tool_options()["typing"].as_bool() == Some(true) {
            self.sessao.set_tool_option("commitTyping", &json!(true));
            self.sessao.commit_interaction()?;
        }
        let marcado = self.sessao.proxy_text_selection().and_then(|(id, de, ate, historia)| {
            let vectorcraft_doc::NodeKind::Text(t) = &self.sessao.active()?.doc.node(id)?.kind else { return None };
            let tudo: String = t.runs.iter().map(|r| r.text.as_str()).collect();
            if historia { Some(tudo) } else { tudo.get(de..ate).map(Into::into) }
        });
        if !cortar || marcado.is_none() {
            return self.quadro(Vec::new(), json!({"texto": marcado}));
        }
        let pedidos = self.sessao.tool_key(ToolKey::Backspace, Mods::default(), self.vista.do_motor())?;
        let mut saida = Vec::new();
        self.atender(pedidos, &mut saida)?;
        self.quadro(saida, json!({"texto": marcado}))
    }

    fn tecla(&mut self, p: &Value) -> Feito {
        let nome = texto(p, "tecla")?;
        let m = mods(p);
        let vista = self.vista.do_motor();
        let letra = nome.chars().count() == 1;
        // A caixa de valores que se abre ao desenhar apanha os algarismos primeiro.
        if letra && !m.cmd && !m.alt && self.sessao.tool_value_box_takes(nome) {
            let pedidos = self.sessao.tool_typed_text(nome, vista)?;
            return self.quadro_de(pedidos);
        }
        let Some(k) = tecla(nome) else { return self.quadro(Vec::new(), json!({"apanhada": false})) };
        let e_letra = matches!(k, ToolKey::Letter(_));
        let sua = !(e_letra && (m.cmd || m.alt))
            && (self.sessao.tool_claims_key_with(k, m, vista)
                || (!e_letra && self.sessao.tool_busy())
                // A escrever, as setas andam com o cursor: não empurram o texto pela folha.
                || (!e_letra && self.sessao.tool_wants_text()));
        if !sua && p["so"].as_bool() == Some(true) {
            return self.quadro(Vec::new(), json!({"apanhada": false}));
        }
        // Com a ferramenta parada, apagar e as setas são para o que está escolhido.
        let ha_escolha = self.sessao.active().is_some_and(|d| !d.selection.objects.is_empty());
        if !sua && ha_escolha {
            let passo = |dx: i8, dy: i8| Some(("object.nudge", json!({"dx": dx, "dy": dy, "big": m.shift, "copy": m.alt})));
            let comando = match k {
                ToolKey::Backspace | ToolKey::Delete => Some(("edit.clear", json!({}))),
                ToolKey::Left => passo(-1, 0),
                ToolKey::Right => passo(1, 0),
                ToolKey::Up => passo(0, -1),
                ToolKey::Down => passo(0, 1),
                _ => None,
            };
            if let Some((id, p)) = comando {
                self.executar(id, &p)?;
                return self.quadro(Vec::new(), json!({"apanhada": true}));
            }
        }
        let pedidos = self.sessao.tool_key(k, m, vista)?;
        let mut saida = Vec::new();
        self.atender(pedidos, &mut saida)?;
        self.quadro(saida, json!({"apanhada": true}))
    }

    fn atender(&mut self, pedidos: Vec<UiRequest>, saida: &mut Vec<Value>) -> Result<(), Erro> {
        for r in pedidos {
            match r {
                UiRequest::SwitchTool(id) => self.sessao.select_tool(&id, self.vista.do_motor())?,
                UiRequest::Dialog(nome, p) => saida.push(json!({"dialogo": nome, "p": p})),
                UiRequest::Panel(nome) => saida.push(json!({"painel": nome})),
                UiRequest::Status(t) => saida.push(json!({"recado": t})),
                UiRequest::Place(p) => {
                    self.executar("file.place", &p)?;
                }
                UiRequest::ClearStatus(_) | UiRequest::HeldPress { .. } => {}
            }
        }
        Ok(())
    }

    fn quadro_de(&mut self, pedidos: Vec<UiRequest>) -> Feito {
        let mut saida = Vec::new();
        self.atender(pedidos, &mut saida)?;
        self.quadro(saida, Value::Null)
    }

    /// O que o ecrã desenha: a tela (só se mudou), as guias por cima e o cursor.
    pub fn quadro(&mut self, pedidos: Vec<Value>, resultado: Value) -> Feito {
        let inicio = std::time::Instant::now();
        let vista = self.vista.clone();
        let info = vista.do_motor();
        let Some(st) = self.sessao.active() else { return Err(Erro::novo("sem_documento", "")) };
        let (doc, uid, revisao, isolado) = (st.doc.clone(), st.uid, st.revision, st.isolation);
        let seleccao: Vec<u64> = st.selection.objects.iter().map(|i| i.0).collect();
        let a_meio = self.sessao.in_interaction();
        let mut dados = Vec::new();
        let igual = self.desenhado.as_ref().is_some_and(|(d, v, i, m)| Arc::ptr_eq(d, &doc) && *v == vista && *i == isolado.map(|n| n.0) && (*m == a_meio || a_meio));
        let mut tela = Value::Null;
        if !igual {
            let (l, a) = vista.pixeis();
            let [r, g, b] = vista.fundo;
            let opcoes = RenderOptions {
                outline: vista.contornos,
                background: Some([r, g, b, 255]),
                artboards: vista.pranchetas,
                trim: vista.so_a_prancheta,
                hide_guides: !vista.guias,
                trace_views: true,
                smooth_shrunk_images: true,
                isolated: isolado,
                image_mips: true,
                mark_undecoded_images: true,
                interacting: a_meio,
                dragging: a_meio,
                ..RenderOptions::default()
            };
            let img = self.desenhador.render(&doc, l, a, vista.para_pixeis(), &opcoes);
            tela = json!([img.width, img.height]);
            dados = img.pixels;
            self.desenhado = Some((doc, vista.clone(), isolado.map(|n| n.0), a_meio));
        }
        let ms_tela = inicio.elapsed().as_secs_f64() * 1000.0;
        let mut marcas = guias::da_seleccao(&mut self.sessao, &vista);
        let mut cursor = Value::Null;
        if let Some((p, m)) = self.rato {
            marcas.extend(guias::ao_passar(&mut self.sessao, p, m, &vista));
            cursor = serde_json::to_value(self.sessao.cursor(p, m, info)).unwrap_or_default();
        }
        let guias = guias::da_ferramenta(&self.sessao.overlays(info), &vista);
        let anel = self.sessao.tool_pointer_ring(info).map(|t| t.radius * vista.zoom);
        let mudou = self.revisao_dita != Some((uid, revisao));
        self.revisao_dita = Some((uid, revisao));
        Ok(Resposta {
            valor: json!({
                "tela": tela,
                "marcas": marcas,
                "guias": guias,
                "cursor": cursor,
                "anel": anel,
                "ferramenta": self.sessao.tool_id(),
                "ocupada": self.sessao.tool_busy(),
                "tiques": self.sessao.tool_wants_ticks() || self.sessao.tool_waiting(),
                "escreve": self.sessao.tool_wants_text(),
                "seleccao": seleccao,
                "revisao": revisao,
                "mudou": mudou,
                "pedidos": pedidos,
                "resultado": resultado,
                "ms": [ms_tela, inicio.elapsed().as_secs_f64() * 1000.0],
            }),
            dados,
        })
    }

    #[cfg(test)]
    fn documento(&self) -> &Document {
        &self.sessao.active().expect("há documento").doc
    }
}

#[cfg(test)]
#[path = "testes.rs"]
mod testes;
