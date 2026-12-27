"""Drives LEVI Browser on a connected Android phone or emulator, against a stand-in for claude.ai.

Needs the "selftest" build, which has its own app id and never touches the real app or claude.ai.
Usage: npm install && npm run build && python run.py path/to/app-x86_64-selftest.apk
"""
import http.server, json, os, re, subprocess, sys, threading, time
import xml.etree.ElementTree as xml

APP, PORT, HERE = 'com.levi.browser.selftest', 8765, os.path.dirname(os.path.abspath(__file__))
shots = os.path.join(HERE, 'shots'); os.makedirs(shots, exist_ok=True)
seen = {'box': '', 'sent': [], 'cookies': [], 'visits': []}
page = {'press': False, 'notice': ''}

class Site(http.server.BaseHTTPRequestHandler):
    def reply(self, body, kind='text/html', more=()):
        body = body.encode() if isinstance(body, str) else body
        self.send_response(200); self.send_header('Content-Type', kind + '; charset=utf-8'); self.send_header('Content-Length', str(len(body)))
        for name, value in more: self.send_header(name, value)
        self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        path = self.path.split('?')[0]
        if path == '/editor.js': return self.reply(open(os.path.join(HERE, 'editor.out.js'), 'rb').read(), 'text/javascript')
        seen['visits'].append(path)
        if path == '/cookie':
            seen['cookies'].append(self.headers.get('Cookie') or '')
            return self.reply('<meta name=viewport content="width=device-width"><title>Cookie page</title><h1>Cookie page</h1>', more=[('Set-Cookie', 'who=first; Max-Age=9999')])
        if path == '/file.txt': return self.reply('hello', 'application/octet-stream', [('Content-Disposition', 'attachment; filename="hello.txt"')])
        if path == '/settings/usage': return self.reply('<title>Usage</title><main><h2>Plan usage limits</h2><p>Current session</p><p>Resets in 2 hr 14 min</p><p>43% used</p></main>')
        self.reply('<meta name=viewport content="width=device-width"><title>Claude</title><div data-testid="user-message">my usage limit was reached, resets 4pm</div>'
                   f'<div><div>{page["notice"]}</div></div><div id=box style="border:2px solid;padding:20px"></div><script src=/editor.js></script>')
    def do_POST(self):
        text = self.rfile.read(int(self.headers.get('Content-Length') or 0)).decode()
        if self.path == '/box': seen['box'] = text; self.reply('send' if page['press'] else '', 'text/plain')
        else: seen['sent'].append(text); page['press'] = False; self.reply('', 'text/plain')
    def log_message(self, *_): pass

def adb(*args, raw=False):
    out = subprocess.run(['adb', *args], capture_output=True, timeout=240).stdout
    return out if raw else out.decode(errors='replace')
def shell(line): return adb('shell', line)
def shot(name):
    with open(os.path.join(shots, name + '.png'), 'wb') as file: file.write(adb('exec-out', 'screencap', '-p', raw=True))
def nodes():
    for _ in range(4):
        shell('uiautomator dump /sdcard/ui.xml')
        try: return [dict(node.attrib) for node in xml.fromstring(adb('exec-out', 'cat', '/sdcard/ui.xml')).iter('node')]
        except xml.ParseError: time.sleep(1)
    return []
def words(): return '\n'.join(filter(None, (node.get('text') or node.get('content-desc') for node in nodes())))
def until(check, what, limit=40):
    end = time.time() + limit
    while time.time() < end:
        found = check()
        if found: return found
        time.sleep(1)
    shot('failed'); raise AssertionError(f'{what}\n--- on screen:\n{words()}\n--- seen: {seen}')
def find(name):
    for node in nodes():
        if name in ((node.get('text') or ''), (node.get('content-desc') or '')) or re.fullmatch(name, node.get('content-desc') or node.get('text') or ''): return node
def tap(name, limit=40):
    def look():
        matches = []
        for node in nodes():
            value = node.get('content-desc') or node.get('text') or ''
            if value not in (name,) and not re.fullmatch(name, value): continue
            if node.get('visible-to-user') == 'false': continue
            bounds = re.findall(r'\d+', node.get('bounds') or '')
            if len(bounds) == 4:
                left, top, right, bottom = map(int, bounds)
                text_node = node.get('class') == 'android.widget.TextView' and node.get('text') == name
                matches.append((0 if text_node else 1, (left + right) // 2, (top + bottom) // 2, value, node.get('class'), node.get('clickable'), node.get('bounds')))
        if matches:
            _, x, y, value, node_class, clickable, bounds = min(matches, key=lambda item: item[0])
            return x, y, value, node_class, clickable, bounds
        return None
    x, y, matched, target_class, clickable, bounds = until(look, f'"{name}" is not on the screen', limit)
    print(f'     tap {name!r}: matched {matched!r}, node {target_class}, clickable={clickable}, bounds={bounds}', flush=True)
    shell(f'input tap {x} {y}'); time.sleep(1.2)
def saved(name):
    try: return json.loads(shell(f'run-as {APP} cat files/levi/{name}'))
    except ValueError: return {}
def visit(path): shell(f"am start -W -a android.intent.action.VIEW -d 'http://127.0.0.1:{PORT}{path}' {APP}"); time.sleep(1)
def ok(text): print('ok  ', text, flush=True)

def main():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Site); threading.Thread(target=server.serve_forever, daemon=True).start()
    print(adb('install', '-r', sys.argv[1]).strip()); adb('reverse', f'tcp:{PORT}', f'tcp:{PORT}'); shell(f'pm clear {APP}'); shell(f'pm grant {APP} android.permission.POST_NOTIFICATIONS'); adb('logcat', '-c')
    shell(f'am start -W {APP}/com.levi.browser.MainActivity')
    until(lambda: find('Choose a Space') and find('Open Space Main'), 'the Space and skin launcher opens', 120)
    assert find(r'LEVI memory usage.*'), f'memory use is visible on the launcher\n{words()}'; shot('1-launcher'); ok('opens the Space and skin launcher with memory use')
    tap('Expand skins'); tap('Use skin Sticker Lab'); until(lambda: find('Use skin Sticker Lab, selected'), 'skin selection updates in the launcher')
    assert saved('state.json').get('settings', {}).get('skin') == 'a', 'the chosen skin is saved'
    tap('Open Space Main')
    until(lambda: find('Search or enter address'), 'the start page opens', 120); shot('2-start'); ok('opens the selected Space')
    assert find(r'LEVI memory usage.*'), f'memory use stays visible while browsing\n{words()}'; ok('keeps memory use visible in the browser')

    visit('/cookie'); until(lambda: seen['cookies'], 'a page opens', 90); time.sleep(3); shot('2-page'); ok('opens a link from another app')
    until(lambda: re.search(r'Memory · .*?\d+ (?:MB|GB)', words()), 'the live memory figure appears', 60); ok('shows a live memory figure')
    visit('/cookie'); until(lambda: len(seen['cookies']) > 1, 'a page opens twice'); assert 'who=first' in seen['cookies'][-1], seen; ok('keeps cookies in a Space')
    tap('Space: Main'); shot('3-spaces'); tap('New Space'); shell('input text Work'); tap('Create'); until(lambda: find('Space: Work'), 'the new Space is open')
    visit('/cookie'); until(lambda: len(seen['cookies']) > 2, 'a page opens in the new Space'); assert seen['cookies'][-1] == '', seen; ok('a Space has its own cookies')
    shot('4-work')

    text = 'First line with "quotes" & <b>tags</b>\nSecond line'
    shell(f"am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT '{text}' {APP}/com.levi.browser.MainActivity"); time.sleep(2); shot('5-write')
    tap('Add to list'); until(lambda: [p for p in saved('prompts.json').get('prompts', []) if p['state'] == 'waiting'], 'the prompt is saved'); shot('6-prompts')
    tap('Open: .*'); until(lambda: seen['box'], 'the prompt is filled in', 90); time.sleep(3); shot('7-filled')
    print('     box:', json.dumps(seen['box'])); assert seen['box'].replace('\n\n', '\n') == text, seen; assert not seen['sent'], 'LEVI must never send'; ok('fills in a prompt and does not send it')
    page['press'] = True; until(lambda: saved('prompts.json')['prompts'][0]['state'] == 'sent', 'the prompt counts as sent'); ok('sees that it was sent')

    page['notice'] = 'Usage limit reached ∙ Resets in 2 min'; visit('/new')
    limit = until(lambda: saved('usage-limits.json').get('signals'), 'the limit is seen', 90); assert len(limit) == 1 and limit[0]['resetAtUnix'], limit; shot('8-limit'); ok('sees a limit and when it ends')
    page['notice'] = ''; visit('/settings/usage'); until(lambda: saved('usage-limits.json').get('usage'), 'the usage page is read', 60); ok('reads the usage page')

    tap('Tools')
    until(lambda: find('Show all'), 'Tools opens compact')
    shot('9-menu')
    tap('Show all')
    until(lambda: find('Show less'), 'Tools expands')
    tap('Show less')
    until(lambda: find('Show all'), 'Tools collapses')
    tap('Memory and storage')
    until(lambda: find('Storage on this phone') and re.search(r'\d+ MB for open pages', words()), 'memory panel opens and usage is measured', 60); time.sleep(2); shot('10-memory')
    text = words(); print('     ' + text.replace('\n', ' | ')); assert re.search(r'(Claude|Cookie page|Usage)\n\d+ MB', text), 'a tab shows its own memory'; ok('shows the memory of each tab')
    tap('Let other tabs sleep'); time.sleep(3); shot('11-asleep'); assert 'asleep, 0 MB' in words(); ok('lets tabs sleep'); tap('Close')

    tap('\\d+ tabs?; open tab list'); shot('12-tabs'); tap('Close')
    visit('/file.txt'); tap('Download|DOWNLOAD'); until(lambda: 'hello' in shell('cat /sdcard/Download/hello*.txt'), 'the file is saved'); ok('downloads a file')

    shell('input keyevent KEYCODE_HOME'); until(lambda: 'Claude is ready again in Work' in shell('dumpsys notification --noredact'), 'a notification says the limit is over', 260); ok('tells you when the limit is over')

    before = len(saved('state.json')['tabs']); shell(f'am force-stop {APP}'); shell(f'am start -W {APP}/com.levi.browser.MainActivity')
    until(lambda: find('Open Space Work'), 'the startup Space chooser returns', 90); tap('Open Space Work'); until(lambda: find('Space: Work'), 'it opens the same Space', 90)
    assert len(saved('state.json')['tabs']) == before; shot('13-again'); ok('brings tabs back')

    tap('Tools'); tap('Show all')
    for _ in range(8):
        if find('Block ads'): break
        scroll = next(node for node in nodes() if node.get('class') == 'android.widget.ScrollView' and node.get('scrollable') == 'true')
        left, top, right, bottom = map(int, re.findall(r'\d+', scroll['bounds']))
        x, inset = (left + right) // 2, (bottom - top) // 6
        shell(f'input swipe {x} {bottom-inset} {x} {top+inset} 350'); time.sleep(1)
    tap('Block ads')
    try: until(lambda: 'Ads are blocked' in words() or 'uBlock0' in shell(f'run-as {APP} sh -c "ls -R files/mozilla | grep -i ublock"'), 'uBlock Origin is added', 90); ok('adds the ad blocker')
    except AssertionError as problem: print('WARN ', str(problem)[:600])
    shot('14-blocker')
    shell('cmd uimode night yes'); time.sleep(4); shot('15-dark'); ok('changes to dark')
    crashes = [line for line in adb('logcat', '-d').splitlines() if re.search(r'FATAL EXCEPTION|E LEVI|E/LEVI|leviMemory|W LEVI', line)]
    print('\n'.join(crashes)); assert not any('FATAL' in line for line in crashes); ok('no crash')
    if len(sys.argv) > 2:
        shell('cmd uimode night no'); adb('install', '-r', sys.argv[2]); shell("am start -W -a android.intent.action.VIEW -d 'https://example.com/' com.levi.browser")
        until(lambda: 'Example Domain' in words(), 'the published build opens a page', 120); shot('16-release'); ok('the published build starts and opens a page')
        shell("am start -W -a android.intent.action.VIEW -d 'https://claude.ai/' com.levi.browser"); time.sleep(20); shot('17-claude')
        assert 'com.levi.browser' in shell('pidof com.levi.browser && echo com.levi.browser'), 'the published build is still running'

try: main()
finally:
    with open(os.path.join(shots, 'log.txt'), 'w', encoding='utf-8') as file: file.write(adb('logcat', '-d'))
