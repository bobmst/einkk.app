"""Link every pull request and its ticket both ways (solo_raid_predict#250, einkk.app#131).

The same file lives in bobmst/solo_raid_predict and bobmst/einkk.app; change both together.

- A PR's ticket is the issue number in its branch (`<who>/<release>/US<n>/...` or `DE<n>`),
  else the first `Closes / Fixes / Resolves / Part of / Refs #n` in its description.
- On the PR: `Ticket: #n` goes on top of the description when it doesn't mention #n.
- On the ticket: one marked comment lists every PR for it, with its state, kept up to date.
- A PR with no ticket gets one reminder comment. Nothing here ever fails a build.

Whether the ticket closes stays with the description: `Closes #n` when the PR finishes it,
`Part of #n` otherwise.

Usage (stdlib and the `gh` CLI only; `GH_TOKEN` in CI, your own `gh` login locally):
    python .github/scripts/pr_links.py pr <number>      # one PR and its ticket
    python .github/scripts/pr_links.py recent [hours]   # PRs updated in the last hours (336)
    python .github/scripts/pr_links.py all              # every ticket (the backfill)
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone

MARKER = "<!-- pr-links -->"
NO_TICKET = "<!-- pr-links:no-ticket -->"
BRANCH_TICKET = re.compile(r"(?:^|/)(?:US|DE)(\d+)(?:/|$)")
BODY_TICKET = re.compile(r"(?i)\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of|refs?)\s*:?\s+#(\d+)\b")


def ticket_number(branch: str, body: str | None) -> int | None:
    """The ticket a PR belongs to: the branch's US<n>/DE<n>, else the description's first
    closing or `Part of` / `Refs` reference."""
    m = BRANCH_TICKET.search(branch or "")
    if m:
        return int(m.group(1))
    m = BODY_TICKET.search(body or "")
    return int(m.group(1)) if m else None


def mentions(body: str | None, n: int) -> bool:
    return re.search(rf"#{n}(?!\d)", body or "") is not None


def state_of(pr: dict) -> str:
    if pr.get("merged_at"):
        return "merged"
    if pr.get("state") == "closed":
        return "closed"
    return "draft" if pr.get("draft") else "open"


def render(prs: list[dict]) -> str:
    lines = [MARKER, "**Pull requests for this ticket**", ""]
    for p in sorted(prs, key=lambda p: p["number"]):
        lines.append(f"- #{p['number']} {p['title']} · {state_of(p)}")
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
        return [json.loads(line) for line in out.splitlines() if line.strip()]

    def send(self, method: str, path: str, data: dict | None):
        if data is None:
            return self._run(["-X", method, f"repos/{self.repo}/{path}"])
        return self._run(["-X", method, f"repos/{self.repo}/{path}", "--input", "-"], data)


class Linker:
    def __init__(self, gh: GitHub):
        self.gh = gh
        self._prs: list[dict] | None = None
        self._is_issue: dict[int, bool] = {}

    def prs(self) -> list[dict]:
        if self._prs is None:
            self._prs = self.gh.pages("pulls?state=all&per_page=100")
        return self._prs

    def is_issue(self, n: int) -> bool:
        if n not in self._is_issue:
            try:
                self._is_issue[n] = "pull_request" not in self.gh.get(f"issues/{n}")
            except RuntimeError:
                self._is_issue[n] = False
        return self._is_issue[n]

    def ticket_of(self, pr: dict) -> int | None:
        n = ticket_number(pr["head"]["ref"], pr.get("body"))
        return n if n is not None and self.is_issue(n) else None

    def sync_ticket(self, n: int) -> bool:
        """Write the ticket's PR list; True when the comment changed."""
        mine = [p for p in self.prs() if ticket_number(p["head"]["ref"], p.get("body")) == n]
        if not mine:
            return False
        body = render(mine)
        lists = [c for c in self.gh.pages(f"issues/{n}/comments?per_page=100")
                 if (c.get("body") or "").startswith(MARKER)]
        # two runs at once can both find no list and both post one: keep the first, drop the rest
        for extra in lists[1:]:
            self.gh.send("DELETE", f"issues/comments/{extra['id']}", None)
        if not lists:
            self.gh.send("POST", f"issues/{n}/comments", {"body": body})
        elif lists[0]["body"] != body:
            self.gh.send("PATCH", f"issues/comments/{lists[0]['id']}", {"body": body})
        else:
            return len(lists) > 1
        return True

    def sync_pr(self, pr: dict, remind: bool = True) -> int | None:
        """The PR's own side: the Ticket line, or one reminder when it has no ticket."""
        n = self.ticket_of(pr)
        if n is None:
            if remind and pr.get("state") == "open":
                comments = self.gh.pages(f"issues/{pr['number']}/comments?per_page=100")
                if not any(NO_TICKET in (c.get("body") or "") for c in comments):
                    self.gh.send("POST", f"issues/{pr['number']}/comments", {"body": (
                        f"{NO_TICKET}\nNo ticket found for this PR: the branch has no `US<n>` / `DE<n>` "
                        "and the description mentions no `#n`. Add `Closes #n` (it finishes the "
                        "ticket) or `Part of #n` to the description.")})
            return None
        if not mentions(pr.get("body"), n):
            # read the body again just before writing, so an edit made since the listing survives
            body = self.gh.get(f"pulls/{pr['number']}").get("body") or ""
            if not mentions(body, n):
                self.gh.send("PATCH", f"pulls/{pr['number']}", {"body": f"Ticket: #{n}\n\n{body}"})
        return n


def main(argv: list[str]) -> int:
    repo = os.environ.get("GITHUB_REPOSITORY") or subprocess.run(
        ["gh", "repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"],
        capture_output=True, text=True).stdout.strip()
    link = Linker(GitHub(repo))
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "pr" and len(argv) > 2:
        pr = link.gh.get(f"pulls/{int(argv[2])}")
        n = link.sync_pr(pr)
        if n is not None:
            print(f"#{pr['number']} -> ticket #{n}: list {'updated' if link.sync_ticket(n) else 'unchanged'}")
        else:
            print(f"#{pr['number']}: no ticket")
    elif cmd in ("recent", "all"):
        since = None
        if cmd == "recent":
            hours = float(argv[2]) if len(argv) > 2 else 336.0
            since = datetime.now(timezone.utc) - timedelta(hours=hours)
        tickets = set()
        for pr in link.prs():
            updated = datetime.fromisoformat(pr["updated_at"].replace("Z", "+00:00"))
            if since is not None and updated < since:
                continue
            n = link.sync_pr(pr, remind=cmd == "recent")
            if n is not None:
                tickets.add(n)
        changed = [n for n in sorted(tickets) if link.sync_ticket(n)]
        print(f"{len(tickets)} tickets, {len(changed)} lists written: {changed}")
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
