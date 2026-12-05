"""Recover a SQLite snapshot into a NEW file, with sessions/invites invalidated.
Never switch a live server to a recovered database without reconciling local caches.
"""
import argparse,sqlite3,os
from contextlib import closing
from pathlib import Path

def restore(source,dest):
    source=Path(source).resolve();dest=Path(dest).resolve()
    if not source.is_file() or source==dest: raise ValueError('Origem inválida')
    # Exclusive creation; no existing DB or SQLite sidecars may be overwritten.
    if any(Path(str(dest)+s).exists() for s in ('','-wal','-shm','-journal')): raise FileExistsError('Destino já existe')
    fd=os.open(dest,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600);os.close(fd)
    try:
        with closing(sqlite3.connect(source.as_uri()+'?mode=ro',uri=True)) as a, closing(sqlite3.connect(dest)) as b:
            if a.execute('PRAGMA integrity_check').fetchall()!=[('ok',)]: raise ValueError('Backup corrompido')
            a.backup(b);b.execute('PRAGMA foreign_keys=ON')
            tables={r[0] for r in b.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if not {'families','users','sessions','native_sessions','devices','push_queue','invites'}<=tables: raise ValueError('Esquema incompatível')
            if b.execute('PRAGMA foreign_key_check').fetchall(): raise ValueError('Referências inválidas')
            with b:
                for name in ('push_queue','devices','native_sessions','sessions','invites'): b.execute('DELETE FROM '+name)
            if b.execute('PRAGMA integrity_check').fetchall()!=[('ok',)]: raise ValueError('Recuperação inválida')
            counts={k:b.execute('SELECT COUNT(*) FROM '+k).fetchone()[0] for k in ('families','users')}
        return counts
    except BaseException:
        for suffix in ('','-wal','-shm','-journal'):
            try:Path(str(dest)+suffix).unlink()
            except FileNotFoundError:pass
        raise
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('dest');args=p.parse_args()
    print('Cópia recuperada:',restore(args.source,args.dest));print('Não ativada. Para migrar: parar servidor/worker, exportar dados de cada dispositivo, usar perfil de navegador novo, autenticar e verificar antes de reconciliar alterações pendentes.')
