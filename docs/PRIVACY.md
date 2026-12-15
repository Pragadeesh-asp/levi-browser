# Privacy and browser data

LEVI does not include analytics, advertising identifiers, or a LEVI-operated telemetry endpoint. Browsing data remains on the device. Visiting a website still sends the network requests required by that website. LEVI downloads ad lists and looks for new versions of itself by direct HTTPS requests (see Ad blocking and Updates). While scam warnings are on, LEVI also downloads its scam-site lists about every 12 hours (see below).

## Local storage

The Windows data root is `%LOCALAPPDATA%\LEVI Browser Electron`; Linux uses Electron's application-data directory. LEVI keeps profile metadata, bookmarks, history, privacy choices, download metadata, filter-list updates, and Chromium session data there. Each Space uses a separate persistent Electron session partition. This separates browser storage between LEVI Spaces; it is not a Windows account or filesystem security boundary.

LEVI does not inspect, copy, or modify Chrome, Edge, or Firefox profiles. Passwords can be imported from a CSV file that you export there and choose yourself.

## Privacy controls

- Built-in tracker rules are enabled by default. The full lists are downloaded by LEVI (see Ad blocking). Filter matches and request details are kept in memory for the current app session; saved allow/block exceptions remain local to their Space.
- Third-party cookie blocking removes third-party `Cookie` request headers and `Set-Cookie` response headers. Top-level site cookies remain available. Web standards and redirects can make third-party classification imperfect.
- Pop-ups are blocked by default, except ones opened right after a click or key press (for example "Continue with Google"); these open in a window that shares the Space and shows the site address in its title. JavaScript is enabled by default for compatibility and can be disabled globally or per website.
- Camera, microphone, location, notification, and clipboard permissions are denied unless the user responds to LEVI's prompt. Remembered grants appear in the Privacy Center and can be revoked.
- Full screen, pointer lock and writing to the clipboard are allowed without a prompt, as in other browsers. Reading the clipboard still asks.
- A small script runs before each website's own code. It only reports that background passkey suggestions are unavailable, so Windows does not open its passkey dialog unasked. It also finds sign-in fields, as described under Passwords.
- Site icons are fetched through the Space's own session, without cookies.
- Cookie values are never shown in the interface. Users can list and remove cookies for the active site.
- The Privacy Center can clear cookies, cache, website storage, history, and download-list metadata. Clearing a download entry does not delete the downloaded file.
- It can also clear one website: its cookies, storage, service workers and cached files in this Space, including its subdomains (clearing `mail.google.com` clears all of `google.com`). "Clear when I close its last tab" repeats this each time the site's last tab, the window or LEVI closes. LEVI's own history and bookmarks for the site are kept.
- Sleeping tabs and floating video run small scripts in open pages to see whether a video is playing, or whether a form holds text. Only a yes or no, the video's size and the scroll position come back, and nothing is stored.
- Scam warnings: LEVI downloads three whole lists of known fake and harmful sites, about every 12 hours, from `malware-filter.gitlab.io` (two lists) and `hole.cert.pl`. Addresses are compared with them on this computer; the addresses you open are never sent to those hosts. LEVI also warns about addresses that imitate well-known sites, such as `paypa1.com`. "Open it anyway" lasts until the window closes. The Privacy Center turns all of this off, downloads included.
- Adult sites: about once a day LEVI downloads two whole lists, from `raw.githubusercontent.com` (HaGeZi) and `nsfw-small.oisd.nl`, and compares addresses with them on this computer. Searches on Google, Bing, DuckDuckGo, Brave and Yahoo get that service's strict setting added to the address. Turning this off needs Windows Hello when it is set up. New or unlisted sites can slip through, and other browsers on the PC are not covered.
- Mouse gestures are recognised inside the page script; only the finished shape reaches LEVI.
- Cookie banners: with "Decline cookie banners for me" on (the default), a script in each page looks for known cookie banners and chooses "Reject", or only the needed cookies. A banner that offers no such choice may be hidden. The rules ship with LEVI and nothing about the page is sent anywhere. It can be turned off everywhere or for one site.

## Tabs, sites and calm features

- When a Space closes, its open tabs (address, title, group) are saved in `last-session.json`. Tabs LEVI tidied away are kept in `tidied-tabs.json` (the newest 500). Clearing history clears both.
- Which site opens in which Space is saved in `site-spaces.json`. Focus sites and the break time are in `settings.json`. A site's look is saved with that site's other choices in its Space.
- Reading mode and website themes run a script in the page, in a separate world the website cannot reach. The article is passed to LEVI as plain text, links and picture addresses, is never saved, and is not sent anywhere. Its pictures are fetched through the Space, as the page itself would.
- The break timer only counts how long a LEVI window has been in use, and asks Windows how long the computer has been idle. Neither is saved.
- As the default browser, LEVI receives links you click in other apps. They are kept in memory until you choose a Space.
- Files you open (web pages, PDF, SVG, WebP) stay on this computer and are not added to history. Websites cannot open or read them, and a saved web page cannot read other files; it can only show pictures, styles and scripts from its own folder. Open files are kept in the tabs restored next time.

## Passwords

- Each Space keeps its own logins in `passwords.json`, with one earlier copy in `passwords.json.bak`. Names, websites, notes and passwords are all encrypted for your Windows account. They are never sent anywhere, and LEVI has no copy to recover. On another computer or Windows account the file can't be opened; use Export to move.
- A password goes into a page only after you pick it in LEVI's box, and only when scheme, host and port match the saved website ("www." makes no difference, and an address saved as http also fits its https version). Frames from other sites get nothing. Once filled in, the website can read it, as if you had typed it.
- When you sign in, the page script passes the name and password to LEVI, which keeps them in memory until you answer "Save". They are dropped if you don't. Private windows can fill in passwords but never offer to save.
- Showing, copying, changing and exporting need Windows Hello or a master password, again after five minutes or when the Passwords window closes. This check protects against someone using your open computer. It does not protect against harmful programs running under your Windows account, also with a master password.
- A copied password is cleared from the clipboard after 30 seconds. If Windows clipboard history is on, Windows may keep it there.
- An exported or imported CSV file is readable by anyone. LEVI offers to delete an imported one.

## LEVI AI

- LEVI AI does nothing until you connect a service. Your questions go to that service and nowhere else. FreeLLMAPI runs on this computer but passes the text on to online AI services; Ollama answers on this computer.
- The text of a page is sent only when you ask about it: a page action (such as "Summarise this page"), an attached page or tab (shown in the chat before and after sending), or a right-click on the page or selected text. At most about 24,000 characters are sent per question. A follow-up in the same chat sends the pages from the last two such questions again, until LEVI closes.
- The AI only returns text. It cannot click, type, open pages or read other tabs. Links in an answer open only when you click them, and pictures in answers are never loaded.
- The key is encrypted for your Windows account and is never shown again. It is dropped when the service's address changes. If encryption is unavailable, the key is kept only until LEVI closes.
- Chats are saved per Space in `ai-chats.json` (the newest 100), without the page text. Delete them one by one, or all at once with "AI chats" under "Clear browsing data".

## Prompts and Claude's limits

- Prompts you keep for later are saved as plain text in `%LOCALAPPDATA%\LEVI\ecosystem\prompts.json`, so LEVI Command Center can show the same list. The last 20 sent prompts stay there until you clear them.
- When you open a prompt, LEVI writes it into the box on claude.ai in the Space you chose. It never presses Send, and it leaves a box alone that already has text in it.
- While "Watch for limits" is on (the default), LEVI looks at open claude.ai pages every 30 seconds for a notice that a usage limit is reached, and reads the bars of Claude's usage page when you open it. Conversations are skipped. Only the notice, the time it ends and the bars are saved, in `usage-limits.json` in the same folder. Nothing is sent anywhere, and private windows are never read.

## Private windows

Private windows use a non-persistent session partition. LEVI keeps no private history, AI chats or download metadata and clears the session when the window closes. A file the user explicitly downloads is saved to the chosen download folder and remains there after the private window closes. Network requests still reach visited sites and any allowed resources.

## Security boundaries and limitations

Remote pages run in sandboxed Chromium web contents without Node integration. LEVI's page script runs in a separate world that pages cannot reach; its only links to LEVI handle cookie banners, sign-in fields, page prompts and permission answers. The LEVI chrome uses a narrow allowlisted IPC bridge. Only HTTP and HTTPS page navigation is allowed; pop-ups follow the pop-up setting above, and Chromium certificate validation remains enabled. Separate Spaces isolate cookies and storage, but share the same Windows user and application process family.

Tracker lists are not exhaustive, and blocking can affect site functionality. LEVI does not currently provide an independently audited anti-fingerprinting system, extension sandbox or sync service. See [known issues](../KNOWN_ISSUES.md).

## Ad blocking

LEVI downloads whole filter lists from `easylist.to` and `ublockorigin.github.io` (uBlock Origin) and the scripts they name from `raw.githubusercontent.com` (Ghostery). It asks for changes about every six hours while it runs. Requests and pages are compared with them on this computer; the addresses you visit are not sent anywhere. Scripts from these lists run inside websites, never inside LEVI. Blocking can be turned off for all sites or one site in Privacy and blocking.

## Memory and storage figures

They are off until you turn them on. LEVI then reads the memory of its own processes, the size of each Space's folder, and the storage a site reports for itself when you rest the mouse on its tab. The figures are not saved or sent anywhere.

## Updates

Once a day the installed app asks LEVI's public release page on GitHub for the newest version number, and downloads a newer version. The request holds nothing about you, but GitHub sees your internet address, as any website does. The file must match the checksum on the release page. This can be turned off on the Spaces page.

## Bookmarks from other browsers

Only after you open the import box does LEVI read the bookmark files of Edge, Chrome, Brave, Vivaldi and Chromium on this computer, and the names of their profiles. Nothing else of theirs is read, and nothing is changed.

## Google and video windows

On a few film and music services LEVI notices when a protected video is turned down, and on Google's "rejected" page it explains what happened. If you choose to, it opens the service in a Microsoft Edge window that keeps its data in this Space's folder (`edge-window`). Microsoft's own privacy terms apply there, and LEVI's ad, scam and adult-site blocking does not. Clearing this Space's cookies or website storage clears it too.
