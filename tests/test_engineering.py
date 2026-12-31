"""Run with python3 -B -m unittest discover -s tests. All Git operations use disposable directories."""
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
indexer = runpy.run_path(str(ROOT / '本机工程.command'))
scan, write_index = indexer['scan'], indexer['write_index']


class LocalIndex(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.repo = self.home / '工作目录'
        self.repo.mkdir()

    def git(self, *args):
        return subprocess.check_output([
            'git', '-C', str(self.repo), '-c', 'user.name=Test', '-c', 'user.email=test@example.org',
            '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', *args
        ], text=True).strip()

    def test_branch_risk_and_labels_are_scoped(self):
        self.git('init', '-q', '-b', 'main')
        content = self.repo / 'tracked'
        content.write_text('test')
        self.git('add', 'tracked')
        self.git('commit', '-qm', 'Initial')
        self.git('remote', 'add', 'origin', str(self.home / 'never-contacted'))
        self.git('update-ref', 'refs/remotes/origin/main', 'HEAD')
        self.git('branch', '-u', 'origin/main')
        self.git('commit', '-q', '--allow-empty', '-m', 'secret token must not appear')
        content.write_text('stashed')
        self.git('stash', 'push', '-q')
        self.git('worktree', 'add', '-q', '--detach', str(self.home / 'peer'))
        content.write_text('edited')
        (self.repo / 'untracked').write_text('private')
        before = self.git('status', '--porcelain'), self.git('rev-parse', 'HEAD')
        data = scan([self.home, self.repo])
        self.assertEqual(data['issues'], [])
        self.assertEqual(len(data['repos']), 2)
        target = self.home / 'index.json'
        labels = {str(self.repo): {'remote:origin/main': {'alias': 'Example', 'purpose': 'Preview'}}}
        target.with_name('分支用途.json').write_text(json.dumps(labels))
        write_index(data, target)
        self.assertEqual(target.stat().st_mode & 0o077, 0)
        self.assertNotIn('must not appear', target.read_text())
        repos = {r['branch']: r for r in json.loads(target.read_text())['repos']}
        repo = repos['main']
        self.assertEqual((repo['changes'], repo['untracked'], repo['stash']), (2, 1, 1))
        self.assertEqual((repo['ahead'], repo['behind']), (1, 0))
        self.assertEqual(len(repo['worktrees']), 2)
        self.assertEqual([r['label'] for r in repo['refs'] if r.get('alias')], ['origin/main'])
        self.assertFalse(any(r.get('alias') for r in repos['HEAD']['refs']))
        self.assertEqual(before, (self.git('status', '--porcelain'), self.git('rev-parse', 'HEAD')))

    def test_titles_not_bodies_and_duplicate_paths(self):
        journal = '# Progress\nBody only\n## Section\n## password redacted\n'
        (self.repo / 'a.md').write_text(journal)
        (self.repo / 'todo.md').write_text(journal)
        (self.repo / 'report.xlsx').write_bytes(b'# Body only')
        (self.repo / 'pointer.md').symlink_to(self.repo / 'todo.md')
        (self.repo / 'Library').mkdir()
        (self.repo / 'Library' / 'cache.md').write_text('# ignored')
        data = scan([self.repo])
        self.assertEqual(len(data['docs']), 2)
        docs = {d['title']: d for d in data['docs']}
        self.assertEqual(len(docs['Progress']['paths']), 2)
        self.assertEqual(docs['Progress']['sections'][0], dict(line=3, title='Section'))
        self.assertIn('report.xlsx', docs)
        for private in ['Body only', 'password', 'ignored', 'pointer.md']:
            self.assertNotIn(private, json.dumps(data))

    def test_refuse_website_and_existing_unrelated_files(self):
        data = scan([self.repo])
        target = self.home / 'index.json'
        target.write_text('[]')
        for path in (target, ROOT / 'projects' / 'private.json'):
            with self.assertRaises(ValueError):
                write_index(data, path)
        self.assertEqual(target.read_text(), '[]')
