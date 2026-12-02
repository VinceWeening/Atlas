#!/usr/bin/env python3
"""Host-only Atlas updater. No incoming port, credentials, Docker socket in the app, or third-party packages."""
import argparse
import datetime
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
import urllib.request

REPO = 'VinceWeening/Atlas'
IMAGE = 'ghcr.io/vinceweening/atlas'
CONFIG = Path('/DATA/atlas-updater/config.json')
STATE = Path('/DATA/atlas-updater/state')


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def atomic(path, value, mode=0o600):
    path = Path(path)
    # Data belongs to the unprivileged app: never follow a pre-created .tmp symlink as root.
    fd, filename = tempfile.mkstemp(prefix='.' + path.name + '-', dir=path.parent)
    temp = Path(filename)
    with os.fdopen(fd, 'w') as stream:
        stream.write(value)
        stream.flush()
        os.fsync(stream.fileno())
    os.chmod(temp, mode)
    os.replace(temp, path)


def read_json(path, default=None):
    try:
        if Path(path).stat().st_size > 128_000:
            return default
        return json.loads(Path(path).read_text())
    except FileNotFoundError:
        return default


def run(*args, timeout=180):
    # stderr may contain expanded Compose secrets: never log it or include it in public status.
    result = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    if result.returncode:
        raise RuntimeError('Opdracht mislukt: ' + args[0])
    return result.stdout.decode()


def replace_image(source, image):
    """Change exactly one YAML image scalar, including wrapped continuation lines. Compose validates the result."""
    lines = source.splitlines()
    matches = [(i, len(m[1])) for i, line in enumerate(lines) if (m := re.match(r'^( *)image\s*:', line))]
    if len(matches) != 1:
        raise RuntimeError('Verwacht precies één image in de Atlas-compose')
    start, indent = matches[0]
    end = start + 1
    while end < len(lines) and lines[end].strip() and len(lines[end]) - len(lines[end].lstrip()) > indent:
        end += 1
    lines[start:end] = [' ' * indent + 'image: ' + json.dumps(image)]
    return '\n'.join(lines) + '\n'


class Updater:
    def __init__(self, config, state=STATE):
        self.compose = Path(config['compose'])
        self.data = Path(config['data'])
        self.backups = Path(config['backups'])
        self.state = Path(state)
        self.state.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.status_file = self.data / 'update-status.json'
        self.status = read_json(self.status_file, {})

    def report(self, status, **values):
        self.status.update(values, status=status, checkedAt=now(), automatic=True)
        atomic(self.status_file, json.dumps(self.status), 0o644)
        print(status, flush=True)

    def dc(self, *args, file=None):
        return run('docker', 'compose', '-f', str(file or self.compose), *args)

    def config(self, file=None):
        config = json.loads(self.dc('config', '--format', 'json', file=file))
        if set(config['services']) != {'atlas'} or config['services']['atlas'].get('container_name') != 'atlas':
            raise RuntimeError('Deze updater beheert uitsluitend de bestaande Atlas-container')
        mounts = config['services']['atlas'].get('volumes', [])
        if not any(v.get('type') == 'bind' and v.get('source') == str(self.data) and v.get('target') == '/app/data' for v in mounts):
            raise RuntimeError('Atlas-opslag komt niet overeen')
        return config

    def current(self):
        data = json.loads(run('docker', 'inspect', 'atlas'))[0]
        env = dict(item.split('=', 1) for item in data['Config']['Env'] if '=' in item)
        return env.get('ATLAS_VERSION', 'dev')

    def candidate(self):
        url = f'https://api.github.com/repos/{REPO}/actions/workflows/server.yml/runs?branch=main&event=push&status=success&per_page=1'
        request = urllib.request.Request(url, headers={'User-Agent': 'Atlas-updater', 'Accept': 'application/vnd.github+json'})
        with urllib.request.urlopen(request, timeout=20) as response:
            builds = json.load(response)['workflow_runs']
        if not builds:
            return None
        sha = builds[0]['head_sha']
        if not re.fullmatch('[a-f0-9]{40}', sha):
            raise RuntimeError('Ongeldige buildversie')
        return sha

    def healthy(self, expected, attempts=30):
        for _ in range(attempts):
            try:
                with urllib.request.urlopen('http://127.0.0.1:8790/api/health', timeout=3) as response:
                    result = json.load(response)
                if result.get('ok') and result.get('versie') == expected:
                    return True
            except Exception:
                pass
            time.sleep(2)
        return False

    def prepare(self, sha, config):
        tag = f'{IMAGE}:{sha}'
        run('docker', 'pull', tag, timeout=300)
        image = json.loads(run('docker', 'image', 'inspect', tag))[0]
        if f'ATLAS_VERSION={sha}' not in image['Config']['Env']:
            raise RuntimeError('Image-versie komt niet overeen met de geslaagde build')
        digest = next((d for d in image['RepoDigests'] if d.startswith(IMAGE + '@sha256:')), None)
        if not digest or not re.fullmatch(re.escape(IMAGE) + r'@sha256:[a-f0-9]{64}', digest):
            raise RuntimeError('Geen geldige gepinde image')
        content = replace_image(self.compose.read_text(), digest)
        with tempfile.NamedTemporaryFile(mode='w', dir=self.compose.parent, suffix='.yml', delete=False) as file:
            file.write(content)
            temp = Path(file.name)
        try:
            after = self.config(file=temp)
            before = json.loads(json.dumps(config))
            before['services']['atlas']['image'] = after['services']['atlas']['image']
            if before != after:
                raise RuntimeError('De update zou meer wijzigen dan alleen de image')
        finally:
            temp.unlink(missing_ok=True)
        return content

    def rollback(self, journal):
        backup = Path(journal['backup'])
        if self.data.exists():
            self.report('terugzetten', target=journal['target'])
        self.dc('stop', 'atlas')
        # A tar is made while Atlas is stopped. Restore owners and modes, never delete the failed data.
        if journal.get('dataReady'):
            with tempfile.TemporaryDirectory(prefix='.atlas-restore-', dir=self.data.parent) as temp:
                run('tar', '-xzf', str(backup / 'data.tgz'), '-C', temp)
                if self.data.exists():
                    os.replace(self.data, backup / ('failed-data-' + str(time.time_ns())))
                os.replace(Path(temp) / self.data.name, self.data)
        atomic(self.compose, (backup / 'compose.yml').read_text())
        self.dc('up', '-d', '--no-deps', '--force-recreate', 'atlas')
        if not self.healthy(journal['previous']):
            raise RuntimeError('Ook de vorige versie start niet; handmatige controle nodig')
        atomic(self.state / 'blocked.json', json.dumps({'sha': journal['target']}))
        (self.state / 'journal.json').unlink(missing_ok=True)
        self.report('teruggezet', current=journal['previous'], target=journal['target'], message='Nieuwe versie startte niet goed; vorige versie en gegevens zijn hersteld.')

    def deploy(self, sha, current, content):
        self.backups.mkdir(mode=0o700, parents=True, exist_ok=True)
        backup = self.backups / (datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + sha[:7])
        backup.mkdir(mode=0o700)
        shutil.copy2(self.compose, backup / 'compose.yml')
        journal = {'backup': str(backup), 'target': sha, 'previous': current, 'dataReady': False}
        atomic(self.state / 'journal.json', json.dumps(journal))
        try:
            self.report('bijwerken', current=current, target=sha, message='Back-up maken en nieuwe versie starten.')
            self.dc('stop', 'atlas')
            run('tar', '-czf', str(backup / 'data.tgz'), '-C', str(self.data.parent), self.data.name)
            journal['dataReady'] = True
            atomic(self.state / 'journal.json', json.dumps(journal))
            atomic(self.compose, content)
            self.dc('up', '-d', '--no-deps', 'atlas')
            if not self.healthy(sha):
                raise RuntimeError('Nieuwe versie is niet gezond')
            (self.state / 'journal.json').unlink()
            self.report('geslaagd', current=sha, target=sha, updatedAt=now(), message='Atlas is automatisch bijgewerkt en gecontroleerd.')
        except Exception:
            self.rollback(journal)
            raise RuntimeError('Update mislukt; teruggezet naar vorige versie') from None

    def check(self):
        pending = read_json(self.state / 'journal.json')
        if pending:
            self.rollback(pending)
            return
        config = self.config()
        current = self.current()
        sha = self.candidate()
        if not sha or sha == current:
            self.report(self.status.get('status', 'actueel') if self.status.get('current') == current else 'actueel', current=current)
            return
        if read_json(self.state / 'blocked.json', {}).get('sha') == sha:
            self.report('teruggezet', current=current, target=sha, message='Deze versie is teruggezet. Een volgende geslaagde build wordt weer automatisch geprobeerd.')
            return
        self.report('ophalen', current=current, target=sha, message='Nieuwe geslaagde build gevonden.')
        content = self.prepare(sha, config)
        if not self.healthy(current, attempts=1):
            raise RuntimeError('Bestaande Atlas is niet gezond; update overgeslagen')
        self.deploy(sha, current, content)


def configure():
    atlas = json.loads(run('docker', 'inspect', 'atlas'))[0]
    compose = Path(atlas['Config']['Labels']['com.docker.compose.project.config_files']).resolve()
    data = next(Path(v['Source']).resolve() for v in atlas['Mounts'] if v['Destination'] == '/app/data' and v['Type'] == 'bind')
    if not compose.is_file() or not data.is_dir() or data.is_symlink() or os.path.ismount(data):
        raise RuntimeError('Verwacht bestaande compose en gewone datamap')
    config = {'compose': str(compose), 'data': str(data), 'backups': '/DATA/atlas-update-backups'}
    updater = Updater(config)
    updater.config()
    atomic(CONFIG, json.dumps(config))
    updater.report('actueel', current=updater.current(), message='Automatische updates ingesteld; controle elke twee minuten.')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--configure', action='store_true')
    args = parser.parse_args()
    if args.configure:
        configure()
        return
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    with open(STATE / 'lock', 'w') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        updater = Updater(read_json(CONFIG))
        try:
            updater.check()
        except Exception as error:
            if updater.status.get('status') not in ('teruggezet', 'terugzetten'):
                updater.report('fout', message='Updatecontrole mislukt; bestaande versie blijft behouden. Volgende controle probeert opnieuw.')
            print(type(error).__name__ + ': controleer journalctl -u atlas-updater', flush=True)
            raise SystemExit(1) from None


if __name__ == '__main__':
    main()
