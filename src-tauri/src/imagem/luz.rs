//! Luz que segue a unha: uma oval suave, presa ao caminho de `seguir.rs`, que clareia lá dentro e pode escurecer o resto.
//! Não separa a mão do fundo: ilumina também a pele à volta (o porquê está em `docs/luz-ensaio.md`).
//!
//! **O tom do verniz não muda com a força.** Os três canais multiplicam-se pelo mesmo número, e o número baixa quando o
//! canal mais forte se aproxima do branco: nenhum queima antes dos outros. Só a cor da luz (quente/frio, verde/magenta)
//! mexe no tom, e o ecrã mede-o na unha e avisa (`src/ecras/imagem/verniz.ts`).
//!
//! As mesmas contas estão no programa do visor (`FORMA`, em `motor.ts`): mudar aqui obriga a mudar lá.

use super::efeitos::{valor_em, Plana};
use crate::projecto::{Luz, Seguimento};

/// Com a força a 100, quanto se soma à luz dos escuros (1 = o dobro); com o escurecer a 100, quanto se tira.
const FORCA: f64 = 1.0;
const ESCURECER: f64 = 0.7;
/// Quanto a cor da luz, a 100, puxa cada canal.
const QUENTE: f64 = 0.15;
const TINTA: f64 = 0.1;
/// Tempo que a luz leva a apagar-se antes de a unha se perder, e a acender depois de voltar.
const APAGAR_MS: f64 = 400.0;

/// A luz num fotograma.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct LuzNoQuadro {
    /// Do píxel do vídeo para a oval: o centro é (0, 0) e o contorno está à distância 1.
    pub m: Plana,
    /// 0 a 1, já com a força ao longo do tempo e com a unha à vista ou não.
    pub forca: f32,
    pub escurecer: f32,
    /// Metade da largura da passagem, em raios da oval.
    pub suavidade: f32,
    /// Quanto se multiplica cada canal no centro da oval.
    pub cor: [f32; 3],
    /// Onde está a unha no vídeo, em píxeis, e quanto se vê (0 = perdida). Para o ecrã.
    pub unha: [f32; 2],
    pub visivel: f32,
}

impl LuzNoQuadro {
    pub fn muda(&self) -> bool {
        self.forca > 0.0 || self.escurecer > 0.0 || self.cor != [1.0; 3]
    }
}

fn suave(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

/// 1 com a unha à vista, 0 quando não se vê. Apaga-se antes de se perder e acende depois de voltar: a luz nunca anda por
/// um caminho que ninguém viu.
pub fn visivel(s: &Seguimento, no_bruto_ms: f64) -> f64 {
    let (Some(primeiro), Some(ultimo)) = (s.pontos.first(), s.pontos.last()) else { return 0.0 };
    // Fora do que se seguiu (o plano cresceu): dá-se o tempo de apagar.
    let fora = (primeiro[0] - no_bruto_ms).max(no_bruto_ms - ultimo[0]) - 100.0;
    // Um caminho guardado antes de haver `sem_ver_ms` só diz onde se perdeu: daí para a frente não se confia.
    let antigos = s.perdida_ms.iter().filter(|_| s.sem_ver_ms.is_empty()).map(|&p| [p as f64, f64::MAX]);
    let perdida = s.sem_ver_ms.iter().map(|p| p.map(|x| x as f64)).chain(antigos);
    let longe = perdida.map(|[a, b]| (a - no_bruto_ms).max(no_bruto_ms - b)).fold(f64::MAX, f64::min);
    suave(1.0 - fora / APAGAR_MS) * suave(longe / APAGAR_MS)
}

/// `unha`, `escala` e `roda` (radianos) já com o zoom do plano.
pub fn no_quadro(l: &Luz, visivel: f64, t: f64, (w, h): (f64, f64), unha: (f64, f64), escala: f64, roda: f64) -> LuzNoQuadro {
    let quanto = visivel * (valor_em(&l.chaves, "opacidade", 100.0, t) / 100.0).clamp(0.0, 1.0);
    let (s, c) = roda.sin_cos();
    let (dx, dy) = (l.x / 100.0 * w * escala, l.y / 100.0 * h * escala);
    let (x, y) = (unha.0 + c * dx - s * dy, unha.1 + s * dx + c * dy);
    let rx = l.tamanho / 200.0 * w * escala;
    let ry = rx * l.forma / 100.0;
    let (s, c) = (roda + l.angulo.to_radians()).sin_cos();
    let m = [c / rx, s / rx, -(c * x + s * y) / rx, -s / ry, c / ry, (s * x - c * y) / ry].map(|v| v as f32);
    // A cor da luz não clareia nem escurece: só puxa.
    let (q, g) = (l.temperatura / 100.0 * QUENTE * quanto, l.tinta / 100.0 * TINTA * quanto);
    let cor = [1.0 + q, 1.0 - g, 1.0 - q];
    let luma = 0.2126 * cor[0] + 0.7152 * cor[1] + 0.0722 * cor[2];
    LuzNoQuadro {
        m,
        forca: (l.forca / 100.0 * FORCA * quanto) as f32,
        escurecer: (l.escurecer / 100.0 * ESCURECER * quanto) as f32,
        suavidade: (0.03 + 0.87 * l.suavidade / 100.0) as f32,
        cor: if q == 0.0 && g == 0.0 { [1.0; 3] } else { cor.map(|v| (v / luma) as f32) },
        unha: [unha.0 as f32, unha.1 as f32],
        visivel: visivel as f32,
    }
}

/// Um ponto com luz. `dentro` vai de 0 (fora da oval) a 1; valores de 0 a 1.
fn com_luz(c: [f32; 3], dentro: f32, z: &LuzNoQuadro) -> [f32; 3] {
    let c: [f32; 3] = std::array::from_fn(|k| c[k] * (1.0 + (z.cor[k] - 1.0) * dentro));
    let m = c[0].max(c[1]).max(c[2]);
    let g = z.forca * dentro;
    let k = ((1.0 + g) / (1.0 + g * m.min(1.0))).min(1.0 / m.max(1e-4)) * (1.0 - z.escurecer * (1.0 - dentro));
    c.map(|v| v * k)
}

/// Põe a luz num fotograma `gbrp`.
pub fn iluminar(imagem: &mut [u8], l: usize, a: usize, z: &LuzNoQuadro) {
    let (g, resto) = imagem.split_at_mut(l * a);
    let (b, r) = resto.split_at_mut(l * a);
    let (r0, largura) = (1.0 - z.suavidade, 2.0 * z.suavidade);
    let linhas = r.chunks_exact_mut(l).zip(g.chunks_exact_mut(l)).zip(b.chunks_exact_mut(l));
    for (y, ((r, g), b)) in linhas.enumerate() {
        let py = y as f32 + 0.5;
        for x in 0..l {
            let px = x as f32 + 0.5;
            let (u, v) = (z.m[0] * px + z.m[1] * py + z.m[2], z.m[3] * px + z.m[4] * py + z.m[5]);
            let q = (((u * u + v * v).sqrt() - r0) / largura).clamp(0.0, 1.0);
            let dentro = 1.0 - q * q * (3.0 - 2.0 * q);
            let c = com_luz([r[x], g[x], b[x]].map(|v| v as f32 / 255.0), dentro, z);
            [r[x], g[x], b[x]] = c.map(|v| (v * 255.0 + 0.5) as u8);
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::Chave;

    fn luz() -> Luz {
        Luz { ligada: true, forca: 100.0, escurecer: 100.0, ..Default::default() }
    }
    fn quadro(l: &Luz, visivel: f64, t: f64) -> LuzNoQuadro {
        no_quadro(l, visivel, t, (100.0, 200.0), (50.0, 100.0), 1.0, 0.0)
    }

    /// O tom do verniz é a proporção entre os canais: fica igual com a força toda, também nas cores quase brancas.
    #[test]
    fn a_forca_nao_muda_o_tom_do_verniz() {
        let z = quadro(&luz(), 1.0, 0.0);
        for c in [[0.9, 0.05, 0.3], [0.98, 0.7, 0.75], [0.3, 0.02, 0.1], [0.2, 0.5, 0.9], [1.0, 1.0, 1.0], [0.0, 0.0, 0.0]] {
            for dentro in [0.0, 0.3, 1.0] {
                let s = com_luz(c, dentro, &z);
                let (m, n) = (c.iter().fold(0f32, |a, &b| a.max(b)), s.iter().fold(0f32, |a, &b| a.max(b)));
                assert!(n <= 1.0 + 1e-6, "{s:?} queimou");
                assert!(c.iter().zip(s).all(|(a, b)| m == 0.0 || (a / m - b / n).abs() < 1e-5), "{c:?} → {s:?}");
            }
            assert!(com_luz(c, 1.0, &z)[0] >= c[0] - 1e-6 && com_luz(c, 0.0, &z)[0] <= c[0]);
        }
        // Mais luz à entrada é sempre mais luz à saída.
        let rampa: Vec<f32> = (0..=255).map(|v| com_luz([v as f32 / 255.0; 3], 1.0, &z)[0]).collect();
        assert!(rampa.windows(2).all(|p| p[1] > p[0]));
        // Quente puxa ao vermelho sem clarear um cinzento.
        let q = com_luz([0.5; 3], 1.0, &quadro(&Luz { forca: 0.0, temperatura: 100.0, ..luz() }, 1.0, 0.0));
        assert!(q[0] > q[1] && q[1] > q[2] && (0.2126 * q[0] + 0.7152 * q[1] + 0.0722 * q[2] - 0.5).abs() < 1e-3, "{q:?}");
    }

    #[test]
    fn clareia_na_unha_e_escurece_o_resto() {
        let (l, a) = (100, 200);
        let mut f = vec![100u8; l * a * 3];
        let z = quadro(&Luz { tamanho: 40.0, forma: 150.0, suavidade: 20.0, ..luz() }, 1.0, 0.0);
        iluminar(&mut f, l, a, &z);
        let em = |x: usize, y: usize| f[y * l + x];
        assert!(em(50, 100) > 130 && em(5, 5) == 30, "{} {}", em(50, 100), em(5, 5));
        // A oval tem 40 de largura e 60 de altura.
        assert!(em(50, 122) == em(50, 100) && em(72, 100) < em(50, 122));
        // Perdida, não faz nada.
        assert!(!quadro(&luz(), 0.0, 0.0).muda());
    }

    #[test]
    fn apaga_se_antes_de_perder_a_unha_e_acende_quando_volta() {
        let s = Seguimento { pontos: vec![[0.0, 0.5, 0.5], [5000.0, 0.5, 0.5]], perdida_ms: vec![2000], sem_ver_ms: vec![[2000, 3000]], ..Default::default() };
        assert_eq!([0.0, 1500.0, 2000.0, 2500.0, 3000.0, 3500.0, 5050.0, 6000.0].map(|t| visivel(&s, t)), [1.0, 1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0]);
        let sobe: Vec<f64> = (0..=40).map(|k| visivel(&s, 3000.0 + k as f64 * 10.0)).collect();
        assert!(sobe.windows(2).all(|p| p[1] >= p[0] && p[1] - p[0] < 0.05), "sem saltos: {sobe:?}");
        // Um projecto de antes não diz quando voltou: não se confia no que vem depois.
        let antigo = Seguimento { sem_ver_ms: vec![], ..s };
        assert_eq!([1000.0, 3500.0].map(|t| visivel(&antigo, t)), [1.0, 0.0]);
    }

    #[test]
    fn forca_ao_longo_do_tempo_e_com_o_zoom() {
        let chave = |tempo_ms, valor| Chave { propriedade: "opacidade".into(), tempo_ms, valor, curva: None };
        let l = Luz { chaves: vec![chave(0, 0.0), chave(1000, 100.0)], ..luz() };
        assert_eq!([0.0, 500.0, 2000.0].map(|t| quadro(&l, 1.0, t).forca), [0.0, 0.5, 1.0]);
        // Com zoom a 200% a oval cresce para o dobro à volta da unha.
        let raio = |z: LuzNoQuadro| 1.0 / z.m[0];
        let grande = no_quadro(&luz(), 1.0, 0.0, (100.0, 200.0), (50.0, 100.0), 2.0, 0.0);
        assert!((raio(grande) - 2.0 * raio(quadro(&luz(), 1.0, 0.0))).abs() < 1e-3);
    }
}
