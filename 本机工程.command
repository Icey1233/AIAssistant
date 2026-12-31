#!/usr/bin/env python3
"""Collect a read-only local index. Never write personal data under the Pages checkout."""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile


FORMAT = 'aiassistant.engineering.v1'
SKIP = set('assets library logs temp obj builds build packages usersettings projectsettings node_modules dist vendor bin __pycache__ wxpack ttpack webgl pack exports recoverywork~'.split())
NOTES = {'docs', 'tasks', 'outputs', 'recoveryevidence', 'reports', 'qa', 'recoverytools', 'crossversion'}
OFFICE = {'.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.pdf', '.pages', '.numbers', '.xmind'}
DOCUMENTS = OFFICE | {'.md', '.csv', '.html'}
MAX_SIZE = 12 * 1024 * 1024


def git(folder, *args):
    env = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}
    env.update(GIT_NO_LAZY_FETCH='1', GIT_TERMINAL_PROMPT='0', GIT_OPTIONAL_LOCKS='0', LC_ALL='C')
    cmd = ['git', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', str(folder), *args]
    return subprocess.run(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          timeout=30, check=True).stdout.decode('utf-8', 'replace').rstrip('\n')


def summary(text):
    if re.search(r'://|@|[a-z0-9_-]{36,}|password|token|密钥|口令|密码|secret|api.?key', text, re.I):
        return '标题已省略'
    return text.strip()[:88]


def inspect_repo(folder):
    if Path(git(folder, 'rev-parse', '--show-toplevel')).resolve() != folder.resolve():
        raise ValueError('Git 根目录不一致')
    head = git(folder, 'rev-parse', '--verify', 'HEAD')
    branch = git(folder, 'rev-parse', '--abbrev-ref', 'HEAD')
    changes = git(folder, 'status', '--porcelain=v1', '-unormal', '--ignore-submodules=all').splitlines()
    refs = []
    lines = git(folder, 'for-each-ref', '--sort=-committerdate',
                '--format=%(refname)%09%(objectname)%09%(committerdate:short)%09%(symref)%09%(subject)',
                'refs/heads', 'refs/remotes')
    for line in lines.splitlines():
        name, sha, date, symbolic, title = line.split('\t', 4)
        if symbolic:
            continue
        refs.append(dict(label=name.split('/', 2)[2], remote=name.startswith('refs/remotes/'),
                         sha=sha, day=date, subject=summary(title)))
    if not any(r['label'] == branch and not r['remote'] for r in refs):
        refs.insert(0, dict(label='HEAD', remote=False, sha=head, day='', subject='分离的 HEAD'))
    upstream = git(folder, 'for-each-ref', '--format=%(upstream:short)', 'refs/heads/'+branch)
    ahead = behind = None
    if upstream:
        try:
            behind, ahead = map(int, git(folder, 'rev-list', '--left-right', '--count', '@{upstream}...HEAD').split())
        except subprocess.CalledProcessError:
            pass  # The configured upstream may have been deleted. Never call it up to date.
    others = [s[9:] for s in git(folder, 'worktree', 'list', '--porcelain').splitlines() if s.startswith('worktree ')]
    if head != git(folder, 'rev-parse', '--verify', 'HEAD') or branch != git(folder, 'rev-parse', '--abbrev-ref', 'HEAD'):
        raise ValueError('采集时分支发生变化')
    return dict(path=str(folder), branch=branch, head=head, refs=refs, changes=len(changes),
                untracked=sum(r.startswith('??') for r in changes),
                stash=len(git(folder, 'stash', 'list', '--format=%H').splitlines()),
                upstream=upstream, ahead=ahead, behind=behind, worktrees=others)


def scan(roots):
    repos, issues, docs, visited = [], [], {}, set()
    for base in roots:
        if not base.is_dir():
            issues.append(str(base)+' · 未找到目录')
            continue
        for dirname, dirs, names in os.walk(base, onerror=lambda e: issues.append(str(e.filename)+' · 未能读取')):
            folder = Path(dirname)
            relative = folder.relative_to(base)
            if folder in visited:
                continue
            visited.add(folder)
            is_repo = '.git' in names or '.git' in dirs
            if is_repo:
                try:
                    repos.append(inspect_repo(folder))
                except (subprocess.SubprocessError, OSError, ValueError) as exc:
                    issues.append(dirname+' · Git 读取不完整或尚无提交（'+type(exc).__name__+'）')
            dirs[:] = sorted(d for d in dirs if not d.startswith('.') and d.lower() not in SKIP
                             and len(relative.parts) < 8 and not (folder/d).is_symlink())
            notes = not NOTES.isdisjoint(part.lower() for part in relative.parts)
            for name in sorted(names):
                ext = Path(name).suffix.lower()
                if name.startswith(('.', '~$')) or ext not in DOCUMENTS:
                    continue
                if not (is_repo or notes or ext in OFFICE or len(relative.parts) < 3 or
                        name.lower() in ('readme.md', 'agents.md', 'claude.md', 'skill.md', '恢复进度.md')):
                    continue
                path = folder/name
                try:
                    if path.is_symlink() or not path.is_file():
                        continue
                    limit = 3 if ext == '.md' else 16
                    if path.stat().st_size > limit * 1024 * 1024:
                        issues.append(str(path)+' · 超过 '+str(limit)+' MiB，未索引')
                        continue
                    raw = path.read_bytes()
                    digest = (ext, hashlib.sha256(raw).digest())
                    journal = name.lower() in ('todo.md', 'lessons.md')
                    if digest not in docs or (journal and not docs[digest]['sections']):
                        text = raw.decode('utf-8', 'replace') if ext == '.md' else ''
                        heading = re.search(r'^#[ \t]+(.{1,120})$', text, re.M)
                        # A short section index is useful for long running task journals.
                        sections = []
                        if journal:
                            sections = [dict(line=i, title=summary(s[3:])) for i,s in enumerate(text.splitlines(),1)
                                        if s.startswith('## ') and s[3:].strip()][-800:]
                        docs[digest] = dict(title=summary(heading[1] if heading else name),
                                            paths=docs.get(digest, {}).get('paths', []), sections=sections)
                    docs[digest]['paths'].append(str(path))
                except OSError:
                    issues.append(str(path)+' · 文档未能读取')
    return dict(format=FORMAT, date=datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
                repos=repos, docs=list(docs.values()), issues=issues)


def write_index(data, output):
    # Optional private labels are keyed by worktree and full ref. Never collapse
    # same-named branches across clones, or remotes into local branches.
    labels_path = output.with_name('分支用途.json')
    if labels_path.is_file():
        labels = json.loads(labels_path.read_text(encoding='utf-8'))
        for repo in data['repos']:
            mapping = labels.get(repo['path'], {})
            for ref in repo['refs']:
                key = ('remote:' if ref['remote'] else 'local:') + ref['label']
                if key in mapping:
                    info = mapping[key]
                    ref['alias'] = str(info.get('alias', ''))[:100]
                    ref['purpose'] = str(info.get('purpose', ''))[:200]
    payload = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
    if len(payload) > MAX_SIZE:
        raise ValueError('索引大于 12 MiB，请缩小工程目录')
    if Path(__file__).resolve().parent in output.resolve().parents:
        raise ValueError('请将索引保存在网站仓库外')
    if output.exists():
        prior = None if output.is_symlink() else json.loads(output.read_text(encoding='utf-8'))
        if not isinstance(prior, dict) or prior.get('format') != FORMAT:
            raise ValueError('拒绝覆盖已有的其他文件')
    output.parent.mkdir(exist_ok=True, parents=True, mode=0o700)
    with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as tmp:
        tmp.write(payload)
    try:
        os.replace(tmp.name, output)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description='生成工作助手的本机工程索引，不联网、不切分支。')
    parser.add_argument('roots', type=Path, nargs='*', help='只读扫描的工作目录，可传多个')
    parser.add_argument('--output', type=Path, default=Path.home()/'Library/Application Support/AIAssistant/本机工程索引.json')
    parser.add_argument('--no-reveal', action='store_true', help='不打开访达')
    args = parser.parse_args()
    roots = [p.expanduser().resolve() for p in args.roots] or [Path.home()/'Projects/WorkProject']
    if any(p in (Path('/'), Path.home()) for p in roots) or not all(p.is_dir() for p in roots):
        parser.error('请选择具体的工程目录。默认目录为 ~/Projects/WorkProject，也可在终端传入工作目录。')
    print('只读扫描', *roots, flush=True)
    data = scan(roots)
    if not data['repos'] and not data['docs']:
        parser.error('未找到可索引的工程或资料，原索引保持不变')
    write_index(data, args.output)
    print(len(data['repos']), '个 Git 工作目录，', len(data['docs']), '份不同内容的资料，',len(data['issues']), '项未读。')
    print('索引保存在',args.output,'。含私有路径，仅供本机使用。')
    if not args.no_reveal:
        subprocess.run(['open', '-R', str(args.output)], check=True)


if __name__ == '__main__':
    main()
