#!/usr/bin/env python3
"""Build the static pages from the design-canvas artboards.

Usage: python3 tools/build.py <folder holding the *.dc.html artboards>

Public pages (repo root): index.html, trpg.html.
Beta pages (beta/): sign-in and account, wired to Supabase by assets/beta-*.js.
Links to pages that aren't published yet become "SOON" chips. Spoiler data
that a page no longer shows is stripped from the source (this repo is public).
"""
import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "design"


EXTRA_CSS = """
[data-soon]{opacity:.5;cursor:not-allowed!important;pointer-events:auto}
[data-soon] .soon-chip{margin-left:6px;padding:1px 6px;border:1px solid currentColor;font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:.08em}
html{scroll-behavior:smooth}
@media (prefers-reduced-motion: reduce){html{scroll-behavior:auto}}
@media (max-width: 720px){
  p.hero-gl{width:auto!important;height:auto!important;max-width:100%!important}
  .hero-bg{justify-content:center!important;align-items:flex-end!important;padding:0 16px 20px!important;font-size:10px}
  .hero-bg > *{opacity:.45}
}
[aria-busy="true"]{opacity:.6;pointer-events:none}
"""

SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js"
ALL = ["Main", "TRPG", "Contact", "Support", "Auth", "Account", "Character", "MyCharacters", "GMSheet", "GMTables", "NPC"]

MSG = ('<sc-if value="{{hasMsg}}" hint-placeholder-val="{{ false }}"><p role="status" aria-live="polite" '
       'style="margin: 0; padding: 10px 12px; background: #0B0A12; border-left: 3px solid {{msgColor}}; '
       'font-size: 13.5px; line-height: 1.55; color: #E4E1F0">{{msg}}</p></sc-if>\n')

SETPW = '''<sc-if value="{{isSetPw}}" hint-placeholder-val="{{ false }}">
          <div style="display: flex; flex-direction: column; gap: 16px">
            <div style="display: flex; flex-direction: column; gap: 6px">
              <p style="margin: 0; font-family: 'JetBrains Mono', monospace; font-size: 12px; letter-spacing: 0.14em; color: #4ADE80">ACCESS GRANTED // INVITE</p>
              <h2 style="margin: 0; font-family: 'Orbitron', 'Chakra Petch', sans-serif; font-weight: 500; font-size: 26px; color: #FFFFFF">{{setPwTitle}}</h2>
              <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #A9A5C2">{{setPwSub}}</p>
            </div>
            <sc-if value="{{setPwNeedsName}}" hint-placeholder-val="{{ true }}">
              <div style="display: flex; flex-direction: column; gap: 6px">
                <label for="sp-name" style="font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: 0.1em; color: #A9A5C2">{{t.displayName}}</label>
                <input id="sp-name" class="fld" type="text" maxlength="30" value="{{setPwName}}" placeholder="{{t.displayPh}}">
              </div>
            </sc-if>
            <div style="display: flex; flex-direction: column; gap: 6px">
              <label for="sp-pw" style="font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: 0.1em; color: #A9A5C2">{{setPwLabel}}</label>
              <input id="sp-pw" class="fld" type="password" autocomplete="new-password" placeholder="••••••••">
              <span style="font-size: 12px; color: #8C88A6">{{t.pwHint}}</span>
            </div>
            ''' + MSG + '''            <button type="button" onClick="{{savePassword}}" style="min-height: 52px; border: 0; cursor: pointer; background: #FF2E88; color: #0B0A12; font-family: 'Chakra Petch', sans-serif; font-weight: 700; font-size: 17px; letter-spacing: 0.06em">{{setPwBtn}}</button>
          </div>
        </sc-if>
'''

BETA_LINKS = {"Main": "../index.html", "TRPG": "../trpg.html", "Account": "account.html", "Auth": "auth.html",
              "Character": "character.html", "MyCharacters": "characters.html", "GMTables": "sessions.html", "GMSheet": "gm.html", "NPC": "npcs.html"}
ASK_GM = ('re:<sc-if value="\\{\\{menuNotGm\\}\\}"( hint-placeholder-val="\\{\\{ true \\}\\}">\\s*<button type="button" role="menuitem" onClick="\\{\\{askSessions\\}\\}")', '<sc-if value="{{menuCanAskGm}}"\\1', 1)
ME = ('re:aria-hidden="true">N</span><span>Nox', 'aria-hidden="true">{{meInitial}}</span><span>{{meName}}', 1)

BOOKS = '''<!-- Books: a code printed in any book unlocks the CM role -->
        <section id="books" aria-labelledby="books-h" style="padding: 28px; background: #151225; border: 1px solid #2A2740; border-top: 3px solid #FF2E88; display: flex; flex-direction: column; gap: 16px">
          <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 10px">
            <h2 id="books-h" style="margin: 0; font-family: 'Chakra Petch', sans-serif; font-weight: 700; font-size: 24px; color: #FFFFFF">{{bk.title}}</h2>
            <p style="margin: 0; padding: 4px 10px; border: 1px solid {{bk.chipColor}}; font-family: 'JetBrains Mono', monospace; font-size: 12px; letter-spacing: 0.1em; color: {{bk.chipColor}}">{{bk.chip}}</p>
          </div>
          <p style="margin: 0; font-size: 14px; line-height: 1.65; color: #A9A5C2">{{bk.sub}}</p>
          <sc-if value="{{bk.hasOwned}}" hint-placeholder-val="{{ false }}">
            <ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px">
              <sc-for list="{{bk.owned}}" as="ob" hint-placeholder-count="1">
                <li style="display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 12px; padding: 10px 14px; background: #0B0A12; border-left: 3px solid {{ob.accent}}"><span style="font-family: 'Chakra Petch', sans-serif; font-weight: 700; font-size: 15px; color: #FFFFFF">{{ob.name}}</span><span style="font-family: 'JetBrains Mono', monospace; font-size: 12px; color: #8C88A6">{{ob.when}}</span></li>
              </sc-for>
            </ul>
          </sc-if>
          <!-- campaign books: import the pre-made PCs, NPCs and scenes once -->
          <sc-if value="{{bk.hasPacks}}" hint-placeholder-val="{{ false }}">
            <div style="display: flex; flex-direction: column; gap: 10px">
              <sc-for list="{{bk.packs}}" as="pk" hint-placeholder-count="1">
                <sc-if value="{{pk.showBook}}" hint-placeholder-val="{{ true }}"><p style="margin: 6px 0 0; font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: 0.1em; color: #A9A5C2">CAMPAIGN // {{pk.bookTitle}}</p></sc-if>
                <div style="padding: 12px 14px; background: #0B0A12; border: 1px solid #2A2740; border-left: 3px solid #2EE6F0; display: flex; flex-direction: column; gap: 10px">
                  <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 6px 12px">
                    <span style="font-family: 'Chakra Petch', sans-serif; font-weight: 700; font-size: 15px; color: #FFFFFF">{{pk.title}}</span>
                    <span style="font-family: 'JetBrains Mono', monospace; font-size: 12px; color: #A9A5C2">{{pk.counts}}</span>
                  </div>
                  <sc-if value="{{pk.done}}" hint-placeholder-val="{{ false }}"><p style="margin: 0; font-size: 13px; color: #4ADE80">{{pk.doneText}}</p></sc-if>
                  <sc-if value="{{pk.canImport}}" hint-placeholder-val="{{ true }}">
                    <div style="display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end">
                      <sc-if value="{{pk.needSession}}" hint-placeholder-val="{{ false }}">
                        <div style="flex: 1 1 220px; display: flex; flex-direction: column; gap: 6px">
                          <label style="font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: 0.1em; color: #A9A5C2">{{pk.sessLabel}}</label>
                          <select class="fld" aria-label="{{pk.sessLabel}}" value="{{pk.sess}}" onChange="{{pk.onSession}}">
                            <sc-for list="{{pk.sessOpts}}" as="o" hint-placeholder-count="2"><option value="{{o.v}}" selected="{{o.sel}}">{{o.label}}</option></sc-for>
                          </select>
                        </div>
                      </sc-if>
                      <button type="button" onClick="{{pk.run}}" disabled="{{pk.off}}" aria-busy="{{pk.busy}}" style="opacity: {{pk.op}}; min-height: 46px; padding: 0 22px; border: 1px solid #2EE6F0; background: transparent; color: #2EE6F0; cursor: pointer; font-family: 'Chakra Petch', sans-serif; font-weight: 700; font-size: 15px">{{pk.btn}}</button>
                    </div>
                    <span style="font-size: 12.5px; line-height: 1.6; color: {{pk.noteColor}}">{{pk.note}}</span>
                  </sc-if>
                </div>
              </sc-for>
            </div>
          </sc-if>
          <form onSubmit="{{bk.redeem}}" style="display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end">
            <div style="flex: 1 1 220px; display: flex; flex-direction: column; gap: 6px">
              <label for="acc-book" style="font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: 0.1em; color: #A9A5C2">{{bk.label}}</label>
              <input id="acc-book" class="fld" type="text" autocomplete="off" spellcheck="false" maxlength="14" placeholder="BK- / CP-XXXX-XXXX" value="{{bk.code}}" onInput="{{bk.onCode}}" aria-invalid="{{bk.invalid}}" aria-describedby="acc-book-msg" style="font-family: 'JetBrains Mono', monospace; letter-spacing: 0.08em; text-transform: uppercase">
            </div>
            <button type="submit" aria-busy="{{bk.busy}}" style="min-height: 46px; padding: 0 22px; border: 0; cursor: pointer; background: #FF2E88; color: #0B0A12; font-family: 'Chakra Petch', sans-serif; font-weight: 700; font-size: 15px; letter-spacing: 0.04em">{{bk.btn}}</button>
          </form>
          <sc-if value="{{bk.hasMsg}}" hint-placeholder-val="{{ false }}">
            <p id="acc-book-msg" role="status" aria-live="polite" style="margin: 0; padding: 10px 12px; background: #0B0A12; border-left: 3px solid {{bk.msgColor}}; font-size: 13.5px; line-height: 1.55; color: #E4E1F0">{{bk.msg}}</p>
          </sc-if>
        </section>
        '''

PAGES = [
    dict(src="Main.dc.html", out="index.html", title="Shifter Punkz",
         desc="Shifter Punkz — จักรวาลกึ่งไซเบอร์พังก์ในกรุงเทพ 26XX ผ่านแอนิเมชัน TRPG เกมดิจิทัล และบอร์ดเกม",
         links={"Main": "index.html", "TRPG": "trpg.html", "Contact": "contact.html", "Support": "support.html", "Auth": "beta/auth.html"}, beta="session-nav.js", session_nav=True),
    dict(src="TRPG.dc.html", out="trpg.html", title="Shifter Punkz TRPG",
         desc="Shifter Punkz TRPG — เกมเล่นบทบาทสมมติระบบ D8 Dice Pool เล่นเป็น Shifter, Norms หรือ C.P.D.",
         links={"Main": "index.html", "TRPG": "trpg.html", "Contact": "contact.html", "Support": "support.html", "Auth": "beta/auth.html"}, beta="session-nav.js", session_nav=True),
    dict(src="Contact.dc.html", out="contact.html", title="ติดต่อเรา · Shifter Punkz",
         desc="ติดต่อทีม Shifter Punkz — คำถามเรื่องเกม หนังสือ หรือการร่วมงาน",
         links={"Main": "index.html", "TRPG": "trpg.html", "Contact": "contact.html", "Support": "support.html"}, extra_js=["contact.js"],
         markup=[
             # the live page shows the real Turnstile widget in place of the design's mock check box
             (r're:<!-- captcha-start -->.*?<!-- captcha-end -->', '<div id="ct-ts" data-dc-keep style="min-height: 65px"></div>', 1),
         ]),
    dict(src="Support.dc.html", out="support.html", title="สนับสนุนเรา · Shifter Punkz",
         desc="สนับสนุน Shifter Punkz ผ่าน Ko-fi — กาแฟของคุณคือเชื้อเพลิงของเมืองนี้",
         links={"Main": "index.html", "TRPG": "trpg.html", "Contact": "contact.html", "Support": "support.html"}, extra_js=["supporters.js"]),
    dict(src="Auth.dc.html", out="beta/auth.html", title="เข้าสู่ระบบ · Shifter Punkz",
         desc="เข้าสู่ระบบ Shifter Punkz (beta)", beta="beta-auth.js",
         links=BETA_LINKS,
         markup=[
             (r're:<fieldset style="margin: 0; padding: 0; border: 0; display: flex; flex-direction: column; gap: 8px">\s*<legend[^>]*>\{\{t\.roleLabel\}\}</legend>.*?</fieldset>\s*', '', 1),

             ('<button type="button" onClick="{{submit}}"', MSG + '<button type="button" onClick="{{submit}}"', 2),
             ('<button type="button" onClick="{{logout}}"', MSG + '<button type="button" onClick="{{logout}}"', 1),
             ('<a href="#forgot"', '<a href="#forgot" onClick="{{forgot}}"', 1),
             ('<input id="avatar" type="file" accept="image/*"', '<input id="avatar" type="file" accept="image/png,image/jpeg,image/webp" onChange="{{onAvatar}}"', 1),
             ('<input id="news" type="checkbox"', '<input id="news" type="checkbox" checked', 1),
             ('USER ID // SP-000127', 'USER ID // {{publicId}}', 1),
         ]),
    dict(src="Account.dc.html", out="beta/account.html", title="ตั้งค่าบัญชี · Shifter Punkz",
         desc="ตั้งค่าบัญชี Shifter Punkz (beta)", beta="beta-account.js",
         links=BETA_LINKS,
         markup=[ASK_GM,
             (r're:(<!-- Role -->\s*)(<section id="role".*?</section>)', lambda m: BOOKS + m.group(1) + '<sc-if value="{{canGm}}" hint-placeholder-val="{{ true }}">' + m.group(2) + '</sc-if>', 1),
             
             ('<input id="acc-avatar" type="file" accept="image/*"', '<input id="acc-avatar" type="file" accept="image/png,image/jpeg,image/webp" onChange="{{onAvatar}}"', 1),
             ('value="player@example.com" readonly', 'value="{{email}}" readonly', 1),
             ('SP-000127', '{{publicId}}', 1),
             ('aria-hidden="true">{{initial}}</div>', 'aria-hidden="true"><sc-if value="{{avatarUrl}}" hint-placeholder-val="{{ false }}"><img src="{{avatarUrl}}" alt="" style="width: 100%; height: 100%; object-fit: cover; display: block"></sc-if><sc-if value="{{noAvatar}}" hint-placeholder-val="{{ true }}">{{initial}}</sc-if></div>', 1),
             (r're:<a href="auth.html"([^>]*)>\{\{t\.logout\}\}</a>', r'<a href="auth.html" onClick="{{logout}}"\1>{{t.logout}}</a>', 1),
             (r're:<a href="auth.html"([^>]*)>\{\{t\.delConfirm\}\}</a>', r'<a href="auth.html" onClick="{{doDelete}}"\1>{{t.delConfirm}}</a>', 1),
         ]),
    dict(src="MyCharacters.dc.html", out="beta/characters.html", title="ตัวละครของฉัน · Shifter Punkz",
         desc="ตัวละครของฉัน Shifter Punkz (beta)", beta="beta-characters.js", common=True, links=BETA_LINKS,
         markup=[ASK_GM, ME,
             (r're:<a href="character\.html"( style="display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; background: \{\{c\.color\}\})', r'<a href="{{c.href}}"\1', 1),
             (r're:<button type="button"( style="[^"]*">Export</button>)', r'<button type="button" onClick="{{c.exportJson}}"\1', 1),
             (r're:<span style="[^"]*">\{\{t\.sample\}\}</span>', '', 1),
         ]),
    dict(src="Character.dc.html", out="beta/character.html", title="ใบตัวละคร · Shifter Punkz",
         desc="ใบตัวละคร Shifter Punkz (beta)", beta="beta-character.js", common=True, bgm=True, links=BETA_LINKS,
         markup=[ASK_GM, ME]),
    dict(src="GMTables.dc.html", out="beta/sessions.html", title="Session ของฉัน · Shifter Punkz",
         desc="Session ของ CM Shifter Punkz (beta)", beta="beta-sessions.js", common=True, links=BETA_LINKS,
         markup=[ASK_GM, (r're:aria-hidden="true">N</span><span>Nox · \{\{roleName\}\}', 'aria-hidden="true">{{meInitial}}</span><span>{{meName}}', 1),
         ]),
    dict(src="NPC.dc.html", out="beta/npcs.html", title="NPC Network · Shifter Punkz",
         desc="NPC ของ CM Shifter Punkz (beta)", beta="beta-npcs.js", common=True, links=BETA_LINKS,
         markup=[ASK_GM, (r're:aria-hidden="true">N</span><span>Nox · \{\{roleName\}\}', 'aria-hidden="true">{{meInitial}}</span><span>{{meName}}', 1),
         ]),
    dict(src="GMSheet.dc.html", out="beta/gm.html", title="CM Monitor · Shifter Punkz",
         desc="CM Monitor Shifter Punkz (beta)", beta="beta-gm.js", common=True, bgm=True, links=BETA_LINKS,
         markup=[ASK_GM, (r're:aria-hidden="true">N</span><span>Nox · \{\{roleName\}\}', 'aria-hidden="true">{{meInitial}}</span><span>{{meName}}', 1),
             (r're:<!-- Prototype-only role preview -->\s*<div .*?</sc-for>\s*</span>\s*</div>', '', 1),
             ('<textarea class="fld" rows="2" aria-label="{{t.gmNote}} {{p.name}}" placeholder="{{t.gmNote}}"></textarea>',
              '<textarea class="fld" rows="2" aria-label="{{t.gmNote}} {{p.name}}" placeholder="{{t.gmNote}}" onInput="{{p.onNote}}">{{p.note}}</textarea>', 1),
         ]),
]


CHEVRON = ('<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 3.5L5 7l3.5-3.5" '
           'fill="none" stroke="currentColor" stroke-width="1.6"></path></svg>')
MENU_ITEM = ("display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 16px; text-decoration: none; "
             "font-family: 'Chakra Petch', sans-serif; font-weight: 700; font-size: 14px")


def session_nav(body):
    """Public pages: signed-in testers get their name + a Settings / Log out menu instead of the login chip."""
    pat = re.compile(r'<a href="beta/auth\.html"[^>]*>\{\{t\.navLogin\}\}</a>')
    m = pat.search(body)
    assert m, "login chip not found"
    user = f'''<div data-sp-menu style="position: relative" onKeyDown="{{{{spKey}}}}">
        <button type="button" onClick="{{{{spToggle}}}}" aria-haspopup="true" aria-expanded="{{{{spExpanded}}}}" style="display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 0 12px 0 4px; border: 1px solid {{{{spColor}}}}; background: transparent; cursor: pointer; color: #FFFFFF; font-family: 'Chakra Petch', sans-serif; font-weight: 700; font-size: 14px">
          <span style="width: 30px; height: 30px; overflow: hidden; background: #1D1930; border: 1px solid #3A3655; display: flex; align-items: center; justify-content: center; font-size: 13px; color: {{{{spColor}}}}" aria-hidden="true"><sc-if value="{{{{spAvatar}}}}"><img src="{{{{spAvatar}}}}" alt="" style="width: 100%; height: 100%; object-fit: cover; display: block"></sc-if><sc-if value="{{{{spNoAvatar}}}}">{{{{spInitial}}}}</sc-if></span><span>{{{{spName}}}}</span>{CHEVRON}
        </button>
        <sc-if value="{{{{spMenuOpen}}}}">
          <div role="menu" style="position: absolute; z-index: 40; top: calc(100% + 6px); right: 0; min-width: 210px; display: flex; flex-direction: column; background: #151225; border: 1px solid #3A3655; box-shadow: 0 14px 34px rgba(0,0,0,0.55)">
            <sc-if value="{{{{spNotGm}}}}">
              <a role="menuitem" href="beta/characters.html" style="{MENU_ITEM}; color: #2EE6F0; border-bottom: 1px solid #2A2740">{{{{spCharsLabel}}}}</a>
              <sc-if value="{{{{spSwitchedPlayer}}}}">
                <p role="status" style="margin: 0; padding: 8px 16px 10px; font-size: 12.5px; color: #4ADE80; border-bottom: 1px solid #2A2740">{{{{spSwitchedPlayerLabel}}}}</p>
              </sc-if>
            </sc-if>
            <sc-if value="{{{{spIsGm}}}}">
              <button type="button" role="menuitem" onClick="{{{{spAskChars}}}}" aria-expanded="{{{{spCharWarnExpanded}}}}" style="{MENU_ITEM}; width: 100%; border: 0; border-bottom: 1px solid #2A2740; background: transparent; cursor: pointer; text-align: left; color: #2EE6F0">{{{{spCharsLabel}}}}<span style="margin-left: auto; padding: 1px 6px; border: 1px solid #2EE6F0; font-family: 'JetBrains Mono', monospace; font-size: 10px; letter-spacing: 0.08em">PLAYER</span></button>
              <sc-if value="{{{{spCharWarn}}}}">
                <div role="alert" style="display: flex; flex-direction: column; gap: 10px; padding: 12px 16px; background: #06181A; border-bottom: 1px solid #2A2740">
                  <p style="margin: 0; font-size: 13px; line-height: 1.55; color: #C9EEF0">{{{{spCharWarnText}}}}</p>
                  <button type="button" onClick="{{{{spSwitchToPlayer}}}}" style="align-self: flex-start; display: inline-flex; align-items: center; min-height: 36px; padding: 0 12px; border: 0; cursor: pointer; background: #2EE6F0; color: #0B0A12; font-family: 'Chakra Petch', sans-serif; font-weight: 700; font-size: 13px">{{{{spSwitchPlayerLabel}}}}</button>
                </div>
              </sc-if>
            </sc-if>
            <sc-if value="{{{{spIsGm}}}}">
              <a role="menuitem" href="beta/sessions.html" style="{MENU_ITEM}; color: #FFD400; border-bottom: 1px solid #2A2740">{{{{spSessionsLabel}}}}</a>
              <sc-if value="{{{{spSwitchedGm}}}}">
                <p role="status" style="margin: 0; padding: 8px 16px 10px; font-size: 12.5px; color: #4ADE80; border-bottom: 1px solid #2A2740">{{{{spSwitchedLabel}}}}</p>
              </sc-if>
            </sc-if>
            <sc-if value="{{{{spCanAskGm}}}}">
              <button type="button" role="menuitem" onClick="{{{{spAskSessions}}}}" aria-expanded="{{{{spWarnExpanded}}}}" style="{MENU_ITEM}; width: 100%; border: 0; border-bottom: 1px solid #2A2740; background: transparent; cursor: pointer; text-align: left; color: #FFD400">{{{{spSessionsLabel}}}}<span style="margin-left: auto; padding: 1px 6px; border: 1px solid #FFD400; font-family: 'JetBrains Mono', monospace; font-size: 10px; letter-spacing: 0.08em">CM</span></button>
              <sc-if value="{{{{spWarn}}}}">
                <div role="alert" style="display: flex; flex-direction: column; gap: 10px; padding: 12px 16px; background: #1F1A06; border-bottom: 1px solid #2A2740">
                  <p style="margin: 0; font-size: 13px; line-height: 1.55; color: #EDE3B8">{{{{spWarnText}}}}</p>
                  <button type="button" onClick="{{{{spSwitchToGm}}}}" style="align-self: flex-start; display: inline-flex; align-items: center; min-height: 36px; padding: 0 12px; border: 0; cursor: pointer; background: #FFD400; color: #0B0A12; font-family: 'Chakra Petch', sans-serif; font-weight: 700; font-size: 13px">{{{{spSwitchLabel}}}}</button>
                </div>
              </sc-if>
            </sc-if>
            <a role="menuitem" href="beta/account.html" style="{MENU_ITEM}; color: #D8D6E8; border-bottom: 1px solid #2A2740">{{{{spSettingsLabel}}}}</a>
            <a role="menuitem" href="#" onClick="{{{{spLogout}}}}" style="{MENU_ITEM}; color: #FF3D6E">{{{{spLogoutLabel}}}}</a>
          </div>
        </sc-if>
      </div>'''
    swap = '<sc-if value="{{spSignedOut}}">%s</sc-if><sc-if value="{{spSignedIn}}">%s</sc-if>' % (m.group(0), user)
    body = body[:m.start()] + swap + body[m.end():]
    # "create a character" CTAs open the beta sheet for signed-in testers; visitors still see SOON
    cta = re.compile(r'<span role="link" aria-disabled="true" title="Coming soon" data-soon( style="[^"]*")>\{\{t\.ctaChar\}\}<span class="soon-chip">SOON</span></span>')
    return cta.sub(lambda c: '<sc-if value="{{spSignedOut}}"><a href="beta/auth.html?next=character.html"%s>{{t.ctaChar}}</a></sc-if><sc-if value="{{spSignedIn}}"><a href="beta/character.html"%s>{{t.ctaChar}}</a></sc-if>' % (c.group(1), c.group(1)), body)


def strip_spoilers(name, js):
    if name == "Main.dc.html":
        # DAF & DIZ are under wraps: drop their character data and origin blurb.
        js = re.sub(r"\n\s*twinsSub: L\((?:[^()]|\([^()]*\))*\),", "", js)
        js = re.sub(r"chars: \[\n.*?\n\s*\],?", "chars: [],", js, flags=re.S)
        assert "DAF" not in js and "DIZ" not in js and "ฝาแฝด" not in js, "spoiler left in Main"
    if name == "TRPG.dc.html":
        # One-Shot missions are sealed (free download for book owners): ship only their numbers.
        def seal(m):
            nums = re.findall(r"no: '(\d+)'", m.group(1))
            assert nums, "One-Shot numbers missing"
            return "hooks: [" + ", ".join("{ no: '%s' }" % n for n in nums) + "] }"
        js, n = re.subn(r"hooks: \[\n(.*?)\n\s*\] \}", seal, js, flags=re.S)
        assert n == 1, "One-Shot hooks not sealed"
        assert "ตื่นในแคปซูล" not in js and "Twisted Ruins" not in js and "Cosmic Case Job" not in js, "One-Shot text left in TRPG"
    return js


def lock_links(markup, locked):
    if not locked:
        return markup
    pat = re.compile(r'<a ([^>]*?)href="(?:%s)\.dc\.html[^"]*"([^>]*)>(.*?)</a>' % "|".join(locked), re.S)

    def swap(m):
        pre = m.group(1).strip()
        head = (pre + ' ') if 'role=' in pre else ('role="link" ' + (pre + ' ' if pre else ''))
        return '<span %saria-disabled="true" title="Coming soon" data-soon%s>%s<span class="soon-chip">SOON</span></span>' % (
            head, m.group(2), m.group(3))
    return pat.sub(swap, markup)


def hide_emails(body, js):
    """Keep e-mail addresses out of the page source (address harvesters read it): the link carries the
    address reversed in data-em, and assets/dc.js writes the mailto link and the text back at render time."""
    for user, domain in set(re.findall(r"([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[a-z]{2,})", body)):
        if domain in ("example.com", "example.org", "example.net"):
            continue  # sample addresses (form placeholders) stay as written: nobody can be mailed there
        addr = user + "@" + domain
        # inside an attribute (placeholder, title …) markup can't go in: write it as plain "user [at] domain"
        body = re.sub(r'(="[^"<>]*?)%s' % re.escape(addr), lambda m: m.group(1) + '%s [at] %s' % (user, domain), body)
        enc = user[::-1] + "|" + domain[::-1]
        body = body.replace('href="mailto:%s"' % addr, 'href="#" data-em="%s"' % enc)
        body = re.sub(r'aria-label="([^"]*?)\s*%s"' % re.escape(addr), lambda m: 'aria-label="%s"' % (m.group(1) or "Email"), body)
        body = body.replace(addr, '<span data-em-t>%s [at] %s</span>' % (user, domain))
    left = [a for a in re.findall(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.[a-z]{2,})", body) if a not in ("example.com", "example.org", "example.net")]
    assert not left, "e-mail address left in the page"
    return body


def select_safe(body):
    """Safari and Firefox drop unknown tags like <sc-for> inside <select> while parsing, leaving one blank
    option. Inside a select, write them as <template data-sc="for|if"> (allowed there); dc.js reads both."""
    def fix(m):
        t = m.group(0)
        t = re.sub(r"<sc-(for|if)\b", lambda x: '<template data-sc="%s"' % x.group(1), t)
        return re.sub(r"</sc-(?:for|if)>", "</template>", t)
    return re.sub(r"<select\b.*?</select>", fix, body, flags=re.S)


def build(cfg):
    name, out = cfg["src"], cfg["out"]
    src = (SRC / name).read_text(encoding="utf-8")
    helmet = re.search(r"<helmet>(.*?)</helmet>", src, re.S).group(1).strip()
    body = re.search(r"<x-dc>(.*?)</x-dc>", src, re.S).group(1)
    body = re.sub(r"<helmet>.*?</helmet>", "", body, flags=re.S).strip()
    js = re.search(r"<script type=\"text/x-dc\"[^>]*>(.*?)</script>", src, re.S).group(1).strip()

    links = cfg["links"]
    for page, target in links.items():
        body = body.replace('href="%s.dc.html' % page, 'href="%s' % target)
        js = js.replace("'%s.dc.html'" % page, "'%s'" % target)
    locked = [p for p in ALL if p not in links]
    body = lock_links(body, locked)
    if cfg.get("session_nav"):
        body = session_nav(body)
    # JS-built hrefs to unpublished pages fall back to the current page.
    for page in locked:
        js = js.replace("'%s.dc.html'" % page, "'#'")
        assert "%s.dc.html" % page not in body + js, "%s still linked in %s" % (page, name)
    for old, new, count in cfg.get("markup", []):
        if old.startswith("re:"):
            body, n = re.subn(old[3:], new, body, flags=re.S)
            assert n == count, "%s: expected %d of %r, found %d" % (name, count, old, n)
            continue
        assert body.count(old) == count, "%s: expected %d of %r, found %d" % (name, count, old, body.count(old))
        body = body.replace(old, new)
    if cfg.get("beta"):
        # set-password panel for invite / recovery links sits first inside the auth card
        if name == "Auth.dc.html":
            anchor = '<sc-if value="{{notDone}}"'
            assert body.count(anchor) == 1, "Auth: card anchor missing"
            body = body.replace(anchor, SETPW + '        ' + anchor)
    js = strip_spoilers(name, js)
    if cfg.get("beta") and out.startswith("beta/"):
        # the prototype / beta-testing footnote is gone on the live site
        body = re.sub(r'\s*<p [^>]*>\{\{t\.protoNote\}\}</p>', '', body)
    body = hide_emails(body, js)
    helmet = helmet.replace("</style>", EXTRA_CSS + "</style>")
    helmet = re.sub(r'\s*<script src="\./bgm\.js"></script>', '', helmet)
    helmet = re.sub(r'\s*<script src="\./dice\.js"></script>', '', helmet)

    depth = out.count("/")
    up = "../" * depth
    # the nav logo sits beside the artboards in the design; on the site it lives in assets/
    for img in ("logo-shifterpunkz.png", "logo-animated.webp", "logo-z.png"):
        body = body.replace('src="%s"' % img, 'src="%sassets/%s"' % (up, img))
    scripts = '<script src="%sassets/dc.js"></script>\n' % up
    if cfg.get("beta"):
        scripts = ('<script src="%s"></script>\n' % SUPABASE_JS + scripts
                   + '<script src="%sassets/sp.js"></script>\n' % up)
        if cfg.get("common"):
            scripts += '<script src="%sassets/beta-common.js"></script>\n' % up
        if cfg.get("bgm"):
            scripts += '<script src="%sassets/bgm.js"></script>\n' % up
            scripts += '<script src="%sassets/dice.js"></script>\n' % up
        mount = '</script>\n<script src="%sassets/%s"></script>' % (up, cfg["beta"])
        robots = '<meta name="robots" content="noindex">\n' if out.startswith("beta/") else ""
    else:
        for x in cfg.get("extra_js", []):
            scripts += '<script src="%sassets/%s"></script>\n' % (up, x)
        mount = "DC.mount(Component, document.getElementById('app'));\n</script>"
        robots = ""

    html = f"""<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{cfg['title']}</title>
<meta name="description" content="{cfg['desc']}">
{robots}<meta property="og:title" content="{cfg['title']}">
<meta property="og:description" content="{cfg['desc']}">
<meta property="og:type" content="website">
<meta name="theme-color" content="#0B0A12">
<link rel="icon" href="{up}assets/icons/favicon.ico" sizes="48x48">
<link rel="icon" href="{up}assets/icons/favicon.svg" type="image/svg+xml">
<link rel="icon" href="{up}assets/icons/favicon-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="{up}assets/icons/favicon-16.png" sizes="16x16" type="image/png">
<link rel="apple-touch-icon" href="{up}assets/icons/apple-touch-icon.png">
<link rel="manifest" href="{up}assets/icons/site.webmanifest">
{helmet}
</head>
<body>
<div id="app"></div>
<template id="dc-tpl">
{select_safe(body)}
</template>
{scripts}<script>
{js}
{mount}
</body>
</html>
"""
    # cache-busting: every local asset URL carries a short hash of the file, so a changed logo or script shows up at once
    def bust(m):
        f = ROOT / m.group(2).lstrip("./")
        if not f.is_file():
            return m.group(0)
        return '%s="%s?v=%s"' % (m.group(1), m.group(2), hashlib.sha1(f.read_bytes()).hexdigest()[:8])
    html = re.sub(r'(src|href)="((?:\.\./)*assets/[^"?#]+)"', bust, html)
    path = ROOT / out
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(html, encoding="utf-8")
    print("wrote", out, len(html), "bytes")


for cfg in PAGES:
    build(cfg)
