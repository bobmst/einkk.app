"""Link every pull request and its ticket both ways (solo_raid_predict#250, einkk.app#131).

The same file lives in bobmst/solo_raid_predict and bobmst/einkk.app; change both together.

Internal tickets live in the private solo_raid_predict, for website work too.

- A PR's ticket is the first `Closes / Fixes / Resolves / Part of / Refs owner/repo#n` in its
  description naming its own repo or solo_raid_predict; else the number in its branch
  (`<who>/<release>/US<n>/...` or `DE<n>`), else the first such `#n`, both in its own repo.
  A branch number the description also gives as a short `Closes #n` stays the PR's own ticket.
  HTML comments in the description, such as the PR template's hints, don't count.
- On the PR: `Ticket: #n` goes on top of the description when it doesn't mention #n.
- On the ticket: one marked comment lists every PR for it, with its state, kept up to date.
- A solo_raid_predict ticket lists the PRs of both repos; if either can't be read, nothing is
  written. So einkk.app's workflow, which can't read solo_raid_predict, does nothing for a PR
  with a private ticket: run this locally for it.
- Only comments by the workflow's bot or the repo's owner are taken for this script's own: anyone
  can write the marker on the public site, and what they wrote is never edited or deleted.
- A PR with no ticket gets one reminder comment. Nothing here ever fails a build.

Whether the ticket closes stays with the description: `Closes #n` when the PR finishes it,
`Part of #n` otherwise.

Usage, in a clone of the PR's repo (stdlib and the `gh` CLI only; `GH_TOKEN` in CI, your own
`gh` login locally):
    python .github/scripts/pr_links.py pr <number>      # one PR and its ticket
    python .github/scripts/pr_links.py recent [hours]   # PRs updated in the last hours (336)
    python .github/scripts/pr_links.py all              # every ticket (the backfill)
In solo_raid_predict, `recent` and `all` also refresh the tickets einkk.app's PRs name.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from typing import NamedTuple

TRACKER = "bobmst/solo_raid_predict"    # private: every internal ticket
SITE = "bobmst/einkk.app"               # public
MARKER = "<!-- pr-links -->"
NO_TICKET = "<!-- pr-links:no-ticket -->"
WORKFLOW_BOT = "github-actions[bot]"    # who posts with the workflow's `GITHUB_TOKEN`
# `<!-->` and `<!--->` are whole comments on GitHub; one never closed hides the rest
HTML_COMMENT = re.compile(r"<!--(?:-?>|.*?(?:-->|\Z))", re.DOTALL)
BRANCH_TICKET = re.compile(r"(?:^|/)(?:US|DE)(\d+)(?:/|$)")
KEYWORD = r"(?i)\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of|refs?)\s*:?\s+"
BODY_TICKET = re.compile(KEYWORD + r"#(\d+)\b")
FULL_TICKET = re.compile(KEYWORD + r"([\w.-]+/[\w.-]+)#(\d+)\b")


class Ticket(NamedTuple):
    repo: str
    number: int


def visible(body: str | None) -> str:
    """The description without its HTML comments."""
    return HTML_COMMENT.sub(" ", body or "")


def ticket_number(branch: str, body: str | None) -> int | None:
    """The ticket a PR belongs to: the branch's US<n>/DE<n>, else the description's first
    closing or `Part of` / `Refs` reference."""
    m = BRANCH_TICKET.search(branch or "")
    if m:
        return int(m.group(1))
    m = BODY_TICKET.search(visible(body))
    return int(m.group(1)) if m else None


def find_ticket(pr: dict, repo: str) -> Ticket | None:
    """The ticket of a PR in `repo`. A full reference to a third repo is ignored, and so is one
    from the tracker to the site: a private PR must never be listed on a public issue."""
    body = visible(pr.get("body"))
    n = ticket_number(pr["head"]["ref"], body)
    if BRANCH_TICKET.search(pr["head"]["ref"]) and str(n) in BODY_TICKET.findall(body):
        return Ticket(repo, n)      # `Closes #80` on a US80 branch: the number is this repo's own
    for m in FULL_TICKET.finditer(body):
        for known in (repo, TRACKER):
            if m.group(1).lower() == known.lower():
                return Ticket(known, int(m.group(2)))
    return None if n is None else Ticket(repo, n)


def mentions(body: str | None, n: int) -> bool:
    return re.search(rf"#{n}(?!\d)", visible(body)) is not None


def state_of(pr: dict) -> str:
    if pr.get("merged_at"):
        return "merged"
    if pr.get("state") == "closed":
        return "closed"
    return "draft" if pr.get("draft") else "open"


def render(prs: list[dict], elsewhere: dict[str, list[dict]] | None = None) -> str:
    """The ticket's own repo's PRs, then `elsewhere` (by repo), written in full."""
    lines = [MARKER, "**Pull requests for this ticket**", ""]
    for p in sorted(prs, key=lambda p: p["number"]):
        lines.append(f"- #{p['number']} {p['title']} · {state_of(p)}")
    for repo, theirs in (elsewhere or {}).items():
        for p in sorted(theirs, key=lambda p: p["number"]):
            lines.append(f"- {repo}#{p['number']} {p['title']} · {state_of(p)}")
    lines += ["", "<sub>Kept up to date by `.github/scripts/pr_links.py`.</sub>"]
    return "\n".join(lines)


class GitHub:
    """The few REST calls this needs, through `gh api`."""

    def __init__(self, repo: str):
        self.repo = repo

    def _run(self, args: list[str], data: dict | None = None) -> str:
        r = subprocess.run(["gh", "api", *args], input=json.dumps(data) if data is not None else None,
                           capture_output=True, text=True, encoding="utf-8")
        if r.returncode:
            raise RuntimeError(f"gh api {' '.join(args[:3])}: {r.stderr.strip()[:300]}")
        return r.stdout

    def get(self, path: str):
        return json.loads(self._run([f"repos/{self.repo}/{path}"]))

    def pages(self, path: str) -> list[dict]:
        out = self._run(["--paginate", f"repos/{self.repo}/{path}", "--jq", ".[] | @json"])
        return [json.loads(line) for line in out.split("\n") if line.strip()]

    def send(self, method: str, path: str, data: dict | None):
        if data is None:
            return self._run(["-X", method, f"repos/{self.repo}/{path}"])
        return self._run(["-X", method, f"repos/{self.repo}/{path}", "--input", "-"], data)


class Linker:
    """`gh` is the repo this runs for, `other` the second one of the pair."""

    def __init__(self, gh: GitHub, other: GitHub | None = None):
        self.gh = gh
        self.repos = {g.repo: g for g in (gh, other) if g is not None}
        self._prs: dict[str, list[dict]] = {}
        self._is_issue: dict[Ticket, bool] = {}

    def prs(self, repo: str) -> list[dict]:
        if repo not in self._prs:
            self._prs[repo] = self.repos[repo].pages("pulls?state=all&per_page=100")
        return self._prs[repo]

    def is_issue(self, t: Ticket) -> bool:
        if t not in self._is_issue:
            try:
                self._is_issue[t] = "pull_request" not in self.repos[t.repo].get(f"issues/{t.number}")
            except (KeyError, RuntimeError):
                self._is_issue[t] = False
        return self._is_issue[t]

    def prs_for(self, t: Ticket, repo: str) -> list[dict]:
        """`repo`'s PRs for the ticket. From the other repo only its own branches count: anyone
        can open a PR on the public site from a fork, and its title would land on a private ticket."""
        return [p for p in self.prs(repo) if find_ticket(p, repo) == t
                and (repo == t.repo or (p["head"].get("repo") or {}).get("full_name") == repo)]

    def own_comments(self, repo: str, n: int, marker: str) -> list[dict]:
        """This script's comments on an issue or PR: they start with the marker, and the workflow's
        bot or the repo's owner (who runs it by hand) wrote them."""
        ours = {WORKFLOW_BOT, repo.split("/")[0].lower()}
        return [c for c in self.repos[repo].pages(f"issues/{n}/comments?per_page=100")
                if (c.get("body") or "").startswith(marker)
                and ((c.get("user") or {}).get("login") or "").lower() in ours]

    def sync_ticket(self, t: Ticket) -> bool:
        """Write the ticket's PR list; True when the comment changed. Every repo is read before
        anything is written, so a failed read leaves the old list as it was."""
        mine = self.prs_for(t, t.repo)
        elsewhere = {r: self.prs_for(t, r) for r in self.repos if r != t.repo} if t.repo == TRACKER else {}
        if not mine and not any(elsewhere.values()):
            return False
        body = render(mine, elsewhere)
        gh, n = self.repos[t.repo], t.number
        lists = self.own_comments(t.repo, n, MARKER)
        # two runs at once can both find no list and both post one: keep the first, drop the rest
        for extra in lists[1:]:
            gh.send("DELETE", f"issues/comments/{extra['id']}", None)
        if not lists:
            gh.send("POST", f"issues/{n}/comments", {"body": body})
        elif lists[0]["body"] != body:
            gh.send("PATCH", f"issues/comments/{lists[0]['id']}", {"body": body})
        else:
            return len(lists) > 1
        return True

    def sync_pr(self, pr: dict, remind: bool = True) -> Ticket | None:
        """The PR's own side: the Ticket line, or one reminder when it has no ticket. A PR whose
        ticket is in the other repo names it already, so it is never written to."""
        t = find_ticket(pr, self.gh.repo)
        if t is not None and t.repo != self.gh.repo:
            return t if self.is_issue(t) else None
        if t is None or not self.is_issue(t):
            if remind and pr.get("state") == "open" and not self.own_comments(self.gh.repo, pr["number"], NO_TICKET):
                ref = f"{TRACKER}#n" if self.gh.repo == SITE else "#n"
                self.gh.send("POST", f"issues/{pr['number']}/comments", {"body": (
                    f"{NO_TICKET}\nNo ticket found for this PR: the branch has no `US<n>` / `DE<n>` "
                    f"and the description mentions no `#n`. Add `Closes {ref}` (it finishes the "
                    f"ticket) or `Part of {ref}` to the description.")})
            return None
        n = t.number
        if not mentions(pr.get("body"), n):
            # read the body again just before writing, so an edit made since the listing survives
            body = self.gh.get(f"pulls/{pr['number']}").get("body") or ""
            if not mentions(body, n):
                self.gh.send("PATCH", f"pulls/{pr['number']}", {"body": f"Ticket: #{n}\n\n{body}"})
        return t


def main(argv: list[str]) -> int:
    repo = os.environ.get("GITHUB_REPOSITORY") or subprocess.run(
        ["gh", "repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"],
        capture_output=True, text=True).stdout.strip()
    other = {TRACKER: SITE, SITE: TRACKER}.get(repo)
    link = Linker(GitHub(repo), GitHub(other) if other else None)
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "pr" and len(argv) > 2:
        pr = link.gh.get(f"pulls/{int(argv[2])}")
        t = link.sync_pr(pr)
        if t is not None:
            print(f"#{pr['number']} -> ticket {t.repo}#{t.number}: "
                  f"list {'updated' if link.sync_ticket(t) else 'unchanged'}")
        else:
            print(f"#{pr['number']}: no ticket this login can read")
    elif cmd in ("recent", "all"):
        since = None
        if cmd == "recent":
            hours = float(argv[2]) if len(argv) > 2 else 336.0
            since = datetime.now(timezone.utc) - timedelta(hours=hours)
        tickets = set()
        for source in ([TRACKER, SITE] if repo == TRACKER else [repo]):
            for pr in link.prs(source):
                updated = datetime.fromisoformat(pr["updated_at"].replace("Z", "+00:00"))
                if since is not None and updated < since:
                    continue
                if source == repo:
                    t = link.sync_pr(pr, remind=cmd == "recent")
                else:
                    t = find_ticket(pr, source)
                    t = t if t is not None and t.repo == repo and link.is_issue(t) else None
                if t is not None:
                    tickets.add(t)
        changed = [f"{t.repo}#{t.number}" for t in sorted(tickets) if link.sync_ticket(t)]
        print(f"{len(tickets)} tickets, {len(changed)} lists written: {', '.join(changed) or 'none'}")
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except Exception as e:  # never fail the build over the links
        print(f"::warning title=pr-links::{e}")
        sys.exit(0)
