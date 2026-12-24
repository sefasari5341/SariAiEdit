"""SarıAiEdit kurulum dosyasını üretir.  Çalıştır:  python kurulum/paketle.py
Kurulu programı (SariAiEdit) geçici bir klasöre kopyalar; asıl klasöre dokunmaz.
Dağıtılan kopyada geliştirme denemesi kodu (SAE_DEBUG) çıkarılır.
"""
import json, os, re, shutil, struct, subprocess, sys, tempfile, zipfile
from pathlib import Path

BURADA = Path(__file__).resolve().parent
KOK = BURADA.parent
PROGRAM = KOK / 'gelistirme' / 'SariAiEdit'
KAYNAK = KOK / 'kaynak' if (KOK / 'kaynak').is_dir() and not (KOK / 'kaynak-0.2.0').is_dir() else KOK / 'kaynak-0.2.0'
SURUM = json.loads((KAYNAK / 'package.json').read_text(encoding='utf-8'))['version']
CIKTI = BURADA / 'cikti'
HARIC = {'Kaldir.exe', 'app.asar', 'app.asar.orijinal-0.2.0', 'kurulum-dosyalari.txt'}


def main():
    CIKTI.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        sahne = tmp / 'program'
        print('program kopyalanıyor…', flush=True)
        shutil.copytree(PROGRAM, sahne, ignore=lambda d, adlar: [a for a in adlar if a in HARIC])
        shutil.copy2(BURADA / 'LISANSLAR.md', sahne / 'LISANSLAR.md')

        print('uygulama paketleniyor…', flush=True)
        kod = tmp / 'kod'
        shutil.copytree(KAYNAK, kod, ignore=shutil.ignore_patterns('node_modules'))
        ana = (kod / 'main.js').read_text(encoding='utf-8')
        ana, n = re.subn(r'\n  // Geliştirme denemesi:.*?\n  }\n(?=  // Dış bağlantılar)', '\n', ana, flags=re.S)
        assert 'SAE_DEBUG' not in ana, 'deneme kodu çıkarılamadı'
        (kod / 'main.js').write_text(ana, encoding='utf-8')
        subprocess.run(['cmd', '/c', 'npx', '--yes', '@electron/asar', 'pack', str(kod), str(sahne / 'resources' / 'app.asar')], check=True)

        print('sıkıştırılıyor…', flush=True)
        zipyol = tmp / 'program.zip'
        with zipfile.ZipFile(zipyol, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            for yol in sorted(sahne.rglob('*')):
                if yol.is_file():
                    z.write(yol, yol.relative_to(sahne).as_posix())

        print('kurulum derleniyor…', flush=True)
        csc = r'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
        bos = tmp / 'bos.exe'
        r = subprocess.run([csc, '/nologo', '/codepage:65001', '/target:winexe', '/platform:anycpu', '/optimize+',
                            f'/out:{bos}', f'/win32icon:{KAYNAK / "build" / "icon.ico"}',
                            '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll', '/r:System.Management.dll',
                            '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', str(BURADA / 'Setup.cs')], capture_output=True)
        if r.returncode:
            sys.exit('derleme hatası:\n' + r.stdout.decode('cp857', 'replace'))

        son = CIKTI / f'SariAiEdit-Kurulum-{SURUM}.exe'
        with open(son, 'wb') as o:
            o.write(bos.read_bytes())
            with open(zipyol, 'rb') as z:
                shutil.copyfileobj(z, o, 1 << 22)
            o.write(struct.pack('<q', zipyol.stat().st_size) + b'SARIZIP1')
    print('TAMAM', son, round(son.stat().st_size / 1048576), 'MB', flush=True)


if __name__ == '__main__':
    main()
