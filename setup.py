"""Optional offline engine installer for Windows x64. Run python setup.py after installing dependencies."""
from pathlib import Path
from hashlib import sha256
import shutil
import tempfile
import urllib.request
import zipfile
import sys

runtime=Path(__file__).resolve().parent/'.runtime'
runtime.mkdir(exist_ok=True)
downloads=[
    ('github/bin/gh.exe','https://github.com/cli/cli/releases/download/v2.108.0/gh_2.108.0_windows_amd64.zip','fbf16c540c4c167fd0b55da15e52cd62ee47a36bdb54e3092583699eff301ef7','github'),
    ('llama/llama-completion.exe','https://github.com/ggml-org/llama.cpp/releases/download/b13735/llama-b13735-bin-win-cpu-x64.zip','00c6c040dd4937e81dd1a0c9960a2e7c26d6b72eb80c0c69d4c42e1f679c21fc','llama'),
    ('vosk-model-small-en-us-0.15','https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip','30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498','.'),
    ('qwen.gguf','https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/main/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf?download=true','cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046',None)]
for name,source,digest,destination in downloads:
    if (runtime/name).exists():continue
    print('Installing',name,flush=True)
    with tempfile.TemporaryDirectory(dir=runtime) as temp:
        file=Path(temp)/'download'
        with urllib.request.urlopen(source,timeout=400) as response,file.open('wb') as output:
            shutil.copyfileobj(response,output)
        h=sha256()
        with file.open('rb') as f:
            for buf in iter(lambda:f.read(1048576),b''):h.update(buf)
        if h.hexdigest()!=digest:raise SystemExit('Unexpected download checksum for '+name)
        if destination:
            with zipfile.ZipFile(file) as archive:archive.extractall(runtime/destination)
        else:file.rename(runtime/name)
(runtime/'python.txt').write_text(sys.executable,encoding='utf8')
print('Ready. Run python launcher.py')
