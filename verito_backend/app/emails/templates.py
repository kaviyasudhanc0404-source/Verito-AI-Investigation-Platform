"""
emails/templates.py
-------------------
Every email Verito sends, in one branded layout: the dark case-file card of the app, a brass
eyebrow, a headline with a serif-italic accent, a cream pill button and a plain-text copy.

    welcome(name, app_url)                                   new account
    password_reset(name, reset_url, minutes)                 "forgot password" link
    password_changed(name, email, when, reset_url, added=)   password changed / first one set
    account_deleted(name, email, when, home_url)             account and data removed
    report_ready(name, report_url, finished_at, profile_url) an investigation finished
    alert(subject, text)                                     maintenance alert to the site owner

Built for email clients: tables, inline styles and hex colours (no web fonts or images, so
nothing is blocked), a 560px column that becomes full width on phones, and a dark colour scheme
declared for clients that would otherwise invert it. Case content never goes into an email.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from html import escape

# The app's palette (styles.css, converted from oklch).
INK = "#0b0907"
CARD = "#14110e"
INSET = "#1e1a17"
RULE = "#2a2523"
TEXT = "#f4f0e7"
MUTED = "#a8a49c"
FAINT = "#75716b"
SIGNAL = "#f46a4f"
GLOW = "#fe946a"
BRASS = "#eaa76b"
CLEAR = "#83d494"
ON_CREAM = "#170c09"

SANS = "'Helvetica Neue',Helvetica,Arial,sans-serif"
SERIF = "Georgia,'Times New Roman',serif"
MONO = "'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace"


@dataclass(frozen=True)
class Email:
    subject: str
    html: str
    text: str


@dataclass(frozen=True)
class _Button:
    label: str
    url: str


def _first_name(name: str) -> str:
    return (name or "").strip().split(" ")[0] or "there"


def when(moment: datetime) -> str:
    """'8 Dec 2026, 14:05 UTC' (emails cannot know the reader's time zone)."""
    moment = moment.astimezone(timezone.utc) if moment.tzinfo else moment.replace(tzinfo=timezone.utc)
    return f"{moment.day} {moment:%b %Y, %H:%M} UTC"


# ── Layout ────────────────────────────────────────────────────────────────────

def _head(title: str) -> str:
    return f"""<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>{escape(title)}</title>
<style>
  :root {{ color-scheme: dark; supported-color-schemes: dark; }}
  body {{ margin:0; padding:0; background:{INK}; -webkit-text-size-adjust:100%; }}
  a {{ color:{GLOW}; }}
  @media (max-width:600px) {{
    .shell {{ padding:20px 12px !important; }}
    .card {{ padding:30px 22px 26px !important; border-radius:18px !important; }}
    .headline {{ font-size:27px !important; line-height:34px !important; }}
    .btn {{ width:100% !important; }}
    .btn td, .btn a {{ display:block !important; text-align:center !important; }}
    .tag {{ display:none !important; }}
  }}
</style>
</head>"""


def _wordmark(tag: str) -> str:
    return f"""
<tr><td style="padding:0 6px 18px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="font-family:{SANS};font-size:14px;font-weight:700;letter-spacing:5px;color:{TEXT};">
      <span style="display:inline-block;width:9px;height:9px;border-radius:9px;background:{SIGNAL};box-shadow:0 0 10px {SIGNAL};margin-right:10px;vertical-align:1px;"></span>VERITO
    </td>
    <td class="tag" align="right" style="font-family:{MONO};font-size:10px;letter-spacing:2.5px;text-transform:uppercase;color:{FAINT};">{escape(tag)}</td>
  </tr></table>
</td></tr>"""


def _paragraphs(lines: list[str], first_bright: bool = True) -> str:
    out = []
    for i, line in enumerate(lines):
        colour = TEXT if first_bright and i == 0 else MUTED
        out.append(f'<p style="margin:0 0 14px;font-family:{SANS};font-size:15px;line-height:25px;color:{colour};">'
                   f"{escape(line)}</p>")
    return "".join(out)


def _button(button: _Button) -> str:
    url = escape(button.url, quote=True)
    return f"""
<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btn" style="margin:24px 0 8px;">
  <tr><td bgcolor="{TEXT}" style="border-radius:999px;background:{TEXT};box-shadow:0 8px 24px rgba(244,106,79,0.22);">
    <a href="{url}" target="_blank" style="display:inline-block;padding:14px 30px;font-family:{SANS};font-size:15px;font-weight:600;color:{ON_CREAM};text-decoration:none;border-radius:999px;">{escape(button.label)}&nbsp;&nbsp;&rarr;</a>
  </td></tr>
</table>
<p style="margin:14px 0 0;font-family:{SANS};font-size:12px;line-height:19px;color:{FAINT};">
  Button not working? Paste this link into your browser:<br>
  <a href="{url}" target="_blank" style="color:{BRASS};word-break:break-all;">{escape(button.url)}</a>
</p>"""


def _facts(facts: list[tuple[str, str]]) -> str:
    rows = "".join(
        f"""<tr><td style="padding:12px 16px;{'border-top:1px solid ' + RULE + ';' if i else ''}">
  <div style="font-family:{MONO};font-size:10px;letter-spacing:2px;text-transform:uppercase;color:{FAINT};">{escape(label)}</div>
  <div style="margin-top:4px;font-family:{SANS};font-size:14px;color:{TEXT};word-break:break-word;">{escape(value)}</div>
</td></tr>""" for i, (label, value) in enumerate(facts))
    return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{INSET}" '
            f'style="margin:22px 0 4px;background:{INSET};border:1px solid {RULE};border-radius:14px;">{rows}</table>')


def _steps(steps: list[tuple[str, str]]) -> str:
    rows = "".join(
        f"""<tr>
  <td valign="top" width="44" style="padding:12px 0;font-family:{SERIF};font-style:italic;font-size:26px;line-height:26px;color:{GLOW};">{i:02d}</td>
  <td valign="top" style="padding:12px 0;{'border-top:1px solid ' + RULE + ';' if i > 1 else ''}">
    <div style="font-family:{SANS};font-size:15px;font-weight:600;color:{TEXT};">{escape(title)}</div>
    <div style="margin-top:3px;font-family:{SANS};font-size:14px;line-height:22px;color:{MUTED};">{escape(text)}</div>
  </td>
</tr>""" for i, (title, text) in enumerate(steps, 1))
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 4px;">{rows}</table>'


def _note(label: str, text: str, tone: str) -> str:
    return f"""
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 0;">
  <tr><td style="padding:14px 16px;border-left:2px solid {tone};background:{INSET};border-radius:0 12px 12px 0;font-family:{SANS};font-size:13px;line-height:21px;color:{MUTED};">
    <strong style="color:{TEXT};font-weight:600;">{escape(label)}</strong> {escape(text)}
  </td></tr>
</table>"""


def _log(text: str) -> str:
    return (f'<div style="margin:20px 0 4px;padding:16px 18px;background:{INK};border:1px solid {RULE};border-radius:12px;'
            f'font-family:{MONO};font-size:12.5px;line-height:20px;color:{TEXT};white-space:pre-wrap;word-break:break-word;">'
            f"{escape(text)}</div>")


def _compose(*, subject: str, preheader: str, tag: str, eyebrow: str, heading: str, accent: str,
             intro: list[str], button: _Button | None = None, facts: list[tuple[str, str]] = (),
             steps: list[tuple[str, str]] = (), log: str = "", note: tuple[str, str] | None = None,
             footer: str, tone: str = BRASS) -> Email:
    """One email in the Verito layout, as HTML and as plain text."""
    body = (_paragraphs(intro) + (_steps(list(steps)) if steps else "") + (_log(log) if log else "")
            + (_facts(list(facts)) if facts else "") + (_button(button) if button else "")
            + (_note(*note, tone) if note else ""))
    html = _head(subject) + f"""
<body style="margin:0;padding:0;background:{INK};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">{escape(preheader)}&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{INK}" style="background:{INK};">
<tr><td align="center" class="shell" style="padding:36px 20px;">
<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
{_wordmark(tag)}
<tr><td class="card" bgcolor="{CARD}" style="background:{CARD};background-image:radial-gradient(circle at 100% 0%,rgba(244,106,79,0.10),rgba(20,17,14,0) 55%);border:1px solid {RULE};border-radius:22px;padding:40px 40px 34px;">
  <div style="width:56px;height:3px;border-radius:3px;background:{tone};background-image:linear-gradient(90deg,{SIGNAL},{BRASS});margin:0 0 22px;line-height:3px;font-size:0;">&nbsp;</div>
  <div style="font-family:{MONO};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:{tone};margin:0 0 12px;">{escape(eyebrow)}</div>
  <h1 class="headline" style="margin:0 0 20px;font-family:{SANS};font-size:31px;line-height:38px;font-weight:600;letter-spacing:-0.6px;color:{TEXT};">{escape(heading)} <span style="font-family:{SERIF};font-style:italic;font-weight:400;color:{GLOW};">{escape(accent)}</span></h1>
  {body}
</td></tr>
<tr><td style="padding:22px 10px 0;font-family:{SANS};font-size:12px;line-height:19px;color:{FAINT};">
  <div style="font-family:{MONO};font-size:10px;letter-spacing:2.5px;text-transform:uppercase;color:{MUTED};margin-bottom:6px;">Verito &middot; Every finding, cited.</div>
  {escape(footer)}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>"""

    text = [f"{heading} {accent}".upper(), "", *intro]
    if steps:
        text += [""] + [f"{i:02d}  {title} - {detail}" for i, (title, detail) in enumerate(steps, 1)]
    if log:
        text += ["", log]
    if facts:
        text += [""] + [f"{label}: {value}" for label, value in facts]
    if button:
        text += ["", f"{button.label}: {button.url}"]
    if note:
        text += ["", f"{note[0]} {note[1]}"]
    text += ["", "--", "Verito - Every finding, cited.", footer]
    return Email(subject=subject, html=html, text="\n".join(text))


_ACCOUNT_FOOTER = "You are receiving this service email because you have a Verito account."


# ── The emails ────────────────────────────────────────────────────────────────

def welcome(name: str, app_url: str) -> Email:
    return _compose(
        subject="Welcome to Verito",
        preheader="Your case desk is ready. Here is how a case runs, in three steps.",
        tag="New account", eyebrow="Welcome aboard", heading="Welcome to", accent="Verito.",
        intro=[f"Hi {_first_name(name)}, your case desk is ready.",
               "Verito turns a pile of evidence into a report you can defend: ten AI agents read every "
               "file, rebuild the timeline and test each theory, and every finding points back to its source."],
        steps=[("File the evidence", "Upload statements, spreadsheets, emails, photos or audio, or dictate the brief."),
               ("Watch the board fill", "The agents pin their work to a live case board as they go."),
               ("Defend the report", "Each finding carries its excerpts, its confidence and the innocent explanation tested.")],
        button=_Button("Open your first case", app_url),
        note=("No files handy?", "Open the demo case from the new-case page: a finished vendor payment-fraud investigation, free to explore."),
        footer=_ACCOUNT_FOOTER,
    )


def password_reset(name: str, reset_url: str, minutes: int) -> Email:
    return _compose(
        subject="Reset your Verito password",
        preheader=f"Choose a new password. This link works once and expires in {minutes} minutes.",
        tag="Security", eyebrow="Password reset", heading="Reset your", accent="password.",
        intro=[f"Hi {_first_name(name)}, we received a request to reset the password for your Verito account.",
               "Choose a new one with the button below. Once it is saved, every other signed-in device is signed out."],
        facts=[("Link expires", f"In {minutes} minutes"), ("Can be used", "Once")],
        button=_Button("Choose a new password", reset_url),
        note=("Didn't ask for this?", "Ignore this email. Your password stays the same, and no one can change it without this link."),
        footer=_ACCOUNT_FOOTER, tone=SIGNAL,
    )


def password_changed(name: str, email: str, moment: datetime, reset_url: str, *, added: bool = False) -> Email:
    action = "added to" if added else "changed for"
    return _compose(
        subject="A password was added to your Verito account" if added else "Your Verito password was changed",
        preheader=f"The password was {action} {email}. If this wasn't you, reset it now.",
        tag="Security", eyebrow="Security notice",
        heading="A password was" if added else "Your password was", accent="added." if added else "changed.",
        intro=[f"Hi {_first_name(name)}, this confirms that the password was {action} your Verito account.",
               "If this was you, there is nothing more to do."],
        facts=[("Account", email), ("When", when(moment))],
        button=_Button("This wasn't me: reset my password", reset_url),
        note=("Not you?", "Reset your password right away. Saving a new one signs out every other device, "
                          "and use a password you don't use anywhere else."),
        footer=_ACCOUNT_FOOTER, tone=SIGNAL,
    )


def account_deleted(name: str, email: str, moment: datetime, home_url: str) -> Email:
    return _compose(
        subject="Your Verito account has been deleted",
        preheader="Your account and everything in it have been permanently removed.",
        tag="Account", eyebrow="Account closed", heading="Your account has been", accent="deleted.",
        intro=[f"Hi {_first_name(name)}, as requested, your Verito account has been deleted.",
               "Every case, evidence file, report, conversation and share link in it has been permanently "
               "removed. Copies in our backups expire within eight weeks."],
        facts=[("Account", email), ("Deleted", when(moment))],
        button=_Button("Visit Verito", home_url),
        note=("Didn't do this?", "Someone was signed in to your account. Secure your email and any password you used there."),
        footer="This is the last email you will receive from Verito about this account. Thank you for using it.",
    )


def report_ready(name: str, report_url: str, finished_at: datetime, profile_url: str) -> Email:
    return _compose(
        subject="Your Verito report is ready",
        preheader="The agents have finished. Your report is waiting, every finding cited.",
        tag="Investigation", eyebrow="Case closed", heading="Your report is", accent="ready.",
        intro=[f"Hi {_first_name(name)}, the agents have finished your investigation.",
               "The report is waiting: every finding with its evidence, its confidence and the innocent "
               "explanation the Challenger tested. Ask follow-up questions or share a read-only link from there."],
        facts=[("Finished", when(finished_at)), ("Status", "Complete")],
        button=_Button("Open the report", report_url),
        note=("Private by design:", "case details are never sent by email. Sign in to read them."),
        footer=f"You get this email because report notifications are on. Turn them off in Profile: {profile_url}",
        tone=CLEAR,
    )


def alert(subject: str, text: str) -> Email:
    """A maintenance alert for the site owner. A 'Run log: <url>' line becomes the button."""
    lines = text.splitlines()
    link = next((line.removeprefix("Run log:").strip() for line in lines if line.startswith("Run log:")), "")
    log = "\n".join(line for line in lines if not line.startswith("Run log:")).strip()
    failed = "failed" in subject.lower()
    return _compose(
        subject=subject,
        preheader=lines[0] if lines else subject,
        tag="Monitor", eyebrow="Verito monitor",
        heading="Something needs" if failed else "A quick", accent="your attention." if failed else "reminder.",
        intro=["A scheduled check on your Verito services reported the following."],
        log=log,
        button=_Button("Open the run log", link) if link else None,
        footer="Sent by the Verito monitor (GitHub Actions) to the site owner's alert address.",
        tone=SIGNAL if failed else BRASS,
    )
