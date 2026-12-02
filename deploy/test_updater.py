import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

# The service runs on Linux; its controller/transaction tests also run on a Windows workstation.
if sys.platform == 'win32':
    sys.modules.setdefault('fcntl', types.SimpleNamespace())
spec = importlib.util.spec_from_file_location('updater', Path(__file__).with_name('atlas-updater.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ImageEditTests(unittest.TestCase):
    def test_public_status_write_cannot_follow_predictable_temporary_symlink(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'status.json'
            victim = Path(temp) / 'victim'
            victim.write_text('unchanged')
            try:
                path.with_name('status.json.tmp').symlink_to(victim)
            except OSError:
                self.skipTest('Creating symlinks requires an enabled Windows developer mode')
            module.atomic(path, 'safe', 0o644)
            self.assertEqual(victim.read_text(), 'unchanged')
            self.assertEqual(path.read_text(), 'safe')

    def test_wrapped_image_and_secrets_are_preserved(self):
        source = 'services:\n  atlas:\n    environment:\n      KEY: secret\n    image: old@sha256:\n      abcdef\n    volumes:\n      - /DATA/atlas-data:/app/data\n'
        expected = source.replace('image: old@sha256:\n      abcdef', 'image: "new@sha256:123"')
        self.assertEqual(module.replace_image(source, 'new@sha256:123'), expected)

    def test_refuses_multiple_services_with_images(self):
        with self.assertRaises(RuntimeError):
            module.replace_image('image: one\nimage: two\n', 'new')


class TransactionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.data = self.root / 'atlas-data'
        self.data.mkdir()
        self.compose = self.root / 'compose.yml'
        self.compose.write_text('image: old\n')
        self.config = {'compose': str(self.compose), 'data': str(self.data), 'backups': str(self.root / 'backups')}
        self.updater = module.Updater(self.config, self.root / 'state')

    def test_only_exact_candidate_version_counts_as_healthy(self):
        class Reply:
            def __enter__(self): return self
            def __exit__(self, *_): pass
            def read(self): return b'{"ok":true,"versie":"old"}'
        with patch.object(module.urllib.request, 'urlopen', return_value=Reply()), patch.object(module.time, 'sleep'):
            self.assertFalse(self.updater.healthy('new', attempts=1))
            self.assertTrue(self.updater.healthy('old', attempts=1))

    def test_success_backs_up_before_replacing_and_never_touches_bridge(self):
        calls = []
        self.updater.dc = lambda *args, **kw: calls.append(args)
        self.updater.healthy = lambda sha, **kw: sha == 'new'
        with patch.object(module, 'run', return_value=''):
            self.updater.deploy('new', 'old', 'image: new\n')
        self.assertEqual(calls, [('stop', 'atlas'), ('up', '-d', '--no-deps', 'atlas')])
        backup = next((self.root / 'backups').iterdir())
        self.assertEqual((backup / 'compose.yml').read_text(), 'image: old\n')
        self.assertEqual(self.compose.read_text(), 'image: new\n')
        self.assertFalse((self.root / 'state/journal.json').exists())
        self.assertEqual(json.loads((self.data / 'update-status.json').read_text())['status'], 'geslaagd')

    def test_unhealthy_update_restores_old_compose_data_and_blocks_retry(self):
        (self.data / 'settings.json').write_text('before')
        calls = []
        def dc(*args, **_):
            calls.append(args)
            if args == ('up', '-d', '--no-deps', 'atlas'):
                (self.data / 'settings.json').write_text('after-migration')
        self.updater.dc = dc
        self.updater.healthy = lambda sha, **kw: sha == 'old'
        # Exercise real tar backup/restore and directory replacement, with Docker itself mocked.
        with self.assertRaisesRegex(RuntimeError, 'teruggezet'):
            self.updater.deploy('new', 'old', 'image: new\n')
        self.assertEqual(self.compose.read_text(), 'image: old\n')
        self.assertEqual((self.data / 'settings.json').read_text(), 'before')
        self.assertIn(('up', '-d', '--no-deps', '--force-recreate', 'atlas'), calls)
        self.assertEqual(json.loads((self.root / 'state/blocked.json').read_text()), {'sha': 'new'})
        self.assertEqual(json.loads((self.data / 'update-status.json').read_text())['status'], 'teruggezet')
        self.assertTrue(list((self.root / 'backups').glob('*/failed-data-*')))

    def test_unchanged_version_never_downloads_or_restarts(self):
        self.updater.config = lambda: {}
        self.updater.current = lambda: 'old'
        self.updater.candidate = lambda: 'old'
        self.updater.prepare = lambda *_: self.fail('unexpected pull')
        self.updater.deploy = lambda *_: self.fail('unexpected deployment')
        self.updater.check()

    def test_interrupted_transaction_is_recovered_before_querying_github(self):
        journal = {'target': 'new', 'previous': 'old', 'backup': 'test'}
        (self.root / 'state/journal.json').write_text(json.dumps(journal))
        self.updater.candidate = lambda: self.fail('must recover first')
        recovered = []
        self.updater.rollback = recovered.append
        self.updater.check()
        self.assertEqual(recovered, [journal])


if __name__ == '__main__':
    unittest.main()
