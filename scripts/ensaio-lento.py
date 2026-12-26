"""Duas codificações iguais dão o mesmo, quando as imagens chegam devagar por um cano?"""
import hashlib, random, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

N, L, A = 300, 320, 180
ruido = "noise=alls=12:allf=t:all_seed=4"
cru = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"testsrc2=s={L}x{A}:r=25:d={N/25},{ruido}", "-pix_fmt", "gbrp", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
um = L * A * 3
assert len(cru) == N * um, len(cru)
bt = "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"
x = ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-profile:v", "high"]

def correr(i, mais, devagar, antes=(), codec=True):
    r = random.Random(i)
    c = ["ffmpeg", "-hide_banner", "-nostats", "-v", "error", "-y", *antes, "-f", "rawvideo", "-pix_fmt", "gbrp", "-video_size", f"{L}x{A}", "-framerate", "25", "-i", "pipe:0"]
    saida = f"s{i}.mp4"
    c += ["-filter_complex", f"[0:v]{bt},split[a][b]", "-map", "[a]", "-f", "framemd5", f"e{i}.txt", "-map", "[b]", *x, *mais, saida]
    p = subprocess.Popen(c, stdin=subprocess.PIPE)
    for n in range(N):
        if devagar:
            time.sleep(r.choice([0, 0.001, 0.004, 0.012, 0.03]))
        p.stdin.write(cru[n * um:(n + 1) * um])
    p.stdin.close()
    assert p.wait() == 0
    d = subprocess.run(["ffmpeg", "-v", "error", "-i", saida, "-f", "framemd5", "-"], capture_output=True, check=True).stdout
    limpo = lambda t: [l.rsplit(b",", 1)[-1].strip() for l in t.splitlines() if not l.startswith(b"#")]
    return limpo(open(f"e{i}.txt", "rb").read()), limpo(d), hashlib.md5(open(saida, "rb").read()).hexdigest()

casos = [
    ("depressa", [], False), ("devagar", [], True), ("devagar, 1 fio", ["-threads", "1"], True),
    ("devagar, sync-lookahead=0", ["-x264-params", "sync-lookahead=0"], True), ("devagar, sem mbtree", ["-x264-params", "mbtree=0"], True),
    ("devagar, weightp=0", ["-x264-params", "weightp=0"], True), ("devagar, 1 fio no lookahead", ["-x264-params", "lookahead-threads=1"], True),
    ("devagar, sem asm", ["-x264-params", "asm=0"], True), ("devagar, ultrafast", ["-preset", "ultrafast"], True),
]
for nome, mais, devagar in casos:
    t = time.time()
    with ThreadPoolExecutor(4) as e:
        v = list(e.map(lambda i: correr(i, mais, devagar), range(12)))
    entra = sum(a[0] != v[0][0] for a in v)
    sai = [(i, sum(p != q for p, q in zip(a[1], v[0][1])), next((k for k, (p, q) in enumerate(zip(a[1], v[0][1])) if p != q), None)) for i, a in enumerate(v) if a[1] != v[0][1]]
    print(f"== {nome}: entram diferentes {entra}, saem diferentes {len(sai)} de {len(v)} {sai[:6]}; {len(v[0][1])} imagens; {time.time()-t:.0f} s", flush=True)
