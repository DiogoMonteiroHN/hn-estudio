//! Contas de imagem da análise das camadas: reduzir, desfocar, filtro guiado e movimento entre dois fotogramas.
//! Tudo em `f32`, um canal por imagem, sem bibliotecas de fora.

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Img {
    pub l: usize,
    pub a: usize,
    pub v: Vec<f32>,
}

/// Quanto cada ponto de origem pesa em cada ponto de destino, ao mudar de tamanho por áreas (encolher) ou em linha recta (crescer).
fn pesos(de: usize, para: usize) -> Vec<(usize, Vec<f32>)> {
    let r = de as f32 / para as f32;
    (0..para)
        .map(|i| {
            if r <= 1.0 {
                let x = ((i as f32 + 0.5) * r - 0.5).clamp(0.0, (de - 1) as f32);
                let k = (x as usize).min(de.saturating_sub(2));
                return if de == 1 { (0, vec![1.0]) } else { (k, vec![1.0 - (x - k as f32), x - k as f32]) };
            }
            let (x0, x1) = (i as f32 * r, ((i + 1) as f32 * r).min(de as f32));
            let (k0, k1) = (x0 as usize, (x1.ceil() as usize).clamp(x0 as usize + 1, de));
            let v: Vec<f32> = (k0..k1).map(|k| (x1.min((k + 1) as f32) - x0.max(k as f32)).max(0.0)).collect();
            let s: f32 = v.iter().sum();
            (k0, v.into_iter().map(|x| x / s).collect())
        })
        .collect()
}

impl Img {
    pub fn nova(l: usize, a: usize, x: f32) -> Self {
        Img { l, a, v: vec![x; l * a] }
    }

    pub fn mudar(&self, l: usize, a: usize) -> Img {
        if (l, a) == (self.l, self.a) {
            return self.clone();
        }
        let (px, py) = (pesos(self.l, l), pesos(self.a, a));
        let mut meio = vec![0f32; l * self.a];
        for (de, para) in self.v.chunks_exact(self.l).zip(meio.chunks_exact_mut(l)) {
            for (s, (k, w)) in para.iter_mut().zip(&px) {
                *s = w.iter().zip(&de[*k..]).map(|(w, x)| w * x).sum();
            }
        }
        let mut v = vec![0f32; l * a];
        for (para, (k, w)) in v.chunks_exact_mut(l).zip(&py) {
            for (n, w) in w.iter().enumerate() {
                for (s, x) in para.iter_mut().zip(&meio[(k + n) * l..]) {
                    *s += w * x;
                }
            }
        }
        Img { l, a, v }
    }

    /// Média numa janela de lado `2r + 1`; na borda conta só o que há.
    pub fn media(&self, r: usize) -> Img {
        let (l, a) = (self.l, self.a);
        let mut meio = vec![0f32; l * a];
        for (de, para) in self.v.chunks_exact(l).zip(meio.chunks_exact_mut(l)) {
            let mut s: f64 = de[..r.min(l)].iter().map(|&x| x as f64).sum();
            for x in 0..l {
                if x + r < l {
                    s += de[x + r] as f64;
                }
                if x > r {
                    s -= de[x - r - 1] as f64;
                }
                para[x] = (s / ((x + r).min(l - 1) - x.saturating_sub(r) + 1) as f64) as f32;
            }
        }
        let mut v = vec![0f32; l * a];
        let mut s = vec![0f64; l];
        for y in 0..r.min(a) {
            s.iter_mut().zip(&meio[y * l..]).for_each(|(s, x)| *s += *x as f64);
        }
        for y in 0..a {
            if y + r < a {
                s.iter_mut().zip(&meio[(y + r) * l..]).for_each(|(s, x)| *s += *x as f64);
            }
            if y > r {
                s.iter_mut().zip(&meio[(y - r - 1) * l..]).for_each(|(s, x)| *s -= *x as f64);
            }
            let n = ((y + r).min(a - 1) - y.saturating_sub(r) + 1) as f64;
            v[y * l..(y + 1) * l].iter_mut().zip(&s).for_each(|(v, s)| *v = (s / n) as f32);
        }
        Img { l, a, v }
    }

    /// Perto de um desfoque gaussiano: três médias seguidas.
    pub fn borrar(&self, sigma: f32) -> Img {
        let r = ((sigma * sigma * 4.0 + 1.0).sqrt() / 2.0 - 0.5).round().max(0.0) as usize;
        if r == 0 { self.clone() } else { self.media(r).media(r).media(r) }
    }

    pub fn com(&self, o: &Img, f: impl Fn(f32, f32) -> f32) -> Img {
        Img { l: self.l, a: self.a, v: self.v.iter().zip(&o.v).map(|(&x, &y)| f(x, y)).collect() }
    }
    pub fn cada(&self, f: impl Fn(f32) -> f32) -> Img {
        Img { l: self.l, a: self.a, v: self.v.iter().map(|&x| f(x)).collect() }
    }

    /// Lê entre os quatro pontos mais próximos; fora da imagem repete a borda. Coordenadas ao centro do ponto.
    pub fn em(&self, x: f32, y: f32) -> f32 {
        let (x, y) = (x.clamp(0.0, (self.l - 1) as f32), y.clamp(0.0, (self.a - 1) as f32));
        let (i, j) = (x as usize, y as usize);
        let (fx, fy) = (x - i as f32, y - j as f32);
        let (i1, j1) = ((i + 1).min(self.l - 1), (j + 1).min(self.a - 1));
        let p = |i: usize, j: usize| self.v[j * self.l + i];
        let cima = p(i, j) + (p(i1, j) - p(i, j)) * fx;
        cima + (p(i, j1) + (p(i1, j1) - p(i, j1)) * fx - cima) * fy
    }
}

pub fn suave(x: f32) -> f32 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

/// Encosta uma máscara aos contornos da imagem (filtro guiado de He, com um só canal de guia).
pub fn guiado(guia: &Img, m: &Img, r: usize, eps: f32) -> Img {
    let (mg, mm) = (guia.media(r), m.media(r));
    let (cgg, cgm) = (guia.com(guia, |x, y| x * y).media(r), guia.com(m, |x, y| x * y).media(r));
    let mut a = Img::nova(guia.l, guia.a, 0.0);
    let mut b = a.clone();
    for i in 0..a.v.len() {
        let k = (cgm.v[i] - mg.v[i] * mm.v[i]) / (cgg.v[i] - mg.v[i] * mg.v[i] + eps);
        (a.v[i], b.v[i]) = (k, mm.v[i] - k * mg.v[i]);
    }
    let (a, b) = (a.media(r), b.media(r));
    let mut s = guia.clone();
    s.v.iter_mut().zip(a.v.iter().zip(&b.v)).for_each(|(g, (a, b))| *g = a * *g + b);
    s
}

/// Para onde cada ponto de `agora` estava em `antes`: `antes(x + u, y + v) ≈ agora(x, y)`, em pontos da imagem pequena.
pub struct Fluxo {
    u: Img,
    v: Img,
}

/// Lucas–Kanade denso, do mais pequeno para o maior.
pub fn fluxo(agora: &Img, antes: &Img) -> Fluxo {
    let mut niveis = vec![(agora.clone(), antes.clone())];
    while niveis.len() < 5 && niveis.last().is_some_and(|(x, _)| x.l.min(x.a) >= 32) {
        let (x, y) = niveis.last().unwrap();
        let (l, a) = (x.l / 2, x.a / 2);
        niveis.push((x.mudar(l, a), y.mudar(l, a)));
    }
    let menor = &niveis.last().unwrap().0;
    let (mut u, mut v) = (Img::nova(menor.l, menor.a, 0.0), Img::nova(menor.l, menor.a, 0.0));
    for (agora, antes) in niveis.iter().rev() {
        let (l, a) = (agora.l, agora.a);
        if (l, a) != (u.l, u.a) {
            let (ex, ey) = (l as f32 / u.l as f32, a as f32 / u.a as f32);
            (u, v) = (u.mudar(l, a).cada(|x| x * ex), v.mudar(l, a).cada(|x| x * ey));
        }
        for _ in 0..3 {
            let levada = levar_com(antes, &u, &v);
            let n = l * a;
            let (mut xx, mut xy, mut yy, mut xt, mut yt) = (vec![0f32; n], vec![0f32; n], vec![0f32; n], vec![0f32; n], vec![0f32; n]);
            for y in 0..a {
                let (c, b) = (y.saturating_sub(1) * l, (y + 1).min(a - 1) * l);
                for x in 0..l {
                    let (e, d, i) = (x.saturating_sub(1), (x + 1).min(l - 1), y * l + x);
                    let soma = |k: usize| agora.v[k] + levada.v[k];
                    let (gx, gy) = ((soma(y * l + d) - soma(y * l + e)) * 0.25, (soma(b + x) - soma(c + x)) * 0.25);
                    let t = levada.v[i] - agora.v[i];
                    (xx[i], xy[i], yy[i], xt[i], yt[i]) = (gx * gx, gx * gy, gy * gy, gx * t, gy * t);
                }
            }
            let m = |v: Vec<f32>| Img { l, a, v }.media(4);
            let (xx, xy, yy, xt, yt) = (m(xx), m(xy), m(yy), m(xt), m(yt));
            for i in 0..n {
                // O termo a mais segura as zonas lisas, onde não há por onde medir.
                let (p, q, r) = (xx.v[i] + 2e-5, xy.v[i], yy.v[i] + 2e-5);
                let det = p * r - q * q;
                u.v[i] -= ((r * xt.v[i] - q * yt.v[i]) / det).clamp(-1.0, 1.0);
                v.v[i] -= ((p * yt.v[i] - q * xt.v[i]) / det).clamp(-1.0, 1.0);
            }
            (u, v) = (u.media(2), v.media(2));
        }
    }
    Fluxo { u, v }
}

fn levar_com(x: &Img, u: &Img, v: &Img) -> Img {
    let mut s = Img::nova(u.l, u.a, 0.0);
    for y in 0..u.a {
        for k in 0..u.l {
            let i = y * u.l + k;
            s.v[i] = x.em(k as f32 + u.v[i], y as f32 + v.v[i]);
        }
    }
    s
}

impl Fluxo {
    /// Traz `x`, que é do fotograma de antes, para onde as coisas estão agora. `x` pode ter outro tamanho.
    pub fn levar(&self, x: &Img) -> Img {
        let (ex, ey) = (x.l as f32 / self.u.l as f32, x.a as f32 / self.u.a as f32);
        levar_com(x, &self.u.mudar(x.l, x.a).cada(|k| k * ex), &self.v.mudar(x.l, x.a).cada(|k| k * ey))
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn manchas(l: usize, a: usize, dx: f32, dy: f32) -> Img {
        let mut m = Img::nova(l, a, 0.0);
        for y in 0..a {
            for x in 0..l {
                let (u, v) = (x as f32 - dx, y as f32 - dy);
                m.v[y * l + x] = 0.5 + 0.2 * (u * 0.21).sin() * (v * 0.17).cos() + 0.2 * (u * 0.07 + v * 0.09).sin();
            }
        }
        m
    }

    #[test]
    fn o_movimento_encontra_se_e_leva_a_mascara() {
        let (antes, agora) = (manchas(240, 136, 0.0, 0.0), manchas(240, 136, 7.0, -4.0));
        let f = fluxo(&agora, &antes);
        let meio = |v: &Img| {
            let mut x: Vec<f32> = (30..106).flat_map(|y| v.v[y * 240 + 40..y * 240 + 200].to_vec()).collect();
            x.sort_by(f32::total_cmp);
            x[x.len() / 2]
        };
        assert!((meio(&f.u) + 7.0).abs() < 0.3 && (meio(&f.v) - 4.0).abs() < 0.3, "{} {}", meio(&f.u), meio(&f.v));
        // Uma máscara com o dobro do tamanho anda o dobro.
        let mut m = Img::nova(480, 272, 0.0);
        for y in 100..160 {
            m.v[y * 480 + 200..y * 480 + 260].fill(1.0);
        }
        let n = f.levar(&m);
        assert!(n.em(214.0 + 30.0, 92.0 + 30.0) > 0.9 && n.em(200.0, 130.0) < 0.1);
    }

    #[test]
    fn mudar_de_tamanho_guarda_a_media_e_o_guiado_encosta_ao_contorno() {
        let x = manchas(101, 77, 0.0, 0.0);
        let media = |i: &Img| i.v.iter().sum::<f32>() / i.v.len() as f32;
        assert!((media(&x) - media(&x.mudar(33, 20))).abs() < 0.005);
        assert_eq!(x.mudar(101, 77), x);
        assert!((Img::nova(50, 40, 0.7).borrar(5.0).v[0] - 0.7).abs() < 1e-5);
        // Uma máscara com o bordo 4 pontos ao lado passa a acabar onde a imagem muda.
        let (mut g, mut m) = (Img::nova(100, 60, 0.1), Img::nova(100, 60, 0.0));
        for y in 0..60 {
            g.v[y * 100 + 50..(y + 1) * 100].fill(0.9);
            m.v[y * 100 + 46..(y + 1) * 100].fill(1.0);
        }
        let s = guiado(&g, &m, 10, 1e-4);
        assert!(s.em(51.0, 30.0) - s.em(48.0, 30.0) > 0.5, "{} {}", s.em(48.0, 30.0), s.em(51.0, 30.0));
    }
}
