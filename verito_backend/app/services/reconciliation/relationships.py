"""
services/reconciliation/relationships.py
----------------------------------------
Relationships adapter — runs when the case contains employee records with personal
details (home address, personal phone or email, next of kin).

  shared_personal_details   an employee's personal phone, email or home address — or the
                            employee / a named relative listed as partner, director,
                            proprietor or owner — appears in another party's documents

These links are how undisclosed interests in suppliers, shell companies and ghost
vendors are usually found. A match is reported with exactly where it occurs and the
employee's own conflict-of-interest declaration, if one is on file; it is never a
conclusion on its own (family members can have legitimate businesses).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from app.services.case_model import Case
from app.services.identities import Entity, normalise_name
from app.services.records import Record
from app.services.reconciliation.base import Observation, calculation, day, join_words
from app.services.values import parse_amount

NAME = "Relationships and conflicts of interest"

_PHONE_FIELD = re.compile(r"phone|mobile|cell|contact\s*no|telephone", re.IGNORECASE)
_EMAIL_FIELD = re.compile(r"e-?mail", re.IGNORECASE)
_ADDRESS_FIELD = re.compile(r"address|residence|residential", re.IGNORECASE)
_RELATIVE_FIELD = re.compile(r"emergency|next\s*of\s*kin|nominee|spouse|relative|family", re.IGNORECASE)
_WORK_FIELD = re.compile(r"work|office|official|cug|business|corporate|desk|extension|company", re.IGNORECASE)
_ROLE_IN_ENTITY = re.compile(r"\b(?:designated\s+)?(?:partner|director|proprietor|proprietress|owner|shareholder|"
                             r"promoter|signatory|trustee|founder|subscriber|karta)\b", re.IGNORECASE)
_DECLARATION_FIELD = re.compile(r"outside|business|directorship|partnership|interest|relative", re.IGNORECASE)
_STRUCTURED = re.compile(r"^\s*\[(?:Row|Record|Message|Event|Email) \d+\]")
_GENERIC_ADDRESS_WORDS = {
    "road", "street", "cross", "main", "near", "opposite", "lane", "floor", "flat", "house", "plot", "door",
    "india", "state", "district", "city", "town", "village", "post", "taluk", "block", "sector", "phase", "nagar",
    "colony", "layout", "avenue", "extension", "tamil", "nadu", "karnataka", "kerala", "maharashtra", "delhi",
}


@dataclass
class _Profile:
    person: Entity
    records: list[Record]
    phones: dict[str, str] = field(default_factory=dict)        # digits → as written
    emails: set[str] = field(default_factory=set)
    addresses: list[str] = field(default_factory=list)
    relatives: dict[str, str] = field(default_factory=dict)      # name → relation as written
    declaration: Record | None = None


def applies(case: Case) -> bool:
    return any(_profiles(case))


def _profiles(case: Case) -> list[_Profile]:
    profiles: dict[str, _Profile] = {}
    for record in case.records_of_kind("employee"):
        person = case.registry.resolve(record.primary_id, record_uncertain=False)
        if not person:
            continue
        profile = profiles.setdefault(person.key, _Profile(person, []))
        profile.records.append(record)
        for key, value in record.fields.items():
            if _DECLARATION_FIELD.search(key) and re.fullmatch(r"(?i)no|nil|none|n", value.strip()):
                profile.declaration = record
            if _WORK_FIELD.search(key):
                continue
            if _RELATIVE_FIELD.search(key):
                # "Anitha Prakash (Spouse) - 98946 50213": the relative's name and relation (their phone is not
                # the employee's own detail, so it is not matched)
                name, _, rest = value.partition("(")
                name = re.split(r"\s[-–]\s|\d", name)[0]
                if len(name.split()) >= 2:
                    relation = rest.split(")")[0].strip() if rest else "relative"
                    profile.relatives[" ".join(name.split())] = relation.lower()
            elif _PHONE_FIELD.search(key):
                for phone in re.findall(r"\+?\d[\d\s-]{8,}\d", value):
                    digits = re.sub(r"\D", "", phone)[-10:]
                    if len(digits) >= 8:
                        profile.phones[digits] = phone.strip()
            elif _EMAIL_FIELD.search(key):
                profile.emails.update(e.lower() for e in re.findall(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", value))
            elif _ADDRESS_FIELD.search(key) and len(value) >= 15:
                profile.addresses.append(value)
    return [p for p in profiles.values() if p.phones or p.emails or p.addresses or p.relatives]


@dataclass
class _Link:
    profile: _Profile
    hits: list[tuple[str, str, str]]              # (evidence id, what matched, excerpt)
    firms: list[str]                              # firms named next to the matches


_CACHE: dict[int, list[_Link]] = {}


def _links(case: Case) -> list[_Link]:
    """Employees whose personal details appear in other parties' documents (computed once per case)."""
    if id(case) in _CACHE:
        return _CACHE[id(case)]
    employer_like = _frequent_firms(case)
    links = []
    for profile in _profiles(case):
        own_files = {r.evidence_id for r in profile.records}
        hits: list[tuple[str, str, str]] = []
        firms: list[str] = []
        for item in case.evidence:
            if item.evidence_id in own_files:
                continue
            lines = [line for line in item.text.split("\n") if line.strip() and not _STRUCTURED.match(line)]
            text = "\n".join(lines)
            found: list[tuple[int, str]] = []
            for digits, written in profile.phones.items():
                match = _phone_pattern(digits).search(text)
                if match:
                    found.append((match.start(), f"personal phone number {written}"))
            for email in profile.emails:
                index = text.lower().find(email)
                if index >= 0:
                    found.append((index, f"personal email {email}"))
            for address in profile.addresses:
                index = _find_address(address, text)
                if index is not None:
                    found.append((index, "home address"))
            offset = 0
            for line in lines:
                if _ROLE_IN_ENTITY.search(line):
                    role = _role_next_to(line, _name_variants(profile.person.name), profile.person.title)
                    if role:
                        found.append((offset, f"{profile.person.name} listed as {role}"))
                    for relative, relation in profile.relatives.items():
                        role = _role_next_to(line, _name_variants(relative), "")
                        if role:
                            found.append((offset, f"{relative} ({relation}) listed as {role}"))
                offset += len(line) + 1
            for index, what in found:
                hits.append((item.evidence_id, what, _excerpt(text, index)))
                firm = _firm_before(text, index, employer_like)
                if firm and firm not in firms:
                    firms.append(firm)
        if hits:
            links.append(_Link(profile, list(dict.fromkeys(hits)), firms))
    if len(_CACHE) > 8:
        _CACHE.clear()
    _CACHE[id(case)] = links
    return links


def _shared_personal_details(case: Case) -> list[Observation]:
    observations = []
    for link in _links(case):
        profile, hits = link.profile, link.hits
        by_file: dict[str, list[str]] = {}
        for ref, what, _ in hits:
            by_file.setdefault(ref, [])
            if what not in by_file[ref]:
                by_file[ref].append(what)
        parts = [f"{join_words(whats)} in {case.filename(ref)} ({ref})" for ref, whats in by_file.items()]
        person = profile.person
        detail = (f"Details recorded for {person.name} in the employee records appear in other documents: "
                  + "; ".join(parts) + ".")
        if link.firms:
            detail += f" The documents concern {join_words(link.firms)}."
        declaration = profile.declaration
        decl_date = declaration.when if declaration else None
        if declaration:
            detail += (" The employee's conflict-of-interest declaration on file"
                       + (f" (dated {day(decl_date.local)})" if decl_date else "")
                       + " records no outside business interest.")
        kinds = {what.split(" listed as")[0] if "listed as" in what else what for _, what, _ in hits}
        role_hits = any("listed as" in what for _, what, _ in hits)
        observations.append(Observation(
            title=f"Personal details of {person.name} appear in other parties' documents",
            detail=detail,
            severity="high" if role_hits or len(kinds) >= 2 else "medium",
            category="Conflict of interest",
            records=profile.records + ([declaration] if declaration and declaration not in profile.records else []),
            extra_refs=sorted(by_file), subjects=[person.key], basis="documented",
            rule="relationships.shared_personal_details",
            why="An employee's own phone, address or family appearing in a supplier's or another firm's records can "
                "mean an undisclosed interest in that firm; it can also have an innocent explanation.",
            question=f"What is {person.name}'s relationship with the parties in these documents, and was it declared?",
            verify=["Obtain the registration and ownership records of the firm concerned.",
                    "Ask the employee to explain the link and compare it with the conflict-of-interest declaration."],
            qualifiers=[f"Match found by {join_words(sorted(kinds))}; matching is exact for phone numbers and "
                        "e-mail, and by house number, street and postal code for addresses."],
            extra_excerpts=[{"ref": ref, "location": case.filename(ref), "text": excerpt} for ref, _, excerpt in hits[:6]],
        ))
    return observations


_NARRATION_FIELD = re.compile(r"narration|description|particulars|details|remarks|payee|beneficiary|transaction",
                              re.IGNORECASE)
_DEBIT_FIELD = re.compile(r"withdrawal|debit|\bdr\b|paid out|amount", re.IGNORECASE)
_CREDIT_FIELD = re.compile(r"deposit|credit|\bcr\b", re.IGNORECASE)


def _payments_to_linked_firm(case: Case) -> list[Observation]:
    """Payments recorded in any statement or ledger to a firm that an employee is linked to."""
    observations = []
    for link in _links(case):
        for firm in link.firms:
            key = _firm_key(firm)
            if not key:
                continue
            payments, copies = [], []
            seen: dict[tuple, Record] = {}
            for record in case.records:
                narration = " ".join(v for k, v in record.fields.items() if _NARRATION_FIELD.search(k))
                if not narration or key not in _flat(narration):
                    continue
                amount = _debit(record)
                if amount and record.when:
                    # the same statement can arrive twice (as a file and as an e-mail attachment): count once
                    identity = (record.when.local.date(), round(amount, 2), _flat(narration))
                    if identity in seen:
                        copies.append(record)
                        continue
                    seen[identity] = record
                    payments.append((record, amount))
            if len(payments) < 1:
                continue
            payments.sort(key=lambda p: p[0].when.local)
            total = sum(a for _, a in payments)
            person = link.profile.person
            lines = [f"{day(r.when.local)}: {case.money(a)}" for r, a in payments[:12]]
            files = sorted({r.evidence_id for r, _ in payments} | {r.evidence_id for r in copies})
            share = _share_of_receipts(case, payments, files)
            detail = (f"{join_words([case.filename(f) for f in files])} record "
                      f"{len(payments)} payment{'s' if len(payments) != 1 else ''} to {firm} totalling "
                      f"{case.money(total)} between {day(payments[0][0].when.local)} and "
                      f"{day(payments[-1][0].when.local)} — " + "; ".join(lines) + ".")
            if share:
                detail += f" {share}"
            detail += f" {person.name}'s personal details appear in this firm's documents (see the related finding)."
            relative_keys = [e.key for name in link.profile.relatives
                             if (e := case.registry.resolve(name, record_uncertain=False))]
            observations.append(Observation(
                title=f"{len(payments)} payment{'s' if len(payments) != 1 else ''} to {firm}, a firm linked to {person.name}",
                detail=detail,
                severity="high", category="Conflict of interest",
                records=[r for r, _ in payments] + copies + link.profile.records,
                subjects=[person.key, *relative_keys], basis="documented",
                rule="relationships.payments_to_linked_firm",
                why="Regular payments from a counterparty to a firm connected with an employee who deals with that "
                    "counterparty are a recognised sign of a kickback arrangement; they may also be for genuine services.",
                question=f"What were the payments to {firm} for, and what services did it actually provide?",
                verify=[f"Obtain {firm}'s invoices, bank statements and proof of services rendered.",
                        "Compare the payment dates and amounts with payments the counterparty received."],
                calculation=calculation("sum", [a for _, a in payments], total, f"Total paid to {firm}", "amount"),
            ))
    return observations


RULES = (_shared_personal_details, _payments_to_linked_firm)


# ── Matching helpers ──────────────────────────────────────────────────────────

def _phone_pattern(digits: str) -> re.Pattern:
    body = r"[\s.-]?".join(digits)
    return re.compile(rf"(?<!\d)(?:\+?\d{{1,3}}[\s.-]?)?\(?{body}(?!\d)")


def _address_parts(address: str) -> tuple[list[str], list[str], list[str]]:
    tokens = re.findall(r"[a-z0-9]+", address.lower())
    postal = [t for t in tokens if re.fullmatch(r"\d{5,6}", t)]
    numbers = [t for t in tokens if re.fullmatch(r"\d{1,4}[a-z]{0,2}", t) and t not in postal]
    words = [t for t in tokens if t.isalpha() and len(t) >= 4 and t not in _GENERIC_ADDRESS_WORDS]
    return postal, numbers, words


def _find_address(address: str, text: str) -> int | None:
    """Index of `address` in `text`, matched by postal code + house number + most distinctive words nearby."""
    postal, numbers, words = _address_parts(address)
    if not words or not (postal or numbers):
        return None
    lowered = text.lower()
    anchors = [m.start() for code in postal for m in re.finditer(rf"(?<!\d){code}(?!\d)", lowered)] if postal else \
        [m.start() for m in re.finditer(rf"\b{re.escape(words[0])}\b", lowered)]
    for anchor in anchors:
        window = lowered[max(0, anchor - 320): anchor + 120]
        found = [w for w in words if re.search(rf"\b{re.escape(w)}\b", window)]
        # The street (the address's first distinctive word) must be there, with the house number right
        # next to it: two addresses in the same town share the locality and postal code, not the street.
        street = re.search(rf"\b{re.escape(words[0])}\b", window)
        if not street:
            continue
        near = window[max(0, street.start() - 60): street.end() + 12]
        house = not numbers or re.search(rf"(?<![\w/]){re.escape(numbers[0])}(?![\w/])", near)
        if house and len(found) >= max(2, round(0.66 * len(words))):
            return anchor
    return None


def _name_variants(name: str) -> list[str]:
    words = normalise_name(name).split()
    return [" ".join(words), " ".join(reversed(words))] if len(words) >= 2 else []


def _role_next_to(line: str, variants: list[str], own_title: str) -> str:
    """The ownership role written right next to one of the name variants ("VENUGOPAL PRAKASH | Designated
    Partner", "Partner: Anitha Prakash") — not a role elsewhere on the line, and not the person's own job
    title at the employer ("Ramalingam Sethuraman, Medical Director")."""
    lowered = line.lower()
    for variant in variants:
        pattern = r"\W+".join(map(re.escape, variant.split()))
        for match in re.finditer(rf"\b{pattern}\b", lowered):
            after = re.split(r"[;\n]", lowered[match.end(): match.end() + 60])[0]
            before = re.split(r"[;|\n]", lowered[max(0, match.start() - 30): match.start()])[-1]
            role = _ROLE_IN_ENTITY.search(after) or _ROLE_IN_ENTITY.search(before)
            if role and role.group(0).split()[-1] not in (own_title or "").lower():
                return " ".join(role.group(0).split())
    return ""


_FIRM = re.compile(
    r"\b((?:[A-Z][A-Za-z&'.-]*\s+){1,5}?(?:LLP|L\.L\.P\.|Ltd\.?|Limited|Pvt\.?\s+Ltd\.?|Private\s+Limited|Inc\.?|LLC|"
    r"Enterprises|Traders|Services|Associates|Solutions|Agencies|Industries|Distributors|Suppliers|Contractors|"
    r"Consultants|Company|Co\.)(?:\s+(?:LLP|Ltd\.?|Limited|Pvt\.?\s+Ltd\.?|Private\s+Limited))?)\b",
    re.IGNORECASE)


_ACRONYMS = {"llp", "llc", "plc", "inc", "pvt", "ltd", "co"}


def _display_firm(name: str) -> str:
    """'KAVERI PROPERTY SERVICES LLP' → 'Kaveri Property Services LLP' (legal-form acronyms stay upper case)."""
    if not name.isupper():
        return name
    words = []
    for word in name.split():
        bare = word.strip(".").lower()
        words.append(word.upper() if bare in {"llp", "llc", "plc"} else word.capitalize() if bare in _ACRONYMS
                     else word.title())
    return " ".join(words)


def _firm_names(text: str) -> list[tuple[int, str]]:
    found = []
    for match in _FIRM.finditer(text):
        name = " ".join(match.group(1).split())
        if len(name.split()) >= 2 and not re.match(r"(?i)(?:the|a|an|for|to|of|and|by)\s", name):
            found.append((match.start(), _display_firm(name)))
    return found


def _share_of_receipts(case: Case, payments: list[tuple[Record, float]], files: list[str]) -> str:
    """If each payment is a steady share of what the account received from one payer in the month before,
    say so ('each payment equals 10.0% of the previous month's receipts from …')."""
    if len(payments) < 3:
        return ""
    credits: dict[str, dict[tuple[int, int], float]] = {}
    names: dict[str, str] = {}
    seen: set[tuple] = set()
    for record in case.records:
        if record.evidence_id not in files or not record.when:
            continue
        amount = _credit(record)
        narration = " ".join(v for k, v in record.fields.items() if _NARRATION_FIELD.search(k))
        if not amount or not narration:
            continue
        identity = (record.when.local.date(), round(amount, 2), _flat(narration))
        if identity in seen:
            continue
        seen.add(identity)
        for start, name in _firm_names(narration.replace("-", " ")):
            key = " ".join(_flat(name).split()[:2])
            names.setdefault(key, name)
            month = (record.when.local.year, record.when.local.month)
            credits.setdefault(key, {})[month] = credits.get(key, {}).get(month, 0.0) + amount
    best = ""
    for key, by_month in credits.items():
        ratios = []
        for record, amount in payments:
            when = record.when.local
            previous = (when.year - (when.month == 1), 12 if when.month == 1 else when.month - 1)
            received = by_month.get(previous)
            if received:
                ratios.append(amount / received)
        if len(ratios) >= 3 and len(ratios) >= 0.75 * len(payments):
            average = sum(ratios) / len(ratios)
            spread = max(abs(r - average) for r in ratios)
            if 0 < average < 1 and spread <= 0.1 * average:
                best = (f"Each payment equals {average:.1%} (±{spread:.1%}) of the amount the account received from "
                        f"{names[key]} in the previous month ({len(ratios)} of {len(payments)} payments compared).")
    return best


def _frequent_firms(case: Case) -> set[str]:
    """Firms named in most files (the employer, the main parties) — never the 'linked' firm."""
    counts: dict[str, int] = {}
    for item in case.evidence:
        for key in {_firm_key(name) for _, name in _firm_names(item.text)}:
            counts[key] = counts.get(key, 0) + 1
    return {key for key, n in counts.items() if n >= max(3, 0.3 * len(case.evidence))}


def _firm_before(text: str, index: int, excluded: set[str]) -> str:
    """The firm named closest before `index` (a letterhead above a phone number, 'LLP Name' above the partners)."""
    candidates = [(pos, name) for pos, name in _firm_names(text[:index + 80])
                  if _firm_key(name) not in excluded and index - pos <= 4000]
    return candidates[-1][1] if candidates else ""


def _firm_key(name: str) -> str:
    """Comparable prefix of a firm name — bank narrations truncate names ('KAVERI PROPERTY SER')."""
    words = [w for w in re.findall(r"[a-z0-9]+", name.lower()) if w not in {"the", "m", "s", "ms"}]
    if len(words) < 2:
        return ""
    key = " ".join(words[:2])
    return f"{key} {words[2][:3]}" if len(words) > 2 else key


def _flat(text: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", text.lower()))


def _debit(record: Record) -> float | None:
    debits = [parse_amount(v) for k, v in record.fields.items() if _DEBIT_FIELD.search(k) and not _CREDIT_FIELD.search(k)]
    debits = [d for d in debits if d]
    return debits[0] if debits else None


def _credit(record: Record) -> float | None:
    credits = [parse_amount(v) for k, v in record.fields.items() if _CREDIT_FIELD.search(k)]
    credits = [c for c in credits if c]
    return credits[0] if credits else None


def _excerpt(text: str, index: int) -> str:
    start = text.rfind("\n", 0, index) + 1
    end = text.find("\n", index)
    return _clip(text[start: end if end >= 0 else None])


def _clip(text: str, limit: int = 220) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1] + "…"
