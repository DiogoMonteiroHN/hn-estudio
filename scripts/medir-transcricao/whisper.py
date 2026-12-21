# Mede whisper.cpp (pywhispercpp) em português de Portugal: tempo e erro de palavras (WER).
# Áudio: PolyAI/MINDS-14 pt-PT (CC BY 4.0), pessoas reais ao telefone (8 kHz) — sem dados da empresa.
import io, json, random, re, subprocess, sys, time, unicodedata, wave
import pyarrow.parquet as pq, jiwer
from pywhispercpp.model import Model

base = sys.argv[1]; N = int(sys.argv[2]); modelos = sys.argv[3].split(',')
t = pq.read_table(f'{base}/dados/minds14-pt-PT.parquet').to_pylist()
random.Random(21).shuffle(t); t = t[:N]
wavs, refs, dur = [], [], 0.0
for i, x in enumerate(t):
    out = f'{base}/wav/{i:03d}.wav'
    subprocess.run(['ffmpeg','-v','error','-y','-i','pipe:0','-ac','1','-ar','16000','-c:a','pcm_s16le',out], input=x['audio']['bytes'], check=True)
    with wave.open(out) as w: dur += w.getnframes()/w.getframerate()
    wavs.append(out); refs.append(x['transcription'])
def norm(s):
    s = unicodedata.normalize('NFC', s.lower()); s = re.sub(r"[^\w\s]", " ", s); return re.sub(r"\s+", " ", s).strip()
res = {'clips': N, 'audio_s': round(dur,1)}
for m in modelos:
    mod = Model(f'{base}/modelos/ggml-{m}.bin', n_threads=4, language='pt', print_progress=False, print_realtime=False)
    hyps = []; t0 = time.time()
    for w in wavs:
        segs = mod.transcribe(w); hyps.append(' '.join(s.text for s in segs))
    el = time.time()-t0
    wer = jiwer.wer([norm(r) for r in refs], [norm(h) for h in hyps])
    res[m] = {'tempo_s': round(el,1), 'x_tempo_real': round(dur/el,2), 'wer': round(wer,3)}
    res[m+'_exemplos'] = [(refs[k], hyps[k]) for k in range(3)]
    print(m, res[m], flush=True)
json.dump(res, open(f'{base}/resultado.json','w'), ensure_ascii=False, indent=1)
