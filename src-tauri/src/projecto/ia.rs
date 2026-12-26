//! O que a IA viu e decidiu nesta peça (frente «olhos»). O Davi tem sempre a última palavra: cada decisão desfaz-se e
//! tranca-se, e uma decisão trancada ou mudada por ele nunca é refeita pela IA.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Ia {
    /// Para que é o vídeo e como foi filmado cada bruto, percebido antes de tudo (`ia/perceber.rs`). Sem isto, só há o título e os planos.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub percebido: Option<Percebido>,
    pub planos: Vec<PlanoVisto>,
    pub decisoes: Vec<Decisao>,
    /// Onde começa cada assunto, nas aulas. Tempos no bruto.
    pub capitulos: Vec<Capitulo>,
    /// O que se propõe escrever por cima do vídeo, uma ideia por plano (vídeos de produto). Tempos no bruto.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub frases: Vec<Capitulo>,
    /// O que o espectador crítico disse da última vez que viu o vídeo montado (`ia/espectador.rs`).
    pub critica: Option<Critica>,
    /// Se alguém viu o vídeo depois de acabado, e o que ficou por decidir (`ia/acabado.rs`). Sem isto, ninguém o viu.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub visto: Option<Visto>,
    /// Montagens diferentes do mesmo material, para comparar (`ia/propostas.rs`). Ficam depois de se escolher uma.
    pub propostas: Vec<Proposta>,
    /// Porque são menos do que se pediu; vazio = são todas.
    pub propostas_nota: String,
    /// Com que material se fizeram (escrito pelo ecrã): se mudou, já não servem.
    pub propostas_base: String,
    /// A que está na linha do tempo; vazio = nenhuma.
    pub em_uso: String,
    /// Os vídeos curtos que se podem tirar desta gravação, do mais forte para o mais fraco (`ia/curtos.rs`).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub curtos: Vec<Curto>,
    /// Porque são poucos; vazio = são os que se esperavam.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub curtos_nota: String,
}

/// Um trecho de uma gravação comprida que dá um vídeo sozinho. Cada um que se escolhe passa a ter projecto próprio (`corte/excerto.rs`).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Curto {
    pub id: String,
    /// O bruto que dá o som.
    pub bruto_id: String,
    /// Da primeira à última palavra, no bruto.
    pub inicio_ms: i64,
    pub fim_ms: i64,
    pub titulo: String,
    /// O código de uma ficha (`ia/objectivos.json`); nunca `aula`.
    pub objectivo: String,
    /// O que o faz forte e o que o enfraquece, para o Davi ler.
    pub porque: String,
    pub contra: String,
    /// O projecto dele, depois de se escolher.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub caminho: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Percebido {
    /// De que material e de que textos se percebeu: se mudarem, já não serve.
    pub base: String,
    /// O código de uma ficha (`ia/objectivos.json`).
    pub objectivo: String,
    /// `alta`, `media` ou `baixa`.
    pub certeza: String,
    /// Porquê, numa frase, para o Davi ler.
    pub porque: String,
    /// O que se escrevia por cima dos primeiros segundos; vazio se não havia de onde o tirar.
    pub titulo: String,
    pub brutos: Vec<ComoFoiFilmado>,
    pub pessoas: Vec<QuemFala>,
    /// A data, o local e a forma de inscrição, tal como estão escritos ou se ouviram; para o cartão do fim.
    pub cartao: Vec<String>,
    /// O que faltou filmar, numa frase; vazio = nada.
    pub falta: String,
    /// O texto que se vai publicar com o vídeo, como estava no Hub.
    pub publicacao: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct ComoFoiFilmado {
    pub bruto_id: String,
    /// `para_a_camara`, `conversa`, `sala`, `ecra`, `maos`, `produto`, `ambiente` ou `ja_montado`.
    pub como: String,
    pub na_mao: bool,
}

/// Quem fala num bruto. Só quando o nome se ouviu ou está escrito no Hub.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct QuemFala {
    pub bruto_id: String,
    pub nome: String,
    pub funcao: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Critica {
    pub vista_em: String,
    /// Como o vídeo se percebe por quem nunca o viu, numa ou duas frases.
    pub resumo: String,
    pub pontos: Vec<Ponto>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Ponto {
    pub id: String,
    /// No vídeo como estava quando foi visto.
    pub aos_ms: i64,
    /// O mesmo momento no bruto que lá estava, para a marca andar com o plano.
    pub bruto_id: String,
    pub no_bruto_ms: i64,
    pub o_que: String,
    pub porque: String,
    /// O que se propõe, numa frase; sem `accoes`, é o Davi que o faz.
    pub correccao: String,
    /// `ia::espectador::AccaoFixa`: mudanças presas aos trechos dos brutos, para valerem depois de outras.
    pub accoes: Vec<serde_json::Value>,
    /// Vazio = por decidir; `feito` ou `recusado`.
    pub estado: String,
}

/// O vídeo acabado, visto pela IA antes de se dizer «pronto». Escrito pelo ecrã (`src/ecras/ia/visto.ts`), que é quem sabe se ainda vale.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Visto {
    /// `bom`, `mau` (há defeitos por decidir) ou `nao_visto`.
    pub estado: String,
    pub visto_em: String,
    /// Só em `nao_visto`: porque é que ninguém o viu, numa frase.
    pub porque: String,
    /// O que se via quando foi visto. Se a edição mudou, o que está aqui já não vale.
    pub edicao: String,
    /// O mesmo, plano a plano e sem o sítio de cada um: mudado um, a IA só tem de ver esse.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub planos: Vec<String>,
    /// O que é do vídeo todo (o tamanho, o acabamento, o título, o cartão do fim). Se isto mudou, vê-se tudo outra vez.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub resto: String,
    pub defeitos: Vec<Defeito>,
}

/// Uma coisa mal no vídeo acabado, presa ao trecho do bruto em que se vê.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Defeito {
    pub id: String,
    /// `maos`, `desfocado`, `a_tremer`, `repetido`, `frase`, `cortado` ou `plano_errado`; `mal_filmado` = chumbado antes de montar, e entrou
    /// por não haver melhor; `por_medir` = não se conseguiu ver se treme.
    pub tipo: String,
    /// No vídeo como estava quando foi visto.
    pub aos_ms: i64,
    pub clip_id: String,
    pub trecho: TrechoDoBruto,
    /// A imagem que se via ali, quando o defeito é dela: por cima de quem fala não é a do `trecho`, que é do que se ouve. Trocada a imagem, o
    /// defeito sai. Falta nas frases, que são do plano, e nos projectos de antes.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub imagem: Option<TrechoDoBruto>,
    /// Num `repetido`, o plano que mostra o mesmo: se ele sair do vídeo, já não se repete nada.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outro: Option<TrechoDoBruto>,
    /// O que se vê, numa frase curta e sem ponto final.
    pub o_que: String,
    /// Vazio = por decidir; `corrigido` (pelo editor) ou `aceite` (o Davi viu e deixou ficar).
    pub estado: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Proposta {
    pub id: String,
    pub nome: String,
    /// O que a distingue das outras, numa frase.
    pub ideia: String,
    pub duracao_ms: i64,
    /// Como fica o vídeo, para a ver sem a escolher.
    pub clips: Vec<TrechoDoBruto>,
    /// O que se diz nos brutos e não está nesta versão.
    pub fala_fora: Vec<String>,
    pub sugestoes: Vec<super::Sugestao>,
    pub decisoes: Vec<Decisao>,
    pub capitulos: Vec<Capitulo>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub frases: Vec<Capitulo>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Capitulo {
    pub bruto_id: String,
    pub inicio_ms: i64,
    pub titulo: String,
    /// Só numa frase de anúncio: o nome que a IA leu no produto desse plano.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub lido: String,
}

/// Um trecho de um bruto que a IA viu. Tempos no bruto.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct PlanoVisto {
    pub id: String,
    pub bruto_id: String,
    pub inicio_ms: i64,
    pub fim_ms: i64,
    /// Frase curta para o ecrã (ex.: «Primeira pétala, de perto»).
    pub descricao: String,
    /// Palavras para procurar o plano mais tarde (minúsculas, sem acentos).
    pub etiquetas: Vec<String>,
    /// Trechos desfocados, medidos no computador (não pela IA). Tempos no bruto.
    pub desfocado: Vec<super::Trecho>,
    /// Trechos que não podem aparecer, vistos pela IA: quase sempre a filmagem a ser preparada (mãos a pôr o produto no sítio, câmara a
    /// acertar). Tempos no bruto.
    pub preparacao: Vec<super::Trecho>,
    /// Trechos que a IA achou fracos: só se usam se o que é bom não chegar. Tempos no bruto.
    pub fraco: Vec<super::Trecho>,
    /// Os momentos que a IA escolheria primeiro. Tempos no bruto.
    pub melhor_ms: Vec<i64>,
    /// O que se deve ver sempre (unha, produto), 0–1 do fotograma: x, y, largura, altura.
    pub foco: Option<[f64; 4]>,
    /// Marcas de outros que se leem, para perguntar ao Davi.
    pub marcas_de_outros: Vec<String>,
    /// Para que serve: `fala`, `processo`, `resultado`, `produto`, `demonstracao`, `quadro`, `reaccao`, `publico`, `espaco`,
    /// `ambiente`, `grafismo` ou `descartar`; vazio = por ver.
    pub papel: String,
    /// A IA viu a imagem nítida noutro sítio e desfocada no que interessa (isso não se mede no computador).
    pub assunto_desfocado: bool,
    /// O que a IA não conseguiu ver bem, numa frase; vazio = sem dúvidas.
    pub duvida: String,
}

impl PlanoVisto {
    /// O que não se aproveita: desfocado ou ainda a preparar a filmagem. Por ordem e sem sobreposições.
    pub fn maus(&self) -> Vec<(i64, i64)> {
        juntos(self.desfocado.iter().chain(&self.preparacao).map(|t| (t.inicio_ms, t.fim_ms)).collect(), 0)
    }
    /// O que não se aproveita e o que é fraco: para escolher ou esticar um plano quando há por onde.
    pub fn a_evitar(&self) -> Vec<(i64, i64)> {
        juntos(self.maus().into_iter().chain(self.fraco.iter().map(|t| (t.inicio_ms, t.fim_ms))).collect(), 0)
    }
}

/// Trechos por ordem, com os que se tocam (ou têm menos de `folga` pelo meio) num só.
pub fn juntos(mut v: Vec<(i64, i64)>, folga: i64) -> Vec<(i64, i64)> {
    v.sort_unstable();
    let mut r: Vec<(i64, i64)> = Vec::new();
    for (i, f) in v {
        match r.last_mut() {
            Some(u) if i - u.1 <= folga => u.1 = u.1.max(f),
            _ => r.push((i, f)),
        }
    }
    r
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Decisao {
    pub id: String,
    /// Quem a aplica: `corte`, `ritmo`, `cor`, `luz`, `som`, `efeito`, `texto`, `capa`, `camara`, `passagem`, `movimento`,
    /// `enquadramento`, `velocidade`, `por_cima` ou `falta`.
    pub area: String,
    pub titulo: String,
    pub viu: String,
    pub ouviu: String,
    pub fez: String,
    /// `feita`, `desfeita` ou `pergunta` (à espera do Davi).
    pub estado: String,
    pub trancada: bool,
    /// Clips a que diz respeito; vazio = a peça toda.
    pub clip_ids: Vec<String>,
    /// Os trechos que esta escolha tirou (aceites) ou guardou (recusadas), em `corte.sugestoes`. Desfazer troca-os. Numa
    /// `pergunta` estão pendentes: tiram-se se o Davi disser que sim.
    pub sugestao_ids: Vec<String>,
    /// O que esta escolha tirou pode, ou não, ir para o lugar de um plano que saia (`acabado.rs`): `repete` (mostra o mesmo que outro que ficou) só
    /// à falta de melhor, `nao_serve` (não é deste vídeo, ou está mal) nunca. Vazio = pode.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub saiu: String,
    /// Só na escolha da ordem: os trechos, pela ordem em que ficam. Vale enquanto `estado` for `feita`.
    pub ordem: Vec<TrechoDoBruto>,
    /// Nasceu de um pedido do Davi por palavras: nasce trancada, mas outro pedido pode mexer-lhe.
    pub pedido: bool,
    /// Que género de escolha é, para aprender com o que o Davi lhe muda (`ia/aprender.rs`); vazio = não se aprende com ela.
    pub habito: String,
    /// Área `camara`: que câmara se passou a ver, e a que se via (`camara` vazia = a do som). Tempos no bruto do som.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub trocas: Vec<crate::camaras::Troca>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub antes: Vec<crate::camaras::Troca>,
    /// Área `passagem`: a transição escolhida, para se poder voltar a pôr. A que vale é a de `imagem.transicoes`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub passagem: Option<super::Transicao>,
    /// Área `movimento`: o movimento de câmara escolhido e o clip onde se faz. O que vale é o de `imagem.clips`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub movimento: Option<MovimentoDoClip>,
    /// Área `enquadramento`: os planos que se acertaram uns pelos outros, para se poderem voltar a pôr. O que vale é o de `imagem.clips`.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub enquadramentos: Vec<MovimentoDoClip>,
    /// Área `velocidade`: o mesmo, para um trecho abrandado ou acelerado.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub velocidade: Option<VelocidadeDoClip>,
    /// Área `falta`: o que a IA punha entre dois planos. Só se faz se o Davi quiser (`estado` = `proposta` até lá).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub falta: Option<Falta>,
    /// Área `corte`: um pormenor que abre o vídeo, à parte dos planos escolhidos. Vale enquanto `estado` for `feita`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub abre: Option<PlanoQueAbre>,
    /// Área `por_cima`: o que se mostra enquanto se fala. Fica à espera (`proposta`) até os cortes estarem no sítio (`ia/por_cima.rs`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub por_cima: Option<PedidoPorCima>,
}

/// Um plano por cima de quem fala. Os tempos são os do bruto do SOM: a linha do tempo monta-se de novo a cada mudança.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct PedidoPorCima {
    pub bruto_id: String,
    pub inicio_ms: i64,
    pub fim_ms: i64,
    /// O que se vê, até onde é bom: nunca se mostra mais do que isto.
    pub de: TrechoDoBruto,
    /// Só numa escolha desfeita: a cor que o plano tinha, para voltar com ela.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cor: Option<super::AjusteDeCor>,
    /// Desfez-se com o corte que guardava o plano, e é com ele que volta (`comOsDeCima`, em `src/ecras/ia/decisoes.ts`).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub saiu_com_o_corte: bool,
}

/// Um recorte apertado de um plano, antes de todos os outros (`imagem/textura.rs`). O plano de onde sai continua no sítio dele. Guarda-se
/// aqui, e não só na linha do tempo, porque ela se monta de novo a cada mudança.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct PlanoQueAbre {
    /// O nome do clip, sempre o mesmo: é por ele que guarda a cor e a câmara.
    pub clip_id: String,
    pub trecho: TrechoDoBruto,
    pub movimento: super::imagem::Movimento,
    /// Onde está o material (x, y, largura, altura, 0 a 1 no fotograma): é para lá que vai a luz.
    pub produto: Option<[f64; 4]>,
    /// Foi a IA que a desfez, ao ver o vídeo acabado, e não quem edita: outra montagem pode abrir noutro sítio, mas neste não.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub tirou_a_ia: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct MovimentoDoClip {
    pub clip_id: String,
    pub movimento: super::imagem::Movimento,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct VelocidadeDoClip {
    pub clip_id: String,
    pub velocidade: super::imagem::Velocidade,
}

/// O que falta entre dois planos. Primeiro procura-se no que foi filmado, depois no que se desenha, e só no fim se gera.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Falta {
    /// O clip antes do qual entra.
    pub clip_id: String,
    /// `filmado`, `desenho` ou `gerado`.
    pub que: String,
    /// `filmado`: o trecho que ficou de fora.
    pub trecho: Option<TrechoDoBruto>,
    /// `desenho`: o que se escreve ou desenha. `gerado`: o que se quer ver (só ambientes).
    pub texto: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct TrechoDoBruto {
    pub bruto_id: String,
    pub inicio_ms: i64,
    pub fim_ms: i64,
}

impl Ia {
    /// A ordem escolhida para os planos, se houver uma em vigor.
    pub fn ordem(&self) -> &[TrechoDoBruto] {
        self.decisoes.iter().rev().find(|d| d.estado == "feita" && !d.ordem.is_empty()).map(|d| d.ordem.as_slice()).unwrap_or_default()
    }
    /// O pormenor que abre o vídeo, se houver um em vigor.
    pub fn abre(&self) -> Option<&PlanoQueAbre> {
        self.decisoes.iter().rev().filter(|d| d.estado == "feita").find_map(|d| d.abre.as_ref())
    }
    /// A escolha que fez deste clip a abertura, em vigor ou não.
    pub fn abertura(&self, clip_id: &str) -> Option<&Decisao> {
        self.decisoes.iter().find(|d| d.abre.as_ref().is_some_and(|x| x.clip_id == clip_id))
    }
}
