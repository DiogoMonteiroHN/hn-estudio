# Mesmo teste com o ElevenLabs Scribe (a chave é posta pelo proxy da sessão).
import json, random, re, subprocess, sys, time, unicodedata
import pyarrow.parquet as pq, jiwer
base = sys.argv[1]; N = int(sys.argv[2])
t = pq.read_table(f'{base}/dados/minds14-pt-PT.parquet').to_pylist()
random.Random(21).shuffle(t); t = t[:N]
refs = [x['transcription'] for x in t]
def norm(s):
    s = unicodedata.normalize('NFC', s.lower()); s = re.sub(r"[^\w\s]", " ", s); return re.sub(r"\s+", " ", s).strip()
hyps, tempos, palavras = [], [], []
for i in range(N):
    t0 = time.time()
    r = subprocess.run(['curl', '-s', '-X', 'POST', 'https://api.elevenlabs.io/v1/speech-to-text',
        '-H', 'xi-api-key: proxy-injected', '--form-string', 'model_id=scribe_v1', '--form-string', 'language_code=por',
        '--form-string', 'timestamps_granularity=word', '--form-string', 'tag_audio_events=false',
        '-F', f'file=@{base}/wav/{i:03d}.wav'], capture_output=True, text=True)
    tempos.append(time.time() - t0)
    try:
        d = json.loads(r.stdout); hyps.append(d['text']); palavras.append(d.get('words', []))
    except Exception:
        print('ERRO', i, r.stdout[:300]); sys.exit(1)
wer = jiwer.wer([norm(x) for x in refs], [norm(h) for h in hyps])
res = {'tempo_total_s': round(sum(tempos), 1), 'tempo_medio_s': round(sum(tempos)/N, 2), 'wer': round(wer, 3),
       'exemplos': [(refs[k], hyps[k]) for k in range(3)], 'palavras_exemplo': [w for w in palavras[1] if w.get('type') == 'word'][:8]}
print(json.dumps(res, ensure_ascii=False, indent=1))
json.dump(res, open(f'{base}/resultado-scribe.json', 'w'), ensure_ascii=False, indent=1)
