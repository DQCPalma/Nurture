"""Consistent SQLite backup. Keep the output encrypted in a private location."""
import os,sqlite3,sys
from pathlib import Path
source=Path(os.environ.get('FRANCISCO_DB',str(Path(__file__).parent/'data'/'family.sqlite3')))
if len(sys.argv)!=2 or not source.is_file(): raise SystemExit('Uso: python backup.py caminho-novo.sqlite3 (servidor já inicializado)')
dest=Path(sys.argv[1]);
if dest.exists(): raise SystemExit('O destino já existe.')
with sqlite3.connect(source) as a, sqlite3.connect(dest) as b: a.backup(b)
os.chmod(dest,0o600); print('Backup criado. Guarda-o encriptado e testa a recuperação.')
