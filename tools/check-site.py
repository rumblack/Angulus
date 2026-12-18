"""Angulus 基本檢查：缺檔、語法、版本一致、重要功能是否還在。用法：python3 tools/check-site.py <網站資料夾>"""
import re, subprocess, sys
from pathlib import Path
from urllib.parse import unquote
root = Path(sys.argv[1]); bad = []
need = ['index.html', 'orders.html', 'script.js', 'order-lookup.js', 'config.js', 'styles.css']
text = {}
for f in need:
    p = root / f
    if p.exists(): text[f] = p.read_text(encoding='utf-8')
    else: bad.append('缺少檔案 ' + f)
for f in text:
    if f.endswith('.js') and subprocess.run(['node', '--check', str(root / f)], capture_output=True).returncode:
        bad.append('語法錯誤 ' + f)
vers = set()
for h in ('index.html', 'orders.html'):
    t = text.get(h, '')
    vers |= set(re.findall(r'[?]v=([0-9.]+)', t))
    vers |= set(re.findall(r'angulus-version" content="([0-9.]+)', t))
    vers |= set(re.findall(r'release-version[^>]*>[^0-9<]*([0-9.]+)', t))
    for u in re.findall(r'(?:src|href)="([^"#?]+)', t):
        if not re.match(r'(https?:|mailto:|data:|//)', u) and not (root / unquote(u)).exists():
            bad.append(h + ' 引用不存在的 ' + u)
if len(vers) != 1: bad.append('兩頁的版本號沒有全部改成一樣 ' + str(sorted(vers)))
for k in ('setOrderDialogPhase', 'loadManagedCatalog', 'scope'):
    if k not in text.get('script.js', ''): bad.append('既有功能消失 ' + k)
if re.search(r'discord(app)?[.]com/api/webhooks/[0-9]', ''.join(text.values())): bad.append('前端含 Discord Webhook')
print('\n'.join(bad) or '全部通過'); sys.exit(1 if bad else 0)
